import { createAuthClient } from 'better-auth/react';

/**
 * BetterAuth React client.
 * baseURL points to our Express server where BetterAuth is mounted at /api/auth/*.
 */
export const authClient = createAuthClient({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:5001',
});
