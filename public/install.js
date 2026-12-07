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
  if (info.previewUrl) {
    const img = $('preview');
    img.onload = () => img.classList.remove('hidden');
    img.src = info.previewUrl;
    if (info.headline) $('previewCaption').textContent = `Bugün: ${info.headline}`;
  }
} catch {
  $('notReady').classList.remove('hidden');
}
