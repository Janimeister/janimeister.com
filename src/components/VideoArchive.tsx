import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import type { ChannelData } from '../types';
import type { LoadChannelOptions } from '../api/videos';
import { useKeepHashTargetInView } from '../hooks/useKeepHashTargetInView';
import ErrorBoundary from './ErrorBoundary';
// Imported directly rather than lazily: the section is small and always
// rendered, and a failed chunk download could not be retried without a reload.
import VideoSection from './VideoSection';

interface Props {
  load: (options: Required<LoadChannelOptions>) => Promise<ChannelData>;
}

type State = { status: 'loading' } | { status: 'ready'; data: ChannelData } | { status: 'error' };

/**
 * Loads the channel feed and renders the video grid. The first usable feed is
 * shown at once and replaced if a better one arrives, keeping the visitor's
 * search and sort. A failed load is contained here with a retry option, so
 * the rest of the page stays usable.
 */
export default function VideoArchive({ load }: Props): ReactElement {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<State>({ status: 'loading' });
  const containerRef = useRef<HTMLDivElement>(null);
  useKeepHashTargetInView(containerRef);

  useEffect(() => {
    // Each attempt cancels the previous one, so a late response from an
    // abandoned attempt can never overwrite a newer result.
    const controller = new AbortController();
    let current = true;
    const show = (data: ChannelData) => {
      if (current) setState({ status: 'ready', data });
    };
    load({ signal: controller.signal, onUpdate: show }).then(show, () => {
      if (current) setState((prev) => (prev.status === 'ready' ? prev : { status: 'error' }));
    });
    return () => {
      current = false;
      controller.abort();
    };
  }, [load, attempt]);

  const retry = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  }, []);

  return (
    <div ref={containerRef}>
      {state.status === 'loading' ? (
        <VideosSkeleton />
      ) : state.status === 'error' ? (
        <VideosError onRetry={retry} retryLabel="Try again" />
      ) : (
        // A render error is not fixed by refetching, so offer a reload.
        <ErrorBoundary
          fallback={<VideosError onRetry={() => window.location.reload()} retryLabel="Reload page" />}
        >
          <VideoSection data={state.data} />
        </ErrorBoundary>
      )}
    </div>
  );
}

function VideosSkeleton(): ReactElement {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Summoning chronicles"
      className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3"
    >
      {Array.from({ length: 6 }).map((_, i) => (
        <div
          key={i}
          className="frame-souls frame-souls-corners aspect-video animate-pulse rounded-sm"
        />
      ))}
    </div>
  );
}

function VideosError({ onRetry, retryLabel }: { onRetry: () => void; retryLabel: string }): ReactElement {
  return (
    <div
      role="alert"
      className="frame-souls frame-souls-corners mt-10 px-6 py-12 text-center"
    >
      <p className="font-serif italic text-lg text-parchment/85">
        The archive could not be summoned.
      </p>
      <p className="mt-2 text-sm text-parchment-dim">
        The chronicles are still on the channel while the bonfire rekindles.
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-4">
        <button
          type="button"
          onClick={onRetry}
          className="border border-gold bg-ash-2/60 px-5 py-2 font-display text-xs tracking-[0.3em] uppercase text-gold-bright hover:bg-gold hover:text-ash transition-colors"
        >
          {retryLabel}
        </button>
        <a
          href="https://www.youtube.com/@janimeister/videos"
          target="_blank"
          rel="noreferrer noopener"
          className="border border-blood/70 bg-blood/20 px-5 py-2 font-display text-xs tracking-[0.3em] uppercase text-parchment hover:bg-blood/60 transition-colors"
        >
          Watch on YouTube
        </a>
      </div>
    </div>
  );
}
