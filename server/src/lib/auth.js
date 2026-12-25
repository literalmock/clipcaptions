import 'dotenv/config';
import { betterAuth } from 'better-auth';
import { admin } from 'better-auth/plugins';
import { mongodbAdapter } from 'better-auth/adapters/mongodb';
import { MongoClient } from 'mongodb';
import bcrypt from 'bcryptjs';
import User from '../models/User.js';
import { ensureFreeAccount } from '../config/plans.js';
import { recordEvent } from './usageEvents.js';

// Native MongoDB client for BetterAuth (separate from Mongoose connection)
const client = new MongoClient(process.env.MONGODB_URI);
const db = client.db(); // DB name is inferred from the connection string URI

export const auth = betterAuth({
  secret: process.env.BETTER_AUTH_SECRET,
  baseURL: process.env.BETTER_AUTH_URL || 'http://localhost:5001',

  // Trusted origins for CORS / CSRF
  trustedOrigins: (process.env.CLIENT_URL || 'http://localhost:5173')
    .split(',')
    .map((o) => o.trim()),

  // Persist sessions and accounts in MongoDB
  database: mongodbAdapter(db),

  // Enable email + password sign-in / sign-up
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 6,
    password: {
      hash: async (password) => {
        return await bcrypt.hash(password, 10);
      },
      verify: async ({ hash, password }) => {
        return await bcrypt.compare(password, hash);
      }
    }
  },

  // Enable Social login
  socialProviders: {
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      disableImplicitSignUp: true,
    },
  },

  // Roles and bans. Adds user.role (default "user"); accounts with role "admin"
  // can use /api/admin. Grant it with: node scripts/admin.js make-admin <email>
  plugins: [
    admin({ defaultRole: 'user', adminRoles: ['admin'] }),
  ],

  // Session cookie settings matching current environment
  session: {
    cookieCache: {
      enabled: true,
      maxAge: 7 * 24 * 60 * 60, // 7 days — matches old JWT expiry
    },
  },

  // Keep our Mongoose "User" collection in sync so that
  // existing code that does `req.user._id` keeps working.
  databaseHooks: {
    user: {
      create: {
        after: async (betterAuthUser) => {
          try {
            await User.findOneAndUpdate(
              { email: betterAuthUser.email.toLowerCase() },
              {
                $setOnInsert: {
                  name: betterAuthUser.name,
                  email: betterAuthUser.email.toLowerCase(),
                  // Placeholder — authentication is now managed by BetterAuth
                  password: '__better_auth_managed__',
                },
              },
              { upsert: true, new: true }
            );
          } catch (err) {
            console.error('⚠️  Failed to sync BetterAuth user to Mongoose:', err.message);
          }
          // Every new account starts on the Free plan (requireBetaAccess also backfills this).
          try {
            await ensureFreeAccount(betterAuthUser.email);
            recordEvent({ email: betterAuthUser.email, type: 'account.created', plan: 'free', detail: { name: betterAuthUser.name } });
          } catch (err) {
            console.error('⚠️  Failed to create Free plan record:', err.message);
          }
        },
      },
    },
  },
});
