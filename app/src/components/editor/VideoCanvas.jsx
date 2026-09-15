import { useCallback, useEffect, useRef, useState } from 'react';
import CaptionOverlay from './CaptionOverlay';

const VideoCanvas = ({
  videoSrc,
  videoRef,
  captions,
  captionStyle,
  onLoadedMetadata,
  onPause,
  onPlay,
  onEnded,
  onTogglePlay,
  onMovePosition,
  onResizeStyle,
  showSafeZone,
}) => {
  const containerRef = useRef(null);
  const [container, setContainer] = useState({ width: 0, height: 0 });
  const [native, setNative] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const { width, height } = entries[0].contentRect;
      if (width > 0 && height > 0) setContainer({ width, height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const handleMeta = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    const w = v.videoWidth || 1920;
    const h = v.videoHeight || 1080;
    setNative({ width: w, height: h });
    onLoadedMetadata?.(w, h);
  }, [onLoadedMetadata, videoRef]);

  // object-contain: the overlay must cover exactly the painted video rect.
  const vw = native.width || 1920;
  const vh = native.height || 1080;
  const scale = container.width && container.height ? Math.min(container.width / vw, container.height / vh) : 0;
  const displayW = Math.round(vw * scale);
  const displayH = Math.round(vh * scale);
  const offsetX = Math.round((container.width - displayW) / 2);
  const offsetY = Math.round((container.height - displayH) / 2);

  return (
    <div ref={containerRef} className="relative w-full h-full bg-black rounded-xl overflow-hidden">
      <video
        ref={videoRef}
        src={videoSrc}
        className="absolute inset-0 w-full h-full object-contain"
        onLoadedMetadata={handleMeta}
        onPause={onPause}
        onPlay={onPlay}
        onEnded={onEnded}
        playsInline
        crossOrigin="anonymous"
      />

      <div className="absolute inset-0 z-10 cursor-pointer" onClick={onTogglePlay} />

      {displayW > 0 && displayH > 0 && (
        <div className="absolute z-20" style={{ left: offsetX, top: offsetY, width: displayW, height: displayH, overflow: 'hidden' }}>
          <CaptionOverlay
            captions={captions}
            captionStyle={captionStyle}
            width={displayW}
            height={displayH}
            videoRef={videoRef}
            onMovePosition={onMovePosition}
            onResizeStyle={onResizeStyle}
            onTogglePlay={onTogglePlay}
            showSafeZone={showSafeZone}
          />
        </div>
      )}
    </div>
  );
};

export default VideoCanvas;
