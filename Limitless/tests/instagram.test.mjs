import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateInstagramRoute,
  extractInstagramSingleReelCode,
} from '../src/core/instagram.js';
import { createSingleVideoScrollLock } from '../src/core/scroll-lock.js';

test('Instagram: ana sayfa her zaman ?variant=following akisina yonlendirilir', () => {
  const res = evaluateInstagramRoute('https://www.instagram.com/', {
    shieldActive: true,
    cameFromDM: false,
    allowedReelCode: null,
  });
  assert.equal(res.action, 'redirect');
  assert.equal(res.targetUrl, 'https://www.instagram.com/?variant=following');

  const allowed = evaluateInstagramRoute(
    'https://www.instagram.com/?variant=following',
    {
      shieldActive: true,
      cameFromDM: false,
      allowedReelCode: null,
    }
  );
  assert.equal(allowed.action, 'allow');
});

test('Instagram: Kesfet (/explore) ve Reels sekmesi (/reels) engellenir', () => {
  const exp = evaluateInstagramRoute('https://www.instagram.com/explore/', {
    shieldActive: true,
    cameFromDM: false,
    allowedReelCode: null,
  });
  assert.equal(exp.action, 'redirect');
  assert.equal(exp.targetUrl, 'https://www.instagram.com/?variant=following');

  const reelsTab = evaluateInstagramRoute('https://www.instagram.com/reels/', {
    shieldActive: true,
    cameFromDM: false,
    allowedReelCode: null,
  });
  assert.equal(reelsTab.action, 'redirect');
  assert.equal(reelsTab.targetUrl, 'https://www.instagram.com/?variant=following');
});

test('Instagram: DM ve Hikayeler aciktir; DM disinda tekil Reel acilamaz', () => {
  const stories = evaluateInstagramRoute(
    'https://www.instagram.com/stories/arkadasim/12345/',
    {
      shieldActive: true,
      cameFromDM: false,
      allowedReelCode: null,
    }
  );
  assert.equal(stories.action, 'allow');

  const outsideReel = evaluateInstagramRoute(
    'https://www.instagram.com/reel/ABC123xyz/',
    {
      shieldActive: true,
      cameFromDM: false,
      allowedReelCode: null,
    }
  );
  assert.equal(outsideReel.action, 'redirect');
  assert.equal(outsideReel.reason, 'reel_outside_dm');
});

test('Instagram: DM icinden acilan tekil Reel oynatilir ama kaydirma ve ikinci Reel engellenir', () => {
  // 1. Kullanici DM sohbetine girer
  const dm = evaluateInstagramRoute(
    'https://www.instagram.com/direct/t/987654321/',
    {
      shieldActive: true,
      cameFromDM: false,
      allowedReelCode: null,
    }
  );
  assert.equal(dm.action, 'allow');
  assert.equal(dm.nextState.cameFromDM, true);

  // 2. Arkadasinin attigi tekil Reel'e tiklar -> acilir ama kaydirma kilitlenir
  const firstReel = evaluateInstagramRoute(
    'https://www.instagram.com/reel/C9FirstReel/',
    {
      shieldActive: true,
      ...dm.nextState,
    }
  );
  assert.equal(firstReel.action, 'allow_locked_reel');
  assert.equal(firstReel.reelCode, 'C9FirstReel');

  // 3. Parmakla kaydirma (touchmove) ve fare tekerlegi (wheel) engellenir
  const listeners = {};
  const fakeWin = {
    location: { href: 'https://www.instagram.com/reel/C9FirstReel/' },
    addEventListener: (type, fn) => {
      listeners[type] = fn;
    },
    removeEventListener: () => {},
  };
  const lock = createSingleVideoScrollLock({
    extractVideoId: extractInstagramSingleReelCode,
    isShieldActive: () => true,
    win: fakeWin,
  });
  lock.attach();

  let touchPrevented = false;
  listeners.touchmove({
    type: 'touchmove',
    preventDefault: () => {
      touchPrevented = true;
    },
    stopImmediatePropagation: () => {},
  });
  assert.equal(touchPrevented, true);

  // 4. Ikinci bir Reel'e gecis tetiklenirse aninda DM gelen kutusuna geri atar
  const secondReel = evaluateInstagramRoute(
    'https://www.instagram.com/reel/C9SecondReel/',
    {
      shieldActive: true,
      ...firstReel.nextState,
    }
  );
  assert.equal(secondReel.action, 'redirect');
  assert.equal(secondReel.reason, 'second_dm_reel_blocked');
  assert.equal(secondReel.targetUrl, 'https://www.instagram.com/direct/inbox/');
});

test('Instagram: sadece son 24 saatlik gonderiler gosterilir, 2 gun ve eskisi gizlenir', async () => {
  const { isOlderThan24Hours } = await import('../src/core/instagram.js');
  const now = Date.parse('2026-12-07T18:30:00Z');
  assert.equal(isOlderThan24Hours('2026-12-07T10:00:00Z', '8 hours ago', now), false);
  assert.equal(isOlderThan24Hours('2026-12-05T10:00:00Z', '2 days ago', now), true);
  assert.equal(isOlderThan24Hours('', '2 days ago', now), true);
  assert.equal(isOlderThan24Hours('', '14 hours ago', now), false);
});
