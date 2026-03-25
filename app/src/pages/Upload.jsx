import { useNavigate } from 'react-router-dom';
import UploadZone from '../components/UploadZone';

const Upload = () => {
  const navigate = useNavigate();

  const handleUploadComplete = () => {
    navigate('/dashboard');
  };

  return (
    <div>
      <div className="mb-8">
        <h2 className="text-2xl font-bold text-[var(--text-primary)] tracking-tight">Upload Video</h2>
        <p className="text-[var(--text-secondary)] text-sm mt-1">
          Upload a video and we&apos;ll auto-generate captions using AI.
        </p>
      </div>

      <UploadZone onUploadComplete={handleUploadComplete} />

      <div className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-6">
        {[
          { icon: '⬆️', title: 'Upload', desc: 'Drag & drop or select a video file' },
          { icon: '🧠', title: 'AI Transcription', desc: 'Whisper AI extracts speech and generates subtitles' },
          { icon: '🎬', title: 'Download', desc: 'Get your video with burned-in captions' },
        ].map((step, i) => (
          <div key={i} className="bg-[var(--bg-card)] rounded-[16px] border border-[var(--border-subtle)] p-6 text-center shadow-[var(--shadow-sm)]">
            <span className="text-3xl block mb-3">{step.icon}</span>
            <h4 className="font-semibold text-[15px] text-[var(--text-primary)] mb-1">{step.title}</h4>
            <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed">{step.desc}</p>
          </div>
        ))}
      </div>
    </div>
  );
};

export default Upload;
