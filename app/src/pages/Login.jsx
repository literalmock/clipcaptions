import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle } from 'lucide-react';
import { useAuth } from '../context/useAuth';
import AuthShell from '../components/auth/AuthShell';
import Field from '../components/auth/Field';
import { Button } from '../components/ui/Button';
import GoogleMark from '../components/auth/GoogleMark';

// An OAuth failure comes back as ?error=…; read it once, while the first
// render is being set up, rather than setting state from an effect.
const errorFromUrl = () => {
  const param = new URLSearchParams(window.location.search).get('error');
  if (!param) return '';
  return param === 'account_not_found' || param.includes('sign_up')
    ? "There's no account for that Google address yet. Create one first."
    : param.replace(/_/g, ' ');
};

const Login = () => {
  const navigate = useNavigate();
  const { login, loginWithGoogle, user } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(errorFromUrl);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);

  useEffect(() => { if (window.location.search) window.history.replaceState({}, '', '/login'); }, []);
  useEffect(() => { if (user) navigate('/dashboard', { replace: true }); }, [user, navigate]);

  const submit = async (e) => {
    e.preventDefault();
    const next = {};
    if (!email) next.email = 'Enter your email address.';
    if (!password) next.password = 'Enter your password.';
    setErrors(next);
    if (Object.keys(next).length) return;

    setBusy(true);
    setFormError('');
    try {
      await login(email, password);
    } catch (err) {
      setFormError(err.message || "That email and password didn't match.");
    } finally {
      setBusy(false);
    }
  };

  const withGoogle = async () => {
    setGoogleBusy(true);
    setFormError('');
    try {
      await loginWithGoogle();
    } catch (err) {
      setFormError(err.message || "Google sign-in didn't complete.");
      setGoogleBusy(false);
    }
  };

  return (
    <AuthShell
      title="Sign in"
      subtitle="Pick up where you left off."
      footer={<>New here? <Link to="/signup">Create an account</Link></>}
    >
      <form onSubmit={submit} noValidate className="au-form-body">
        {formError && (
          <p className="au-alert" role="alert"><AlertCircle size={15} aria-hidden />{formError}</p>
        )}

        <Field
          label="Email"
          type="email"
          value={email}
          onChange={(v) => { setEmail(v); setErrors((e2) => ({ ...e2, email: '' })); }}
          error={errors.email}
          autoComplete="email"
          placeholder="you@example.com"
          inputMode="email"
        />
        <Field
          label="Password"
          type="password"
          value={password}
          onChange={(v) => { setPassword(v); setErrors((e2) => ({ ...e2, password: '' })); }}
          error={errors.password}
          autoComplete="current-password"
        />

        <Button type="submit" variant="primary" size="lg" loading={busy} className="au-submit">Sign in</Button>

        <div className="au-or"><span>or</span></div>

        <Button type="button" variant="secondary" size="lg" className="au-submit" onClick={withGoogle} loading={googleBusy}>
          <GoogleMark /> Continue with Google
        </Button>
      </form>
    </AuthShell>
  );
};

export default Login;
