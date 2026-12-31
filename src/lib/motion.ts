import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

// One set of timings for the whole app; index.css has the same curves as CSS variables.
export const EASE = {
  out: 'cubic-bezier(.22,.8,.3,1)', // arrives fast, settles slowly
  in: 'cubic-bezier(.5,0,.8,.3)', // leaving
  sheet: 'cubic-bezier(.32,.72,0,1)', // phone sheets
  spring: 'cubic-bezier(.3,1.45,.5,1)', // small overshoot, then settles
};

export const calmMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** element.animate that does nothing when the person asked their device for less motion. */
export function animate(el: Element | null | undefined, frames: Keyframe[], opts: KeyframeAnimationOptions) {
  if (!el || calmMotion() || !el.animate) return null;
  return el.animate(frames, opts);
}

/**
 * Cards that change place glide there in a small arc instead of jumping.
 * Give each card data-flip="<id>" and pass the ref of the element around them.
 */
export function useFlip(box: RefObject<HTMLElement>, key: unknown) {
  const last = useRef(new Map<string, DOMRect>());
  const measure = () => {
    const m = new Map<string, DOMRect>();
    box.current?.querySelectorAll<HTMLElement>('[data-flip]').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width) m.set(el.dataset.flip!, new DOMRect(r.x + window.scrollX, r.y + window.scrollY, r.width, r.height));
    });
    return m;
  };
  useLayoutEffect(() => {
    const now = measure();
    box.current?.querySelectorAll<HTMLElement>('[data-flip]').forEach((el) => {
      const a = last.current.get(el.dataset.flip!);
      const b = now.get(el.dataset.flip!);
      if (!a || !b) return;
      const dx = a.x - b.x;
      const dy = a.y - b.y;
      if (Math.abs(dx) + Math.abs(dy) < 4) return;
      const far = Math.abs(dx) > 40;
      animate(
        el,
        far
          ? [
              { transform: `translate(${dx}px, ${dy}px)`, zIndex: 5, position: 'relative' },
              { transform: `translate(${dx * 0.4}px, ${dy * 0.4 - 28}px) rotate(${dx > 0 ? -2 : 2}deg)`, offset: 0.45, zIndex: 5, position: 'relative' },
              { transform: 'none', zIndex: 5, position: 'relative' },
            ]
          : [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }],
        { duration: far ? 380 : 260, easing: EASE.out },
      );
    });
    last.current = now;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  // Positions also change on resize; keep them fresh so the next move starts from the right place
  useEffect(() => {
    const fn = () => { last.current = measure(); };
    window.addEventListener('resize', fn);
    return () => window.removeEventListener('resize', fn);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
