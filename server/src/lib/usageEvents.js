import UsageEvent from '../models/UsageEvent.js';
import BetaUser from '../models/BetaUser.js';

/**
 * Records a usage event. Never throws and never blocks the request: logging must
 * not be the reason an upload or export fails. Pass `plan` when the caller has it
 * (req.betaUser.tier); otherwise it is looked up.
 */
export const recordEvent = (event) => {
  (async () => {
    try {
      if (!event?.email || !event?.type) return;
      const email = String(event.email).toLowerCase().trim();
      let { plan } = event;
      if (plan === undefined) {
        plan = (await BetaUser.findOne({ email }, { tier: 1 }).lean())?.tier ?? null;
      }
      await UsageEvent.create({ ...event, email, plan });
    } catch (err) {
      console.error(`⚠️  Failed to record ${event?.type} event:`, err.message);
    }
  })();
};
