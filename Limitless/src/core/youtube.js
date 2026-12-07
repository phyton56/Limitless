/**
 * Pure route evaluator for YouTube (m.youtube.com & www.youtube.com).
 * Redirects Home algorithm and Shorts to Subscriptions (/feed/subscriptions).
 * Keeps Search (/results) and Long-form Watch (/watch) open while hiding
 * BOTH Recommended videos AND Comments on the watch screen.
 */
export function evaluateYouTubeRoute(urlStr, { shieldActive }) {
  const u = new URL(urlStr);
  if (u.searchParams.get('odak_ayarlar') === '1') {
    return { action: 'settings' };
  }
  if (!shieldActive) {
    return { action: 'allow' };
  }

  const path = u.pathname.replace(/\/+$/, '') || '/';
  const subscriptionsUrl = `${u.origin}/feed/subscriptions`;

  // Block algorithmic home, explore, trending, and ALL /shorts/* URLs
  if (
    path === '/' ||
    path === '/shorts' ||
    path.startsWith('/shorts/') ||
    path === '/feed/explore' ||
    path === '/feed/trending'
  ) {
    return {
      action: 'redirect',
      targetUrl: subscriptionsUrl,
      reason: path.startsWith('/shorts')
        ? 'blocked_youtube_shorts'
        : 'enforce_youtube_subscriptions',
    };
  }

  return { action: 'allow' };
}

export const YOUTUBE_SHIELD_CSS = `
/* 1. Hide Home & Shorts navigation tabs (Mobile m.youtube.com & Desktop www.youtube.com) */
ytm-pivot-bar-item-renderer:has(.pivot-w2w),
ytm-pivot-bar-item-renderer:has(.pivot-shorts),
ytm-pivot-bar-item-renderer[tab-identifier="FEwhat_to_watch"],
ytm-pivot-bar-item-renderer[tab-identifier="FEshorts"],
ytd-guide-entry-renderer:has(a[href="/"]),
ytd-guide-entry-renderer:has(a[title="Shorts"]),
ytd-mini-guide-entry-renderer[aria-label="Shorts"],
ytd-mini-guide-entry-renderer:has(a[href="/"]),
a[href^="/shorts"] {
  display: none !important;
  pointer-events: none !important;
}

/* 2. Hide Shorts shelves & Shorts video items everywhere (Subscriptions, Search, Channels) */
ytm-reel-shelf-renderer,
ytd-reel-shelf-renderer,
ytd-rich-shelf-renderer[is-shorts],
ytm-shorts-lockup-view-model,
ytm-shorts-lockup-view-model-v2,
grid-shelf-view-model:has(a[href*="/shorts/"]),
ytm-video-with-context-renderer:has(a[href*="/shorts/"]),
ytd-video-renderer:has(a[href*="/shorts/"]),
ytd-grid-video-renderer:has(a[href*="/shorts/"]),
ytd-rich-item-renderer:has(a[href*="/shorts/"]),
yt-tab-shape[tab-title="Shorts"],
ytm-tab-renderer[tab-title="Shorts"] {
  display: none !important;
}

/* 3. Watch Screen: Hide ALL Recommended / Related Videos & Autoplay Next Overlays */
#related,
#secondary-inner #related,
ytd-watch-next-secondary-results-renderer,
ytm-watch-next-secondary-results-renderer,
ytm-item-section-renderer[section-identifier="related-items"],
ytm-single-column-watch-next-results-renderer ytm-item-section-renderer[data-content-type="related"],
.ytp-endscreen-content,
.ytp-ce-element,
.ytp-autonav-endscreen-countdown-overlay,
.ytp-autonav-endscreen-upnext-container,
.ytm-autonav-bar {
  display: none !important;
  pointer-events: none !important;
}

/* 4. Watch Screen: Hide ALL Comments & Comment Teasers (Clean video-only view) */
#comments,
ytd-comments,
ytm-comment-section-renderer,
ytm-comments-entry-point-header-renderer,
ytm-comments-entry-point-teaser-renderer,
ytm-item-section-renderer[section-identifier="comment-item-section"],
ytm-engagement-panel-section-list-renderer[target-id="engagement-panel-comments-section"],
ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-comments-section"] {
  display: none !important;
  pointer-events: none !important;
}

[data-odak-hidden="true"] {
  display: none !important;
}
`;

export function scrubYouTubeDom(doc = document, win = window) {
  // Scrub any Shorts links/cards that don't support CSS :has() in older WebKit builds
  const shortsAnchors = doc.querySelectorAll('a[href^="/shorts/"], a[href*="/shorts/"]');
  for (const a of shortsAnchors) {
    const container =
      a.closest(
        'ytm-reel-shelf-renderer, ytd-reel-shelf-renderer, ytm-shorts-lockup-view-model, ytm-video-with-context-renderer, ytd-video-renderer, ytd-rich-item-renderer, ytm-pivot-bar-item-renderer'
      ) || a;
    container.setAttribute('data-odak-hidden', 'true');
  }

  // Hide pivot bar tabs for Home (Ana Sayfa) and Shorts
  const pivotItems = doc.querySelectorAll('ytm-pivot-bar-item-renderer');
  for (const item of pivotItems) {
    const text = (item.textContent || '').trim().toLowerCase();
    if (
      text === 'shorts' ||
      text === 'ana sayfa' ||
      text === 'home' ||
      item.querySelector('.pivot-shorts, .pivot-w2w')
    ) {
      item.setAttribute('data-odak-hidden', 'true');
    }
  }

  // On watch screen, disable YouTube autoplay button if checked so it never jumps to a random video
  if ((win.location.pathname || '').startsWith('/watch')) {
    const autonavBtn = doc.querySelector(
      'button.ytp-autonav-toggle-button[aria-checked="true"], .ytm-autonav-toggle-button-container button[aria-pressed="true"]'
    );
    if (autonavBtn && typeof autonavBtn.click === 'function') {
      autonavBtn.click();
    }
  }
}

export function installYouTubeController({ isShieldActive, win = window, doc = document }) {
  function syncStyleTag() {
    const existing = doc.getElementById('odak-yt-shield-style');
    if (!isShieldActive()) {
      if (existing) existing.remove();
      return;
    }
    if (!existing && (doc.head || doc.documentElement)) {
      const style = doc.createElement('style');
      style.id = 'odak-yt-shield-style';
      style.textContent = YOUTUBE_SHIELD_CSS;
      (doc.head || doc.documentElement).appendChild(style);
    }
  }

  function onRoute(href) {
    syncStyleTag();
    const result = evaluateYouTubeRoute(href, {
      shieldActive: isShieldActive(),
    });
    if (result.action === 'redirect') {
      win.location.replace(result.targetUrl);
      return result;
    }
    if (isShieldActive()) {
      scrubYouTubeDom(doc, win);
    }
    return result;
  }

  return { onRoute, syncStyleTag };
}
