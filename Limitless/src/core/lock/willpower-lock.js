import { BREAK_DURATION_MS } from '../storage.js';

export const WAIT_SECONDS = 60;

// Clean Turkish mindfulness sentences with NO apostrophes/quotes so iOS smart-punctuation never causes false mismatches
export const CHALLENGE_SENTENCES = [
  'Zamanimi algoritmalara degil kendi sectigim hedeflere harcamayi seciyorum',
  'Kisa videolarin sahte dopamini yerine gercek hayatima odaklanmayi seciyorum',
  'Dikkatim benim en degerli hazinemdir ve kontrolu tamamen kendi elimde tutuyorum',
  'Sonsuz kaydirma tuzagina dusmeden sadece ihtiyacim olana bakip cikacagim',
  'Telefon ekraninda kaybolmak yerine bugun kendim icin faydali bir adim atiyorum',
  'Algoritmanin benim yerime ne izleyecegime karar vermesine izin vermiyorum',
  'Bu on bes dakikalik molayi bilincli kullaniyorum ve sure bitince duracagim',
  'Gercek dinlenme ekrani asagi kaydirmak degil zihnimi sakinlestirmektir',
];

export function isSettingsUrl(urlStr) {
  try {
    const u = new URL(urlStr);
    return u.searchParams.get('odak_ayarlar') === '1';
  } catch (_) {
    return false;
  }
}

export function generateChallengePhrase(rng = Math.random) {
  const index = Math.floor(rng() * CHALLENGE_SENTENCES.length) % CHALLENGE_SENTENCES.length;
  const sentence = CHALLENGE_SENTENCES[index];
  const code = String(Math.floor(1000 + rng() * 9000));
  return `${sentence} ${code}`;
}

/**
 * Pure state machine for the 60-second + exact-sentence willpower lock,
 * enabling deterministic unit tests as well as DOM binding.
 */
export function createWillpowerChallengeMachine({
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
export function mountSettingsPageIfRequested({ storage, win = window, doc = document }) {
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
