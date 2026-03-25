import { useNavigate } from 'react-router-dom';
import UploadZone from '../components/UploadZone';

const Upload = () => {
  const navigate = useNavigate();

  const handleUploadComplete = () => {
    navigate('/dashboard');
  };

  return (
    <div className="flex flex-col h-full w-full">
      <header className="h-[72px] flex flex-col justify-center shrink-0 mb-6">
        <h2 className="text-2xl font-bold text-[var(--text-primary)] tracking-tight">Upload Video</h2>
        <p className="text-[var(--text-secondary)] text-[14px] mt-1">
          Upload a video and our AI will transcribe, sync, and burn beautiful captions instantly.
        </p>
      </header>

      <div className="max-w-4xl">
        <UploadZone onUploadComplete={handleUploadComplete} />

        <div className="mt-12 grid grid-cols-1 md:grid-cols-3 gap-6">
          {[
            { 
              icon: '🚀', 
              title: '1. AI Transcription', 
              desc: 'Upload your clip and let our blazing-fast AI instantly convert speech to perfectly synced, word-by-word text.',
              color: 'from-blue-500/20 to-purple-500/20',
              textHover: 'group-hover:text-blue-400'
            },
            { 
              icon: '🎨', 
              title: '2. Add Custom Effects', 
              desc: 'Choose from premium dynamic templates (like Ali Abdaal, Iman Gadzhi, or MrBeast), vibrant highlights, and smooth pop-in animations.',
              color: 'from-purple-500/20 to-pink-500/20',
              textHover: 'group-hover:text-fuchsia-400'
            },
            { 
              icon: '✨', 
              title: '3. Export in Crisp HD', 
              desc: 'Render your masterpiece locally with zero quality loss. Ready to dominate Instagram Reels, TikTok, and Shorts.',
              color: 'from-pink-500/20 to-orange-500/20',
              textHover: 'group-hover:text-orange-400'
            },
          ].map((step, i) => (
            <div key={i} className="group bg-[var(--bg-card)] rounded-2xl border border-[var(--border-subtle)] p-6 shadow-[var(--shadow-sm)] hover:shadow-xl hover:-translate-y-1 hover:border-[var(--border-hover)] transition-all duration-300 relative overflow-hidden">
              <div className={`absolute top-0 left-0 w-full h-1 bg-gradient-to-r ${step.color} opacity-0 group-hover:opacity-100 transition-opacity duration-300`}></div>
              <div className="w-12 h-12 rounded-xl bg-[var(--bg-input)] border border-[var(--border-subtle)] flex items-center justify-center text-2xl mb-5 shadow-inner group-hover:scale-110 transition-transform duration-300">
                {step.icon}
              </div>
              <h4 className={`font-bold text-[16px] text-[var(--text-primary)] mb-2 transition-colors duration-300 ${step.textHover}`}>{step.title}</h4>
              <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">{step.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default Upload;
