// NewsWallpaper AI admin panel. All server data (incl. news text) is inserted with textContent — never innerHTML.
const $ = (id) => document.getElementById(id);
const CAT = { world: 'Dünya', turkey: 'Türkiye', economy: 'Ekonomi', science: 'Bilim ve Teknoloji', space: 'Uzay', politics: 'Siyaset', disaster: 'Doğal Afet', historic: 'Tarihî Gelişme' };
const TZ = 'Europe/Istanbul';
let state = null;
let activeTab = null;
let pollTimer = null;
// Static mode (GitHub Pages): read-only, data comes from data.json; changes are made via GitHub Actions.
const STATIC = document.documentElement.dataset.mode === 'static';
let snapshot = null;
const imgSrc = (id) => (STATIC ? `images/${encodeURIComponent(id)}.jpg` : `/media/${encodeURIComponent(id)}.jpg`);

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v; // CSSOM: allowed under strict CSP
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}

async function staticApi(path, opts) {
  if (opts.method && opts.method !== 'GET') throw new Error('Statik mod: değişiklikler GitHub Actions → Run workflow ile yapılır');
  if (!snapshot) snapshot = await (await fetch('data.json', { cache: 'no-store' })).json();
  const s = snapshot;
  const map = {
    '/api/auth/me': () => ({ authed: true }),
    '/api/admin/state': () => ({ current: s.current, settings: s.settings, running: false, nextRun: s.nextRun, lastRun: s.runs[0], lastAck: null, mode: s.mode,
      costs: s.costs, sources: s.sources, repoUrl: s.repoUrl, shortcut: { endpoint: new URL('latest.json', location.href).href, tokenRequired: false } }),
    '/api/admin/candidates': () => s.candidates,
    '/api/admin/history': () => s.history,
    '/api/admin/costs': () => s.costs,
    '/api/admin/runs': () => s.runs,
    '/api/admin/logs': () => s.logs,
  };
  if (!map[path]) throw new Error('Bilinmeyen veri: ' + path);
  return map[path]();
}

/** In static mode, explain how to do an action and open the workflow page. */
function workflowHint(what) {
  toast(`GitHub → Actions → NewsWallpaper → Run workflow: ${what}`);
  if (state?.repoUrl) window.open(`${state.repoUrl}/actions/workflows/newswallpaper.yml`, '_blank', 'noopener');
}

async function api(path, opts = {}) {
  if (STATIC) return staticApi(path, opts);
  const res = await fetch(path, { ...opts, headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) }, credentials: 'same-origin' });
  if (res.status === 401 && !path.startsWith('/api/auth')) { showLogin(); throw new Error('Oturum gerekli'); }
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
  return data;
}

function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 3200); }
const fmt = (iso, opts = { dateStyle: 'medium', timeStyle: 'short' }) => (iso ? new Intl.DateTimeFormat('tr-TR', { timeZone: TZ, ...opts }).format(new Date(iso)) : '–');
const usd = (n) => `$${Number(n || 0).toFixed(n < 0.1 ? 4 : 2)}`;
const safeUrl = (u) => (/^https?:\/\//.test(u || '') ? u : '#');

function showLogin() { $('app').classList.add('hidden'); $('login').classList.remove('hidden'); $('password').focus(); clearInterval(pollTimer); }
function showApp() { $('login').classList.add('hidden'); $('app').classList.remove('hidden'); }

// ---------------------------------------------------------------- hero
function tickClock() {
  const d = new Date();
  $('clockTime').textContent = new Intl.DateTimeFormat('tr-TR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(d);
  $('clockDate').textContent = new Intl.DateTimeFormat('tr-TR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' }).format(d);
}

function renderHero() {
  const s = state;
  const badge = $('modeBadge');
  const label = { openai: 'CANLI · OpenAI', cloudflare: 'ÜCRETSİZ · Cloudflare AI', none: 'SEZGİSEL MOD' }[s.mode.provider || (s.mode.mock ? 'none' : 'openai')];
  badge.textContent = (STATIC ? 'STATİK · ' : '') + label;
  badge.className = 'badge ' + (s.mode.mock ? 'mock' : 'live');

  const cur = s.current;
  $('wallpaper').classList.toggle('hidden', !cur);
  $('noWallpaper').classList.toggle('hidden', Boolean(cur));
  if (cur) {
    if ($('wallpaper').dataset.id !== cur.image.id) { $('wallpaper').src = imgSrc(cur.image.id); $('wallpaper').dataset.id = cur.image.id; }
    const e = cur.event;
    $('storyMeta').textContent = `${CAT[e.category] || 'Gündem'} · ${fmt(cur.selection?.selected_at, { dateStyle: 'long' })} · ${cur.selection?.mode === 'manual' ? 'Manuel seçim' : 'Otomatik seçim'}`;
    $('headline').textContent = e.headline_tr;
    $('summary').textContent = e.summary_tr || '';
    const warns = [];
    if (cur.image.source_type === 'abstract') warns.push('Soyut tasarım kullanıldı (uygun fotoğraf ya da AI görsel yoktu).');
    if (e.analysis_mode === 'heuristic') warns.push('Puanlar sezgisel (anahtar kelime) analizle hesaplandı, AI analizi kullanılmadı.');
    if (e.claim_status === 'reported') warns.push('Tek kaynaklı habere dayanıyor: “bildirildi” olarak işaretlendi.');
    $('warn').textContent = warns.join(' ');
    $('warn').classList.toggle('hidden', !warns.length);
    $('scoreVal').textContent = Math.round(e.final_score ?? 0);
    $('ringFg').style.strokeDashoffset = String(327 - 327 * (e.final_score || 0) / 100);
    const parts = [['Küresel etki', e.global_impact, 30], ['Haber değeri', e.news_value, 25], ['Güvenilirlik', e.credibility, 20], ['Tarihsel önem', e.historical, 15], ['Güncellik', e.recency, 10]];
    $('breakdown').replaceChildren(...parts.map(([l, v, w]) => h('div', { class: 'bar', title: `Ağırlık %${w}` }, h('span', {}, l), h('div', { class: 'track' }, h('div', { class: 'fill', style: `width:${Math.round(v || 0)}%` })), h('b', {}, Math.round(v || 0)))));
    const seen = new Set();
    $('sources').replaceChildren(...e.articles.filter((a) => !seen.has(a.org) && seen.add(a.org)).map((a) => h('a', { class: 'chip', href: safeUrl(a.url), target: '_blank', rel: 'noopener noreferrer' }, a.org)));
    $('updated').textContent = fmt(cur.selection?.selected_at);
    const im = cur.image;
    const credit = $('credit');
    if (im.source_type === 'stock') {
      credit.replaceChildren(`${im.representative ? 'Temsilî görsel' : 'Arşiv fotoğrafı'}: ${im.credit || ''} · `,
        im.license_url ? h('a', { href: safeUrl(im.license_url), target: '_blank', rel: 'noopener noreferrer' }, im.license) : (im.license || ''),
        ...(im.source_url ? [' · ', h('a', { href: safeUrl(im.source_url), target: '_blank', rel: 'noopener noreferrer' }, 'kaynak')] : []));
    } else credit.textContent = im.source_type === 'ai' ? 'Görsel yapay zekâ ile üretilmiştir.' : 'Soyut tasarım.';
    credit.classList.remove('hidden');
  } else {
    $('storyMeta').textContent = 'Henüz seçilmiş haber yok';
    $('headline').textContent = 'Günün gelişmesi bekleniyor';
    $('summary').textContent = 'Sistem 07.00, 12.00 ve 18.00’de (İstanbul) haberleri tarar; önem eşiğini geçen bir gelişme bulduğunda duvar kâğıdını üretir.';
    $('warn').classList.add('hidden'); $('breakdown').replaceChildren(); $('sources').replaceChildren(); $('scoreVal').textContent = '–';
  }
  $('nextRun').textContent = s.nextRun ? fmt(s.nextRun, { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : 'Kapalı';
  $('costToday').textContent = s.mode.provider === 'cloudflare'
    ? `${usd(s.costs.today)} · ${Math.round(s.costs.neuronsToday || 0)}/${s.costs.neuronLimit} neuron`
    : `${usd(s.costs.today)} / ${usd(s.costs.budget)}`;
  $('lastAck').textContent = s.lastAck ? fmt(s.lastAck.ts, { dateStyle: 'short', timeStyle: 'short' }) : 'Henüz yok';
  $('autoToggle').checked = Boolean(s.settings.auto_select_enabled);
  $('runNow').disabled = s.running;
  $('runNow').textContent = s.running ? 'Kontrol ediliyor…' : 'Şimdi kontrol et';
  const lr = s.lastRun;
  $('runStatus').textContent = s.running ? 'Haberler toplanıyor ve analiz ediliyor…' : lr ? `Son kontrol ${fmt(lr.finished_at || lr.started_at, { timeStyle: 'short' })}: ${lr.message || lr.status}` : '';
}

async function refresh() {
  state = await api('/api/admin/state');
  renderHero();
  if (state.running) schedulePoll(3000); else schedulePoll(60000);
}
function schedulePoll(ms) { clearTimeout(pollTimer); pollTimer = setTimeout(async () => { const was = state?.running; await refresh().catch(() => {}); if (was && !state.running && activeTab) openTab(activeTab); }, ms); }

// ---------------------------------------------------------------- tabs
const TABS = {
  async candidates(el) {
    const d = await api('/api/admin/candidates');
    if (!d.run) return el.append(h('p', { class: 'muted' }, 'Henüz kontrol çalıştırılmadı.'));
    el.append(h('p', { class: 'muted' }, `Son analiz: ${fmt(d.run.started_at)} · ${d.run.articles_fetched} haber, ${d.run.events_count} olay. Ayrıntılı değerlendirilen en önemli adaylar:`));
    const curEvent = state.current?.event?.id;
    el.append(h('div', { class: 'list' }, d.events.map((e) => h('div', { class: 'row' },
      h('div', { class: 'num' }, Math.round(e.final_score ?? 0)),
      h('div', {},
        h('div', { class: 'title' }, e.headline_tr || e.title),
        h('div', { class: 'sub' }, `${CAT[e.category] || ''} · ${e.orgs.join(', ')} · ${e.articles.length} haber · `,
          e.eligible ? h('span', { class: 'yes' }, 'Uygun') : h('span', { class: 'no' }, e.ineligible_reason || 'Uygun değil'),
          e.analysis_mode === 'heuristic' ? ' · sezgisel' : ' · AI')),
      h('div', {}, e.id === curEvent ? h('span', { class: 'badge live' }, 'Güncel') : h('button', { class: 'btn small', onclick: (ev) => selectEvent(e, ev.target) }, 'Seç ve üret'))))));
  },
  async history(el) {
    const d = await api('/api/admin/history');
    el.append(h('h3', {}, 'Görsel geçmişi'));
    if (!d.images.length) el.append(h('p', { class: 'muted' }, 'Henüz görsel yok.'));
    el.append(h('div', { class: 'grid' }, d.images.map((i) => h('div', { class: 'thumb' },
      h('img', { src: imgSrc(i.id), loading: 'lazy', alt: '' }),
      h('div', { class: 'meta' }, h('b', {}, i.headline_tr || ''), `${fmt(i.created_at, { dateStyle: 'short', timeStyle: 'short' })} · ${i.mock ? 'mock' : usd(i.cost_usd)}`,
        state.current?.image?.id === i.id ? h('span', { class: 'badge live' }, 'Güncel') : h('button', { class: 'btn small', onclick: () => activate(i.id) }, 'Etkinleştir'))))));
    el.append(h('h3', { style: 'margin-top:28px' }, 'Haber geçmişi'));
    el.append(h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Tarih'), h('th', {}, 'Haber'), h('th', {}, 'Puan'), h('th', {}, 'Mod'))),
      h('tbody', {}, d.selections.map((s) => h('tr', {}, h('td', {}, fmt(s.selected_at, { dateStyle: 'short', timeStyle: 'short' })), h('td', {}, s.headline_tr || ''), h('td', {}, Math.round(s.score ?? 0)), h('td', {}, s.mode === 'manual' ? 'Manuel' : 'Otomatik'))))));
  },
  async costs(el) {
    const d = await api('/api/admin/costs');
    const pct = Math.min(100, (d.today / Math.max(d.budget, 0.0001)) * 100);
    const total = d.byDay.reduce((s, x) => s + x.cost, 0);
    el.append(h('div', { class: 'cards' },
      h('div', { class: 'card' }, h('h3', {}, 'Bugün'), h('div', { class: 'big' }, usd(d.today)), h('div', { class: 'muted' }, `Limit ${usd(d.budget)}`), h('div', { class: 'meter' }, h('div', { style: `width:${pct}%` }))),
      h('div', { class: 'card' }, h('h3', {}, 'Son 30 gün'), h('div', { class: 'big' }, usd(total)), h('div', { class: 'muted' }, `${d.byDay.reduce((s, x) => s + x.calls, 0)} API çağrısı · ${d.byDay.reduce((s, x) => s + x.images, 0)} görsel`)),
      h('div', { class: 'card' }, h('h3', {}, 'Günlük harcama'), (() => { const days = [...d.byDay].reverse(); const max = Math.max(0.0001, ...days.map((x) => x.cost)); return h('div', { class: 'bars' }, days.map((x) => h('div', { title: `${x.day}: ${usd(x.cost)}`, style: `height:${(x.cost / max) * 100}%` }))); })())));
    el.append(h('table', {}, h('thead', {}, h('tr', {}, ['Tür', 'Model', 'Çağrı', 'Girdi token', 'Çıktı token', 'Neuron', 'Maliyet'].map((t) => h('th', {}, t)))),
      h('tbody', {}, d.byKind.map((r) => h('tr', {}, h('td', {}, r.kind), h('td', {}, r.model), h('td', {}, r.calls), h('td', {}, r.input_tokens), h('td', {}, r.output_tokens), h('td', {}, r.units ?? 0), h('td', {}, usd(r.cost)))))));
    if (!d.byKind.length) el.append(h('p', { class: 'muted' }, state.mode.mock ? 'MOCK modda API çağrısı yapılmaz, maliyet oluşmaz.' : 'Henüz API kullanımı yok.'));
  },
  async settings(el) {
    const s = state.settings;
    const num = (key, label, hint, step = 1) => h('label', {}, label, h('small', {}, hint), h('input', { type: 'number', id: `set_${key}`, value: s[key], step }));
    el.append(h('form', { class: 'form', onsubmit: saveSettings },
      num('importance_threshold', 'Önem eşiği (0-100)', 'Bu puanın altındaki gelişmeler duvar kâğıdını değiştirmez.'),
      num('daily_budget_usd', 'Günlük maksimum harcama (USD)', 'Aşılacaksa AI çağrısı yapılmaz.', 0.05),
      num('replace_margin', 'Değiştirme marjı', 'Yeni haber, mevcut olandan en az bu kadar puan yüksek olmalı.'),
      num('score_decay_per_hour', 'Saatlik puan azalması', 'Mevcut haberin puanı zamanla bu hızla eskir.', 0.1),
      h('button', { class: 'btn primary', type: 'submit' }, 'Kaydet')));
    el.append(h('div', { class: 'cards', style: 'margin-top:28px' },
      h('div', { class: 'card' }, h('h3', {}, 'iPhone Kestirme adresi'), h('code', {}, state.shortcut.endpoint), h('p', { class: 'muted' }, state.shortcut.tokenRequired ? 'SHORTCUT_TOKEN gerekli (?token=…)' : 'Token yok (herkese açık)')),
      h('div', { class: 'card' }, h('h3', {}, 'Sistem'), h('div', { class: 'muted' }, `Analiz: ${state.mode.analysisModel}`, h('br'), `Görsel kaynağı: ${state.mode.imageSource}`, h('br'), `AI görsel: ${state.mode.imageModel}`, h('br'), `Depolama: ${state.mode.storage}`, h('br'), `Zamanlama: ${state.mode.schedule} (${state.mode.timezone})`)),
      h('div', { class: 'card' }, h('h3', {}, 'Kaynaklar'), h('div', { class: 'muted' }, state.sources.map((x) => h('div', {}, `${x.disabled ? '○' : '●'} ${x.name}${x.note ? ' — ' + x.note : ''}`))))));
  },
  async logs(el) {
    const [runs, logs] = await Promise.all([api('/api/admin/runs'), api('/api/admin/logs')]);
    el.append(h('h3', {}, 'Kontroller'));
    el.append(h('table', {}, h('tbody', {}, runs.map((r) => h('tr', {}, h('td', {}, fmt(r.started_at, { dateStyle: 'short', timeStyle: 'short' })), h('td', {}, r.trigger), h('td', { class: r.status === 'error' ? 'no' : '' }, r.status), h('td', {}, r.message || ''))))));
    el.append(h('h3', { style: 'margin-top:28px' }, 'Uyarı ve hatalar'));
    if (!logs.length) el.append(h('p', { class: 'muted' }, 'Kayıt yok.'));
    el.append(h('table', {}, h('tbody', {}, logs.map((l) => h('tr', {}, h('td', {}, fmt(l.ts, { dateStyle: 'short', timeStyle: 'short' })), h('td', { class: l.level === 'error' ? 'no' : '' }, l.level), h('td', {}, l.scope), h('td', { title: l.detail || '' }, l.message))))));
  },
};

async function openTab(name) {
  activeTab = name;
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  const el = h('div');
  try { await TABS[name](el); } catch (e) { el.append(h('p', { class: 'error' }, e.message)); }
  $('panel').replaceChildren(el);
}

// ---------------------------------------------------------------- actions
async function selectEvent(e, btn) {
  if (STATIC) return workflowHint(`action = select, target = ${e.id}`);
  btn.disabled = true; btn.textContent = 'Üretiliyor…';
  try { const r = await api(`/api/admin/events/${e.id}/select`, { method: 'POST', body: '{}' }); toast(r.generated ? 'Yeni duvar kâğıdı üretildi' : 'Mevcut görsel etkinleştirildi'); await refresh(); openTab('candidates'); }
  catch (err) { toast(err.message); btn.disabled = false; btn.textContent = 'Seç ve üret'; }
}
async function activate(id) { if (STATIC) return workflowHint(`action = activate, target = ${id}`); try { await api(`/api/admin/images/${encodeURIComponent(id)}/activate`, { method: 'POST', body: '{}' }); toast('Duvar kâğıdı etkinleştirildi'); await refresh(); openTab('history'); } catch (e) { toast(e.message); } }
async function saveSettings(ev) {
  ev.preventDefault();
  if (STATIC) return toast('Statik modda ayarlar depodaki Variables (IMPORTANCE_THRESHOLD vb.) ile değiştirilir.');
  const body = {};
  for (const k of ['importance_threshold', 'daily_budget_usd', 'replace_margin', 'score_decay_per_hour']) body[k] = Number($(`set_${k}`).value);
  try { state.settings = await api('/api/admin/settings', { method: 'PUT', body: JSON.stringify(body) }); toast('Ayarlar kaydedildi'); } catch (e) { toast(e.message); }
}

$('loginForm').addEventListener('submit', async (ev) => {
  ev.preventDefault(); $('loginError').textContent = '';
  try { await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ password: $('password').value }) }); $('password').value = ''; await boot(); }
  catch (e) { $('loginError').textContent = e.message; }
});
$('logout').addEventListener('click', async () => { await api('/api/auth/logout', { method: 'POST', body: '{}' }); showLogin(); });
$('runNow').addEventListener('click', async () => { if (STATIC) return workflowHint('action = check'); try { await api('/api/admin/run', { method: 'POST', body: '{}' }); toast('Kontrol başlatıldı'); await refresh(); } catch (e) { toast(e.message); } });
$('autoToggle').addEventListener('change', async (ev) => {
  if (STATIC) { ev.target.checked = !ev.target.checked; return workflowHint(`action = ${ev.target.checked ? 'auto_off' : 'auto_on'}`); }
  try { state.settings = await api('/api/admin/settings', { method: 'PUT', body: JSON.stringify({ auto_select_enabled: ev.target.checked }) }); toast(ev.target.checked ? 'Otomatik seçim açık' : 'Otomatik seçim kapalı'); }
  catch (e) { ev.target.checked = !ev.target.checked; toast(e.message); }
});
document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => openTab(b.dataset.tab)));

async function boot() {
  const me = await api('/api/auth/me');
  if (!me.authed) return showLogin();
  showApp(); tickClock(); setInterval(tickClock, 15000);
  if (STATIC) $('logout').classList.add('hidden');
  await refresh();
}
boot();
