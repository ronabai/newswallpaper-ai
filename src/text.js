// Text utilities: HTML stripping, Turkish-aware normalisation, tokenisation, keyword signals.

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', hellip: '…' };

export function stripHtml(s) {
  if (!s) return '';
  return String(s)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
      if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : ' '; }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

// Fold Turkish + accented chars to ASCII so "Erdoğan" (tr) and "Erdogan" (en) match.
export function fold(s) {
  return String(s)
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ş/g, 's').replace(/ö/g, 'o').replace(/ç/g, 'c')
    .normalize('NFD').replace(/[̀-ͯ]/g, '');
}

const STOP = new Set(`
a an the of to in on at for from by with and or but as is are was were be been has have had will would can could may might
this that these those it its into over after before about amid says said say new not no than more most up out how why what who when where which
his her their they he she we you our your them us us one two three year years day week news live update latest video watch
bir ve ile icin bu su o da de ki mi mu ne gibi daha en cok olan oldu olarak sonra once kadar uzere ise ama fakat veya hem her
yeni son dair gore karsi tum ilk iki uc bin yil gun hafta haber canli acikladi dedi soyledi icinde uzerine
chief head leader official officials government minister ministry warns warned report reports reported people country world international
national following follows led threat according month told also first time against amid while during under could should
january february march april may june july august september october november december monday tuesday wednesday thursday friday saturday sunday
ocak subat mart nisan mayis haziran temmuz agustos eylul ekim kasim aralik pazartesi sali carsamba persembe cuma cumartesi pazar
bakan bakani bakanligi hukumet ulke dunya uluslararasi aciklama iddia kisi yetkili baskani uyari
`.split(/\s+/).filter(Boolean));

export function tokens(s) {
  return fold(s)
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    // pure numbers (dates, counts) are not event identifiers
    .filter((t) => t.length >= 3 && !STOP.has(t) && !/^\d+$/.test(t));
}

export function tokenSet(s) { return new Set(tokens(s)); }

// Signal keywords (folded form). Used only for cheap pre-scoring and the no-API heuristic mode.
export const SIGNALS = {
  death: ['dies', 'died', 'death', 'dead', 'passed away', 'killed', 'olum', 'oldu', 'hayatini kaybetti', 'vefat', 'yasamini yitirdi', 'cenaze'],
  disaster: ['earthquake', 'quake', 'tsunami', 'hurricane', 'typhoon', 'cyclone', 'flood', 'wildfire', 'eruption', 'volcano', 'deprem', 'sel', 'yangin', 'kasirga', 'yanardag', 'tsunami', 'afet'],
  war: ['war', 'invasion', 'invade', 'missile', 'airstrike', 'strikes', 'ceasefire', 'troops', 'attack', 'savas', 'isgal', 'fuze', 'hava saldirisi', 'ateskes', 'saldiri', 'catisma'],
  politics: ['election', 'elected', 'resigns', 'resignation', 'coup', 'impeach', 'referendum', 'president', 'prime minister', 'parliament', 'secim', 'istifa', 'darbe', 'referandum', 'cumhurbaskani', 'basbakan', 'meclis'],
  economy: ['crash', 'recession', 'inflation', 'interest rate', 'central bank', 'default', 'bankrupt', 'tariff', 'markets', 'stocks', 'kriz', 'resesyon', 'enflasyon', 'faiz', 'merkez bankasi', 'iflas', 'borsa', 'gumruk'],
  science: ['discovery', 'breakthrough', 'scientists', 'study finds', 'vaccine', 'cure', 'fusion', 'quantum', 'artificial intelligence', 'kesif', 'bulus', 'bilim insanlari', 'asi', 'tedavi', 'yapay zeka'],
  space: ['nasa', 'spacex', 'launch', 'moon', 'mars', 'orbit', 'astronaut', 'telescope', 'artemis', 'esa', 'uzay', 'firlatma', 'astronot', 'teleskop', 'yorunge'],
  historic: ['historic', 'first ever', 'first time', 'record', 'landmark', 'unprecedented', 'tarihi', 'ilk kez', 'rekor', 'benzeri gorulmemis'],
};

export function signalHits(text) {
  const t = ' ' + fold(text).replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ') + ' ';
  const hits = {};
  for (const [k, words] of Object.entries(SIGNALS)) {
    const n = words.filter((w) => t.includes(' ' + w + ' ') || (w.length > 5 && t.includes(' ' + w))).length;
    if (n) hits[k] = n;
  }
  return hits;
}

export function truncate(s, n) { s = String(s || ''); return s.length <= n ? s : s.slice(0, n - 1).trimEnd() + '…'; }

// Proper-noun extraction for photo lookup when no AI is available.
// Takes capitalised word sequences from English titles/summaries and keeps those that several
// articles agree on (a single headline's capitalisation is not enough evidence).
const CAP_STOP = new Set(['The', 'A', 'An', 'In', 'On', 'At', 'For', 'From', 'By', 'With', 'And', 'Or', 'But', 'As', 'Of', 'To', 'After', 'Before',
  'Watch', 'Live', 'What', 'Why', 'How', 'Who', 'When', 'Where', 'Breaking', 'Update', 'News', 'Video', 'Photos', 'Analysis', 'Opinion',
  'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday', 'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December', 'He', 'She', 'It', 'They', 'We', 'His', 'Her', 'Their', 'This', 'That']);

export function extractEntities(articles, max = 3) {
  const counts = new Map();
  const en = articles.filter((a) => a.lang === 'en');
  const isCap = (w) => /^[A-Z][\p{L}'’.-]*$/u.test(w) || /^[A-Z]{2,}$/.test(w);
  // Title Case headlines ("NASA's Artemis Astronauts Land on the Moon") carry no proper-noun signal
  const sentencesOf = (a) => {
    const tw = a.title.split(/\s+/).filter((w) => w.length > 3);
    const titleCase = tw.length >= 3 && tw.filter((w) => /^[A-Z]/.test(w)).length / tw.length >= 0.7;
    return `${titleCase ? '' : a.title}. ${a.summary || ''}`.split(/[.:;!?"“”‘’()[\]|–—-]\s*/)
      .map((part) => part.replace(/['’]s\b/g, '').split(/[\s,]+/).filter(Boolean));
  };
  // Words capitalised in the MIDDLE of a sentence somewhere in this cluster are proper nouns,
  // so they also count when they start a sentence ("Artemis crew lands ...").
  const midCaps = new Set();
  for (const a of en) for (const words of sentencesOf(a)) words.forEach((w, i) => { if (i > 0 && isCap(w) && !CAP_STOP.has(w)) midCaps.add(w); });

  for (const a of en) {
    const seen = new Set();
    for (const words of sentencesOf(a)) {
      let run = [], runStart = -1;
      const flush = () => {
        while (run.length && CAP_STOP.has(run[0])) { run.shift(); runStart++; }
        // A single capitalised word at the start of a sentence is just sentence case ("Human remains found")
        const sentenceCase = runStart === 0 && run.length === 1 && !midCaps.has(run[0]);
        if (run.length && !sentenceCase && run.length <= 4 && run.join(' ').length >= 3) seen.add(run.join(' '));
        run = []; runStart = -1;
      };
      words.forEach((w, i) => {
        const cap = isCap(w);
        const joiner = /^(of|de|del|da|la|van|von|al|bin|ibn)$/.test(w) && run.length && /^[A-Z]/.test(words[i + 1] || '');
        if ((cap && !(i === 0 && CAP_STOP.has(w))) || joiner) { if (!run.length) runStart = i; run.push(w); } else flush();
      });
      flush();
    }
    for (const e of seen) counts.set(e, (counts.get(e) || 0) + 1);
  }
  const need = en.length >= 2 ? 2 : 1;
  return [...counts.entries()]
    .filter(([e, n]) => n >= need && !(n === 1 && !e.includes(' ')))
    .sort((a, b) => b[1] - a[1] || b[0].split(' ').length - a[0].split(' ').length)
    .map(([e]) => e)
    // drop entities contained in a longer kept one ("Buffett" vs "Warren Buffett")
    .filter((e, i, arr) => !arr.some((o, j) => j !== i && o.length > e.length && o.includes(e)))
    .slice(0, max);
}

export const DEFAULT_IMAGE_TERMS = {
  world: ['world map globe'], turkey: ['Istanbul skyline'], economy: ['stock exchange trading'], science: ['science laboratory'],
  space: ['night sky stars'], politics: ['parliament building'], disaster: ['storm clouds'], historic: ['historic monument'],
};
