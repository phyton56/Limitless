/**
 * Installs SPA navigation hooks + lightweight URL watcher so route rules
 * fire both in page scope and in isolated Safari extension/userscript worlds.
 */
export function installNavigationGuard(onRouteChange, win = window) {
  let lastHref = '';

  const triggerCheck = () => {
    const currentHref = win.location.href;
    if (currentHref !== lastHref) {
      lastHref = currentHref;
      onRouteChange(currentHref);
    }
  };

  try {
    const wrapHistory = (method) => {
      const original = win.history[method];
      if (typeof original !== 'function') return;
      win.history[method] = function (...args) {
        const result = original.apply(this, args);
        triggerCheck();
        return result;
      };
    };
    wrapHistory('pushState');
    wrapHistory('replaceState');
  } catch (_) {
    // Isolated worlds may restrict history prototype mutation
  }

  win.addEventListener('popstate', triggerCheck, true);
  win.addEventListener('hashchange', triggerCheck, true);
  win.addEventListener('yt-navigate-start', triggerCheck, true);
  win.addEventListener('yt-navigate-finish', triggerCheck, true);

  const intervalId = win.setInterval(triggerCheck, 200);
  triggerCheck();

  return {
    checkNow: () => {
      lastHref = '';
      triggerCheck();
    },
    destroy: () => {
      win.clearInterval(intervalId);
      win.removeEventListener('popstate', triggerCheck, true);
      win.removeEventListener('hashchange', triggerCheck, true);
      win.removeEventListener('yt-navigate-start', triggerCheck, true);
      win.removeEventListener('yt-navigate-finish', triggerCheck, true);
    },
  };
}
