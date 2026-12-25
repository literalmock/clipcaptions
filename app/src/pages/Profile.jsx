// Account: who you are signed in as, what your plan allows today, and a way
// to tell us something. The nav calls it Account and so does the page.

import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LogOut, Send } from 'lucide-react';
import api from '../api/axios';
import { useAuth } from '../context/useAuth';
import { Button } from '../components/ui/Button';
import { useToast } from '../components/ui/toastContext';
import AvatarEditor from '../components/AvatarEditor';

const KINDS = [
  { id: 'feedback', label: 'Feedback' },
  { id: 'bug', label: 'Something is broken' },
  { id: 'feature', label: 'An idea' },
];

const gb = (bytes) => (bytes / (1024 ** 3)).toFixed(1);
const minutes = (seconds) => Math.round((seconds / 60) * 10) / 10;

const Profile = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [kind, setKind] = useState('feedback');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [plan, setPlan] = useState(null);

  useEffect(() => {
    const email = user?.email;
    if (!email) return;
    let live = true;
    api.get(`/api/invite/usage?email=${encodeURIComponent(email)}`)
      .then(({ data }) => { if (live) setPlan({ usage: data.usage, limits: data.limits, planName: data.planName }); })
      .catch(() => {});
    return () => { live = false; };
  }, [user?.email]);

  const send = async (e) => {
    e.preventDefault();
    if (!message.trim()) return;
    setSending(true);
    try {
      await api.post('/api/feedback', { type: kind, message, email: user?.email, url: window.location.href });
      setMessage('');
      toast({ tone: 'success', title: 'Thanks — that reached us', description: "We read every one of these." });
    } catch (err) {
      toast({ tone: 'error', title: "That didn't send", description: err.response?.data?.message || err.message });
    } finally {
      setSending(false);
    }
  };

  const limits = plan?.limits;
  const usage = plan?.usage;

  return (
    <div className="ac-page">
      <header className="ac-head">
        <h2>Account</h2>
        <p>Signed in as {user?.email}</p>
      </header>

      <section className="ac-card ac-you">
        <AvatarEditor size={56} />
        <div className="ac-you-meta">
          <b>{user?.name || 'You'}</b>
          <span>{user?.email}</span>
        </div>
        <Button variant="secondary" icon={LogOut} onClick={() => { logout(); navigate('/login'); }}>Sign out</Button>

      </section>

      <section className="ac-card">
        <h3>Plan and usage</h3>
        {limits ? (
          <dl className="ac-limits">
            {plan?.planName && (
              <div>
                <dt>Plan</dt>
                <dd>{plan.planName}</dd>
              </div>
            )}
            {limits.transcriptionSeconds > 0 && (
              <div>
                <dt>Transcription {limits.transcriptionPeriod === 'month' ? 'this month' : 'used'}</dt>
                <dd>{minutes(usage?.transcriptionSecondsUsed || 0)} of {minutes(limits.transcriptionSeconds)} minutes</dd>
              </div>
            )}
            <div>
              <dt>Uploads today</dt>
              <dd>{usage?.videosToday ?? 0} of {limits.maxVideosPerDay}</dd>
            </div>
            <div>
              <dt>Exports today</dt>
              <dd>{usage?.exportsToday ?? 0} of {limits.maxExportsPerDay}</dd>
            </div>
            {limits.maxStorageBytes > 0 && (
              <div>
                <dt>Storage</dt>
                <dd>{gb(usage?.storageUsedBytes || 0)} of {gb(limits.maxStorageBytes)} GB</dd>
              </div>
            )}
            {limits.maxVideoDurationSec > 0 && (
              <div>
                <dt>Longest video</dt>
                <dd>{Math.round(limits.maxVideoDurationSec / 60)} minutes</dd>
              </div>
            )}
          </dl>
        ) : (
          <p className="ac-muted">Loading your limits…</p>
        )}
        <p className="ac-muted">Daily limits reset at midnight UTC.</p>
      </section>

      <section className="ac-card">
        <h3>Tell us something</h3>
        <form className="ac-form" onSubmit={send}>
          <div className="ac-kinds" role="radiogroup" aria-label="What is this about?">
            {KINDS.map((k) => (
              <button
                key={k.id}
                type="button"
                role="radio"
                aria-checked={kind === k.id}
                className={`pj-chip${kind === k.id ? ' is-on' : ''}`}
                onClick={() => setKind(k.id)}
              >
                {k.label}
              </button>
            ))}
          </div>
          <textarea
            id="feedback-message"
            className="ac-textarea"
            rows={4}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={kind === 'bug' ? 'What happened, and what did you expect instead?' : 'What would make ClipCaptions better for you?'}
            aria-label="Your message"
          />
          <Button type="submit" variant="primary" icon={Send} loading={sending} disabled={!message.trim()}>Send</Button>
        </form>
      </section>
    </div>
  );
};

export default Profile;
