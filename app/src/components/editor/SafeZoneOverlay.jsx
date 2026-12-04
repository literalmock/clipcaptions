// Shows which parts of the frame a platform's own interface covers: the
// covered strips are shaded and sketched with the buttons and text that sit
// there, so it is clear why captions should stay inside the clear area.

import { memo } from 'react';
import { Heart, MessageCircle, Send, MoreHorizontal } from 'lucide-react';
import { safeRect, safeZoneFor } from '@caption-engine';
import './safeZone.css';

// The side rail of like/comment/share buttons only shows on platforms that
// reserve a wide strip for it (Reels, TikTok, Shorts).
const RAIL_MIN_INSET = 0.1;

const SafeZoneOverlay = ({ viewport, zone }) => {
  const preset = safeZoneFor(zone, viewport.aspect);
  const r = safeRect(viewport, zone);
  const s = viewport.scale;
  const W = viewport.width, H = viewport.height;
  const x = r.x * s, y = r.y * s, w = r.w * s, h = r.h * s;
  const right = W - x - w, bottom = H - y - h;
  const rail = preset.insets.right >= RAIL_MIN_INSET && right >= 22;
  const icon = Math.max(12, Math.min(20, right * 0.42));

  return (
    <div className="sz" aria-hidden="true">
      <div className="sz-band" style={{ left: 0, top: 0, width: W, height: y }} />
      <div className="sz-band" style={{ left: 0, top: y + h, width: W, height: bottom }} />
      <div className="sz-band" style={{ left: 0, top: y, width: x, height: h }} />
      <div className="sz-band" style={{ left: x + w, top: y, width: right, height: h }} />

      <div className="sz-clear" style={{ left: x, top: y, width: w, height: h }}>
        <span className="sz-tag">{preset.label} · keep captions inside</span>
      </div>

      {rail && (
        <div className="sz-rail" style={{ left: x + w, width: right, bottom: bottom + 8, gap: icon * 0.9 }}>
          {[Heart, MessageCircle, Send, MoreHorizontal].map((I, i) => <I key={i} size={icon} strokeWidth={2} />)}
        </div>
      )}

      {bottom >= 28 && (
        <div className="sz-meta" style={{ left: x, top: y + h + Math.min(12, bottom * 0.15), width: Math.max(w * 0.8, 60) }}>
          <div className="sz-meta-user"><span className="sz-avatar" /><span className="sz-line" style={{ width: '38%' }} /></div>
          <span className="sz-line" style={{ width: '88%' }} />
          <span className="sz-line" style={{ width: '62%' }} />
        </div>
      )}
    </div>
  );
};

export default memo(SafeZoneOverlay);
