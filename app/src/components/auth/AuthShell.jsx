// The frame around signing in and signing up: the form on one side, and on
// the other, what the product makes — a caption drawn by the engine itself.

import { Link } from 'react-router-dom';
import TemplateThumb from '../editor/TemplateThumb';

const SAMPLE = [{
  id: 'a', start: 0, end: 2.6, text: 'sabse pehle ye samjho',
  words: [
    { word: 'sabse', start: 0, end: 0.55 },
    { word: 'pehle', start: 0.55, end: 1.1 },
    { word: 'ye', start: 1.1, end: 1.4 },
    { word: 'samjho', start: 1.4, end: 2.6, effect: 'emphasize' },
  ],
}];

const SHOWCASE = ['boxed', 'viral', 'glowCaption'];

export default function AuthShell({ title, subtitle, children, footer }) {
  return (
    <div className="au-root">
      <div className="au-form-side">
        <Link to="/" className="au-wordmark">Clip<mark>Captions</mark></Link>
        <div className="au-form">
          <header className="au-head">
            <h1>{title}</h1>
            <p>{subtitle}</p>
          </header>
          {children}
        </div>
        {footer && <p className="au-footer">{footer}</p>}
      </div>

      <aside className="au-show" aria-hidden>
        <div className="au-show-inner">
          <p className="au-show-title">Hinglish captions, timed to the word</p>
          <div className="au-show-cards">
            {SHOWCASE.map((template) => (
              <div key={template} className="au-show-card">
                <TemplateThumb style={{ template }} captions={SAMPLE} time={1.8} height={72} />
              </div>
            ))}
          </div>
          <p className="au-show-note">Every style here is drawn by the same engine that burns your export.</p>
        </div>
      </aside>
    </div>
  );
}
