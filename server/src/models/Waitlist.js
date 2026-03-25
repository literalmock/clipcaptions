import mongoose from 'mongoose';

const waitlistSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    name: {
      type: String,
      default: '',
    },
    source: {
      type: String,
      enum: ['website', 'twitter', 'discord', 'reddit', 'referral', 'direct'],
      default: 'website',
    },
    referredBy: {
      type: String,
      default: null,
    },
    status: {
      type: String,
      enum: ['waiting', 'invited', 'active', 'declined'],
      default: 'waiting',
    },
    inviteCodeSent: {
      type: String,
      default: null,
    },
    invitedAt: {
      type: Date,
      default: null,
    },
    priority: {
      type: Number,
      default: 0,
    },
    metadata: {
      userAgent: String,
      referrer: String,
    },
  },
  {
    timestamps: true,
  }
);

const Waitlist = mongoose.model('Waitlist', waitlistSchema);

export default Waitlist;
