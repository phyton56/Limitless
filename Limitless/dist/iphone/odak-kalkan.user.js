// ==UserScript==
// @name         OdakKalkan - Kisisel Anti-Doomscroll (iPhone)
// @namespace    https://odakkalkan.local/
// @version      1.1.0
// @description  Instagram, YouTube ve TikTok'ta Kesfet, Reels, Shorts ve algoritmik onerileri kapatir; DM, Hikayeler, Takip Edilenler ve Aramayi korur.
// @author       Kisisel Kurulum
// @match        *://*.instagram.com/*
// @match        *://instagram.com/*
// @match        *://*.youtube.com/*
// @match        *://youtube.com/*
// @match        *://*.tiktok.com/*
// @match        *://tiktok.com/*
// @run-at       document-start
// @inject-into  content
// @noframes
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM_getValue
// @grant        GM_setValue
// ==/UserScript==

(function () {
  'use strict';

// --- src/core/storage.js ---
const BREAK_DURATION_MS = 15 * 60 * 1000;
const STORAGE_KEY_BREAK_UNTIL = 'odak_kalkan_break_until_v1';

/**
 * Creates a cross-domain-capable state store for the 15-minute break timer.
 * Supports Safari Userscripts (GM.getValue/GM.setValue), legacy GM_*,
 * WebExtension browser.storage.local, and localStorage fallback.
 */
function createShieldStorage(customAdapter = null) {
  let cachedBreakUntil = 0;

  async function readRaw() {
    if (customAdapter) {
      return Number((await customAdapter.get(STORAGE_KEY_BREAK_UNTIL)) || 0);
    }
    try {
      if (typeof GM !== 'undefined' && typeof GM.getValue === 'function') {
        const val = await GM.getValue(STORAGE_KEY_BREAK_UNTIL, 0);
        return Number(val || 0);
      }
      if (typeof GM_getValue === 'function') {
        return Number(GM_getValue(STORAGE_KEY_BREAK_UNTIL, 0) || 0);
      }
      if (
        typeof browser !== 'undefined' &&
        browser.storage &&
        browser.storage.local
      ) {
        const res = await browser.storage.local.get(STORAGE_KEY_BREAK_UNTIL);
        return Number((res && res[STORAGE_KEY_BREAK_UNTIL]) || 0);
      }
      if (typeof localStorage !== 'undefined') {
        return Number(localStorage.getItem(STORAGE_KEY_BREAK_UNTIL) || 0);
      }
    } catch (_) {
      // Ignore storage access errors in restricted frames
    }
    return cachedBreakUntil;
  }

  async function writeRaw(timestampMs) {
    const clean = Math.max(0, Number(timestampMs) || 0);
    cachedBreakUntil = clean;
    if (customAdapter) {
      await customAdapter.set(STORAGE_KEY_BREAK_UNTIL, clean);
      return clean;
    }
    try {
      if (typeof GM !== 'undefined' && typeof GM.setValue === 'function') {
        await GM.setValue(STORAGE_KEY_BREAK_UNTIL, clean);
      } else if (typeof GM_setValue === 'function') {
        GM_setValue(STORAGE_KEY_BREAK_UNTIL, clean);
      } else if (
        typeof browser !== 'undefined' &&
        browser.storage &&
        browser.storage.local
      ) {
        await browser.storage.local.set({ [STORAGE_KEY_BREAK_UNTIL]: clean });
      }
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY_BREAK_UNTIL, String(clean));
      }
    } catch (_) {
      // Ignore storage write errors
    }
    return clean;
  }

  async function sync(now = Date.now()) {
    const stored = await readRaw();
    if (stored > 0 && stored <= now) {
      await writeRaw(0);
      cachedBreakUntil = 0;
      return 0;
    }
    cachedBreakUntil = stored;
    return cachedBreakUntil;
  }

  function isBreakActiveSync(now = Date.now()) {
    return cachedBreakUntil > now;
  }

  function getRemainingMsSync(now = Date.now()) {
    return Math.max(0, cachedBreakUntil - now);
  }

  async function startBreak(now = Date.now(), durationMs = BREAK_DURATION_MS) {
    const until = now + durationMs;
    await writeRaw(until);
    return until;
  }

  async function lockImmediately() {
    await writeRaw(0);
    return 0;
  }

  return {
    sync,
    isBreakActiveSync,
    getRemainingMsSync,
    startBreak,
    lockImmediately,
    getBreakUntilSync: () => cachedBreakUntil,
  };
}

// --- src/core/router-guard.js ---
/**
 * Installs SPA navigation hooks + lightweight URL watcher so route rules
 * fire both in page scope and in isolated Safari extension/userscript worlds.
 */
function installNavigationGuard(onRouteChange, win = window) {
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

// --- src/core/scroll-lock.js ---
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
function createSingleVideoScrollLock({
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

// --- src/core/instagram.js ---
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

const RESERVED_REELS_PATHS = new Set([
  'audio',
  'videos',
  'tags',
  'trending',
  'discover',
  'explore',
]);
function extractInstagramSingleReelCode(urlStr) {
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
function isOlderThan24Hours(datetimeAttr, labelText = '', nowMs = Date.now()) {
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
function evaluateInstagramRoute(urlStr, state) {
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
const INSTAGRAM_SHIELD_CSS = `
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
function scrubInstagramDom(doc = document, win = window, nowMs = Date.now()) {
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
function installInstagramController({ isShieldActive, win = window, doc = document }) {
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

// --- src/core/tiktok.js ---
const TIKTOK_ONE_DAY_MS = 24 * 60 * 60 * 1000;
function extractTikTokSingleVideoId(urlStr) {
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
function isTikTokPostOlderThan24h(dateText, nowDate = new Date()) {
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
function evaluateTikTokRoute(urlStr, state) {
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
const TIKTOK_SHIELD_CSS = `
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
function scrubTikTokDom(doc = document, win = window, nowDate = new Date()) {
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
function installTikTokController({ isShieldActive, win = window, doc = document }) {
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

// --- src/core/youtube.js ---
/**
 * Pure route evaluator for YouTube (m.youtube.com & www.youtube.com).
 * Redirects Home algorithm and Shorts to Subscriptions (/feed/subscriptions).
 * Keeps Search (/results) and Long-form Watch (/watch) open while hiding
 * BOTH Recommended videos AND Comments on the watch screen.
 */
function evaluateYouTubeRoute(urlStr, { shieldActive }) {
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
const YOUTUBE_SHIELD_CSS = `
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
function scrubYouTubeDom(doc = document, win = window) {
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
function installYouTubeController({ isShieldActive, win = window, doc = document }) {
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

// --- src/core/lock/willpower-lock.js ---
const WAIT_SECONDS = 60;

// Clean Turkish mindfulness sentences with NO apostrophes/quotes so iOS smart-punctuation never causes false mismatches
const CHALLENGE_SENTENCES = [
  'Zamanimi algoritmalara degil kendi sectigim hedeflere harcamayi seciyorum',
  'Kisa videolarin sahte dopamini yerine gercek hayatima odaklanmayi seciyorum',
  'Dikkatim benim en degerli hazinemdir ve kontrolu tamamen kendi elimde tutuyorum',
  'Sonsuz kaydirma tuzagina dusmeden sadece ihtiyacim olana bakip cikacagim',
  'Telefon ekraninda kaybolmak yerine bugun kendim icin faydali bir adim atiyorum',
  'Algoritmanin benim yerime ne izleyecegime karar vermesine izin vermiyorum',
  'Bu on bes dakikalik molayi bilincli kullaniyorum ve sure bitince duracagim',
  'Gercek dinlenme ekrani asagi kaydirmak degil zihnimi sakinlestirmektir',
];
function isSettingsUrl(urlStr) {
  try {
    const u = new URL(urlStr);
    return u.searchParams.get('odak_ayarlar') === '1';
  } catch (_) {
    return false;
  }
}
function generateChallengePhrase(rng = Math.random) {
  const index = Math.floor(rng() * CHALLENGE_SENTENCES.length) % CHALLENGE_SENTENCES.length;
  const sentence = CHALLENGE_SENTENCES[index];
  const code = String(Math.floor(1000 + rng() * 9000));
  return `${sentence} ${code}`;
}

/**
 * Pure state machine for the 60-second + exact-sentence willpower lock,
 * enabling deterministic unit tests as well as DOM binding.
 */
function createWillpowerChallengeMachine({
  waitSeconds = WAIT_SECONDS,
  rng = Math.random,
} = {}) {
  let phase = 'idle'; // 'idle' | 'waiting' | 'typing' | 'unlocked'
  let secondsLeft = waitSeconds;
  let resetNotice = '';
  let targetPhrase = '';
  let typedText = '';

  function startWaiting() {
    phase = 'waiting';
    secondsLeft = waitSeconds;
    resetNotice = '';
    targetPhrase = '';
    typedText = '';
    return getSnapshot();
  }

  function tickSecond() {
    if (phase !== 'waiting') return getSnapshot();
    secondsLeft = Math.max(0, secondsLeft - 1);
    if (secondsLeft === 0) {
      phase = 'typing';
      targetPhrase = generateChallengePhrase(rng);
      typedText = '';
    }
    return getSnapshot();
  }

  function handleVisibilityLost() {
    if (phase === 'waiting') {
      secondsLeft = waitSeconds;
      resetNotice = 'Ekrandan ayrıldığın için 60 saniye sayacı baştan başladı.';
    }
    return getSnapshot();
  }

  function updateTypedText(newText, { isPaste = false } = {}) {
    if (phase !== 'typing') return { accepted: false, snapshot: getSnapshot() };
    if (isPaste) {
      return {
        accepted: false,
        reason: 'paste_blocked',
        snapshot: getSnapshot(),
      };
    }
    typedText = String(newText || '');
    return { accepted: true, snapshot: getSnapshot() };
  }

  function canUnlock() {
    return phase === 'typing' && targetPhrase.length > 0 && typedText === targetPhrase;
  }

  function confirmUnlock() {
    if (!canUnlock()) {
      return { ok: false, snapshot: getSnapshot() };
    }
    phase = 'unlocked';
    return { ok: true, snapshot: getSnapshot() };
  }

  function cancel() {
    phase = 'idle';
    secondsLeft = waitSeconds;
    resetNotice = '';
    targetPhrase = '';
    typedText = '';
    return getSnapshot();
  }

  function getSnapshot() {
    return {
      phase,
      secondsLeft,
      resetNotice,
      targetPhrase,
      typedText,
      canUnlock: canUnlock(),
    };
  }

  return {
    startWaiting,
    tickSecond,
    handleVisibilityLost,
    updateTypedText,
    canUnlock,
    confirmUnlock,
    cancel,
    getSnapshot,
  };
}

function formatRemainingMs(ms) {
  const totalSec = Math.ceil(Math.max(0, ms) / 1000);
  const mins = String(Math.floor(totalSec / 60)).padStart(2, '0');
  const secs = String(totalSec % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

/**
 * Renders the full-screen Kalkan Ayarları overlay ONLY when URL contains ?odak_ayarlar=1.
 * Never renders any button or icon on regular social media screens.
 */
function mountSettingsPageIfRequested({ storage, win = window, doc = document }) {
  if (!isSettingsUrl(win.location.href)) {
    const old = doc.getElementById('odak-kalkan-settings-root');
    if (old) old.remove();
    return null;
  }

  if (doc.getElementById('odak-kalkan-settings-root')) {
    return doc.getElementById('odak-kalkan-settings-root');
  }

  const machine = createWillpowerChallengeMachine();
  let waitTimerId = null;
  let statusTimerId = null;

  const root = doc.createElement('div');
  root.id = 'odak-kalkan-settings-root';
  root.setAttribute(
    'style',
    [
      'position:fixed',
      'inset:0',
      'z-index:2147483647',
      'background:#0b1120',
      'color:#f8fafc',
      'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif',
      'overflow-y:auto',
      'padding:24px 18px 40px',
      'box-sizing:border-box',
      '-webkit-font-smoothing:antialiased',
    ].join(';')
  );

  function clearWaitTimer() {
    if (waitTimerId) {
      win.clearInterval(waitTimerId);
      waitTimerId = null;
    }
  }

  const onVisibilityChange = () => {
    if (doc.hidden) {
      machine.handleVisibilityLost();
      render();
    }
  };
  doc.addEventListener('visibilitychange', onVisibilityChange);

  function render() {
    const breakActive = storage.isBreakActiveSync();
    const remainingMs = storage.getRemainingMsSync();
    const snap = machine.getSnapshot();

    root.innerHTML = `
      <div style="max-width:440px;margin:0 auto;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:20px;">
          <div>
            <div style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#94a3b8;font-weight:600;">OdakKalkan · iPhone</div>
            <h1 style="font-size:22px;font-weight:700;margin:4px 0 0;color:#f8fafc;">Kalkan Ayarları</h1>
          </div>
          <span style="padding:6px 12px;border-radius:999px;font-size:12px;font-weight:700;background:${
            breakActive ? 'rgba(245,158,11,0.18)' : 'rgba(16,185,129,0.18)'
          };color:${breakActive ? '#fbbf24' : '#34d399'};border:1px solid ${
            breakActive ? 'rgba(245,158,11,0.4)' : 'rgba(16,185,129,0.4)'
          };">
            ${breakActive ? 'Mola Açık' : 'Kalkan Aktif'}
          </span>
        </div>

        <div style="background:#131c31;border:1px solid #1e293b;border-radius:16px;padding:18px;margin-bottom:16px;">
          ${
            breakActive
              ? `
                <div style="font-size:13px;color:#cbd5e1;margin-bottom:6px;">Geçici Mola Kalan Süre</div>
                <div id="odak-remaining-clock" style="font-size:36px;font-weight:800;font-variant-numeric:tabular-nums;color:#fbbf24;margin-bottom:10px;">
                  ${formatRemainingMs(remainingMs)}
                </div>
                <p style="font-size:13px;line-height:1.5;color:#94a3b8;margin:0 0 16px;">
                  Süre sıfırlandığı an Keşfet, Reels ve Shorts otomatik olarak tekrar kilitlenecek.
                </p>
                <button id="odak-btn-relock" type="button" style="width:100%;padding:14px 16px;border-radius:12px;border:none;background:#10b981;color:#052e16;font-size:15px;font-weight:700;cursor:pointer;">
                  Molayı Hemen Bitir ve Kalkanı Kilitle
                </button>
              `
              : snap.phase === 'idle'
              ? `
                <div style="font-size:15px;font-weight:600;color:#f1f5f9;margin-bottom:8px;">Aktif Koruma Kuralları</div>
                <ul style="margin:0 0 18px;padding-left:18px;font-size:13px;line-height:1.65;color:#94a3b8;">
                  <li><b>Instagram:</b> Sadece Takip Ettiklerin, Hikayeler ve DM açık. DM tekil Reels kaydırmaya kilitli.</li>
                  <li><b>YouTube:</b> Abonelikler ve Arama açık. Shorts, Öneriler ve Yorumlar kapalı.</li>
                  <li><b>TikTok:</b> Takip Ettiklerin, DM ve Arama açık. Keşfet ve kaydırma kilitli.</li>
                </ul>
                <button id="odak-btn-start-challenge" type="button" style="width:100%;padding:13px 16px;border-radius:12px;border:1px solid #334155;background:#1e293b;color:#e2e8f0;font-size:14px;font-weight:600;cursor:pointer;">
                  15 Dakikalık Mola İste (60 sn + Cümle Kilidi)
                </button>
              `
              : snap.phase === 'waiting'
              ? `
                <div style="text-align:center;padding:8px 0;">
                  <div style="font-size:13px;color:#94a3b8;margin-bottom:6px;">1. Adım: Kesintisiz Bekleme Süresi</div>
                  <div id="odak-wait-clock" style="font-size:48px;font-weight:800;font-variant-numeric:tabular-nums;color:#38bdf8;margin:6px 0;">
                    ${snap.secondsLeft} sn
                  </div>
                  <p style="font-size:13px;line-height:1.5;color:#94a3b8;margin:8px 0 14px;">
                    Gerçekten ihtiyacın olup olmadığını düşün. Bu ekrandan çıkarsan sayaç 60 saniyeye sıfırlanır.
                  </p>
                  ${
                    snap.resetNotice
                      ? `<div style="background:rgba(239,68,68,0.15);border:1px solid rgba(239,68,68,0.35);color:#fca5a5;padding:10px;border-radius:10px;font-size:12px;margin-bottom:12px;">${snap.resetNotice}</div>`
                      : ''
                  }
                  <button id="odak-btn-cancel" type="button" style="width:100%;padding:12px;border-radius:10px;border:none;background:#10b981;color:#052e16;font-size:14px;font-weight:700;cursor:pointer;">
                    Vazgeç ve Kalkanı Koru
                  </button>
                </div>
              `
              : `
                <div>
                  <div style="font-size:13px;color:#94a3b8;margin-bottom:8px;">2. Adım: Aşağıdaki cümleyi kopyalamadan birebir yaz</div>
                  <div id="odak-target-phrase" style="user-select:none;-webkit-user-select:none;background:#0f172a;border:1px solid #334155;border-radius:12px;padding:14px;font-size:14px;line-height:1.55;color:#f8fafc;font-weight:600;margin-bottom:12px;">
                    ${snap.targetPhrase}
                  </div>
                  <textarea
                    id="odak-phrase-input"
                    rows="3"
                    autocomplete="off"
                    autocorrect="off"
                    autocapitalize="sentences"
                    spellcheck="false"
                    placeholder="Cümleyi ve sonundaki 4 rakamı buraya yaz..."
                    style="width:100%;box-sizing:border-box;background:#090d16;border:1px solid #475569;border-radius:12px;padding:12px;color:#f8fafc;font-size:14px;line-height:1.5;margin-bottom:8px;resize:none;"
                  ></textarea>
                  <div id="odak-typing-feedback" style="font-size:12px;color:#94a3b8;margin-bottom:14px;">
                    Kopyala-yapıştır kapalıdır. Cümle birebir eşleştiğinde kilit açılır.
                  </div>
                  <div style="display:flex;gap:10px;">
                    <button id="odak-btn-cancel" type="button" style="flex:1;padding:12px;border-radius:10px;border:1px solid #334155;background:transparent;color:#cbd5e1;font-size:14px;font-weight:600;cursor:pointer;">
                      Vazgeç
                    </button>
                    <button id="odak-btn-confirm-break" type="button" disabled style="flex:1.4;padding:12px;border-radius:10px;border:none;background:#334155;color:#64748b;font-size:14px;font-weight:700;cursor:not-allowed;">
                      15 dk Mola Başlat
                    </button>
                  </div>
                </div>
              `
          }
        </div>

        <div style="background:#131c31;border:1px solid #1e293b;border-radius:16px;padding:16px;">
          <div style="font-size:13px;font-weight:600;color:#cbd5e1;margin-bottom:10px;">Temiz Akışlara Dön</div>
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;">
            <a href="https://www.instagram.com/?variant=following" style="text-align:center;padding:10px 8px;border-radius:10px;background:#1e293b;color:#f8fafc;text-decoration:none;font-size:13px;font-weight:600;">Instagram</a>
            <a href="https://m.youtube.com/feed/subscriptions" style="text-align:center;padding:10px 8px;border-radius:10px;background:#1e293b;color:#f8fafc;text-decoration:none;font-size:13px;font-weight:600;">YouTube</a>
            <a href="https://www.tiktok.com/following" style="text-align:center;padding:10px 8px;border-radius:10px;background:#1e293b;color:#f8fafc;text-decoration:none;font-size:13px;font-weight:600;">TikTok</a>
          </div>
        </div>
      </div>
    `;

    const btnRelock = root.querySelector('#odak-btn-relock');
    if (btnRelock) {
      btnRelock.addEventListener('click', async () => {
        await storage.lockImmediately();
        machine.cancel();
        render();
      });
    }

    const btnStart = root.querySelector('#odak-btn-start-challenge');
    if (btnStart) {
      btnStart.addEventListener('click', () => {
        machine.startWaiting();
        clearWaitTimer();
        waitTimerId = win.setInterval(() => {
          const next = machine.tickSecond();
          if (next.phase !== 'waiting') {
            clearWaitTimer();
            render();
          } else {
            const clockEl = root.querySelector('#odak-wait-clock');
            if (clockEl) clockEl.textContent = `${next.secondsLeft} sn`;
          }
        }, 1000);
        render();
      });
    }

    const btnCancel = root.querySelector('#odak-btn-cancel');
    if (btnCancel) {
      btnCancel.addEventListener('click', () => {
        clearWaitTimer();
        machine.cancel();
        render();
      });
    }

    const inputEl = root.querySelector('#odak-phrase-input');
    const confirmBtn = root.querySelector('#odak-btn-confirm-break');
    const feedbackEl = root.querySelector('#odak-typing-feedback');

    if (inputEl && confirmBtn) {
      const blockClipboard = (e) => {
        e.preventDefault();
        machine.updateTypedText(inputEl.value, { isPaste: true });
        if (feedbackEl) {
          feedbackEl.textContent = 'Kopyala-yapıştır engellendi. Lütfen kendin yaz.';
          feedbackEl.style.color = '#f87171';
        }
      };
      inputEl.addEventListener('paste', blockClipboard);
      inputEl.addEventListener('drop', blockClipboard);
      inputEl.addEventListener('contextmenu', (e) => e.preventDefault());

      inputEl.addEventListener('input', () => {
        const { snapshot } = machine.updateTypedText(inputEl.value.trim(), {
          isPaste: false,
        });
        const target = snapshot.targetPhrase;
        const current = snapshot.typedText;

        if (snapshot.canUnlock) {
          confirmBtn.disabled = false;
          confirmBtn.style.background = '#f59e0b';
          confirmBtn.style.color = '#0b1120';
          confirmBtn.style.cursor = 'pointer';
          if (feedbackEl) {
            feedbackEl.textContent = 'Cümle doğrulandı. 15 dakikalık molayı başlatabilirsin.';
            feedbackEl.style.color = '#34d399';
          }
        } else {
          confirmBtn.disabled = true;
          confirmBtn.style.background = '#334155';
          confirmBtn.style.color = '#64748b';
          confirmBtn.style.cursor = 'not-allowed';
          if (feedbackEl) {
            const prefixMatch = target.startsWith(current);
            feedbackEl.textContent = prefixMatch
              ? `Doğru gidiyorsun (${current.length} / ${target.length} karakter)`
              : 'Yazımda hata var, büyük/küçük harf ve rakamları kontrol et.';
            feedbackEl.style.color = prefixMatch ? '#94a3b8' : '#fbbf24';
          }
        }
      });

      confirmBtn.addEventListener('click', async () => {
        const res = machine.confirmUnlock();
        if (!res.ok) return;
        await storage.startBreak(Date.now(), BREAK_DURATION_MS);
        machine.cancel();
        render();
      });
    }
  }

  const mountTarget = doc.body || doc.documentElement;
  if (mountTarget) {
    mountTarget.appendChild(root);
  } else {
    doc.addEventListener('DOMContentLoaded', () => {
      (doc.body || doc.documentElement).appendChild(root);
    });
  }

  statusTimerId = win.setInterval(async () => {
    await storage.sync();
    const clock = root.querySelector('#odak-remaining-clock');
    if (clock) {
      if (!storage.isBreakActiveSync()) {
        render();
      } else {
        clock.textContent = formatRemainingMs(storage.getRemainingMsSync());
      }
    }
  }, 1000);

  render();

  return {
    root,
    destroy: () => {
      clearWaitTimer();
      win.clearInterval(statusTimerId);
      doc.removeEventListener('visibilitychange', onVisibilityChange);
      root.remove();
    },
  };
}

// --- src/core/index.js ---
function detectPlatform(hostname) {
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
async function bootOdakKalkan({ win = window, doc = document, storageAdapter = null } = {}) {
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

  bootOdakKalkan();
})();
