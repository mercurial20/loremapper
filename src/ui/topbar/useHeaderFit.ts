import { useEffect, useLayoutEffect, useRef } from 'react';

/** The most compact header step (see the `data-fit` rules in app.css). */
const MAX_FIT = 7;

/**
 * Pick the roomiest header layout whose contents fit, leaving a little slack
 * for texts that change (the save status). Measured rather than set by screen
 * width, because the texts' lengths depend on the language.
 */
export function useHeaderFit() {
  const ref = useRef<HTMLElement>(null);
  const fitted = useRef('');
  const fit = () => {
    const el = ref.current;
    const spacer = el?.querySelector('.spacer');
    if (!el || !spacer) return;
    // the header re-renders often while drawing; trying the layouts makes the browser lay the page
    // out again each time, so they are only tried when its texts, its buttons' number or the window's width change
    const sig = `${window.innerWidth}|${el.getElementsByTagName('button').length}|${el.textContent}`;
    if (sig === fitted.current) return;
    fitted.current = sig;
    for (let level = 0; level <= MAX_FIT; level++) {
      el.dataset.fit = String(level);
      if (el.scrollWidth <= el.clientWidth && spacer.getBoundingClientRect().width >= 24) return;
    }
  };
  // after every render (texts, language, project name) and on resize
  useLayoutEffect(fit);
  useEffect(() => {
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  });
  return ref;
}
