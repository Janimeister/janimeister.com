import { useEffect, useState, type ReactElement } from 'react';
import { useLocalStorage } from '../hooks/useLocalStorage';

const CONSENT_KEY = 'janimeister.consent.v1';

interface Consent {
  acknowledged: boolean;
  decidedAt: string;
}

/** Gap kept between a focused control and the notice. */
const FOCUS_CLEARANCE_PX = 16;
/** Frames without scrolling after which the browser's focus scroll is over. */
const SETTLE_FRAMES = 10;
const MAX_SETTLE_FRAMES = 120;

/**
 * While the notice is shown, reserves room for it at the end of the page and
 * keeps keyboard focus from landing on controls hidden behind it.
 */
function useKeepFocusClearOf(notice: HTMLElement | null): void {
  useEffect(() => {
    if (!notice) return;
    const root = document.documentElement;
    const { body } = document;
    const previousPadding = body.style.paddingBottom;
    const previousScrollPadding = root.style.scrollPaddingBottom;

    // Room from the notice's top edge to the bottom of the viewport. Used as
    // page padding (so the footer can scroll clear of it) and as scroll
    // padding (so browsers leave that room when scrolling to focus).
    const reserve = () => {
      const room = `${Math.max(0, Math.ceil(window.innerHeight - notice.getBoundingClientRect().top))}px`;
      body.style.paddingBottom = room;
      root.style.scrollPaddingBottom = room;
    };
    reserve();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(reserve);
    observer?.observe(notice);
    window.addEventListener('resize', reserve);

    const uncover = (target: Element) => {
      const n = notice.getBoundingClientRect();
      const t = target.getBoundingClientRect();
      // The skip link focuses the whole main landmark. Aligning the bottom
      // of a viewport-sized or taller target would hide its beginning.
      if (t.height >= window.innerHeight) return;
      const hidden = t.bottom > n.top && t.top < n.bottom && t.right > n.left && t.left < n.right;
      if (hidden) window.scrollBy({ top: t.bottom - n.top + FOCUS_CLEARANCE_PX, behavior: 'instant' });
    };

    // The browser's own focus scrolling may be smooth and start a few frames
    // late, so check on the next frame and again once scrolling has settled.
    let frame = 0;
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof Element) || notice.contains(target)) return;
      cancelAnimationFrame(frame);
      let frames = 0;
      let stillFrames = 0;
      let lastY = window.scrollY;
      const tick = () => {
        frames += 1;
        stillFrames = window.scrollY === lastY ? stillFrames + 1 : 0;
        lastY = window.scrollY;
        const settled = stillFrames >= SETTLE_FRAMES || frames >= MAX_SETTLE_FRAMES;
        if (frames === 1 || settled) uncover(target);
        if (!settled) frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    };
    document.addEventListener('focusin', onFocusIn);

    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('resize', reserve);
      document.removeEventListener('focusin', onFocusIn);
      body.style.paddingBottom = previousPadding;
      root.style.scrollPaddingBottom = previousScrollPadding;
    };
  }, [notice]);
}

/**
 * Storage notice. It is rendered early in the document, so its buttons come
 * right after the skip link in keyboard order, and it is height-capped with
 * internal scrolling so it never covers most of a small screen.
 */
export default function CookieNotice(): ReactElement | null {
  const [consent, setConsent] = useLocalStorage<Consent | null>(CONSENT_KEY, null);
  const [details, setDetails] = useState(false);
  const [notice, setNotice] = useState<HTMLElement | null>(null);
  useKeepFocusClearOf(consent?.acknowledged ? null : notice);

  if (consent?.acknowledged) return null;

  const acknowledge = () => {
    setConsent({ acknowledged: true, decidedAt: new Date().toISOString() });
  };

  return (
    <section
      ref={setNotice}
      role="region"
      aria-live="polite"
      aria-labelledby="consent-title"
      className="fixed inset-x-2 bottom-2 z-40 sm:inset-x-auto sm:right-4 sm:bottom-4 sm:max-w-md"
    >
      <div className="frame-souls frame-souls-corners flex max-h-[50svh] flex-col shadow-[0_20px_60px_rgba(0,0,0,0.6)] sm:max-h-[70svh]">
        <div className="overflow-y-auto p-5">
          <p
            id="consent-title"
            className="font-display text-xs tracking-[0.35em] uppercase text-gold-bright"
          >
            ✦ A Note from the Bonfire ✦
          </p>
          <p className="mt-3 text-sm text-parchment/90 leading-relaxed">
            This site stores <strong className="text-gold-bright">one</strong> small entry in your
            browser&apos;s <code className="text-rune">localStorage</code> — solely to remember that
            you&apos;ve seen this notice. <span className="text-parchment-dim">No analytics. No
            tracking. No third-party cookies.</span>
          </p>
          {details && (
            <dl className="mt-3 space-y-2 text-xs text-parchment-dim">
              <div>
                <dt className="font-display tracking-[0.2em] uppercase text-gold/80">Key</dt>
                <dd className="font-mono">{CONSENT_KEY}</dd>
              </div>
              <div>
                <dt className="font-display tracking-[0.2em] uppercase text-gold/80">Stored</dt>
                <dd>Acknowledgement flag &amp; timestamp.</dd>
              </div>
              <div>
                <dt className="font-display tracking-[0.2em] uppercase text-gold/80">Embedded videos</dt>
                <dd>
                  Thumbnails are loaded from i.ytimg.com. Following a video link
                  opens YouTube, which has its own privacy policy.
                </dd>
              </div>
            </dl>
          )}
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={acknowledge}
              data-testid="consent-accept"
              className="border border-gold bg-gold text-ash font-display text-xs tracking-[0.3em] uppercase px-4 py-2 hover:bg-gold-bright transition"
            >
              Understood
            </button>
            <button
              type="button"
              onClick={() => setDetails((v) => !v)}
              aria-expanded={details}
              className="font-display text-xs tracking-[0.3em] uppercase text-parchment-dim hover:text-gold-bright transition"
            >
              {details ? 'Hide details' : 'Details'}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
