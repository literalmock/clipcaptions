import mongoose from 'mongoose';

/**
 * One row per thing an account did or had done to it. New rows only, never edited,
 * so it can answer "what happened, when" for audits and charts.
 *
 * Written by the server (this model, via lib/usageEvents.js) and by the worker
 * (worker/src/utils/usageEvents.js, same shape, raw collection insert).
 *
 * Types:
 *   account.created      new signup
 *   upload               a video was uploaded and queued (sizeBytes, detail.language)
 *   transcribe.completed captions ready (durationSec, chargedSec, detail.provider)
 *   transcribe.failed    engine or pipeline error (chargedSec refunded, detail.error)
 *   transcribe.blocked   worker refused: real length over the plan (detail.reason)
 *   retranscribe         user asked for a new transcript
 *   export.requested     render queued
 *   export.completed     render finished (detail.outputUrl)
 *   export.failed        render error (detail.error)
 *   delete               video deleted (sizeBytes freed)
 *   limit.blocked        server refused a request (detail.limit, detail.reason)
 *   plan.changed         detail.from, detail.to, detail.by (admin email, "cli", "plan-code")
 *   account.updated      admin edited limits, suspended/restored, or reset usage (detail.by, detail.changes)
 */
export const EVENT_TYPES = [
  'account.created',
  'upload',
  'transcribe.completed',
  'transcribe.failed',
  'transcribe.blocked',
  'retranscribe',
  'export.requested',
  'export.completed',
  'export.failed',
  'delete',
  'limit.blocked',
  'plan.changed',
  'account.updated',
];

const usageEventSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, lowercase: true, trim: true },
    type: { type: String, required: true, enum: EVENT_TYPES },
    plan: { type: String, default: null },        // plan at the time of the event
    videoId: { type: mongoose.Schema.Types.ObjectId, default: null },
    durationSec: { type: Number, default: null },
    chargedSec: { type: Number, default: null },
    sizeBytes: { type: Number, default: null },
    detail: { type: mongoose.Schema.Types.Mixed, default: {} },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false },
);

usageEventSchema.index({ email: 1, createdAt: -1 }); // one account's timeline
usageEventSchema.index({ type: 1, createdAt: -1 });  // e.g. all failures this week
usageEventSchema.index({ createdAt: -1 });           // daily charts
usageEventSchema.index({ videoId: 1 }, { sparse: true });

export default mongoose.models.UsageEvent || mongoose.model('UsageEvent', usageEventSchema);
