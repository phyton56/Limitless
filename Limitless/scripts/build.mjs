import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateAppIcons, createPngIcon } from './icon-generator.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const MODULE_ORDER = [
  'src/core/storage.js',
  'src/core/router-guard.js',
  'src/core/scroll-lock.js',
  'src/core/instagram.js',
  'src/core/tiktok.js',
  'src/core/youtube.js',
  'src/core/lock/willpower-lock.js',
  'src/core/index.js',
];

function stripImportsAndExports(source) {
  return source
    .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/^\s*export\s+(async\s+function|function|const|let|class)\s+/gm, '$1 ');
}

function buildRuntimeBundle() {
  const chunks = MODULE_ORDER.map((relPath) => {
    const abs = path.join(ROOT, relPath);
    const raw = fs.readFileSync(abs, 'utf8');
    return `// --- ${relPath} ---\n${stripImportsAndExports(raw).trim()}`;
  });

  return `(function () {\n  'use strict';\n\n${chunks.join(
    '\n\n'
  )}\n\n  bootOdakKalkan();\n})();\n`;
}

function buildUserscript(runtimeBundle) {
  const header = `// ==UserScript==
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

`;
  return header + runtimeBundle;
}

function buildMobileConfig(icons) {
  const clips = [
    {
      label: 'Instagram (Odak)',
      url: 'https://www.instagram.com/?variant=following',
      uuid: '4A1B8E10-7D21-4E2A-9F11-100000000001',
      id: 'com.odakkalkan.webclip.instagram',
      iconB64: icons.instagram.toString('base64'),
    },
    {
      label: 'YouTube (Odak)',
      url: 'https://m.youtube.com/feed/subscriptions',
      uuid: '4A1B8E10-7D21-4E2A-9F11-100000000002',
      id: 'com.odakkalkan.webclip.youtube',
      iconB64: icons.youtube.toString('base64'),
    },
    {
      label: 'TikTok (Odak)',
      url: 'https://www.tiktok.com/following',
      uuid: '4A1B8E10-7D21-4E2A-9F11-100000000003',
      id: 'com.odakkalkan.webclip.tiktok',
      iconB64: icons.tiktok.toString('base64'),
    },
    {
      label: 'Kalkan Ayarlari',
      url: 'https://www.instagram.com/?odak_ayarlar=1',
      uuid: '4A1B8E10-7D21-4E2A-9F11-100000000004',
      id: 'com.odakkalkan.webclip.settings',
      iconB64: icons.shield.toString('base64'),
    },
  ];

  const payloadItems = clips
    .map(
      (c) => `    <dict>
      <key>FullScreen</key>
      <false/>
      <key>Icon</key>
      <data>${c.iconB64}</data>
      <key>IgnoreManifestScope</key>
      <true/>
      <key>IsRemovable</key>
      <true/>
      <key>Label</key>
      <string>${c.label}</string>
      <key>PayloadDescription</key>
      <string>${c.label} Ana Ekran Kisayolu</string>
      <key>PayloadDisplayName</key>
      <string>${c.label}</string>
      <key>PayloadIdentifier</key>
      <string>${c.id}</string>
      <key>PayloadType</key>
      <string>com.apple.webClip.managed</string>
      <key>PayloadUUID</key>
      <string>${c.uuid}</string>
      <key>PayloadVersion</key>
      <integer>1</integer>
      <key>Precomposed</key>
      <true/>
      <key>URL</key>
      <string>${c.url}</string>
    </dict>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadContent</key>
  <array>
${payloadItems}
  </array>
  <key>PayloadDescription</key>
  <string>Instagram, YouTube ve TikTok icin Kesfetsiz / Reelssiz temiz Ana Ekran kisayollari ve Kalkan Ayarlari ikonu ekler.</string>
  <key>PayloadDisplayName</key>
  <string>OdakKalkan Ana Ekran Kisayollari</string>
  <key>PayloadIdentifier</key>
  <string>com.odakkalkan.profile.main</string>
  <key>PayloadRemovalDisallowed</key>
  <false/>
  <key>PayloadType</key>
  <string>Configuration</string>
  <key>PayloadUUID</key>
  <string>4A1B8E10-7D21-4E2A-9F11-100000000000</string>
  <key>PayloadVersion</key>
  <integer>1</integer>
</dict>
</plist>
`;
}

function buildSetupGuideHtml(userscriptContent, mobileConfigContent) {
  const userscriptB64 = Buffer.from(userscriptContent, 'utf8').toString('base64');
  const mobileConfigB64 = Buffer.from(mobileConfigContent, 'utf8').toString('base64');

  return `<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>OdakKalkan — iPhone Bilgisayarsız Kurulum Rehberi</title>
  <style>
    :root {
      color-scheme: dark;
      --bg: #090e1a;
      --card: #121b2e;
      --border: #1f2d47;
      --text: #f8fafc;
      --muted: #94a3b8;
      --accent: #10b981;
      --accent-dark: #052e16;
      --blue: #38bdf8;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px 16px 56px;
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      line-height: 1.55;
    }
    .wrap { max-width: 560px; margin: 0 auto; }
    .badge {
      display: inline-block;
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 700;
      background: rgba(16, 185, 129, 0.16);
      color: #34d399;
      border: 1px solid rgba(16, 185, 129, 0.35);
      margin-bottom: 10px;
    }
    h1 { font-size: 24px; margin: 0 0 8px; }
    p.lead { color: var(--muted); font-size: 14px; margin: 0 0 22px; }
    .step {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 18px;
      margin-bottom: 16px;
    }
    .step-num {
      font-size: 12px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--blue);
      margin-bottom: 4px;
    }
    .step h2 { font-size: 17px; margin: 0 0 10px; }
    .step ol, .step ul {
      margin: 0;
      padding-left: 20px;
      color: #cbd5e1;
      font-size: 14px;
    }
    .step li { margin-bottom: 8px; }
    .btn {
      display: block;
      width: 100%;
      text-align: center;
      padding: 13px 16px;
      border-radius: 12px;
      border: none;
      font-size: 14px;
      font-weight: 700;
      cursor: pointer;
      text-decoration: none;
      margin-top: 12px;
    }
    .btn-primary { background: var(--accent); color: var(--accent-dark); }
    .btn-secondary {
      background: #1e293b;
      color: var(--text);
      border: 1px solid #334155;
    }
    .url-box {
      background: #0b1120;
      border: 1px solid #263552;
      border-radius: 10px;
      padding: 10px 12px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px;
      color: #7dd3fc;
      word-break: break-all;
      margin: 6px 0 10px;
    }
  </style>
</head>
<body>
  <div class="wrap">
    <span class="badge">Bilgisayarsız · %100 Kendi Kodun · Sıfır Veri Takibi</span>
    <h1>OdakKalkan iPhone Kurulumu</h1>
    <p class="lead">
      Telefonundaki normal uygulamaları silmeden bildirim almaya devam edeceksin; ancak ikona tıkladığın salise Keşfet, Reels ve Shorts olmayan temiz ekran açılacak.
    </p>

    <div class="step">
      <div class="step-num">1. Adım (1 Dakika)</div>
      <h2>Filtre Dosyasını Safari'ye Ekle</h2>
      <ol>
        <li>App Store'dan ücretsiz ve açık kaynaklı <b>Userscripts</b> uygulamasını indir (hiçbir hesap istemez ve veri toplamaz).</li>
        <li>iPhone'da <b>Ayarlar → Uygulamalar → Safari → Genişletmeler → Userscripts</b> kısmına girip anahtarı aç ve izinleri <b>"İzin Ver"</b> yap.</li>
        <li>Aşağıdaki butona basıp kendi filtre dosyamızı (<code>odak-kalkan.user.js</code>) iPhone <b>Dosyalar</b> içindeki Userscripts klasörüne kaydet.</li>
      </ol>
      <button class="btn btn-primary" onclick="downloadB64('${userscriptB64}', 'odak-kalkan.user.js', 'text/javascript')">
        odak-kalkan.user.js Filtresini İndir
      </button>
    </div>

    <div class="step">
      <div class="step-num">2. Adım (30 Saniye)</div>
      <h2>Normal Uygulamaları Silmeden Otomatik Yönlendirme</h2>
      <p style="font-size:13px;color:#94a3b8;margin:0 0 10px;">
        Normal Instagram, YouTube ve TikTok bildirim göndermeye devam etsin ama tıkladığın an temiz ekrana atsın:
      </p>
      <ol>
        <li>iPhone'daki kendi <b>Kestirmeler (Shortcuts)</b> uygulamasını aç ve alttan <b>Otomasyon → + (Yeni Otomasyon)</b> seç.</li>
        <li>Listeden <b>Uygulama</b>'yı seç, <b>"Açıldığında"</b> ve <b>"Hemen Çalıştır"</b> işaretli olsun.</li>
        <li>Uygulama olarak <b>Instagram</b>'ı seç → İleri → <b>"URL'leri Aç"</b> işlemini ekle ve adres kutusuna şunu yapıştır:
          <div class="url-box">https://www.instagram.com/?variant=following</div>
        </li>
        <li>Aynı işlemi <b>YouTube</b> için yapıp şu adresi yapıştır:
          <div class="url-box">https://m.youtube.com/feed/subscriptions</div>
        </li>
        <li>Aynı işlemi <b>TikTok</b> için yapıp şu adresi yapıştır:
          <div class="url-box">https://www.tiktok.com/following</div>
        </li>
      </ol>
    </div>

    <div class="step">
      <div class="step-num">3. Adım (İsteğe Bağlı · Tek Dokunuş)</div>
      <h2>"Kalkan Ayarları" Ana Ekran İkonunu Ekle</h2>
      <p style="font-size:13px;color:#94a3b8;margin:0 0 10px;">
        Sosyal medyada gezerken aklını çelmesin diye ekranda hiçbir "Mola" düğmesi görünmez. 60 saniye bekleyip cümle yazarak <b>15 dakikalık mola</b> açmak için ayrı <b>Kalkan Ayarları</b> ikonunu Ana Ekranına ekleyebilirsin:
      </p>
      <button class="btn btn-secondary" onclick="downloadB64('${mobileConfigB64}', 'OdakKalkan.mobileconfig', 'application/x-apple-aspen-config')">
        Ana Ekran İkon Profilini İndir (.mobileconfig)
      </button>
      <p style="font-size:12px;color:#94a3b8;margin:10px 0 0;">
        Alternatif olarak Safari'de <code>https://www.instagram.com/?odak_ayarlar=1</code> adresini açıp <b>Paylaş → Ana Ekrana Ekle</b> (Web Uygulaması Olarak Aç seçeneğini kapatarak) diyerek de Kalkan Ayarları ikonunu oluşturabilirsin.
      </p>
    </div>
  </div>

  <script>
    function downloadB64(b64, filename, mime) {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 3000);
    }
  </script>
</body>
</html>
`;
}

function buildExtensionPackage(runtimeBundle, icons) {
  const extDir = path.join(ROOT, 'dist/extension');
  const iconsDir = path.join(extDir, 'icons');
  fs.mkdirSync(iconsDir, { recursive: true });
  fs.writeFileSync(path.join(iconsDir, 'icon-128.png'), icons.shield);

  const manifest = {
    manifest_version: 3,
    name: 'OdakKalkan - Anti-Doomscroll',
    version: '1.0.0',
    description:
      'Instagram, YouTube ve TikTok uzerinde Kesfet, Reels, Shorts ve algoritmik onerileri engeller.',
    permissions: ['storage'],
    host_permissions: [
      '*://*.instagram.com/*',
      '*://*.youtube.com/*',
      '*://*.tiktok.com/*',
    ],
    icons: {
      128: 'icons/icon-128.png',
    },
    content_scripts: [
      {
        matches: [
          '*://*.instagram.com/*',
          '*://*.youtube.com/*',
          '*://*.tiktok.com/*',
        ],
        js: ['content.js'],
        run_at: 'document_start',
      },
    ],
  };

  fs.writeFileSync(
    path.join(extDir, 'manifest.json'),
    JSON.stringify(manifest, null, 2),
    'utf8'
  );
  fs.writeFileSync(path.join(extDir, 'content.js'), runtimeBundle, 'utf8');
}

function buildIosWrapperTemplate() {
  const iconDir = path.join(
    ROOT,
    'ios-app/OdakKalkanApp/Assets.xcassets/AppIcon.appiconset'
  );
  fs.mkdirSync(iconDir, { recursive: true });
  const appIcon1024 = createPngIcon({
    size: 1024,
    bgTop: [16, 185, 129],
    bgBottom: [5, 150, 105],
    drawGlyph: (u, v) => {
      if (v < 0.22 || v > 0.80) return 0;
      const maxDx = v < 0.5 ? 0.24 : 0.24 * (1 - (v - 0.5) / 0.32);
      const dx = Math.abs(u - 0.5);
      if (dx <= maxDx && (dx >= maxDx - 0.055 || (v >= 0.22 && v <= 0.275))) return 1;
      if (Math.abs(v - (0.53 + (u - 0.46) * 0.9)) < 0.032 && u >= 0.39 && u <= 0.48) return 1;
      if (Math.abs(v - (0.55 - (u - 0.48) * 0.85)) < 0.032 && u >= 0.48 && u <= 0.62) return 1;
      return 0;
    },
  });
  fs.writeFileSync(path.join(iconDir, 'AppIcon.png'), appIcon1024);
}

function main() {
  const icons = generateAppIcons();
  const runtimeBundle = buildRuntimeBundle();
  const userscript = buildUserscript(runtimeBundle);
  const mobileConfig = buildMobileConfig(icons);
  const guideHtml = buildSetupGuideHtml(userscript, mobileConfig);

  const iphoneDir = path.join(ROOT, 'dist/iphone');
  fs.mkdirSync(iphoneDir, { recursive: true });

  fs.writeFileSync(path.join(iphoneDir, 'odak-kalkan.user.js'), userscript, 'utf8');
  fs.writeFileSync(path.join(iphoneDir, 'OdakKalkan.mobileconfig'), mobileConfig, 'utf8');
  fs.writeFileSync(path.join(iphoneDir, 'kurulum-rehberi.html'), guideHtml, 'utf8');

  buildExtensionPackage(runtimeBundle, icons);
  buildIosWrapperTemplate();

  console.log('Build tamamlandi:');
  console.log(' - dist/iphone/odak-kalkan.user.js');
  console.log(' - dist/iphone/OdakKalkan.mobileconfig');
  console.log(' - dist/iphone/kurulum-rehberi.html');
  console.log(' - dist/extension/manifest.json & content.js');
  console.log(' - ios-app/project.yml & OdakKalkanApp.swift');
}

main();
