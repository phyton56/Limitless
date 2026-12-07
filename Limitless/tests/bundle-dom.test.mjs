import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const USERSCRIPT_PATH = path.resolve(__dirname, '../dist/iphone/odak-kalkan.user.js');

function runBundleAtUrl(initialUrl) {
  const code = fs.readFileSync(USERSCRIPT_PATH, 'utf8');
  let currentUrl = new URL(initialUrl);
  let replacedTo = null;
  const appendedNodes = [];
  const gmStore = new Map();

  const fakeDoc = {
    hidden: false,
    head: {
      appendChild: (n) => appendedNodes.push(n),
    },
    body: {
      appendChild: (n) => appendedNodes.push(n),
    },
    documentElement: {
      classList: {
        classes: new Set(),
        add(c) {
          this.classes.add(c);
        },
        remove(c) {
          this.classes.delete(c);
        },
      },
      appendChild: (n) => appendedNodes.push(n),
    },
    getElementById: (id) => appendedNodes.find((n) => n.id === id) || null,
    createElement: (tag) => ({
      tagName: tag.toUpperCase(),
      id: '',
      textContent: '',
      innerHTML: '',
      style: {},
      setAttribute() {},
      querySelector: () => null,
      addEventListener() {},
      remove() {},
    }),
    querySelectorAll: () => [],
    querySelector: () => null,
    addEventListener() {},
    removeEventListener() {},
  };

  const fakeWin = {
    get location() {
      return {
        href: currentUrl.href,
        origin: currentUrl.origin,
        hostname: currentUrl.hostname,
        pathname: currentUrl.pathname,
        search: currentUrl.search,
        replace: (target) => {
          replacedTo = target;
          currentUrl = new URL(target);
        },
      };
    },
    history: {
      pushState() {},
      replaceState() {},
    },
    sessionStorage: {
      map: new Map(),
      getItem(k) {
        return this.map.get(k) ?? null;
      },
      setItem(k, v) {
        this.map.set(k, String(v));
      },
    },
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    requestAnimationFrame: (fn) => fn(),
    setInterval: () => 1,
    clearInterval: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  const sandbox = {
    window: fakeWin,
    document: fakeDoc,
    URL,
    GM: {
      getValue: async (k, def) => (gmStore.has(k) ? gmStore.get(k) : def),
      setValue: async (k, v) => gmStore.set(k, v),
    },
    console,
  };

  vm.runInNewContext(code, sandbox);
  return { getReplacedTo: () => replacedTo, appendedNodes, fakeWin };
}

test('Derlenen odak-kalkan.user.js paketi uctan uca calisir ve normal akista mola dugmesi gostermez', async () => {
  // 1. Instagram ana sayfa -> otomatik ?variant=following yonlendirmesi
  const ig = runBundleAtUrl('https://www.instagram.com/');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(ig.getReplacedTo(), 'https://www.instagram.com/?variant=following');
  assert.equal(
    ig.appendedNodes.some((n) => n.id === 'odak-kalkan-settings-root'),
    false,
    'Normal gezintide mola/ayarlar arayuzu kesinlikle gorunmemeli'
  );

  // 2. YouTube Shorts -> otomatik /feed/subscriptions yonlendirmesi
  const yt = runBundleAtUrl('https://m.youtube.com/shorts/xyz987');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(yt.getReplacedTo(), 'https://m.youtube.com/feed/subscriptions');

  // 3. TikTok Kesfet -> otomatik /following yonlendirmesi
  const tt = runBundleAtUrl('https://www.tiktok.com/explore');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(tt.getReplacedTo(), 'https://www.tiktok.com/following');

  // 4. Ayri Kalkan Ayarlari ikonu (?odak_ayarlar=1) -> Ayarlar ekranini acar
  const settings = runBundleAtUrl('https://www.instagram.com/?odak_ayarlar=1');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(
    settings.appendedNodes.some((n) => n.id === 'odak-kalkan-settings-root'),
    true,
    '?odak_ayarlar=1 adresinde Kalkan Ayarlari paneli acilmali'
  );
});
