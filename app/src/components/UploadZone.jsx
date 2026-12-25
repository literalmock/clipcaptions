// Upload, in the four states it really has: choose a file, send it, wait for
// the transcript, open the editor. Each one replaces the last in the same
// card, so the flow reads as one thing happening.
//
// The language is chosen before the drop and remembered, rather than in a
// modal that interrupts it. Sending can be cancelled. Nothing here invents a
// percentage the server does not report.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDropzone } from 'react-dropzone';
import { useNavigate } from 'react-router-dom';
import { Upload, FileVideo, AlertCircle, Check, Settings2 } from 'lucide-react';
import api from '../api/axios';
import { useAuth } from '../context/useAuth';
import { Button } from './ui/Button';
import { Progress } from './ui/Status';
import ProcessingStages from './ProcessingStages';
import { useVideoStatus } from '../lib/useVideoStatus';
import { formatDuration } from '../editor/eta';

const LANGUAGES = [
  { value: 'hinglish', label: 'Hinglish', desc: 'Hindi and English mixed, in Roman script' },
  { value: 'english', label: 'English', desc: 'English only' },
];

// Fallbacks until the plan loads; the server enforces the real limits either way.
const DEFAULT_MAX_FILE_MB = 250;
const DEFAULT_MAX_DURATION = 300;                // 5 minutes
const CLOUDINARY_DIRECT_LIMIT = 100 * 1024 * 1024;
const CHUNK_SIZE = 20 * 1024 * 1024;
const R2_MULTIPART_CHUNK_SIZE = 16 * 1024 * 1024;
const R2_MULTIPART_CONCURRENCY = 4;
const LANGUAGE_KEY = 'clipcaptions.language';

const formatSize = (size) => {
  if (!size) return '0 MB';
  const mb = size / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${mb.toFixed(1)} MB`;
};

const formatClock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`;

const wasCancelled = (err) => err?.name === 'AbortError' || err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED';

/** XHR as a promise, abortable through `signal`, reporting bytes sent. */
const send = ({ url, method = 'POST', body, headers, signal, onProgress, parse = true }) =>
  new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    for (const [k, v] of Object.entries(headers || {})) xhr.setRequestHeader(k, v);

    const onAbort = () => xhr.abort();
    signal?.addEventListener('abort', onAbort);
    const cleanup = () => signal?.removeEventListener('abort', onAbort);

    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(e.loaded); };
    xhr.onabort = () => { cleanup(); reject(new DOMException('Upload cancelled', 'AbortError')); };
    xhr.onerror = () => { cleanup(); reject(new Error('The connection dropped while uploading.')); };
    xhr.onload = () => {
      cleanup();
      if (xhr.status >= 200 && xhr.status < 300) {
        if (!parse) return resolve(xhr);
        try { return resolve(JSON.parse(xhr.responseText)); } catch { return resolve({}); }
      }
      let message = `The upload was refused (${xhr.status}).`;
      try { message = JSON.parse(xhr.responseText)?.error?.message || message; } catch { /* keep the status */ }
      reject(new Error(message));
    };
    xhr.send(body);
  });

/** Big files: straight to storage in parts, four at a time. */
const uploadToR2 = async ({ file, language, provider, durationSec, signal, onBytes }) => {
  const { data: created } = await api.post('/video/r2/multipart/create', {
    fileName: file.name, mimeType: file.type || 'video/mp4', sizeBytes: file.size, durationSec,
  }, { signal });

  const totalParts = Math.ceil(file.size / R2_MULTIPART_CHUNK_SIZE);
  const partLoaded = new Array(totalParts).fill(0);
  const parts = new Array(totalParts);
  let next = 0;
  const report = () => onBytes(partLoaded.reduce((a, b) => a + b, 0));

  const worker = async () => {
    while (next < totalParts) {
      const i = next++;
      const start = i * R2_MULTIPART_CHUNK_SIZE;
      const end = Math.min(start + R2_MULTIPART_CHUNK_SIZE, file.size);

      const { data: signed } = await api.post('/video/r2/multipart/part-url', {
        key: created.key, uploadId: created.uploadId, partNumber: i + 1,
      }, { signal });

      const xhr = await send({
        url: signed.url, method: 'PUT', body: file.slice(start, end), signal, parse: false,
        onProgress: (loaded) => { partLoaded[i] = loaded; report(); },
      });
      const etag = xhr.getResponseHeader('ETag') || xhr.getResponseHeader('etag');
      if (!etag) throw new Error('Storage did not confirm the upload. Check the bucket CORS settings.');
      parts[i] = { partNumber: i + 1, etag: etag.replace(/^"|"$/g, '') };
      partLoaded[i] = end - start;
      report();
    }
  };

  try {
    await Promise.all(Array.from({ length: Math.min(R2_MULTIPART_CONCURRENCY, totalParts) }, worker));
    const { data } = await api.post('/video/r2/multipart/complete', {
      key: created.key, uploadId: created.uploadId, parts,
      title: file.name, language, provider: provider || undefined, sizeBytes: file.size, durationSec,
    });
    return data.video;
  } catch (err) {
    // Leave no half-finished upload behind, cancelled or failed.
    api.post('/video/r2/multipart/abort', { key: created.key, uploadId: created.uploadId }).catch(() => {});
    throw err;
  }
};

/** Smaller files: Cloudinary, in one request or in chunks, then registered. */
const uploadToCloudinary = async ({ file, language, provider, durationSec, signal, onBytes }) => {
  const duration = durationSec != null ? `&durationSec=${durationSec}` : '';
  const { data: sig } = await api.get(`/video/upload-signature?sizeBytes=${file.size}${duration}`, { signal });
  const url = `https://api.cloudinary.com/v1_1/${sig.cloudName}/video/upload`;
  const fields = {
    api_key: sig.apiKey, timestamp: sig.timestamp, signature: sig.signature,
    folder: sig.folder, resource_type: 'video',
  };
  const form = (blob) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.append(k, v);
    fd.append('file', blob);
    return fd;
  };

  let result;
  if (file.size <= CHUNK_SIZE) {
    result = await send({ url, body: form(file), signal, onProgress: onBytes });
  } else {
    const uniqueId = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    let done = 0;
    for (let start = 0; start < file.size; start += CHUNK_SIZE) {
      const end = Math.min(start + CHUNK_SIZE, file.size);
      const base = done;
      result = await send({
        url, body: form(file.slice(start, end)), signal,
        headers: { 'X-Unique-Upload-Id': uniqueId, 'Content-Range': `bytes ${start}-${end - 1}/${file.size}` },
        onProgress: (loaded) => onBytes(base + loaded),
      });
      done = end;
      onBytes(done);
    }
  }

  const { data } = await api.post('/video/register', {
    cloudinaryUrl: result.secure_url,
    cloudinaryPublicId: result.public_id,
    sizeBytes: file.size,
    durationSec,
    title: file.name,
    language,
    provider: provider || undefined,
  });
  return data.video;
};

const readDuration = (file) => new Promise((resolve, reject) => {
  const el = document.createElement('video');
  el.preload = 'metadata';
  el.onloadedmetadata = () => { URL.revokeObjectURL(el.src); resolve(el.duration); };
  el.onerror = () => { URL.revokeObjectURL(el.src); reject(new Error('unreadable')); };
  el.src = URL.createObjectURL(file);
});

const UploadZone = ({ onUploadComplete }) => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [plan, setPlan] = useState(null); // { limits, transcriptionSecondsLeft, planName }

  // The plan decides how long and how big a video can be, and how much time is left.
  useEffect(() => {
    if (!user?.email) return;
    let live = true;
    api.get(`/api/invite/usage?email=${encodeURIComponent(user.email)}`)
      .then(({ data }) => { if (live) setPlan(data); })
      .catch(() => {});
    return () => { live = false; };
  }, [user?.email]);

  const maxDuration = plan?.limits?.maxVideoDurationSec || DEFAULT_MAX_DURATION;
  const maxFileMB = plan?.limits?.maxFileSizeMB || DEFAULT_MAX_FILE_MB;
  const secondsLeft = plan?.transcriptionSecondsLeft ?? null; // null = unmetered
  const [stage, setStage] = useState('idle'); // idle | uploading | processing | ready
  const [file, setFile] = useState(null);
  const [sent, setSent] = useState(0);
  const [videoId, setVideoId] = useState(null);
  const [error, setError] = useState(null);
  const [language, setLanguage] = useState(() => localStorage.getItem(LANGUAGE_KEY) || 'hinglish');
  const [provider, setProvider] = useState('');
  const [providers, setProviders] = useState([]);
  const startedAt = useRef(0);
  const abortRef = useRef(null);

  useEffect(() => { localStorage.setItem(LANGUAGE_KEY, language); }, [language]);

  // Which transcription engines this server can actually reach.
  useEffect(() => {
    let live = true;
    api.get('/video/transcription/providers')
      .then(({ data }) => {
        if (!live) return;
        const available = (data.providers || []).filter((p) => p.hasKey);
        setProviders(available);
        setProvider((p) => p || available[0]?.id || '');
      })
      .catch(() => setProviders([]));
    return () => { live = false; };
  }, []);

  // Hinglish and English are read best by different engines.
  useEffect(() => {
    if (!providers.length) return;
    const order = language === 'english' ? ['groq', 'openai'] : ['hinglish', 'sarvam'];
    const found = order.map((id) => providers.find((p) => p.id === id)).find(Boolean);
    if (found) setProvider(found.id);
  }, [language, providers]);

  const { video: polled } = useVideoStatus(videoId, {
    enabled: stage === 'processing',
    onDone: () => setStage('ready'),
  });

  const reset = useCallback(() => {
    setStage('idle'); setFile(null); setSent(0); setVideoId(null); setError(null);
  }, []);

  const startUpload = useCallback(async (picked, durationSec = null) => {
    const controller = new AbortController();
    abortRef.current = controller;
    setFile({ name: picked.name, size: picked.size });
    setSent(0);
    setError(null);
    setStage('uploading');
    startedAt.current = Date.now();

    try {
      const opts = { file: picked, language, provider, durationSec, signal: controller.signal, onBytes: setSent };
      const video = picked.size > CLOUDINARY_DIRECT_LIMIT
        ? await uploadToR2(opts)
        : await uploadToCloudinary(opts);
      setVideoId(video._id);
      setStage('processing');
      onUploadComplete?.(video);
    } catch (err) {
      if (wasCancelled(err)) { reset(); return; }
      setError(err.response?.data?.message || err.message || 'The upload failed.');
      setStage('idle');
    } finally {
      abortRef.current = null;
    }
  }, [language, provider, onUploadComplete, reset]);

  const onDrop = useCallback(async (accepted, rejections) => {
    if (rejections?.length) {
      const reason = rejections[0].errors[0];
      setError(
        reason.code === 'file-too-large'
          ? `That file is ${formatSize(rejections[0].file.size)}. Your plan allows up to ${maxFileMB} MB.`
          : reason.code === 'file-invalid-type'
            ? "That isn't a video we can read. Use MP4, MOV, MKV, WebM or AVI."
            : reason.message,
      );
      return;
    }
    const picked = accepted[0];
    if (!picked) return;

    let durationSec = null;
    try {
      const duration = await readDuration(picked);
      if (Number.isFinite(duration)) durationSec = Math.ceil(duration);
      if (duration > maxDuration + 1) {
        setError(`That video is ${formatClock(duration)} long. Your plan allows up to ${formatClock(maxDuration)}.`);
        return;
      }
      if (secondsLeft != null && duration > secondsLeft + 1) {
        setError(`That video needs ${formatClock(duration)} of transcription and you have ${formatClock(secondsLeft)} left on your plan.`);
        return;
      }
    } catch {
      // Some containers hide their duration from the browser. The worker
      // measures it and checks again, so let it through rather than block a good file.
    }
    startUpload(picked, durationSec);
  }, [startUpload, maxDuration, maxFileMB, secondsLeft]);

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    onDrop,
    accept: { 'video/*': ['.mp4', '.mov', '.avi', '.mkv', '.webm'] },
    maxFiles: 1,
    maxSize: maxFileMB * 1024 * 1024,
    noClick: true,
    noKeyboard: true,
    disabled: stage !== 'idle',
  });

  const pct = file?.size ? Math.min(100, (sent / file.size) * 100) : 0;
  const eta = useMemo(() => {
    if (!file?.size || sent < 256 * 1024) return null;
    const rate = sent / Math.max(0.001, (Date.now() - startedAt.current) / 1000);
    return formatDuration((file.size - sent) / rate);
  }, [sent, file]);

  const captions = Array.isArray(polled?.captionsJson) ? polled.captionsJson : [];
  const wordCount = captions.reduce((n, c) => n + (Array.isArray(c.words) ? c.words.length : 0), 0);

  /* ── Sending ───────────────────────────────────────────────────────────── */
  if (stage === 'uploading') {
    return (
      <div className="uz-card">
        <div className="uz-file">
          <span className="uz-file-icon"><FileVideo size={18} /></span>
          <div className="uz-file-meta">
            <b>{file?.name}</b>
            <span>{formatSize(file?.size)} · {LANGUAGES.find((l) => l.value === language)?.label}</span>
          </div>
        </div>
        <div className="uz-progress">
          <div className="uz-progress-head">
            <span>Uploading</span>
            <span className="uz-mono">{Math.round(pct)}%</span>
          </div>
          <Progress value={pct} label="Upload progress" />
          <div className="uz-progress-foot">
            <span className="uz-mono">{formatSize(sent)} of {formatSize(file?.size)}</span>
            {eta && <span className="uz-mono">{eta} left</span>}
          </div>
        </div>
        <div className="uz-actions">
          <span className="uz-hint">Keep this tab open until the upload finishes.</span>
          <Button variant="secondary" onClick={() => abortRef.current?.abort()}>Cancel</Button>
        </div>
      </div>
    );
  }

  /* ── Transcribing, then ready ──────────────────────────────────────────── */
  if (stage === 'processing' || stage === 'ready') {
    const status = polled?.status || 'queued';
    const failed = status === 'failed';
    const done = status === 'completed';
    return (
      <div className="uz-card">
        <div className="uz-file">
          <span className={`uz-file-icon${done ? ' is-done' : ''}${failed ? ' is-failed' : ''}`}>
            {done ? <Check size={18} strokeWidth={3} /> : failed ? <AlertCircle size={18} /> : <FileVideo size={18} />}
          </span>
          <div className="uz-file-meta">
            <b>{polled?.title || file?.name}</b>
            <span>
              {done
                ? `${captions.length} captions · ${wordCount} words`
                : failed ? 'Transcription stopped' : 'Uploaded · transcribing now'}
            </span>
          </div>
        </div>

        <ProcessingStages
          status={status}
          errorMessage={polled?.errorMessage}
          language={LANGUAGES.find((l) => l.value === (polled?.language || language))?.label}
        />

        <div className="uz-actions">
          <Button variant="ghost" onClick={reset}>Upload another</Button>
          {done && <Button variant="primary" onClick={() => navigate(`/editor/${videoId}`)}>Open in editor</Button>}
          {failed && <Button variant="secondary" onClick={reset}>Try another file</Button>}
        </div>
      </div>
    );
  }

  /* ── Choosing ──────────────────────────────────────────────────────────── */
  return (
    <div className="uz-card" {...getRootProps()}>
      <input {...getInputProps()} />

      <div className={`uz-drop${isDragActive ? ' is-over' : ''}`}>
        <span className="uz-drop-icon"><Upload size={20} /></span>
        <b>{isDragActive ? 'Drop it to start' : 'Drop a video to caption it'}</b>
        <Button variant="secondary" onClick={open}>Choose a file</Button>
      </div>

      <div className="uz-lang">
        <span className="uz-label">Spoken language</span>
        <div className="uz-lang-grid" role="radiogroup" aria-label="Spoken language">
          {LANGUAGES.map((l) => (
            <button
              key={l.value}
              type="button"
              role="radio"
              aria-checked={language === l.value}
              className={`uz-lang-opt${language === l.value ? ' is-on' : ''}`}
              onClick={() => setLanguage(l.value)}
            >
              <b>{l.label}</b>
              <span>{l.desc}</span>
            </button>
          ))}
        </div>
      </div>

      {providers.length > 1 && (
        <details className="uz-advanced">
          <summary><Settings2 size={13} /> Transcription engine</summary>
          <label className="uz-engine">
            <span>Engine</span>
            <select className="prop-select" value={provider} onChange={(e) => setProvider(e.target.value)}>
              {providers.map((p) => <option key={p.id} value={p.id}>{p.label || p.id}</option>)}
            </select>
          </label>
          <p className="uz-hint">We pick the engine that reads your language best. Change it only if you are comparing results.</p>
        </details>
      )}

      <p className="uz-limits">
        MP4, MOV, MKV, WebM or AVI · up to {formatClock(maxDuration)} and {maxFileMB} MB
        {secondsLeft != null && <> · {formatClock(secondsLeft)} of transcription left</>}
      </p>

      {error && (
        <p className="uz-error" role="alert">
          <AlertCircle size={14} aria-hidden /> {error}
        </p>
      )}
    </div>
  );
};

export default UploadZone;
