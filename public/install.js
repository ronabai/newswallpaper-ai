// Install page: reads install.json (written by the static build or served by the API) and wires the iCloud link.
const $ = (id) => document.getElementById(id);
const TZ = 'Europe/Istanbul';
// Only genuine iCloud shortcut links are accepted (no arbitrary redirects).
const ICLOUD = /^https:\/\/www\.icloud\.com\/shortcuts\/[A-Za-z0-9]{20,64}\/?$/;

function tick() {
  const d = new Date();
  $('pTime').textContent = new Intl.DateTimeFormat('tr-TR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(d);
  $('pDate').textContent = new Intl.DateTimeFormat('tr-TR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' }).format(d);
}
tick(); setInterval(tick, 15000);

const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
if (!isIOS) { $('notIphone').classList.remove('hidden'); $('pageUrl').textContent = location.href; }

// ---- Push notifications (iOS 16.4+: only from the Home Screen web app)
const standalone = window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
const pushSupported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const b64uToBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

async function setupPush(pushUrl) {
  const msg = (t) => { $('nMsg').textContent = t; };
  const show = (id) => { for (const x of ['nAddHome', 'nEnable', 'nOn']) $(x).classList.toggle('hidden', x !== id); };
  if (!pushUrl) { $('notifyStep').classList.add('hidden'); return; }
  if (isIOS && !standalone) { show('nAddHome'); return; }
  if (!pushSupported) { show(null); msg('Bu tarayıcı bildirimleri desteklemiyor. iPhone\'da iOS 16.4 veya sonrası gerekir.'); return; }
  const reg = await navigator.serviceWorker.register('sw.js');
  const current = await reg.pushManager.getSubscription();
  show(current && Notification.permission === 'granted' ? 'nOn' : 'nEnable');

  $('nEnable').onclick = async () => {
    try {
      msg('');
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { msg('İzin verilmedi. Ayarlar → Bildirimler → NewsWallpaper bölümünden açabilirsiniz.'); return; }
      const { publicKey } = await (await fetch(`${pushUrl}/vapid`)).json();
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(publicKey) });
      const r = await fetch(`${pushUrl}/subscribe`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(sub) });
      if (!r.ok) throw new Error(`Kayıt başarısız (${r.status})`);
      show('nOn'); msg('');
    } catch (e) { msg(`Bildirimler açılamadı: ${e.message}`); }
  };
  $('nTest').onclick = async () => {
    const sub = await reg.pushManager.getSubscription();
    if (!sub) { show('nEnable'); return; }
    const r = await fetch(`${pushUrl}/test`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) });
    msg(r.ok ? 'Test bildirimi gönderildi; birkaç saniye içinde gelmeli.' : r.status === 429 ? 'Biraz bekleyip tekrar deneyin.' : `Gönderilemedi (${r.status}).`);
  };
  $('nOff').onclick = async () => {
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      await fetch(`${pushUrl}/unsubscribe`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => {});
      await sub.unsubscribe();
    }
    show('nEnable'); msg('Bildirimler kapatıldı.');
  };
}

// No shared iCloud link yet: let the user build the 2-action shortcut themselves.
function showManual(url) {
  $('imgUrl').textContent = url;
  $('manual').classList.remove('hidden');
  const btn = $('copyBtn');
  btn.onclick = async () => {
    try { await navigator.clipboard.writeText(url); }
    catch {
      const r = document.createRange(); r.selectNodeContents($('imgUrl'));
      const s = getSelection(); s.removeAllRanges(); s.addRange(r); document.execCommand('copy');
    }
    btn.textContent = 'Kopyalandı ✓';
  };
}

try {
  const info = await (await fetch('install.json', { cache: 'no-store' })).json();
  // "Günün 5 haberi" (Photo Shuffle) appears only once its shared shortcut exists.
  if (info.shortcutTopUrl && ICLOUD.test(info.shortcutTopUrl)) {
    $('addTopBtn').href = info.shortcutTopUrl;
    $('topOption').classList.remove('hidden');
  }
  if (info.shortcutUrl && ICLOUD.test(info.shortcutUrl)) {
    $('addBtn').href = info.shortcutUrl;
    $('addBtn').classList.remove('hidden');
  } else if (info.previewUrl) {
    showManual(new URL(info.previewUrl.split('?')[0], location.href).href);
  } else {
    $('notReady').classList.remove('hidden');
  }
  setupPush(info.pushUrl).catch((e) => { $('nMsg').textContent = `Bildirim kurulumu başarısız: ${e.message}`; });
  if (info.previewUrl) {
    const img = $('preview');
    img.onload = () => img.classList.remove('hidden');
    img.src = info.previewUrl;
    if (info.headline) $('previewCaption').textContent = `Bugün: ${info.headline}`;
  }
} catch {
  $('notReady').classList.remove('hidden');
}
