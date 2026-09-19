import { useState, useCallback, useEffect } from 'react';
import { useDropzone } from 'react-dropzone';
import api from '../api/axios';

const LANGUAGE_OPTIONS = [
  {
    value: 'hinglish',
    label: 'Hinglish',
    desc: 'Hindi + English mixed (Roman script)',
    flag: '🇮🇳🇬🇧',
  },
  {
    value: 'english',
    label: 'English',
    desc: 'English only',
    flag: '🇬🇧',
  },
];

const MAX_FILE_SIZE = 250 * 1024 * 1024; // 250 MB
const CLOUDINARY_DIRECT_LIMIT = 100 * 1024 * 1024; // 100 MB account cap on current plan
const CHUNK_SIZE = 20 * 1024 * 1024; // 20 MB chunks
const R2_MULTIPART_CHUNK_SIZE = 16 * 1024 * 1024; // 16 MB parts
const R2_MULTIPART_CONCURRENCY = 4;

const formatFileSize = (size) => {
  if (!size) return '0 MB';
  const mb = size / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${mb.toFixed(1)} MB`;
};

const getLanguageLabel = (value) =>
  LANGUAGE_OPTIONS.find((option) => option.value === value)?.label || 'Hinglish';

/**
 * Upload a single chunk to Cloudinary with Content-Range header.
 * Returns parsed JSON response (final chunk returns full upload result).
 */
const uploadChunk = (url, formData, chunk, start, end, total, uniqueId) =>
  new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.setRequestHeader('X-Unique-Upload-Id', uniqueId);
    xhr.setRequestHeader('Content-Range', `bytes ${start}-${end - 1}/${total}`);

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(JSON.parse(xhr.responseText));
      } else {
        try {
          const errBody = JSON.parse(xhr.responseText);
          reject(new Error(errBody.error?.message || 'Chunk upload failed'));
        } catch {
          reject(new Error('Chunk upload failed'));
        }
      }
    };
    xhr.onerror = () => reject(new Error('Network error during upload'));

    const data = new FormData();
    for (const [key, val] of formData.entries()) data.append(key, val);
    data.append('file', chunk);
    xhr.send(data);
  });

const uploadR2Part = (url, chunk, onProgress) =>
  new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded);
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        const etag = xhr.getResponseHeader('ETag') || xhr.getResponseHeader('etag');
        if (!etag) {
          reject(new Error('R2 upload completed without an ETag header. Check the bucket CORS exposed headers.'));
          return;
        }
        resolve(etag.replace(/^"|"$/g, ''));
      } else {
        reject(new Error(`R2 part upload failed with status ${xhr.status}`));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during R2 upload'));
    xhr.send(chunk);
  });

const uploadFileToR2 = async ({ file, selectedLanguage, selectedProvider, setProgress }) => {
  const { data: created } = await api.post('/video/r2/multipart/create', {
    fileName: file.name,
    mimeType: file.type || 'video/mp4',
    sizeBytes: file.size,
  });

  const totalParts = Math.ceil(file.size / R2_MULTIPART_CHUNK_SIZE);
  const partProgress = new Array(totalParts).fill(0);
  const parts = new Array(totalParts);
  let nextPartIndex = 0;

  const updateProgress = () => {
    const loaded = partProgress.reduce((sum, value) => sum + value, 0);
    setProgress(Math.min(99, Math.round((loaded * 100) / file.size)));
  };

  const uploadNext = async () => {
    while (nextPartIndex < totalParts) {
      const partIndex = nextPartIndex;
      nextPartIndex += 1;

      const partNumber = partIndex + 1;
      const start = partIndex * R2_MULTIPART_CHUNK_SIZE;
      const end = Math.min(start + R2_MULTIPART_CHUNK_SIZE, file.size);
      const chunk = file.slice(start, end);

      const { data: signed } = await api.post('/video/r2/multipart/part-url', {
        key: created.key,
        uploadId: created.uploadId,
        partNumber,
      });

      const etag = await uploadR2Part(signed.url, chunk, (loaded) => {
        partProgress[partIndex] = loaded;
        updateProgress();
      });

      partProgress[partIndex] = end - start;
      parts[partIndex] = { partNumber, etag };
      updateProgress();
    }
  };

  try {
    await Promise.all(
      Array.from(
        { length: Math.min(R2_MULTIPART_CONCURRENCY, totalParts) },
        () => uploadNext(),
      ),
    );

    const { data } = await api.post('/video/r2/multipart/complete', {
      key: created.key,
      uploadId: created.uploadId,
      parts,
      title: file.name,
      language: selectedLanguage,
      provider: selectedProvider || undefined,
      sizeBytes: file.size,
    });

    return data;
  } catch (err) {
    try {
      await api.post('/video/r2/multipart/abort', {
        key: created.key,
        uploadId: created.uploadId,
      });
    } catch {
      // best-effort cleanup; surface the original upload error
    }
    throw err;
  }
};

const getVideoDuration = (file) =>
  new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      URL.revokeObjectURL(video.src);
      resolve(video.duration);
    };
    video.onerror = () => {
      URL.revokeObjectURL(video.src);
      reject(new Error('Invalid video file'));
    };
    video.src = URL.createObjectURL(file);
  });

const UploadZone = ({ onUploadComplete }) => {
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [phase, setPhase] = useState('');
  const [error, setError] = useState(null);

  const [language, setLanguage] = useState('hinglish');
  const [provider, setProvider] = useState('');
  const [providers, setProviders] = useState([]);
  const [pendingFile, setPendingFile] = useState(null);
  const [showLanguagePopup, setShowLanguagePopup] = useState(false);
  const [activeUpload, setActiveUpload] = useState(null);

  // Load available providers from the server on mount
  useEffect(() => {
    api.get('/video/transcription/providers')
      .then(({ data }) => {
        const available = (data.providers || []).filter((p) => p.hasKey);
        setProviders(available);
        // Default: prefer 'hinglish' provider for Indian languages, otherwise first available
        if (available.length > 0) {
          const hinglish = available.find((p) => p.id === 'hinglish');
          const sarvam   = available.find((p) => p.id === 'sarvam');
          setProvider((hinglish || sarvam || available[0]).id);
        }
      })
      .catch(() => setProviders([]));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-switch provider when language changes
  useEffect(() => {
    if (!providers.length) return;
    if (language === 'hinglish' || language === 'hindi') {
      // Prefer hinglish > sarvam for Indian-language content
      const hinglish = providers.find((p) => p.id === 'hinglish');
      const sarvam   = providers.find((p) => p.id === 'sarvam');
      if (hinglish) setProvider(hinglish.id);
      else if (sarvam) setProvider(sarvam.id);
    } else if (language === 'english') {
      // Prefer groq > openai for English
      const groq   = providers.find((p) => p.id === 'groq');
      const openai = providers.find((p) => p.id === 'openai');
      if (groq) setProvider(groq.id);
      else if (openai) setProvider(openai.id);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language, providers]);

  const closeLanguagePopup = () => {
    if (uploading) return;
    setShowLanguagePopup(false);
    setPendingFile(null);
  };

  const startUpload = useCallback(async (file, selectedLanguage, selectedProvider) => {
    if (!file) return;

    if (file.size > MAX_FILE_SIZE) {
      setError('File too large. Maximum size is 250 MB.');
      return;
    }

    try {
      const duration = await getVideoDuration(file);
      if (duration > 300) { // 5 minutes = 300 seconds
        setError('Video is too long. Maximum duration is 5 minutes.');
        return;
      }
    } catch (err) {
      console.warn('Could not read video duration before upload:', err);
    }

    setActiveUpload({
      name: file.name,
      size: file.size,
      language: selectedLanguage,
    });
    setUploading(true);
    setProgress(0);
    setPhase('uploading');
    setError(null);

    try {
      let cloudData;

      if (file.size > CLOUDINARY_DIRECT_LIMIT) {
        const data = await uploadFileToR2({
          file,
          selectedLanguage,
          selectedProvider,
          setProgress,
        });
        setPhase('registering');
        setProgress(100);
        onUploadComplete?.(data.video);
        return;
      }

      const { data: sig } = await api.get(`/video/upload-signature?sizeBytes=${file.size}`);
      const uploadUrl = `https://api.cloudinary.com/v1_1/${sig.cloudName}/video/upload`;

      const baseParams = new FormData();
      baseParams.append('api_key', sig.apiKey);
      baseParams.append('timestamp', sig.timestamp);
      baseParams.append('signature', sig.signature);
      baseParams.append('folder', sig.folder);
      baseParams.append('resource_type', 'video');

      if (file.size <= CHUNK_SIZE) {
        const formData = new FormData();
        for (const [key, val] of baseParams.entries()) formData.append(key, val);
        formData.append('file', file);

        cloudData = await new Promise((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open('POST', uploadUrl);

          xhr.upload.onprogress = (e) => {
            if (e.lengthComputable) setProgress(Math.round((e.loaded * 100) / e.total));
          };

          xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) {
              resolve(JSON.parse(xhr.responseText));
            } else {
              try {
                const errBody = JSON.parse(xhr.responseText);
                reject(new Error(errBody.error?.message || 'Cloudinary upload failed'));
              } catch {
                reject(new Error('Cloudinary upload failed'));
              }
            }
          };

          xhr.onerror = () => reject(new Error('Network error during upload'));
          xhr.send(formData);
        });
      } else {
        const uniqueId = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        const totalSize = file.size;
        const totalChunks = Math.ceil(totalSize / CHUNK_SIZE);
        let uploaded = 0;

        for (let i = 0; i < totalChunks; i++) {
          const start = i * CHUNK_SIZE;
          const end = Math.min(start + CHUNK_SIZE, totalSize);
          const chunk = file.slice(start, end);

          const result = await uploadChunk(uploadUrl, baseParams, chunk, start, end, totalSize, uniqueId);
          uploaded += end - start;
          setProgress(Math.round((uploaded * 100) / totalSize));

          if (i === totalChunks - 1) cloudData = result;
        }
      }

      setPhase('registering');
      setProgress(100);
      const { data } = await api.post('/video/register', {
        cloudinaryUrl: cloudData.secure_url,
        cloudinaryPublicId: cloudData.public_id,
        sizeBytes: file.size,
        title: file.name,
        language: selectedLanguage,
        provider: selectedProvider || undefined,
      });

      onUploadComplete?.(data.video);
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Upload failed');
    } finally {
      setUploading(false);
      setPhase('');
      setPendingFile(null);
      setShowLanguagePopup(false);
      setActiveUpload(null);
    }
  }, [onUploadComplete]);

  const onDrop = useCallback(async (acceptedFiles, fileRejections) => {
    if (fileRejections && fileRejections.length > 0) {
      const error = fileRejections[0].errors[0];
      if (error.code === 'file-too-large') {
        setError(`This file is ${formatFileSize(fileRejections[0].file.size)}. The limit is 250 MB.`);
      } else if (error.code === 'file-invalid-type') {
        setError('That file isn\'t a video we can read. Use MP4, MOV, MKV, WebM or AVI.');
      } else {
        setError(error.message);
      }
      return;
    }

    const file = acceptedFiles[0];
    if (!file) return;

    try {
      const duration = await getVideoDuration(file);
      if (duration > 300) { // 5 minutes = 300 seconds
        const m = Math.floor(duration / 60);
        const sec = String(Math.round(duration % 60)).padStart(2, '0');
        setError(`This video is ${m}:${sec} long. The limit is 5:00.`);
        return;
      }
    } catch (err) {
      console.warn('Could not read video duration on drop:', err);
    }

    setError(null);
    setPendingFile(file);
    setShowLanguagePopup(true);
  }, []);

  const confirmLanguageAndUpload = async () => {
    if (!pendingFile || uploading) return;
    const file             = pendingFile;
    const selectedLanguage = language;
    const selectedProvider = provider;
    setShowLanguagePopup(false);
    await startUpload(file, selectedLanguage, selectedProvider);
  };

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: { 'video/*': ['.mp4', '.mov', '.avi', '.mkv', '.webm'] },
    maxFiles: 1,
    maxSize: MAX_FILE_SIZE,
    disabled: uploading,
  });

  return (
    <>
      <div
        {...getRootProps()}
        className={`relative border-2 border-dashed rounded-[20px] p-10 text-center cursor-pointer transition-[var(--transition-normal)] flex flex-col items-center justify-center overflow-hidden w-full ${
          isDragActive
            ? 'border-[var(--accent-primary)] bg-[var(--accent-glow)] scale-[1.01] shadow-[0_0_30px_var(--accent-glow)] backdrop-blur-xl'
            : uploading
              ? 'border-[var(--border-subtle)] bg-[var(--bg-card)]/40 backdrop-blur-xl cursor-wait'
              : 'border-[var(--border-subtle)] bg-[var(--bg-card)]/40 backdrop-blur-xl hover:border-[var(--accent-primary)] hover:bg-[var(--bg-card-hover)]/60 hover:shadow-[0_0_20px_var(--accent-glow)]'
        }`}
        style={{ minHeight: '220px' }}
      >
        <input {...getInputProps()} />

        {/* Subtle radial gradient background effect for premium feel */}
        <div className="absolute inset-0 pointer-events-none" style={{ background: 'radial-gradient(circle at 50% 50%, rgba(108, 92, 231, 0.04) 0%, transparent 70%)' }} />

        {uploading ? (
          <div className="space-y-6 relative z-10 w-full max-w-sm mx-auto">
            <div className="w-14 h-14 mx-auto rounded-full bg-[var(--bg-primary)] border border-[var(--border-subtle)] flex items-center justify-center shadow-[var(--shadow-md)]">
              <div className="w-8 h-8 border-[3px] border-[var(--accent-primary)] border-t-transparent rounded-full animate-spin" />
            </div>
            <div className="space-y-1.5">
              <p className="text-[15px] font-semibold text-[var(--text-primary)]">
                {phase === 'registering' ? 'Finalizing your video...' : 'Uploading video...'}
              </p>
              {activeUpload && (
                <p className="text-[13px] text-[var(--text-secondary)] font-mono truncate px-4">
                  {activeUpload.name} • {formatFileSize(activeUpload.size)}
                </p>
              )}
            </div>
            
            <div className="w-full relative">
              <div className="w-full bg-[var(--bg-input)] rounded-full h-[6px] overflow-hidden shadow-inner">
                <div
                  className="h-full rounded-full transition-all duration-300 ease-out shadow-[0_0_10px_var(--accent-glow)]"
                  style={{ width: `${progress}%`, background: 'var(--accent-gradient)' }}
                />
              </div>
              <p className="text-[11px] font-bold text-[var(--accent-primary)] absolute -bottom-5 right-0 tracking-wider">
                {progress}%
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-4 relative z-10">
            <div className={`w-14 h-14 mx-auto rounded-full flex items-center justify-center transition-colors ${isDragActive ? 'bg-[var(--accent-primary)] text-white shadow-lg shadow-[var(--accent-glow)]' : 'bg-[var(--bg-input)] text-[var(--text-tertiary)] border border-[var(--border-subtle)]'}`}>
              {isDragActive ? (
                <svg className="w-6 h-6 animate-bounce" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                </svg>
              ) : (
                <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                </svg>
              )}
            </div>
            
            <div>
              <p className="text-[15px] font-semibold text-[var(--text-primary)] mb-1">
                {isDragActive ? 'Drop to start uploading' : 'Drop your video here or click to upload'}
              </p>
              <div className="flex items-center justify-center gap-2 text-[12px] font-medium text-[var(--text-tertiary)] tracking-wide">
                <span>Max: 5:00 minutes, 250MB</span>
                <span className="w-1 h-1 bg-[var(--border-subtle)] rounded-full"></span>
                <span>Supports: MP4, MOV, MKV, WebM</span>
              </div>
            </div>
          </div>
        )}

        {error && (
          <div className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--error)]/10 text-[var(--error)] text-[13px] font-medium border border-[var(--error)]/20 shadow-sm relative z-10">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            {error}
          </div>
        )}
      </div>

      {showLanguagePopup && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-[#0f0f17]/80 backdrop-blur-[8px] p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-[var(--border-hover)] bg-[var(--bg-card)] shadow-[0_20px_50px_rgba(0,0,0,0.5)] overflow-hidden transform transition-all">
            
            {/* Header */}
            <div className="px-6 py-5 border-b border-[var(--border-subtle)] bg-[var(--bg-primary)]/50">
              <h3 className="text-xl font-bold text-[var(--text-primary)]">Ready to transcribe</h3>
              <p className="text-[13px] text-[var(--text-secondary)] mt-1.5 flex items-center gap-2">
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                   <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 4v16M17 4v16M3 8h4m10 0h4M3 12h18M3 16h4m10 0h4M4 20h16a1 1 0 001-1V5a1 1 0 00-1-1H4a1 1 0 00-1 1v14a1 1 0 001 1z" />
                </svg>
                <span className="font-mono text-[var(--text-primary)] bg-[var(--bg-input)] px-2 py-0.5 rounded border border-[var(--border-light)]">{pendingFile?.name}</span>
              </p>
            </div>

            <div className="p-7 space-y-6">
              
              {/* Language Settings */}
              <div>
                <p className="text-[12px] font-bold text-[var(--text-tertiary)] uppercase tracking-wider mb-3">Target Language</p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {LANGUAGE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={uploading}
                      onClick={() => setLanguage(opt.value)}
                      className={`relative rounded-xl border p-4 text-left transition-[var(--transition-fast)] flex items-start gap-3 ${
                        language === opt.value
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-glow)] ring-1 ring-[var(--accent-primary)] shadow-sm'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--border-hover)] hover:bg-[var(--bg-card-hover)]'
                      } ${uploading ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
                    >
                      <span className="text-2xl mt-0.5">{opt.flag}</span>
                      <div>
                        <span className={`text-[14px] font-bold block ${language === opt.value ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'}`}>{opt.label}</span>
                        <span className="text-[12px] text-[var(--text-tertiary)] mt-0.5 block">{opt.desc}</span>
                      </div>
                      
                      {language === opt.value && (
                        <div className="absolute top-4 right-4 text-[var(--accent-primary)]">
                          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                          </svg>
                        </div>
                      )}
                    </button>
                  ))}
                </div>
              </div>

              {/* Provider selector */}
              {providers.length > 1 && (
                <div className="pt-2">
                  <p className="text-[12px] font-bold text-[var(--text-tertiary)] uppercase tracking-wider mb-3">AI Engine</p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {providers.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        disabled={uploading}
                        onClick={() => setProvider(p.id)}
                        className={`rounded-xl border px-4 py-3 text-left transition-[var(--transition-fast)] flex items-center gap-3 relative ${
                          provider === p.id
                            ? 'border-[var(--accent-primary)] bg-[var(--accent-glow)] ring-1 ring-[var(--accent-primary)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--border-hover)]'
                        } ${uploading ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
                      >
                        <span className="text-xl shrink-0">{p.emoji || '🤖'}</span>
                        <div className="flex-1 min-w-0 pr-6">
                          <span className={`text-[14px] font-bold block truncate ${provider === p.id ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'}`}>{p.label || p.id}</span>
                        </div>
                        
                        {p.id === 'hinglish' && (
                          <span className="absolute top-0 right-3 -translate-y-1/2 text-[9px] font-bold px-2 py-0.5 rounded border border-[var(--accent-border)] bg-[var(--bg-card)] text-[var(--accent-primary)] uppercase tracking-wide">
                            Optimized
                          </span>
                        )}
                        
                        {provider === p.id && (
                          <div className="absolute right-4 text-[var(--accent-primary)]">
                             <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                             </svg>
                          </div>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              
              {/* Footer Actions */}
              <div className="mt-8 pt-6 border-t border-[var(--border-subtle)] flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={closeLanguagePopup}
                  disabled={uploading}
                  className="px-5 py-2.5 rounded-[10px] text-[14px] font-medium bg-transparent border border-[var(--border-subtle)] hover:bg-[var(--bg-input)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={confirmLanguageAndUpload}
                  disabled={uploading || !pendingFile}
                  className="px-6 py-2.5 rounded-[10px] text-[14px] font-bold shadow-[0_4px_14px_var(--accent-glow)] text-white transition-all hover:scale-[1.02] active:scale-[0.98] disabled:opacity-50 disabled:hover:scale-100 flex items-center gap-2"
                  style={{ background: 'var(--accent-gradient)' }}
                >
                  {uploading ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      Starting...
                    </>
                  ) : (
                    <>
                      Generate Captions
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 5l7 7m0 0l-7 7m7-7H3" />
                      </svg>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default UploadZone;
