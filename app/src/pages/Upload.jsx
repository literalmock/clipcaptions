import { useNavigate } from 'react-router-dom';
import { Mic, Type, Download } from 'lucide-react';
import UploadZone from '../components/UploadZone';

// Three things that happen to a video, in the order they happen.
const STEPS = [
  {
    icon: Mic,
    title: 'Transcribed word by word',
    body: 'Hinglish written in Roman script, or English. Every word gets its own timestamp, which is what makes captions land on the beat.',
  },
  {
    icon: Type,
    title: 'Styled with a template',
    body: 'Pick a look, then change anything: font, colour, highlight, position, size and motion. The preview is the export.',
  },
  {
    icon: Download,
    title: 'Exported burned in',
    body: 'Rendered on our servers at your video\'s full resolution, ready for Reels, Shorts and TikTok. Or take the .srt file.',
  },
];

const Upload = () => {
  const navigate = useNavigate();

  return (
    <div className="up-page">
      <header className="up-head">
        <h2>New project</h2>
        <p>Upload a video and we'll transcribe it, sync every word, and let you style the captions.</p>
      </header>

      <UploadZone onUploadComplete={() => { /* the card follows the project through to the editor */ }} />

      <div className="up-steps">
        {STEPS.map(({ icon: Icon, title, body }) => (
          <div key={title} className="up-step">
            <span className="up-step-icon"><Icon size={18} /></span>
            <b>{title}</b>
            <p>{body}</p>
          </div>
        ))}
      </div>

      <button type="button" className="ui-btn ui-btn--ghost ui-btn--md up-back" onClick={() => navigate('/dashboard')}>
        Back to projects
      </button>
    </div>
  );
};

export default Upload;
