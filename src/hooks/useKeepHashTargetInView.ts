import { useEffect, type RefObject } from 'react';

const RELEASE_EVENTS = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;

function targetFor(hash: string | null): HTMLElement | null {
  if (!hash || hash.length < 2 || !hash.startsWith('#')) return null;
  try {
    return document.getElementById(decodeURIComponent(hash.slice(1)));
  } catch {
    return null;
  }
}

/**
 * Keeps the section a visitor navigated to (by `#hash`) in place when the
 * content of `ref` above it changes height, e.g. when the video archive
 * replaces its placeholders with the loaded cards.
 *
 * The target is followed from the hash navigation (on load, a hash change or
 * a click on an in-page link) until the visitor scrolls, taps, clicks or
 * presses a key, so their own scrolling is never overridden.
 */
export function useKeepHashTargetInView(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const container = ref.current;
    if (!container || typeof ResizeObserver === 'undefined') return;

    let anchor: HTMLElement | null = null;
    const follow = (hash: string | null) => {
      const target = targetFor(hash);
      // Only content after the container moves when the container resizes.
      anchor =
        target &&
        !container.contains(target) &&
        container.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING
          ? target
          : null;
    };
    const release = () => {
      anchor = null;
    };
    const onHashChange = () => follow(window.location.hash);
    // Runs after the pointerdown/keydown that released the previous anchor.
    const onClick = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest('a[href^="#"]') : null;
      if (link) follow(link.getAttribute('href'));
    };

    follow(window.location.hash);
    window.addEventListener('hashchange', onHashChange);
    document.addEventListener('click', onClick, true);
    for (const type of RELEASE_EVENTS) window.addEventListener(type, release, { capture: true, passive: true });

    let lastHeight = container.offsetHeight;
    const observer = new ResizeObserver(() => {
      const height = container.offsetHeight;
      if (height === lastHeight) return;
      lastHeight = height;
      if (anchor?.isConnected) anchor.scrollIntoView({ block: 'start', behavior: 'instant' });
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      window.removeEventListener('hashchange', onHashChange);
      document.removeEventListener('click', onClick, true);
      for (const type of RELEASE_EVENTS) window.removeEventListener(type, release, { capture: true });
    };
  }, [ref]);
}
