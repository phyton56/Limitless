import { createSingleVideoScrollLock } from './scroll-lock.js';

export const TIKTOK_ONE_DAY_MS = 24 * 60 * 60 * 1000;

export function extractTikTokSingleVideoId(urlStr) {
  try {
    const u = new URL(urlStr);
    const match = u.pathname.match(/^\/@[^/]+\/(?:video|photo)\/(\d+)/);
    if (match) return match[1];
    const modalVideo =
      u.searchParams.get('is_from_webapp') && u.pathname.match(/\/video\/(\d+)/);
    return modalVideo ? modalVideo[1] : null;
  } catch (_) {
    return null;
  }
}

/**
 * Checks if a TikTok relative/absolute post date string is older than 24 hours.
 */
export function isTikTokPostOlderThan24h(dateText, nowDate = new Date()) {
  const txt = String(dateText || '').trim().toLowerCase();
  if (!txt) return false;

  // Within 24h: 10s ago, 5m ago, 12h ago, 1d ago, 23sa önce, 5dk önce, 1g önce
  if (
    /\b\d+\s*(?:s|sec|sn|m|min|dk|h|hr|sa|saat)\b/.test(txt) ||
    /\b1\s*(?:d|day|g|gün)\b/.test(txt) ||
    /^(just now|az önce|şimdi|today|bugün|yesterday|dün)$/.test(txt)
  ) {
    return false;
  }

  // 2+ days ago or weeks/months/years ago
  const days = txt.match(/\b(\d+)\s*(?:d|day|days|g|gün)\b/);
  if (days && Number(days[1]) >= 2) return true;
  if (/\b\d+\s*(?:w|wk|week|hf|hafta|mo|month|ay|y|yr|year|yıl)\b/.test(txt)) {
    return true;
  }

  // Explicit YYYY-M-D or M-D date (TikTok uses "12-5" or "2026-12-05" for older videos)
  const ymd = txt.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (ymd) {
    const postDate = new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]));
    return nowDate.getTime() - postDate.getTime() > TIKTOK_ONE_DAY_MS;
  }
  const md = txt.match(/^(\d{1,2})-(\d{1,2})$/);
  if (md) {
    const postDate = new Date(nowDate.getFullYear(), Number(md[1]) - 1, Number(md[2]));
    return nowDate.getTime() - postDate.getTime() > TIKTOK_ONE_DAY_MS;
  }

  return false;
}

/**
 * Pure route evaluator for TikTok.
 * Keeps Following (/following), Messages (/messages, /inbox), Search (/search),
 * Profiles (/@user — including Liked, Favorites/Saved, Drafts, Followers, Following lists) open.
 * Blocks For You (/foryou, /), Explore (/explore), Discover (/discover), LIVE (/live).
 * Locks vertical scrolling when opening a single video from Search or Messages.
 */
export function evaluateTikTokRoute(urlStr, state) {
  const u = new URL(urlStr);
  if (u.searchParams.get('odak_ayarlar') === '1') {
    return { action: 'settings', nextState: state };
  }
  if (!state.shieldActive) {
    return { action: 'allow', nextState: state };
  }

  const path = u.pathname.replace(/\/+$/, '') || '/';
  const followingUrl = `${u.origin}/following`;

  // Allowed core sections: Following, Messages/Inbox, Search, Settings, Drafts/Creator
  if (path === '/following') {
    return {
      action: 'allow',
      nextState: { ...state, lastSafeOrigin: '/following', allowedVideoId: null },
    };
  }
  if (
    path === '/messages' ||
    path.startsWith('/messages/') ||
    path === '/inbox' ||
    path.startsWith('/inbox/')
  ) {
    return {
      action: 'allow',
      nextState: { ...state, lastSafeOrigin: path, allowedVideoId: null },
    };
  }
  if (path === '/search' || path.startsWith('/search/')) {
    return {
      action: 'allow',
      nextState: {
        ...state,
        lastSafeOrigin: `${u.pathname}${u.search}`,
        allowedVideoId: null,
      },
    };
  }

  // Single video opened from Search, Profile, or DM: allow first video, lock vertical scroll!
  const singleVideoId = extractTikTokSingleVideoId(urlStr);
  if (singleVideoId) {
    if (!state.allowedVideoId || state.allowedVideoId === singleVideoId) {
      return {
        action: 'allow_locked_video',
        videoId: singleVideoId,
        nextState: { ...state, allowedVideoId: singleVideoId },
      };
    }
    const fallbackPath = state.lastSafeOrigin || '/following';
    return {
      action: 'redirect',
      targetUrl: `${u.origin}${fallbackPath}`,
      reason: 'second_tiktok_video_blocked',
      nextState: { ...state, allowedVideoId: null },
    };
  }

  // Profiles (/@username), Followers/Following lists, Liked, Saved/Favorites, Drafts -> ALWAYS ALLOWED
  if (path.startsWith('/@') || path.startsWith('/setting') || path.startsWith('/tiktokstudio')) {
    return {
      action: 'allow',
      nextState: { ...state, lastSafeOrigin: path, allowedVideoId: null },
    };
  }

  // Blocked algorithmic & discovery feeds
  const isBlockedFeed =
    path === '/' ||
    path === '/foryou' ||
    path === '/explore' ||
    path.startsWith('/explore/') ||
    path === '/discover' ||
    path.startsWith('/discover/') ||
    path === '/live' ||
    path.startsWith('/live/') ||
    /^\/[a-z]{2}(?:-[A-Z]{2})?$/.test(path) ||
    path.startsWith('/t/');

  if (isBlockedFeed) {
    return {
      action: 'redirect',
      targetUrl: followingUrl,
      reason: 'blocked_tiktok_discovery_feed',
      nextState: { ...state, allowedVideoId: null },
    };
  }

  return {
    action: 'allow',
    nextState: { ...state, allowedVideoId: null },
  };
}

export const TIKTOK_SHIELD_CSS = `
/* Hide For You (Sizin İçin), Explore (Keşfet), Discover, and LIVE tabs ONLY.
   Explicitly preserve Following, Messages/Inbox, Search, Profile, Liked, Saved, Drafts. */
[data-e2e="nav-foryou"],
[data-e2e="nav-explore"],
[data-e2e="nav-discover"],
[data-e2e="nav-live"],
a[href="/foryou"],
a[href^="/foryou?"],
a[href="/explore"],
a[href^="/explore?"],
a[href^="/explore/"],
a[href="/discover"],
a[href^="/discover?"],
a[href^="/discover/"],
a[href="/live"],
a[href^="/live?"],
a[href^="/live/"],
button[aria-label="Explore"],
button[aria-label="Keşfet"],
button[aria-label="For You"],
button[aria-label="Sizin İçin"],
a[aria-label="Explore"],
a[aria-label="Keşfet"] {
  display: none !important;
  pointer-events: none !important;
}

/* Re-center bottom navigation bar after removing Explore/For You slots */
[data-odak-tt-nav-bar="true"] {
  display: flex !important;
  justify-content: space-evenly !important;
  align-items: center !important;
}

/* Single video scroll lock when opened from Search or DM */
html.odak-tt-single-video-lock,
html.odak-tt-single-video-lock body {
  overflow: hidden !important;
  overscroll-behavior: none !important;
}

html.odak-tt-single-video-lock [data-e2e="arrow-right"],
html.odak-tt-single-video-lock [data-e2e="arrow-down"],
html.odak-tt-single-video-lock [data-e2e="browse-right-arrow"] {
  display: none !important;
  pointer-events: none !important;
}

[data-odak-hidden="true"] {
  display: none !important;
}
`;

const BLOCKED_TAB_LABELS = new Set([
  'sizin için',
  'for you',
  'keşfet',
  'explore',
  'discover',
  'canlı',
  'live',
]);

const PROTECTED_PATH_FRAGMENTS = [
  '/following',
  '/messages',
  '/inbox',
  '/search',
  '/@',
  '/setting',
  '/liked',
  '/favorite',
  '/draft',
];

function isProtectedElement(el) {
  if (!el) return false;
  const href = (el.getAttribute?.('href') || '').toLowerCase();
  const e2e = (el.getAttribute?.('data-e2e') || '').toLowerCase();
  if (PROTECTED_PATH_FRAGMENTS.some((frag) => href.includes(frag))) return true;
  if (
    e2e.includes('message') ||
    e2e.includes('inbox') ||
    e2e.includes('following') ||
    e2e.includes('profile') ||
    e2e.includes('search') ||
    e2e.includes('liked') ||
    e2e.includes('favorite') ||
    e2e.includes('draft')
  ) {
    return true;
  }
  return false;
}

export function scrubTikTokDom(doc = document, win = window, nowDate = new Date()) {
  const path = (win.location.pathname || '/').replace(/\/+$/, '') || '/';

  // 1. Hide ONLY exact Explore / For You / Discover / LIVE nav buttons without ever touching Messages/Inbox/Profile
  const navItems = doc.querySelectorAll('a, button, div[role="tab"]');
  for (const item of navItems) {
    if (isProtectedElement(item)) continue;

    const href = (item.getAttribute?.('href') || '').toLowerCase();
    const aria = (item.getAttribute?.('aria-label') || '').trim().toLowerCase();
    const text = (item.textContent || '').trim().toLowerCase();

    const isBlockedByHref =
      href === '/explore' ||
      href.startsWith('/explore?') ||
      href.startsWith('/explore/') ||
      href === '/discover' ||
      href.startsWith('/discover?') ||
      href === '/foryou' ||
      href.startsWith('/foryou?') ||
      href === '/live' ||
      href.startsWith('/live?');

    const isBlockedByLabel =
      BLOCKED_TAB_LABELS.has(aria) || BLOCKED_TAB_LABELS.has(text);

    if (isBlockedByHref || isBlockedByLabel) {
      // Only hide this item (never walk up past a container holding multiple buttons!)
      item.setAttribute('data-odak-hidden', 'true');
      const parent = item.parentElement;
      if (parent && parent.querySelectorAll('a, button').length === 1) {
        parent.setAttribute('data-odak-hidden', 'true');
        if (parent.parentElement) {
          parent.parentElement.setAttribute('data-odak-tt-nav-bar', 'true');
        }
      } else if (parent) {
        parent.setAttribute('data-odak-tt-nav-bar', 'true');
      }
    }
  }

  // 2. On /following feed, hide posts strictly older than 24 hours
  if (path === '/following') {
    const feedCards = doc.querySelectorAll(
      '[data-e2e="recommend-list-item-container"], article, [class*="DivItemContainer"]'
    );
    let hidOld = false;
    for (const card of feedCards) {
      const timeNodes = card.querySelectorAll(
        'time, [data-e2e="browser-nickname"] span, [class*="SpanOtherInfos"] span, span'
      );
      for (const node of timeNodes) {
        const txt = (node.textContent || '').trim();
        if (txt.length > 0 && txt.length <= 20 && isTikTokPostOlderThan24h(txt, nowDate)) {
          card.setAttribute('data-odak-hidden', 'true');
          hidOld = true;
          break;
        }
      }
    }
    if (hidOld && !doc.getElementById('odak-tt-24h-cutoff')) {
      const banner = doc.createElement('div');
      banner.id = 'odak-tt-24h-cutoff';
      banner.setAttribute(
        'style',
        'margin:18px 14px;padding:14px;border-radius:14px;background:#111827;border:1px solid #1f2937;color:#34d399;text-align:center;font-size:13px;font-weight:700;'
      );
      banner.textContent = 'Son 24 saatteki takip edilen videoları gördün ✓';
      (doc.querySelector('main') || doc.body)?.appendChild(banner);
    }
  }
}

export function installTikTokController({ isShieldActive, win = window, doc = document }) {
  let state = { lastSafeOrigin: '/following', allowedVideoId: null };

  const scrollLock = createSingleVideoScrollLock({
    extractVideoId: extractTikTokSingleVideoId,
    isShieldActive,
    onSecondVideoBlocked: () => {
      const target = `${win.location.origin}${state.lastSafeOrigin || '/following'}`;
      win.location.replace(target);
    },
    win,
  });
  scrollLock.attach();

  function syncStyleTag() {
    const existing = doc.getElementById('odak-tt-shield-style');
    if (!isShieldActive()) {
      if (existing) existing.remove();
      doc.documentElement?.classList.remove('odak-tt-single-video-lock');
      return;
    }
    if (!existing && (doc.head || doc.documentElement)) {
      const style = doc.createElement('style');
      style.id = 'odak-tt-shield-style';
      style.textContent = TIKTOK_SHIELD_CSS;
      (doc.head || doc.documentElement).appendChild(style);
    }
  }

  function onRoute(href) {
    syncStyleTag();
    const result = evaluateTikTokRoute(href, {
      ...state,
      shieldActive: isShieldActive(),
    });
    state = {
      lastSafeOrigin: result.nextState.lastSafeOrigin,
      allowedVideoId: result.nextState.allowedVideoId,
    };

    if (result.action === 'redirect') {
      doc.documentElement?.classList.remove('odak-tt-single-video-lock');
      scrollLock.reset();
      win.location.replace(result.targetUrl);
      return result;
    }

    if (result.action === 'allow_locked_video') {
      doc.documentElement?.classList.add('odak-tt-single-video-lock');
      scrollLock.evaluateUrl(href);
    } else {
      doc.documentElement?.classList.remove('odak-tt-single-video-lock');
      scrollLock.reset();
    }

    if (isShieldActive()) {
      scrubTikTokDom(doc, win);
    }
    return result;
  }

  return { onRoute, syncStyleTag, scrollLock };
}
