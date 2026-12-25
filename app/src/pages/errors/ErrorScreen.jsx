// Full-page error screen shared by the 404 route and the crash boundary.
import { Link } from 'react-router-dom';
import Logo from '../../components/Logo';
import { SITE_URL } from '../../lib/siteUrl';

export default function ErrorScreen({ code, title, message, actions }) {
  return (
    <main className="er-root">
      <a href={SITE_URL} className="er-logo" aria-label="ClipCaptions home"><Logo on="dark" size={28} /></a>
      <div className="er-body">
        <p className="er-code" aria-hidden="true">{code}</p>
        <h1>{title}</h1>
        <p className="er-msg">{message}</p>
        <div className="er-actions">{actions}</div>
      </div>
      <p className="er-help">
        Need help? <a href={`${SITE_URL}/contact`}>Contact us</a> · <a href={`${SITE_URL}/faq`}>FAQ</a>
        {' · '}<Link to="/dashboard">Your projects</Link>
      </p>
    </main>
  );
}
