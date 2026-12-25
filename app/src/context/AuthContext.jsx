import { useEffect } from 'react';
import { authClient } from '../lib/auth-client';
import { AuthContext } from './useAuth';

export const AuthProvider = ({ children }) => {
  // BetterAuth's built-in session hook — reactive, auto-updates on sign-in/out
  const { data: session, isPending: loading, refetch: fetchUser } = authClient.useSession();

  const user = session?.user ?? null;

  // The session cookie caches the user (role included) for days, so a role
  // granted or removed since sign-in would not show. Read it fresh from the
  // server once per load; if it differs, refresh the cached session.
  const userId = user?.id;
  const cachedRole = user?.role;
  useEffect(() => {
    if (!userId) return;
    let live = true;
    authClient.getSession({ query: { disableCookieCache: true } })
      .then(({ data }) => {
        if (live && data?.user && data.user.role !== cachedRole) fetchUser();
      })
      .catch(() => {});
    return () => { live = false; };
  }, [userId]); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * Sign in with email + password using BetterAuth.
   * Returns { data, error } — throws if there's an error so callers can catch.
   */
  const login = async (email, password) => {
    const result = await authClient.signIn.email({ email, password });
    if (result.error) throw new Error(result.error.message || 'Login failed');
    await fetchUser();
    return result;
  };

  /**
   * Sign in with Google using BetterAuth.
   * OAuth will redirect the page to Google, and then back.
   */
  const loginWithGoogle = async (isSignUp = false) => {
    const result = await authClient.signIn.social({ 
      provider: 'google',
      callbackURL: window.location.origin + '/dashboard',
      errorCallbackURL: window.location.origin + (isSignUp ? '/signup?error=signup_failed' : '/signup?error=account_not_found'),
      ...(isSignUp ? { requestSignUp: true } : {})
    });
    if (result.error) throw new Error(result.error.message || 'Google Login failed');
    return result;
  };

  /**
   * Create a new account.
   * name, email, password — matches the old AuthContext.signup signature.
   */
  /**
   * Save the user's chosen avatar (stored in the Better Auth user's image field),
   * then refresh the cached session so every avatar on screen updates at once.
   */
  const updateAvatar = async (image) => {
    const result = await authClient.updateUser({ image });
    if (result?.error) throw new Error(result.error.message || 'Could not save your avatar');
    await authClient.getSession({ query: { disableCookieCache: true } });
    await fetchUser();
  };

  const signup = async (name, email, password) => {
    const result = await authClient.signUp.email({ name, email, password });
    if (result.error) throw new Error(result.error.message || 'Signup failed');
    await fetchUser();
    return result;
  };

  /**
   * Sign out and invalidate the session cookie.
   */
  const logout = async () => {
    await authClient.signOut();
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, loginWithGoogle, signup, logout, fetchUser, updateAvatar }}>
      {children}
    </AuthContext.Provider>
  );
};
