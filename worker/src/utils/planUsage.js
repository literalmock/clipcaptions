// Transcription time accounting for plans (see server/src/config/plans.js).
//
// The server checks the length the browser reports before an upload starts; the
// worker measures the real length and charges it here, so a wrong or missing
// length from the client can never get transcription for free.
//
// reserveTranscription is one atomic conditional update: two jobs for the same
// account cannot both spend the last minutes. The charge is refunded if the job fails.

import mongoose from 'mongoose';

const accounts = () => mongoose.connection.collection('betausers');

const formatSeconds = (total) => {
  const s = Math.max(0, Math.round(total));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return [h && `${h} hr`, m && `${m} min`, (!h && sec) && `${sec} sec`].filter(Boolean).join(' ') || '0 sec';
};

const PLAN_NAMES = { free: 'Free', editor: 'Editor', creator: 'Creator' };

/**
 * Charges `seconds` of transcription to the account if its plan allows it.
 * @returns {Promise<{ ok: true, charged: number } | { ok: false, reason: string }>}
 */
export const reserveTranscription = async (email, seconds) => {
  const clean = String(email).toLowerCase().trim();
  const charge = Math.ceil(seconds);

  const fitsAllowance = {
    $or: [
      { 'limits.transcriptionSeconds': null },
      { 'limits.transcriptionSeconds': { $exists: false } },
      {
        $expr: {
          $lte: [
            { $add: [{ $ifNull: ['$usage.transcriptionSecondsUsed', 0] }, charge] },
            { $add: ['$limits.transcriptionSeconds', 1] }, // 1 s of grace for rounding
          ],
        },
      },
    ],
  };
  const fitsLength = {
    $or: [
      { 'limits.maxVideoDurationSec': null },
      { 'limits.maxVideoDurationSec': { $exists: false } },
      { $expr: { $lte: [seconds, { $add: ['$limits.maxVideoDurationSec', 1] }] } },
    ],
  };

  const updated = await accounts().findOneAndUpdate(
    { email: clean, $and: [fitsAllowance, fitsLength] },
    { $inc: { 'usage.transcriptionSecondsUsed': charge } },
    { returnDocument: 'after' },
  );
  if (updated) return { ok: true, charged: charge };

  const account = await accounts().findOne({ email: clean });
  // No plan record at all (should not happen: the server creates one). Do not block.
  if (!account) return { ok: true, charged: 0 };

  const limits = account.limits || {};
  const name = PLAN_NAMES[account.tier] || 'current';
  const upsell = account.tier === 'free' ? ' Editor and Creator plans with more time are coming soon.' : '';
  if (limits.maxVideoDurationSec && seconds > limits.maxVideoDurationSec + 1) {
    return { ok: false, reason: `Videos on the ${name} plan can be up to ${formatSeconds(limits.maxVideoDurationSec)} long. This one is ${formatSeconds(seconds)}.` };
  }
  const left = Math.max(0, (limits.transcriptionSeconds || 0) - (account.usage?.transcriptionSecondsUsed || 0));
  return {
    ok: false,
    reason: `This video needs ${formatSeconds(seconds)} of transcription and you have ${formatSeconds(left)} left on the ${name} plan.${upsell}`,
  };
};

/** Gives back a charge from reserveTranscription (job failed). Never throws. */
export const refundTranscription = async (email, charged) => {
  if (!email || !charged) return;
  try {
    await accounts().updateOne(
      { email: String(email).toLowerCase().trim() },
      { $inc: { 'usage.transcriptionSecondsUsed': -charged } },
    );
  } catch (err) {
    console.error('⚠️  Failed to refund transcription time:', err.message);
  }
};
