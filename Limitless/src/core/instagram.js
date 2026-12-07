import { createSingleVideoScrollLock } from './scroll-lock.js';

export const ONE_DAY_MS = 24 * 60 * 60 * 1000;

const RESERVED_REELS_PATHS = new Set([
  'audio',
  'videos',
  'tags',
  'trending',
  'discover',
  'explore',
]);

export function extractInstagramSingleReelCode(urlStr) {
  try {
    const u = new URL(urlStr);
    const match = u.pathname.match(/^\/reels?\/([A-Za-z0-9_-]+)\/?$/);
    if (!match) return null;
    const code = match[1];
    if (RESERVED_REELS_PATHS.has(code.toLowerCase())) return null;
    return code;
  } catch (_) {
    return null;
  }
}

/**
 * Checks whether an Instagram post timestamp (ISO datetime or relative label)
 * is strictly older than 24 hours.
 */
export function isOlderThan24Hours(datetimeAttr, labelText = '', nowMs = Date.now()) {
  if (datetimeAttr) {
    const parsed = Date.parse(datetimeAttr);
    if (!Number.isNaN(parsed)) {
      return nowMs - parsed > ONE_DAY_MS;
    }
  }
  const text = String(labelText || '').trim().toLowerCase();
  if (!text) return false;

  // Within 24h: seconds, minutes, hours, or "1 day ago" / "1d" / "1 gün önce"
  if (
    /\b(\d+)\s*(s|sec|second|seconds|sn|saniye|m|min|minute|minutes|dk|dakika|h|hr|hour|hours|sa|saat)\b/.test(
      text
    ) ||
    /^(just now|az önce|şimdi|bugün|today|yesterday|dün)$/.test(text)
  ) {
    return false;
  }

  // Days: 2+ days ago -> older than 24h
  const daysMatch = text.match(/(\d+)\s*(?:d\b|day|days|g\b|gün)/);
  if (daysMatch) {
    return Number(daysMatch[1]) >= 2;
  }

  // Weeks, months, years -> definitely older than 24h
  if (/(\d+)\s*(?:w\b|wk|week|weeks|hf|hafta|mo|month|months|ay|y\b|yr|year|years|yıl)/.test(text)) {
    return true;
  }

  // Explicit calendar dates like "December 5" or "5 Aralık" -> older than 24h
  if (
    /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık)\b/.test(
      text
    )
  ) {
    return true;
  }

  return false;
}

/**
 * Pure route evaluator for Instagram.
 * @param {string} urlStr
 * @param {{ shieldActive: boolean, cameFromDM: boolean, allowedReelCode: string|null }} state
 */
export function evaluateInstagramRoute(urlStr, state) {
  const u = new URL(urlStr);
  if (u.searchParams.get('odak_ayarlar') === '1') {
    return { action: 'settings', nextState: state };
  }
  if (!state.shieldActive) {
    return { action: 'allow', nextState: state };
  }

  const path = u.pathname;
  const followingUrl = `${u.origin}/?variant=following`;
  const dmInboxUrl = `${u.origin}/direct/inbox/`;

  // 1. DM & Stories are always allowed; entering DM arms single-reel permission
  if (path.startsWith('/direct/') || path === '/direct') {
    return {
      action: 'allow',
      nextState: { ...state, cameFromDM: true, allowedReelCode: null },
    };
  }
  if (path.startsWith('/stories/')) {
    return {
      action: 'allow',
      nextState: { ...state, allowedReelCode: null },
    };
  }

  // 2. Single Reel check (/reel/<code> or /reels/<code>)
  const reelCode = extractInstagramSingleReelCode(urlStr);
  if (reelCode) {
    if (!state.cameFromDM) {
      return {
        action: 'redirect',
        targetUrl: followingUrl,
        reason: 'reel_outside_dm',
        nextState: { ...state, cameFromDM: false, allowedReelCode: null },
      };
    }
    if (!state.allowedReelCode || state.allowedReelCode === reelCode) {
      return {
        action: 'allow_locked_reel',
        reelCode,
        nextState: { ...state, cameFromDM: true, allowedReelCode: reelCode },
      };
    }
    return {
      action: 'redirect',
      targetUrl: dmInboxUrl,
      reason: 'second_dm_reel_blocked',
      nextState: { ...state, cameFromDM: true, allowedReelCode: null },
    };
  }

  // 3. Leaving DM / single Reel resets DM permission
  const resetState = { ...state, cameFromDM: false, allowedReelCode: null };

  // 4. Home page must always use chronological Following feed (?variant=following)
  if (path === '/' || path === '') {
    if (u.searchParams.get('variant') !== 'following') {
      const target = new URL(u.href);
      target.searchParams.set('variant', 'following');
      return {
        action: 'redirect',
        targetUrl: target.toString(),
        reason: 'enforce_following_feed',
        nextState: resetState,
      };
    }
    return { action: 'allow', nextState: resetState };
  }

  // 5. Explore & Reels feed tabs are strictly blocked
  if (
    path === '/explore' ||
    path.startsWith('/explore/') ||
    path === '/reels' ||
    path.startsWith('/reels/')
  ) {
    return {
      action: 'redirect',
      targetUrl: followingUrl,
      reason: 'blocked_explore_or_reels_tab',
      nextState: resetState,
    };
  }

  return { action: 'allow', nextState: resetState };
}

export const INSTAGRAM_SHIELD_CSS = `
/* Hide Explore & Reels links AND their immediate flex wrapper slots so bottom nav re-centers cleanly */
nav a[href="/explore/"],
nav a[href^="/explore/"],
nav a[href="/reels/"],
nav a[href^="/reels/"],
div[role="navigation"] a[href="/explore/"],
div[role="navigation"] a[href^="/explore/"],
div[role="navigation"] a[href="/reels/"],
div[role="navigation"] a[href^="/reels/"],
div[role="tablist"] a[href^="/reels"],
div[role="tablist"] a[href^="/explore"],
[data-odak-hidden="true"] {
  display: none !important;
  pointer-events: none !important;
}

/* Evenly space remaining bottom navigation icons (Home, Messages, Profile) */
[data-odak-ig-nav-bar="true"] {
  display: flex !important;
  justify-content: space-evenly !important;
  align-items: center !important;
  width: 100% !important;
}

/* Lock scrolling when viewing a single allowed DM Reel */
html.odak-ig-single-reel-lock,
html.odak-ig-single-reel-lock body {
  overflow: hidden !important;
  overscroll-behavior: none !important;
  touch-action: manipulation !important;
}
`;

const SUGGESTED_PATTERNS = [
  /senin için önerilenler/i,
  /önerilen gönderiler/i,
  /önerilen reels/i,
  /suggested for you/i,
  /suggested posts/i,
  /suggested reels/i,
  /hepsini gördün/i,
  /you're all caught up/i,
];

function hideNavSlotAndCenterBar(link) {
  // Walk up to the direct flex-item slot inside the bottom nav bar (max 3 levels)
  let slot = link;
  let parent = link.parentElement;
  for (let depth = 0; depth < 3 && parent; depth++) {
    const linkCountInParent = parent.querySelectorAll('a[href]').length;
    if (linkCountInParent === 1) {
      slot = parent;
      parent = parent.parentElement;
    } else {
      // parent holds multiple nav buttons -> this is the nav bar row!
      parent.setAttribute('data-odak-ig-nav-bar', 'true');
      break;
    }
  }
  slot.setAttribute('data-odak-hidden', 'true');
}

function injectSettingsEntryIfOnAccountsPage(doc, win) {
  const path = win.location.pathname || '';
  const isSettingsPage =
    path.startsWith('/accounts/') || path.startsWith('/your_activity');

  const existing = doc.getElementById('odak-ig-settings-entry');
  if (!isSettingsPage) {
    if (existing) existing.remove();
    return;
  }
  if (existing) return;

  const container = doc.querySelector('main') || doc.body;
  if (!container) return;

  const banner = doc.createElement('a');
  banner.id = 'odak-ig-settings-entry';
  banner.href = `${win.location.origin}/?odak_ayarlar=1`;
  banner.setAttribute(
    'style',
    [
      'display:flex',
      'align-items:center',
      'justify-content:space-between',
      'margin:12px 16px',
      'padding:14px 16px',
      'border-radius:14px',
      'background:#0f172a',
      'border:1px solid #10b981',
      'color:#f8fafc',
      'text-decoration:none',
      'font-size:14px',
      'font-weight:700',
      'font-family:-apple-system,BlinkMacSystemFont,sans-serif',
    ].join(';')
  );
  banner.innerHTML =
    '<span>🛡️ OdakKalkan Ayarları (15 dk Mola)</span><span style="color:#34d399;font-size:13px;">Aç →</span>';
  container.prepend(banner);
}

function ensure24hCutoffBanner(doc, anchorArticle) {
  if (doc.getElementById('odak-ig-24h-cutoff')) return;
  const notice = doc.createElement('div');
  notice.id = 'odak-ig-24h-cutoff';
  notice.setAttribute(
    'style',
    [
      'margin:20px 16px 36px',
      'padding:18px 16px',
      'border-radius:16px',
      'background:#111827',
      'border:1px solid #1f2937',
      'color:#e5e7eb',
      'text-align:center',
      'font-family:-apple-system,BlinkMacSystemFont,sans-serif',
    ].join(';')
  );
  notice.innerHTML =
    '<div style="font-size:15px;font-weight:700;color:#34d399;margin-bottom:4px;">Son 24 Saatteki Tüm Gönderileri Gördün ✓</div>' +
    '<div style="font-size:13px;color:#9ca3af;">1 günden eski gönderiler ve önerilen içerikler OdakKalkan tarafından gizlendi.</div>';
  anchorArticle.parentElement?.insertBefore(notice, anchorArticle);
}

export function scrubInstagramDom(doc = document, win = window, nowMs = Date.now()) {
  const path = win.location.pathname || '/';
  const isDirect = path.startsWith('/direct');

  // 1. Hide Explore & Reels slots AND center the remaining bottom nav icons
  if (!isDirect) {
    const badNavLinks = doc.querySelectorAll(
      'a[href="/explore/"], a[href^="/explore/"], a[href="/reels/"], a[href^="/reels/"]'
    );
    for (const link of badNavLinks) {
      hideNavSlotAndCenterBar(link);
    }
  }

  // 2. Expose Kalkan Ayarları inside Instagram's own Settings page (/accounts/*)
  injectSettingsEntryIfOnAccountsPage(doc, win);

  // 3. On Following feed: keep ONLY last 24 hours & hide suggested posts
  if (path === '/' || path === '') {
    const articles = Array.from(doc.querySelectorAll('article'));
    let cutoffReached = false;
    let firstHiddenOldArticle = null;

    for (const article of articles) {
      const text = article.textContent || '';
      if (/hepsini gördün|you're all caught up/i.test(text)) {
        cutoffReached = true;
      }

      const timeEl = article.querySelector('time');
      const datetimeAttr = timeEl?.getAttribute?.('datetime') || '';
      const timeLabel = timeEl?.textContent || '';

      const isOld = isOlderThan24Hours(datetimeAttr, timeLabel, nowMs);
      if (isOld) {
        cutoffReached = true;
        if (!firstHiddenOldArticle) firstHiddenOldArticle = article;
      }

      if (
        cutoffReached ||
        isOld ||
        SUGGESTED_PATTERNS.some((rx) => rx.test(text))
      ) {
        article.setAttribute('data-odak-hidden', 'true');
      }
    }

    if (firstHiddenOldArticle) {
      ensure24hCutoffBanner(doc, firstHiddenOldArticle);
    }

    const spans = doc.querySelectorAll('span, h2, h3');
    for (const el of spans) {
      const txt = (el.textContent || '').trim();
      if (txt.length > 0 && txt.length < 45 && SUGGESTED_PATTERNS.some((rx) => rx.test(txt))) {
        const card = el.closest('article') || el.closest('section');
        if (card && card.tagName !== 'MAIN') {
          card.setAttribute('data-odak-hidden', 'true');
        }
      }
    }
  }
}

export function installInstagramController({ isShieldActive, win = window, doc = document }) {
  const SESSION_KEY = 'odak_ig_dm_state_v1';

  function loadState() {
    try {
      const raw = win.sessionStorage.getItem(SESSION_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return { cameFromDM: false, allowedReelCode: null };
  }

  function saveState(st) {
    try {
      win.sessionStorage.setItem(
        SESSION_KEY,
        JSON.stringify({
          cameFromDM: Boolean(st.cameFromDM),
          allowedReelCode: st.allowedReelCode || null,
        })
      );
    } catch (_) {}
  }

  const scrollLock = createSingleVideoScrollLock({
    extractVideoId: extractInstagramSingleReelCode,
    isShieldActive,
    onSecondVideoBlocked: () => {
      win.location.replace(`${win.location.origin}/direct/inbox/`);
    },
    win,
  });
  scrollLock.attach();

  function syncStyleTag() {
    const existing = doc.getElementById('odak-ig-shield-style');
    if (!isShieldActive()) {
      if (existing) existing.remove();
      doc.documentElement?.classList.remove('odak-ig-single-reel-lock');
      return;
    }
    if (!existing && (doc.head || doc.documentElement)) {
      const style = doc.createElement('style');
      style.id = 'odak-ig-shield-style';
      style.textContent = INSTAGRAM_SHIELD_CSS;
      (doc.head || doc.documentElement).appendChild(style);
    }
  }

  function onRoute(href) {
    syncStyleTag();
    const persisted = loadState();
    const result = evaluateInstagramRoute(href, {
      shieldActive: isShieldActive(),
      cameFromDM: persisted.cameFromDM,
      allowedReelCode: persisted.allowedReelCode,
    });
    saveState(result.nextState);

    if (result.action === 'redirect') {
      doc.documentElement?.classList.remove('odak-ig-single-reel-lock');
      scrollLock.reset();
      win.location.replace(result.targetUrl);
      return result;
    }

    if (result.action === 'allow_locked_reel') {
      doc.documentElement?.classList.add('odak-ig-single-reel-lock');
      scrollLock.evaluateUrl(href);
    } else {
      doc.documentElement?.classList.remove('odak-ig-single-reel-lock');
      scrollLock.reset();
    }

    if (isShieldActive()) {
      scrubInstagramDom(doc, win);
    }
    return result;
  }

  return { onRoute, syncStyleTag, scrollLock };
}
