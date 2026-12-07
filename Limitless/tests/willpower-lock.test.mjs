import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createWillpowerChallengeMachine,
  isSettingsUrl,
  WAIT_SECONDS,
} from '../src/core/lock/willpower-lock.js';
import {
  createShieldStorage,
  BREAK_DURATION_MS,
} from '../src/core/storage.js';

test('Irade Kilidi: Mola suresi tam 15 dakikadir ve sure dolunca otomatik yeniden kilitlenir', async () => {
  assert.equal(BREAK_DURATION_MS, 15 * 60 * 1000);

  const backing = new Map();
  const storage = createShieldStorage({
    get: async (k) => backing.get(k) || 0,
    set: async (k, v) => backing.set(k, v),
  });

  const t0 = 1_700_000_000_000;
  await storage.sync(t0);
  assert.equal(storage.isBreakActiveSync(t0), false);

  await storage.startBreak(t0);
  assert.equal(storage.isBreakActiveSync(t0 + 14 * 60 * 1000), true);
  assert.equal(storage.getRemainingMsSync(t0 + 5 * 60 * 1000), 10 * 60 * 1000);

  // 15. dakika doldugu an otomatik olarak kilitlenir
  await storage.sync(t0 + 15 * 60 * 1000);
  assert.equal(storage.isBreakActiveSync(t0 + 15 * 60 * 1000), false);
});

test('Irade Kilidi: 60 sn geri sayim ekrandan cikilirsa sifirlanir ve yapistirma engellenir', () => {
  const machine = createWillpowerChallengeMachine({
    waitSeconds: WAIT_SECONDS,
    rng: () => 0.25,
  });

  let snap = machine.startWaiting();
  assert.equal(snap.phase, 'waiting');
  assert.equal(snap.secondsLeft, 60);

  for (let i = 0; i < 25; i++) {
    snap = machine.tickSecond();
  }
  assert.equal(snap.secondsLeft, 35);

  // Kullanici sekmeden veya ekrandan ayrilirsa sayac 60 saniyeye geri doner
  snap = machine.handleVisibilityLost();
  assert.equal(snap.secondsLeft, 60);
  assert.ok(snap.resetNotice.length > 0);

  // 60 saniye eksiksiz beklendiginde cumle yazma adimina gecer
  for (let i = 0; i < 60; i++) {
    snap = machine.tickSecond();
  }
  assert.equal(snap.phase, 'typing');
  assert.ok(snap.targetPhrase.length > 40);

  // Kopyala-yapistir girisimi reddedilir
  const pasteAttempt = machine.updateTypedText(snap.targetPhrase, {
    isPaste: true,
  });
  assert.equal(pasteAttempt.accepted, false);
  assert.equal(pasteAttempt.reason, 'paste_blocked');
  assert.equal(machine.canUnlock(), false);

  // Eksik ya da hatali yazimda kilit acilmaz
  machine.updateTypedText('yanlis cumle 0000');
  assert.equal(machine.confirmUnlock().ok, false);

  // Harf harf dogru cumle yazildiginda kilit acilir
  machine.updateTypedText(snap.targetPhrase, { isPaste: false });
  assert.equal(machine.canUnlock(), true);
  assert.equal(machine.confirmUnlock().ok, true);
});

test('Irade Kilidi: Normal sosyal medya ekranlarinda ayarlar acilmaz, yalnizca ?odak_ayarlar=1 ile acilir', () => {
  assert.equal(isSettingsUrl('https://www.instagram.com/?variant=following'), false);
  assert.equal(isSettingsUrl('https://m.youtube.com/feed/subscriptions'), false);
  assert.equal(isSettingsUrl('https://www.tiktok.com/following'), false);
  assert.equal(isSettingsUrl('https://www.instagram.com/?odak_ayarlar=1'), true);
});
