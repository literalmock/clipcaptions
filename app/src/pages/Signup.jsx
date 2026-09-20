import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle } from 'lucide-react';
import api from '../api/axios';
import { useAuth } from '../context/useAuth';
import AuthShell from '../components/auth/AuthShell';
import Field from '../components/auth/Field';
import GoogleMark from '../components/auth/GoogleMark';
import { Button } from '../components/ui/Button';

const errorFromUrl = () => {
  const param = new URLSearchParams(window.location.search).get('error');
  if (!param) return '';
  return param === 'account_not_found' || param.includes('sign_up')
    ? "That Google account isn't registered yet. Sign up with your invite code below."
    : param.replace(/_/g, ' ');
};

const Signup = () => {
  const navigate = useNavigate();
  const { signup, loginWithGoogle, user } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(errorFromUrl);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);

  useEffect(() => { if (window.location.search) window.history.replaceState({}, '', '/signup'); }, []);
  useEffect(() => { if (user) navigate('/dashboard', { replace: true }); }, [user, navigate]);

  const clear = (key) => setErrors((e) => ({ ...e, [key]: '' }));

  const submit = async (e) => {
    e.preventDefault();
    const next = {};
    if (!name.trim()) next.name = 'What should we call you?';
    if (!email) next.email = 'Enter your email address.';
    else if (!/\S+@\S+\.\S+/.test(email)) next.email = "That doesn't look like an email address.";
    if (!password) next.password = 'Choose a password.';
    else if (password.length < 8) next.password = 'Use at least 8 characters.';
    if (!inviteCode.trim()) next.inviteCode = 'ClipCaptions is invite-only while in beta.';
    setErrors(next);
    if (Object.keys(next).length) return;

    setBusy(true);
    setFormError('');
    try {
      await api.post('/api/invite/validate', { code: inviteCode, email });
      await signup(name, email, password);
    } catch (err) {
      setFormError(err.response?.data?.message || err.message || "We couldn't create the account.");
      setBusy(false);
    }
  };

  const withGoogle = async () => {
    setGoogleBusy(true);
    setFormError('');
    try {
      await loginWithGoogle(true);
    } catch (err) {
      setFormError(err.message || "Google sign-up didn't complete.");
      setGoogleBusy(false);
    }
  };

  return (
    <AuthShell
      title="Create your account"
      subtitle="Caption your first video in a couple of minutes."
      footer={<>Already have an account? <Link to="/login">Sign in</Link></>}
    >
      <form onSubmit={submit} noValidate className="au-form-body">
        {formError && <p className="au-alert" role="alert"><AlertCircle size={15} aria-hidden />{formError}</p>}

        <Field label="Name" value={name} onChange={(v) => { setName(v); clear('name'); }} error={errors.name} autoComplete="name" placeholder="Shivam" />
        <Field label="Email" type="email" value={email} onChange={(v) => { setEmail(v); clear('email'); }} error={errors.email} autoComplete="email" placeholder="you@example.com" inputMode="email" />
        <Field label="Password" type="password" value={password} onChange={(v) => { setPassword(v); clear('password'); }} error={errors.password} hint="At least 8 characters." autoComplete="new-password" />
        <Field label="Invite code" value={inviteCode} onChange={(v) => { setInviteCode(v.toUpperCase()); clear('inviteCode'); }} error={errors.inviteCode} hint="From your invite email." placeholder="QS-XXXXXX" autoComplete="off" />

        <Button type="submit" variant="primary" size="lg" loading={busy} className="au-submit">Create account</Button>

        <div className="au-or"><span>or</span></div>

        <Button type="button" variant="secondary" size="lg" className="au-submit" onClick={withGoogle} loading={googleBusy}>
          <GoogleMark /> Sign up with Google
        </Button>
        <p className="au-fine">Signing up with Google still needs an invite code, which we'll ask for next.</p>
      </form>
    </AuthShell>
  );
};

export default Signup;
