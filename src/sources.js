// News sources. Only public RSS/Atom feeds that the publishers themselves offer for syndication.
// We store title + short summary + link only (no full text), and always link back to the original.
// credibility: 0-100 editorial reliability weight. official: government / scientific body (counts as
// an official confirmation for sensitive topics).

export const SOURCES = [
  { id: 'bbc-world', org: 'BBC', name: 'BBC News', url: 'https://feeds.bbci.co.uk/news/world/rss.xml', lang: 'en', region: 'world', category: 'world', credibility: 90 },
  { id: 'bbc-business', org: 'BBC', name: 'BBC News', url: 'https://feeds.bbci.co.uk/news/business/rss.xml', lang: 'en', region: 'world', category: 'economy', credibility: 90 },
  { id: 'bbc-science', org: 'BBC', name: 'BBC News', url: 'https://feeds.bbci.co.uk/news/science_and_environment/rss.xml', lang: 'en', region: 'world', category: 'science', credibility: 90 },
  { id: 'coindesk', org: 'CoinDesk', name: 'CoinDesk', url: 'https://www.coindesk.com/arc/outboundfeeds/rss/', lang: 'en', region: 'world', category: 'economy', credibility: 75 },
  { id: 'bbc-turkce', org: 'BBC', name: 'BBC Türkçe', url: 'https://feeds.bbci.co.uk/turkce/rss.xml', lang: 'tr', region: 'tr', category: 'turkey', credibility: 90 },
  { id: 'dw-en', org: 'DW', name: 'Deutsche Welle', url: 'https://rss.dw.com/rdf/rss-en-all', lang: 'en', region: 'world', category: 'world', credibility: 88 },
  { id: 'dw-tr', org: 'DW', name: 'DW Türkçe', url: 'https://rss.dw.com/rdf/rss-tur-all', lang: 'tr', region: 'tr', category: 'turkey', credibility: 88 },
  { id: 'aa-tr', org: 'AA', name: 'Anadolu Ajansı', url: 'https://www.aa.com.tr/tr/rss/default?cat=guncel', lang: 'tr', region: 'tr', category: 'turkey', credibility: 80 },
  { id: 'aa-en', org: 'AA', name: 'Anadolu Agency', url: 'https://www.aa.com.tr/en/rss/default?cat=guncel', lang: 'en', region: 'world', category: 'world', credibility: 80 },
  { id: 'nasa', org: 'NASA', name: 'NASA', url: 'https://www.nasa.gov/news-release/feed/', lang: 'en', region: 'world', category: 'space', credibility: 95, official: true },
  { id: 'usgs-quakes', org: 'USGS', name: 'USGS', url: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/significant_week.atom', lang: 'en', region: 'world', category: 'disaster', credibility: 97, official: true },
  { id: 'un-news', org: 'UN', name: 'UN News', url: 'https://news.un.org/feed/subscribe/en/news/all/rss.xml', lang: 'en', region: 'world', category: 'world', credibility: 90, official: true },

  // Reuters and AP do not offer public RSS feeds (tested: reutersagency.com/feed -> 404, apnews.com/index.rss -> 403).
  // They require licensed APIs (Reuters Connect / AP Media API). Add an adapter in feeds.js when you have a license.
  { id: 'reuters', org: 'Reuters', name: 'Reuters', url: '', lang: 'en', region: 'world', category: 'world', credibility: 95, disabled: true, note: 'Lisanslı Reuters Connect API gerekir' },
  { id: 'ap', org: 'AP', name: 'Associated Press', url: '', lang: 'en', region: 'world', category: 'world', credibility: 95, disabled: true, note: 'Lisanslı AP Media API gerekir' },
];

export const CATEGORIES = ['world', 'turkey', 'economy', 'science', 'space', 'politics', 'disaster', 'historic'];
export const CATEGORY_LABELS_TR = {
  world: 'Dünya', turkey: 'Türkiye', economy: 'Ekonomi', science: 'Bilim ve Teknoloji', space: 'Uzay',
  politics: 'Siyaset', disaster: 'Doğal Afet', historic: 'Tarihî Gelişme',
};

export const sourceById = (id) => SOURCES.find((s) => s.id === id);
export const activeSources = () => SOURCES.filter((s) => !s.disabled && s.url);
