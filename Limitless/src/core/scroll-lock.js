const BLOCKED_SCROLL_KEYS = new Set([
  'ArrowDown',
  'ArrowUp',
  'PageDown',
  'PageUp',
  ' ',
]);

/**
 * Locks vertical swipe, wheel, and keyboard scrolling when viewing a single
 * allowed short-form video (e.g., a single Reel opened from Instagram DM or
 * a single TikTok video opened from Search), and blocks transitioning to a second video.
 */
export function createSingleVideoScrollLock({
  extractVideoId,
  isShieldActive = () => true,
  onSecondVideoBlocked,
  win = window,
}) {
  let lockedVideoId = null;

  function isInteractiveInput(target) {
    if (!target || typeof target !== 'object') return false;
    const tag = String(target.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    return Boolean(target.isContentEditable);
  }

  function handleScrollAttempt(event) {
    if (!isShieldActive()) return;
    const currentId = extractVideoId(win.location.href);
    if (!currentId) return;
    if (event.type === 'keydown') {
      if (isInteractiveInput(event.target)) return;
      if (!BLOCKED_SCROLL_KEYS.has(event.key)) return;
    }
    event.preventDefault();
    if (typeof event.stopImmediatePropagation === 'function') {
      event.stopImmediatePropagation();
    }
  }

  function evaluateUrl(urlStr) {
    if (!isShieldActive()) {
      lockedVideoId = null;
      return { action: 'allow', lockedVideoId: null };
    }
    const videoId = extractVideoId(urlStr);
    if (!videoId) {
      lockedVideoId = null;
      return { action: 'allow', lockedVideoId: null };
    }
    if (!lockedVideoId) {
      lockedVideoId = videoId;
      return { action: 'allow_locked', lockedVideoId };
    }
    if (lockedVideoId !== videoId) {
      if (typeof onSecondVideoBlocked === 'function') {
        onSecondVideoBlocked(videoId, lockedVideoId);
      }
      return { action: 'block_second_video', lockedVideoId };
    }
    return { action: 'allow_locked', lockedVideoId };
  }

  function attach() {
    win.addEventListener('touchmove', handleScrollAttempt, {
      passive: false,
      capture: true,
    });
    win.addEventListener('wheel', handleScrollAttempt, {
      passive: false,
      capture: true,
    });
    win.addEventListener('keydown', handleScrollAttempt, {
      passive: false,
      capture: true,
    });
  }

  function detach() {
    win.removeEventListener('touchmove', handleScrollAttempt, { capture: true });
    win.removeEventListener('wheel', handleScrollAttempt, { capture: true });
    win.removeEventListener('keydown', handleScrollAttempt, { capture: true });
  }

  function reset() {
    lockedVideoId = null;
  }

  return {
    attach,
    detach,
    evaluateUrl,
    reset,
    getLockedVideoId: () => lockedVideoId,
    handleScrollAttempt,
  };
}
