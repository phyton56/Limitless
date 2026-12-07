import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateTikTokRoute,
  extractTikTokSingleVideoId,
} from '../src/core/tiktok.js';
import { createSingleVideoScrollLock } from '../src/core/scroll-lock.js';

test('TikTok: Sizin Icin (/foryou, /) ve Kesfet (/explore) aninda /following akisina yonlenir', () => {
  const baseState = {
    shieldActive: true,
    lastSafeOrigin: '/following',
    allowedVideoId: null,
  };

  for (const blockedUrl of [
    'https://www.tiktok.com/',
    'https://www.tiktok.com/foryou',
    'https://www.tiktok.com/explore',
    'https://www.tiktok.com/discover/trending',
    'https://www.tiktok.com/tr-TR',
  ]) {
    const res = evaluateTikTokRoute(blockedUrl, baseState);
    assert.equal(res.action, 'redirect', `Expected redirect for ${blockedUrl}`);
    assert.equal(res.targetUrl, 'https://www.tiktok.com/following');
  }
});

test('TikTok: Takip Edilenler, Mesajlar (DM) ve Arama motoru aciktir', () => {
  const baseState = {
    shieldActive: true,
    lastSafeOrigin: '/following',
    allowedVideoId: null,
  };

  assert.equal(
    evaluateTikTokRoute('https://www.tiktok.com/following', baseState).action,
    'allow'
  );
  assert.equal(
    evaluateTikTokRoute('https://www.tiktok.com/messages', baseState).action,
    'allow'
  );
  const searchRes = evaluateTikTokRoute(
    'https://www.tiktok.com/search?q=yemek%20tarifi',
    baseState
  );
  assert.equal(searchRes.action, 'allow');
  assert.equal(searchRes.nextState.lastSafeOrigin, '/search?q=yemek%20tarifi');
});

test('TikTok: Aramadan acilan tekil video izlenir ama asagi kaydirip ikinci videoya gecmek kilitlidir', () => {
  const afterSearch = evaluateTikTokRoute(
    'https://www.tiktok.com/search?q=gitar%20dersi',
    {
      shieldActive: true,
      lastSafeOrigin: '/following',
      allowedVideoId: null,
    }
  );

  // Ilk aranan videoya tiklandiginda acilir ama kaydirma kilitlenir
  const firstVid = evaluateTikTokRoute(
    'https://www.tiktok.com/@egitmen/video/7399111222333',
    {
      shieldActive: true,
      ...afterSearch.nextState,
    }
  );
  assert.equal(firstVid.action, 'allow_locked_video');
  assert.equal(firstVid.videoId, '7399111222333');

  // Parmakla kaydirma kilitlidir
  const listeners = {};
  const fakeWin = {
    location: { href: 'https://www.tiktok.com/@egitmen/video/7399111222333' },
    addEventListener: (type, fn) => {
      listeners[type] = fn;
    },
    removeEventListener: () => {},
  };
  const lock = createSingleVideoScrollLock({
    extractVideoId: extractTikTokSingleVideoId,
    isShieldActive: () => true,
    win: fakeWin,
  });
  lock.attach();

  let wheelBlocked = false;
  listeners.wheel({
    type: 'wheel',
    preventDefault: () => {
      wheelBlocked = true;
    },
    stopImmediatePropagation: () => {},
  });
  assert.equal(wheelBlocked, true);

  // Ikinci bir videoya kaydirma girisimi arama sayfasina geri dondurur
  const secondVid = evaluateTikTokRoute(
    'https://www.tiktok.com/@baskasi/video/7399999888777',
    {
      shieldActive: true,
      ...firstVid.nextState,
    }
  );
  assert.equal(secondVid.action, 'redirect');
  assert.equal(
    secondVid.targetUrl,
    'https://www.tiktok.com/search?q=gitar%20dersi'
  );
});

test('TikTok: Takipci/takip edilen profilleri, mesajlar ve 24 saat kurali dogru calisir', async () => {
  const { isTikTokPostOlderThan24h } = await import('../src/core/tiktok.js');
  const baseState = {
    shieldActive: true,
    lastSafeOrigin: '/following',
    allowedVideoId: null,
  };
  assert.equal(
    evaluateTikTokRoute('https://www.tiktok.com/@arkadasim', baseState).action,
    'allow'
  );
  assert.equal(
    evaluateTikTokRoute('https://www.tiktok.com/inbox', baseState).action,
    'allow'
  );

  const now = new Date(2026, 11, 7, 18, 30);
  assert.equal(isTikTokPostOlderThan24h('5h ago', now), false);
  assert.equal(isTikTokPostOlderThan24h('2d ago', now), true);
  assert.equal(isTikTokPostOlderThan24h('12-5', now), true);
  assert.equal(isTikTokPostOlderThan24h('12-7', now), false);
});
