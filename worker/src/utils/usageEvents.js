// Worker side of the usage event log. Same shape as server/src/models/UsageEvent.js
// (the server model owns the indexes). Never throws: logging must not fail a job.
import mongoose from 'mongoose';

export const recordEvent = async (event) => {
  try {
    if (!event?.email || !event?.type) return;
    const email = String(event.email).toLowerCase().trim();
    const account = await mongoose.connection.collection('betausers').findOne({ email }, { projection: { tier: 1 } });
    const videoId = event.videoId && mongoose.isValidObjectId(event.videoId)
      ? new mongoose.Types.ObjectId(String(event.videoId))
      : null;
    await mongoose.connection.collection('usageevents').insertOne({
      email,
      type: event.type,
      plan: account?.tier ?? null,
      videoId,
      durationSec: event.durationSec ?? null,
      chargedSec: event.chargedSec ?? null,
      sizeBytes: event.sizeBytes ?? null,
      detail: event.detail ?? {},
      createdAt: new Date(),
    });
  } catch (err) {
    console.error(`⚠️  Failed to record ${event?.type} event:`, err.message);
  }
};
