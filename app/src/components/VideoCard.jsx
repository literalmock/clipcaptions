import { useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../api/axios';
import { forceDownloadVideo } from '../utils/download';

const statusConfig = {
  uploading: { color: 'bg-yellow-500/20 text-yellow-400', label: 'Uploading' },
  queued: { color: 'bg-blue-500/20 text-blue-400', label: 'Queued' },
  processing: { color: 'bg-purple-500/20 text-purple-400', label: 'Processing' },
  completed: { color: 'bg-green-500/20 text-green-400', label: 'Completed' },
  failed: { color: 'bg-red-500/20 text-red-400', label: 'Failed' },
};

const VideoCard = ({ video, onDelete }) => {
  const status = statusConfig[video.status] || statusConfig.queued;

  return (
    <div className="bg-surface-800/60 rounded-2xl border border-surface-700 overflow-hidden hover:border-surface-600 transition-all duration-300 group">
      {/* Thumbnail / Preview */}
      <div className="aspect-video bg-surface-900 relative overflow-hidden">
        {video.status === 'completed' && video.outputUrl ? (
          <video
            src={video.outputUrl}
            className="w-full h-full object-cover"
            muted
            preload="metadata"
            crossOrigin="anonymous"
            onMouseOver={(e) => e.target.play()}
            onMouseOut={(e) => { e.target.pause(); e.target.currentTime = 0; }}
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <div className="text-center">
              <span className="text-4xl">🎬</span>
              {video.status === 'processing' && (
                <div className="mt-3 flex items-center gap-2 text-purple-400 text-sm">
                  <div className="w-4 h-4 border-2 border-purple-400 border-t-transparent rounded-full animate-spin" />
                  Processing…
                </div>
              )}
            </div>
          </div>
        )}

        {/* Top Overlay: Status (Left) & Delete (Right) */}
        <div className="absolute top-3 left-3 right-3 flex justify-between items-start z-10">
          <span className={`px-3 py-1 rounded-full text-xs font-medium backdrop-blur-md shadow-sm ${status.color}`}>
            {status.label}
          </span>

          <button
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onDelete && onDelete(video._id);
            }}
            className="p-2 bg-black/40 hover:bg-red-500/90 text-white/80 hover:text-white rounded-full backdrop-blur-md transition-all duration-200 opacity-0 group-hover:opacity-100 flex items-center justify-center transform hover:scale-110 shadow-lg"
            title="Delete Video"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
            </svg>
          </button>
        </div>
      </div>

      {/* Info */}
      <div className="p-4">
        <h3 className="font-medium text-sm truncate mb-2 group-hover:text-primary-400 transition-colors">
          {video.title || 'Untitled Video'}
        </h3>
        <p className="text-xs text-surface-500">
          {new Date(video.createdAt).toLocaleDateString('en-US', {
            month: 'short', day: 'numeric', year: 'numeric',
          })}
        </p>

        {/* Actions */}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Link
            to={`/editor/${video._id}`}
            className="inline-flex items-center gap-2 px-4 py-2 bg-surface-700 hover:bg-surface-600 text-white text-xs font-medium rounded-lg transition-colors"
          >
            ✏️ Edit
          </Link>

          {video.status === 'completed' && video.outputUrl && (
            <button
              onClick={() => forceDownloadVideo(video.outputUrl, `${video.title || 'video'}.mp4`)}
              className="inline-flex items-center gap-2 px-4 py-2 bg-primary-600 hover:bg-primary-500 text-white text-xs font-medium rounded-lg transition-colors"
            >
              ⬇️ Download
            </button>
          )}
        </div>

        {video.status === 'failed' && video.errorMessage && (
          <p className="mt-2 text-xs text-red-400 truncate" title={video.errorMessage}>
            Error: {video.errorMessage}
          </p>
        )}
      </div>
    </div>
  );
};

export default VideoCard;
