import { useAuth } from '../context/AuthContext';

const Profile = () => {
  const { user } = useAuth();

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
      </div>
    </div>
  );
};

export default Profile;
