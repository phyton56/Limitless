import { createShieldStorage } from './storage.js';
import { installNavigationGuard } from './router-guard.js';
import { installInstagramController } from './instagram.js';
import { installTikTokController } from './tiktok.js';
import { installYouTubeController } from './youtube.js';
import { isSettingsUrl, mountSettingsPageIfRequested } from './lock/willpower-lock.js';

export function detectPlatform(hostname) {
  const host = String(hostname || '').toLowerCase();
  if (host === 'instagram.com' || host.endsWith('.instagram.com')) {
    return 'instagram';
  }
  if (host === 'youtube.com' || host.endsWith('.youtube.com')) {
    return 'youtube';
  }
  if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) {
    return 'tiktok';
  }
  return null;
}

export async function bootOdakKalkan({ win = window, doc = document, storageAdapter = null } = {}) {
  if (win.__ODAK_KALKAN_BOOTED__) return win.__ODAK_KALKAN_INSTANCE__;
  win.__ODAK_KALKAN_BOOTED__ = true;

  const platform = detectPlatform(win.location.hostname);
  if (!platform) return null;

  const storage = createShieldStorage(storageAdapter);
  await storage.sync();

  const isShieldActive = () => !storage.isBreakActiveSync();

  let controller = null;
  if (platform === 'instagram') {
    controller = installInstagramController({ isShieldActive, win, doc });
  } else if (platform === 'youtube') {
    controller = installYouTubeController({ isShieldActive, win, doc });
  } else if (platform === 'tiktok') {
    controller = installTikTokController({ isShieldActive, win, doc });
  }

  const handleRouteAndDom = (href) => {
    if (isSettingsUrl(href)) {
      mountSettingsPageIfRequested({ storage, win, doc });
      return;
    }
    mountSettingsPageIfRequested({ storage, win, doc });
    controller.onRoute(href);
  };

  const navGuard = installNavigationGuard(handleRouteAndDom, win);

  // Observe dynamic feed rendering so newly loaded Reels/Shorts/Suggested cards disappear before seen
  let scrubScheduled = false;
  const observer = new win.MutationObserver(() => {
    if (scrubScheduled) return;
    scrubScheduled = true;
    win.requestAnimationFrame(() => {
      scrubScheduled = false;
      if (!isSettingsUrl(win.location.href)) {
        controller.onRoute(win.location.href);
      }
    });
  });

  const startObserving = () => {
    if (doc.documentElement) {
      observer.observe(doc.documentElement, {
        childList: true,
        subtree: true,
      });
    }
  };
  startObserving();

  // Periodic break-expiry sync: the moment 15 minutes expire, automatically re-lock & kick out of Reels/Shorts!
  let wasBreakActive = storage.isBreakActiveSync();
  const expiryInterval = win.setInterval(async () => {
    await storage.sync();
    const nowBreakActive = storage.isBreakActiveSync();
    if (wasBreakActive && !nowBreakActive) {
      // 15-minute break just expired! Immediately re-apply shield rules on current URL
      wasBreakActive = false;
      navGuard.checkNow();
    } else {
      wasBreakActive = nowBreakActive;
    }
  }, 1500);

  const instance = {
    platform,
    storage,
    controller,
    navGuard,
    destroy: () => {
      observer.disconnect();
      navGuard.destroy();
      win.clearInterval(expiryInterval);
      win.__ODAK_KALKAN_BOOTED__ = false;
    },
  };
  win.__ODAK_KALKAN_INSTANCE__ = instance;
  return instance;
}
