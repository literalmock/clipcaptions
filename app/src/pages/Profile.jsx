import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import api from '../api/axios';

const Profile = () => {
  const { user } = useAuth();
  const [feedback, setFeedback] = useState('');
  const [feedbackType, setFeedbackType] = useState('feedback');
  const [status, setStatus] = useState({ type: '', message: '' });
  const [loading, setLoading] = useState(false);

  const handleFeedbackSubmit = async (e) => {
    e.preventDefault();
    if (!feedback.trim()) return;
    setStatus({ type: '', message: '' });
    setLoading(true);

    try {
      await api.post('/api/feedback', {
        email: user?.email,
        type: feedbackType,
        message: feedback,
        url: window.location.href,
      });
      setStatus({ type: 'success', message: 'Thanks for your feedback!' });
      setFeedback('');
    } catch (err) {
      setStatus({ type: 'error', message: err.response?.data?.message || 'Failed to submit feedback' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col h-full w-full">
      <header className="h-[72px] flex flex-col justify-center shrink-0 mb-6">
        <h2 className="text-2xl font-bold text-[var(--text-primary)] tracking-tight">Profile</h2>
        <p className="text-[var(--text-secondary)] text-[14px] mt-1">Your account information</p>
      </header>

      <div className="flex-1">
        <div className="bg-[var(--bg-card)] rounded-2xl border border-[var(--border-subtle)] p-8 max-w-2xl shadow-[var(--shadow-card)] transition-colors duration-300">
          <div className="flex items-center gap-5 mb-10">
            <div 
              className="w-16 h-16 rounded-full flex items-center justify-center text-2xl font-bold shadow-[var(--shadow-md)] text-white" 
              style={{ background: 'var(--accent-gradient)' }}
            >
              {user?.name?.charAt(0)?.toUpperCase() || 'U'}
            </div>
            <div>
              <h3 className="text-lg font-bold text-[var(--text-primary)]">{user?.name}</h3>
              <p className="text-[var(--text-secondary)] text-[14px]">{user?.email}</p>
            </div>
          </div>

          <div className="space-y-6">
            <div>
              <label className="block text-[11px] font-bold text-[var(--text-tertiary)] uppercase tracking-wider mb-2">
                Full Name
              </label>
              <div className="text-[14px] font-medium text-[var(--text-primary)] bg-[var(--bg-input)] border border-[var(--border-subtle)] rounded-xl px-4 py-3.5 shadow-inner transition-colors duration-300">
                {user?.name}
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-[var(--text-tertiary)] uppercase tracking-wider mb-2">
                Email
              </label>
              <div className="text-[14px] font-medium text-[var(--text-primary)] bg-[var(--bg-input)] border border-[var(--border-subtle)] rounded-xl px-4 py-3.5 shadow-inner transition-colors duration-300">
                {user?.email}
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-[var(--text-tertiary)] uppercase tracking-wider mb-2">
                Member Since
              </label>
              <div className="text-[14px] font-medium text-[var(--text-primary)] bg-[var(--bg-input)] border border-[var(--border-subtle)] rounded-xl px-4 py-3.5 shadow-inner transition-colors duration-300">
                {user?.createdAt
                  ? new Date(user.createdAt).toLocaleDateString('en-US', {
                      month: 'long', day: 'numeric', year: 'numeric',
                    })
                  : '—'}
              </div>
            </div>
          </div>
        </div>

        {/* Support & Feedback Card */}
        <div className="bg-[var(--bg-card)] rounded-2xl border border-[var(--border-subtle)] p-8 max-w-2xl shadow-[var(--shadow-card)] transition-colors duration-300 mt-6 mb-12">
          <h3 className="text-lg font-bold text-[var(--text-primary)] mb-2">Support & Feedback</h3>
          <p className="text-[var(--text-secondary)] text-[14px] mb-6">Need help or want to suggest a feature? Reach out to us directly.</p>
          
          {/* WhatsApp Block */}
          <div className="mb-8 p-4 bg-[var(--bg-input)] rounded-xl border border-[var(--border-subtle)] flex items-center justify-between shadow-inner">
            <div className="flex items-center gap-3.5">
              <div className="w-10 h-10 rounded-full bg-[#25D366]/15 flex items-center justify-center text-[#25D366] shadow-[0_0_10px_rgba(37,211,102,0.2)]">
                <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M11.996 0A12 12 0 000 12c0 2.112.553 4.167 1.584 5.984L.13 23.869l6.027-1.558A11.968 11.968 0 0011.996 24c6.627 0 12.004-5.373 12.004-12S18.623 0 11.996 0zm6.544 17.202c-.276.77-1.636 1.488-2.26 1.543-.585.051-1.332.222-4.148-1.042-3.411-1.534-5.617-5.06-5.786-5.29-.168-.231-1.382-1.83-1.382-3.491 0-1.66.862-2.476 1.168-2.805.305-.33.666-.413.888-.413.221 0 .443.003.638.012.203.01.474-.08.742.569.277.671.944 2.298 1.027 2.463.084.165.139.356.028.587-.11.23-.166.372-.333.568-.166.197-.35.433-.498.568-.167.151-.343.315-.152.617.19.303.847 1.378 1.83 2.26 1.258 1.13 2.308 1.481 2.614 1.646.305.166.486.138.666-.054.181-.193.778-.906.985-1.218.208-.313.416-.26.694-.151.277.11 1.751.826 2.056.979.305.153.509.229.583.356.074.127.074.743-.203 1.513z"/>
                </svg>
              </div>
              <div className="hidden sm:block">
                <div className="text-[11px] font-bold text-[var(--text-tertiary)] uppercase tracking-wider mb-0.5">WhatsApp Support</div>
                <div className="text-[14px] font-medium text-[var(--text-primary)]">+91 8700655570</div>
              </div>
            </div>
            <a href="https://wa.me/918700655570" target="_blank" rel="noopener noreferrer" className="px-4 py-2 bg-[#25D366] hover:bg-[#20bd5a] text-[#ffffff] font-bold text-[13px] rounded-lg transition-transform hover:scale-105 shadow-md flex items-center gap-2">
              Chat Now
            </a>
          </div>

          {/* Feedback Form */}
          <form onSubmit={handleFeedbackSubmit} className="space-y-4">
            <div className="flex gap-6 mb-2">
              {['feedback', 'bug', 'feature'].map((type) => (
                <label key={type} className="flex items-center gap-2 cursor-pointer group">
                  <input 
                    type="radio" 
                    name="feedbackType" 
                    value={type} 
                    checked={feedbackType === type} 
                    onChange={(e) => setFeedbackType(e.target.value)}
                    style={{ accentColor: 'var(--accent-primary)' }}
                    className="w-4 h-4 cursor-pointer"
                  />
                  <span className="text-[13px] font-bold text-[var(--text-secondary)] group-hover:text-[var(--text-primary)] capitalize transition-colors">{type}</span>
                </label>
              ))}
            </div>
            
            <textarea
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
              placeholder="Tell us what you are thinking..."
              rows={4}
              required
              className="w-full bg-[var(--bg-input)] border border-[var(--border-subtle)] focus:border-[var(--accent-primary)] rounded-xl px-4 py-3 text-[14px] text-[var(--text-primary)] placeholder-[var(--text-tertiary)] outline-none transition-[var(--transition-fast)] focus:ring-4 ring-[var(--accent-glow)] shadow-inner resize-none"
            />
            
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mt-2">
              <div className="flex-1">
                {status.message && (
                  <p className={`text-[13px] font-bold ${status.type === 'success' ? 'text-green-400' : 'text-red-400'}`}>
                    {status.message}
                  </p>
                )}
              </div>
              <button
                type="submit"
                disabled={loading}
                className="px-6 py-2.5 bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-bold rounded-xl transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-[0_0_15px_var(--accent-glow)] shrink-0 w-full sm:w-auto"
              >
                {loading ? 'Sending...' : 'Send Feedback'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};

export default Profile;
