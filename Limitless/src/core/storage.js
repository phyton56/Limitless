export const BREAK_DURATION_MS = 15 * 60 * 1000;
export const STORAGE_KEY_BREAK_UNTIL = 'odak_kalkan_break_until_v1';

/**
 * Creates a cross-domain-capable state store for the 15-minute break timer.
 * Supports Safari Userscripts (GM.getValue/GM.setValue), legacy GM_*,
 * WebExtension browser.storage.local, and localStorage fallback.
 */
export function createShieldStorage(customAdapter = null) {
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
