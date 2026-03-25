import mongoose from 'mongoose';

const inviteCodeSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      index: true,
    },
    tier: {
      type: String,
      enum: ['beta', 'vip', 'founder', 'press'],
      default: 'beta',
    },
    maxUses: {
      type: Number,
      default: 1,
    },
    currentUses: {
      type: Number,
      default: 0,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    usedBy: [
      {
        email: String,
        usedAt: { type: Date, default: Date.now },
      },
    ],
    expiresAt: {
      type: Date,
      default: null,
    },
    notes: {
      type: String,
      default: '',
    },
    createdBy: {
      type: String,
      default: 'admin',
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

inviteCodeSchema.virtual('isValid').get(function () {
  if (!this.isActive) return false;
  if (this.currentUses >= this.maxUses) return false;
  if (this.expiresAt && new Date() > this.expiresAt) return false;
  return true;
});

const InviteCode = mongoose.model('InviteCode', inviteCodeSchema);

export default InviteCode;
