import { useState } from 'react';
import { Link } from 'react-router-dom';
import { forceDownloadVideo } from '../utils/download';

const statusConfig = {
  uploading:  { badge: 'Uploading',  colors: 'bg-[#fdcb6e]/15 text-[var(--warning)] border-[#fdcb6e]/30' },
  queued:     { badge: 'Queued',     colors: 'bg-[#fdcb6e]/15 text-[var(--warning)] border-[#fdcb6e]/30' },
  processing: { badge: 'Processing', colors: 'bg-[#fdcb6e]/15 text-[var(--warning)] border-[#fdcb6e]/30', spin: true },
  completed:  { badge: 'Completed',  colors: 'bg-[#00cec9]/15 text-[var(--success)] border-[#00cec9]/30' },
  failed:     { badge: 'Failed',     colors: 'bg-[#ff6b6b]/15 text-[var(--error)] border-[#ff6b6b]/30' },
};

const VideoCard = ({ video, onDelete }) => {
  const status = statusConfig[video.status] || statusConfig.queued;

  return (
    <div className="bg-[var(--bg-card)]/40 backdrop-blur-xl rounded-[20px] border border-[var(--border-subtle)] overflow-hidden transition-all duration-400 hover:border-indigo-500/40 hover:-translate-y-1.5 hover:shadow-[0_16px_40px_rgba(99,102,241,0.15)] group relative flex flex-col">
      
      {/* Thumbnail Area - 16:9 Aspect Ratio */}
      <div className="aspect-video relative overflow-hidden bg-[var(--bg-input)]">
        
        {/* Rendered Output or Placeholder */}
        {video.status === 'completed' && video.outputUrl ? (
          <video
            src={video.outputUrl}
            className="w-full h-full object-cover"
            muted
            preload="metadata"
            crossOrigin="anonymous"
            onMouseOver={(e) => { e.target.play().catch(()=>{}); }}
            onMouseOut={(e) => { e.target.pause(); e.target.currentTime = 0; }}
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center p-4 relative" style={{ background: 'linear-gradient(135deg, var(--bg-card), var(--bg-card-hover))' }}>
            {video.status === 'processing' ? (
              <>
                <div className="w-10 h-10 border-[3px] border-[var(--warning)] border-t-transparent rounded-full animate-spin shadow-[0_0_15px_rgba(253,203,110,0.5)]" />
              </>
            ) : (
              <svg className="w-10 h-10 text-[var(--border-hover)]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
              </svg>
            )}
          </div>
        )}

        {/* Bottom Dark Gradient Overlay for Contrast */}
        <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-[#0f0f17]/80 to-transparent pointer-events-none" />

        {/* Centered Play Button Overlay (Visible on Hover) */}
        {video.status === 'completed' && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none transition-all duration-300 opacity-0 group-hover:opacity-100 scale-90 group-hover:scale-100 z-10">
            <div className="w-12 h-12 rounded-full flex items-center justify-center shadow-[0_0_20px_rgba(108,92,231,0.6)] backdrop-blur-sm" style={{ background: 'rgba(108, 92, 231, 0.8)' }}>
              <svg className="w-5 h-5 text-white ml-1" fill="currentColor" viewBox="0 0 20 20">
                <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM9.555 7.168A1 1 0 008 8v4a1 1 0 001.555.832l3-2a1 1 0 000-1.664l-3-2z" clipRule="evenodd" />
              </svg>
            </div>
          </div>
        )}

        {/* Top-Right Status Badge */}
        <div className="absolute top-3 right-3 z-20">
          <span className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold tracking-wider uppercase backdrop-blur-md border ${status.colors}`}>
            {status.spin && <div className="w-2.5 h-2.5 border-[2px] border-current border-t-transparent rounded-full animate-spin" />}
            {status.badge}
          </span>
        </div>
      </div>

      {/* Card Body Structure */}
      <div className="p-4 flex flex-col flex-1 bg-[var(--bg-card)]">
        
        {/* Title & Metadata */}
        <div className="mb-4">
          <h3 className="font-semibold text-[15px] text-[var(--text-primary)] truncate" title={video.title || 'Untitled Video'}>
            {video.title || 'Untitled Video'}
          </h3>
          <div className="flex items-center gap-2 mt-1.5 text-[12px] font-medium text-[var(--text-secondary)]">
            <span>
              {new Date(video.createdAt).toLocaleDateString('en-US', {
                month: 'short', day: 'numeric', year: 'numeric'
              })}
            </span>
            <span className="w-1 h-1 rounded-full bg-[var(--border-hover)] px-0" />
            <span className="capitalize">{video.language}</span>
          </div>
        </div>

        {/* Dynamic Errors Container */}
        {video.status === 'failed' && video.errorMessage && (
          <div className="mb-4 text-[11px] font-mono text-[var(--error)] bg-[var(--error)]/10 px-2 py-1.5 rounded border border-[var(--error)]/20 truncate" title={video.errorMessage}>
            {video.errorMessage}
          </div>
        )}

        <div className="flex-1" />

        {/* Footer Actions Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-light)] pt-4 mt-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to={`/editor/${video._id}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-transparent border border-[var(--border-subtle)] text-[var(--text-secondary)] text-[12px] font-semibold rounded-lg hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] transition-all"
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
              </svg>
              Edit Captions
            </Link>

            {video.status === 'completed' && video.outputUrl && (
              <button
                onClick={() => forceDownloadVideo(video.outputUrl, `${video.title || 'video'}.mp4`)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-transparent border border-[var(--border-subtle)] text-[var(--text-secondary)] text-[12px] font-semibold rounded-lg hover:border-[var(--success)] hover:text-[var(--success)] transition-all"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                </svg>
              </button>
            )}
          </div>

          {/* Delete Action Button */}
          <button
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onDelete && onDelete(video._id);
            }}
            title="Delete Project"
            className="inline-flex items-center justify-center p-1.5 bg-transparent border border-transparent text-[var(--text-tertiary)] rounded-lg hover:text-[var(--error)] hover:bg-[var(--error)]/10 transition-all ml-auto"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
            </svg>
          </button>

        </div>
      </div>
    </div>
  );
};

export default VideoCard;
