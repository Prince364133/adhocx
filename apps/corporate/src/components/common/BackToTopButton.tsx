'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowUp } from 'lucide-react';
import styles from './BackToTopButton.module.css';

const VISIBILITY_THRESHOLD = 400;

function isVerticallyScrollable(element: HTMLElement): boolean {
  const { overflowY } = window.getComputedStyle(element);
  return (
    (overflowY === 'auto' || overflowY === 'scroll') &&
    element.scrollHeight > element.clientHeight + 1
  );
}

function windowScrollTop(): number {
  return window.scrollY || document.documentElement.scrollTop || 0;
}

/**
 * Finds the innermost vertically scrollable ancestor of a scroll event target.
 * Returns null when the scroll belongs to the document/window itself.
 */
function findScrollContainer(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof HTMLElement)) return null;
  let node: HTMLElement | null = target;
  while (node) {
    if (isVerticallyScrollable(node)) return node;
    node = node.parentElement;
  }
  return null;
}

export function BackToTopButton() {
  const [visible, setVisible] = useState(false);
  const activeScrollerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const handleScroll = (event: Event) => {
      const scroller = findScrollContainer(event.target);
      activeScrollerRef.current = scroller;
      const scrollTop = scroller ? scroller.scrollTop : windowScrollTop();
      setVisible(scrollTop > VISIBILITY_THRESHOLD);
    };

    // Capture phase catches scroll events from every descendant container;
    // scroll does not bubble, but it does propagate through the capture phase.
    document.addEventListener('scroll', handleScroll, { capture: true, passive: true });
    return () => {
      document.removeEventListener('scroll', handleScroll, { capture: true });
    };
  }, []);

  if (!visible) return null;

  return (
    <button
      type="button"
      aria-label="Back to top"
      onClick={() => {
        const scroller = activeScrollerRef.current;
        if (scroller) {
          scroller.scrollTo({ top: 0, behavior: 'smooth' });
        } else {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      }}
      className={styles.button}
    >
      <ArrowUp size={20} aria-hidden="true" />
    </button>
  );
}
