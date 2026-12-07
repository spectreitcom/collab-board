import { useState } from 'react';

const KEY = 'board.showComments';

/** Comments are shown unless turned off; there is no storage during SSR or in some private modes. */
function stored(): boolean {
  try {
    return typeof localStorage === 'undefined' || localStorage.getItem(KEY) !== '0';
  } catch {
    return true;
  }
}

/** The editor's "Show comments" option (spec 8.3), remembered per browser. */
export function useShowComments(): [boolean, (show: boolean) => void] {
  const [show, setShow] = useState(stored);
  const update = (next: boolean) => {
    try {
      localStorage.setItem(KEY, next ? '1' : '0');
    } catch {
      // Storage unavailable: the choice lasts for the session.
    }
    setShow(next);
  };
  return [show, update];
}
