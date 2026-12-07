import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateYouTubeRoute,
  YOUTUBE_SHIELD_CSS,
} from '../src/core/youtube.js';

test('YouTube: Ana sayfa algoritmasi ve Shorts her zaman Abonelikler (/feed/subscriptions) sayfasina yonlenir', () => {
  const home = evaluateYouTubeRoute('https://m.youtube.com/', {
    shieldActive: true,
  });
  assert.equal(home.action, 'redirect');
  assert.equal(home.targetUrl, 'https://m.youtube.com/feed/subscriptions');

  const shorts = evaluateYouTubeRoute('https://m.youtube.com/shorts/dQw4w9WgXcQ', {
    shieldActive: true,
  });
  assert.equal(shorts.action, 'redirect');
  assert.equal(shorts.targetUrl, 'https://m.youtube.com/feed/subscriptions');
  assert.equal(shorts.reason, 'blocked_youtube_shorts');
});

test('YouTube: Abonelikler, Arama (/results) ve Uzun Video (/watch) aciktir', () => {
  for (const allowedUrl of [
    'https://m.youtube.com/feed/subscriptions',
    'https://m.youtube.com/results?search_query=fizik+dersi',
    'https://m.youtube.com/watch?v=abc123def45',
  ]) {
    const res = evaluateYouTubeRoute(allowedUrl, { shieldActive: true });
    assert.equal(res.action, 'allow', `Expected allow for ${allowedUrl}`);
  }
});

test('YouTube: Izleme ekraninda hem Onerilen Videolar hem de Yorumlar CSS ile tamamen gizlenir', () => {
  // Onerilen videolar secicileri
  assert.match(YOUTUBE_SHIELD_CSS, /#related/);
  assert.match(
    YOUTUBE_SHIELD_CSS,
    /ytm-item-section-renderer\[section-identifier="related-items"\]/
  );
  // Yorumlar secicileri
  assert.match(YOUTUBE_SHIELD_CSS, /#comments/);
  assert.match(YOUTUBE_SHIELD_CSS, /ytm-comment-section-renderer/);
  assert.match(
    YOUTUBE_SHIELD_CSS,
    /ytm-engagement-panel-section-list-renderer\[target-id="engagement-panel-comments-section"\]/
  );
});
