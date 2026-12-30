import React, { useId, useMemo, useRef } from 'react';
import { ExternalLink, X } from 'lucide-react';
import { useAccessibleDialog } from '@/components/common/useAccessibleDialog';
import { PROCESS_DEMO_VIDEO_URL, parseYouTubeVideo } from '@/lib/processDemo';

interface ProcessDemoModalProps {
  open: boolean;
  onClose: () => void;
  videoUrl?: string;
  title?: string;
}

export const ProcessDemoModal: React.FC<ProcessDemoModalProps> = ({
  open,
  onClose,
  videoUrl = PROCESS_DEMO_VIDEO_URL,
  title = 'Demo of Process',
}) => {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  const { maxHeightPx, backdropStyle } = useAccessibleDialog({
    open,
    dialogRef,
    initialFocusRef: closeBtnRef,
    onClose,
  });

  const video = useMemo(() => parseYouTubeVideo(videoUrl), [videoUrl]);

  if (!open) return null;

  const isShort = video?.isShort ?? false;
  const availablePlayerHeight = maxHeightPx ? Math.max(180, maxHeightPx - 144) : null;

  return (
    <div
      className="no-print fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      style={backdropStyle}
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        style={maxHeightPx ? { maxHeight: `${maxHeightPx}px` } : undefined}
        className={`pb-card flex w-full flex-col overflow-hidden shadow-2xl ${
          isShort ? 'max-w-[400px]' : 'max-w-3xl'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="min-w-0">
            <h2
              id={titleId}
              className="truncate text-base font-bold text-slate-900 dark:text-slate-100"
            >
              {title}
            </h2>
            <p className="truncate text-xs text-slate-500 dark:text-slate-400">
              Complete step-by-step PaisaBachao walkthrough
            </p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close demo video"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto bg-slate-950 p-3">
          {video ? (
            isShort ? (
              <div
                className="relative mx-auto aspect-[9/16] w-full overflow-hidden rounded-xl bg-black"
                style={{
                  maxWidth: availablePlayerHeight
                    ? `min(360px, calc(${availablePlayerHeight}px * 9 / 16))`
                    : '360px',
                }}
              >
                <iframe
                  src={video.embedUrl}
                  title={title}
                  className="absolute inset-0 h-full w-full border-0"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  referrerPolicy="strict-origin-when-cross-origin"
                  allowFullScreen
                />
              </div>
            ) : (
              <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-black">
                <iframe
                  src={video.embedUrl}
                  title={title}
                  className="absolute inset-0 h-full w-full border-0"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  referrerPolicy="strict-origin-when-cross-origin"
                  allowFullScreen
                />
              </div>
            )
          ) : (
            <div className="flex min-h-[200px] items-center justify-center rounded-xl bg-slate-900 p-6 text-center text-sm text-slate-300">
              Demo video link is not available right now.
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-4 py-3 dark:border-slate-800">
          {video ? (
            <a
              href={video.watchUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline dark:text-brand-400"
            >
              Watch on YouTube <ExternalLink className="h-4 w-4" />
            </a>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={onClose}
            className="pb-btn-secondary min-h-[44px] px-4"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
