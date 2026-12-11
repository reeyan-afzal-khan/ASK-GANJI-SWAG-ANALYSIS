/* Ask Ganji Swag analytics app. Plain JavaScript, no dependencies.
   Everything comes from data/summary.js, built by bash app/run.sh. It loads as a script, so the app
   works from disk or any static host. The app is analytics only: it plays nothing itself, and every
   "Watch on YouTube" link opens the original video, at its moment, on YouTube. */
(() => {
'use strict';

const DATA = window.GANJI_DATA;
const main = document.getElementById('main');
if (!DATA) {
  main.innerHTML = '<p class="notice"><strong>No app data.</strong> Run <code>bash app/run.sh</code> to build <code>app/data/</code>.</p>';
  return;
}

/* ---------- Small helpers ---------- */
const sum = values => values.reduce((a, b) => a + b, 0);
const mean = values => values.length ? sum(values) / values.length : null;
function median(values) {
  if (!values.length) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
function countBy(items, key) {
  const counts = new Map();
  for (const item of items) {
    const k = key(item);
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  return counts;
}
const r2 = v => Math.round(v * 100) / 100;
const shorten = (text, max) => text.length > max ? `${text.slice(0, max - 1)}…` : text;
// Whole words on as many lines as they need, each line at most max characters where the words allow.
function wrapWords(text, max) {
  const lines = [];
  for (const word of text.split(' ')) {
    if (lines.length && `${lines[lines.length - 1]} ${word}`.length <= max) lines[lines.length - 1] += ` ${word}`;
    else lines.push(word);
  }
  return lines;
}
function debounce(fn, wait) {
  let timer;
  return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), wait); };
}

/* ---------- Data preparation ---------- */
const TABS = ['overview', 'categories', 'questions', 'insights', 'episodes', 'about'];
const FILTER_TABS = new Set(['overview', 'categories', 'questions', 'insights', 'episodes']);
const CATEGORIES = DATA.categories;
const CAT = new Map(CATEGORIES.map(c => [c.id, c]));
const SUB = new Map();
for (const c of CATEGORIES) for (const sub of c.subcategories) SUB.set(sub.id, { ...sub, cat: c.id });
/* YouTube comment segments, where the host reads out viewers' comments and Super Chats, are not viewer questions.
   The labels file keeps them under The Show & Junaid; here they form a cluster of their own. */
const COMMENTS = 'show.comments';
if (SUB.has(COMMENTS)) {
  const home = CAT.get(SUB.get(COMMENTS).cat);
  const cluster = { id: 'comments', name: 'YouTube Comments', cluster: true,
    description: 'Not questions: segments where the host reads out viewers’ comments and Super Chats from the show’s YouTube videos.',
    subcategories: home.subcategories.filter(sb => sb.id === COMMENTS) };
  home.subcategories = home.subcategories.filter(sb => sb.id !== COMMENTS);
  home.description = 'Thanks and feedback from viewers, and questions about Junaid and the channel.';
  CATEGORIES.push(cluster);
  CAT.set(cluster.id, cluster);
  SUB.set(COMMENTS, { ...SUB.get(COMMENTS), cat: cluster.id, name: 'YouTube comments', description: 'Viewers’ YouTube comments and Super Chats, read out on the show.' });
}
const isComment = q => q.sub === COMMENTS;
// Comment segments all share one index title, so each is named by the episode that reads it out.
const displayTitle = q => isComment(q) ? `YouTube comments read out in episode ${q.ep}` : q.title;
const YOUTUBE = 'M3 8a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3zM10 9.2l4.8 2.8-4.8 2.8z';
const PLACES = DATA.places;
const CITIES = DATA.cities || [];
const EPISODES = DATA.episodes.slice().sort((a, b) => a.n - b.n);
const BY_EP = new Map(EPISODES.map(e => [e.n, e]));
const QUESTIONS = DATA.questions;
const VOCAB = DATA.vocabulary;
const VOCAB_LANG = DATA.vocabularyLanguage;
const AVG = 10;
const catOf = code => SUB.has(code) ? SUB.get(code).cat : code.split('.')[0];
const catName = id => (CAT.get(id) || { name: id }).name;
const subName = code => (SUB.get(code) || { name: code }).name;

for (const q of QUESTIONS) {
  q.cat = CAT.has(catOf(q.sub)) ? catOf(q.sub) : 'other';
  q.catName = catName(q.cat);
  q.subName = subName(q.sub);
  q.alsoCats = [...new Set(q.also.map(catOf))].filter(c => c !== q.cat && CAT.has(c));
  q.cities = q.cities || [];
}
const QS_BY_EP = new Map();
for (const q of QUESTIONS) {
  if (!QS_BY_EP.has(q.ep)) QS_BY_EP.set(q.ep, []);
  QS_BY_EP.get(q.ep).push(q);
}
for (const e of EPISODES) {
  const qs = (QS_BY_EP.get(e.n) || []).sort((a, b) => a.order - b.order);
  const lengths = qs.map(q => q.length).filter(v => v != null);
  e.qs = qs;
  e.lengthMin = e.duration / 60;
  e.pace = e.speech > 0 ? e.words / (e.speech / 60) : null;
  e.englishShare = e.english != null && e.words ? e.english / e.words : null;
  e.laughs = e.events.laughter || 0;
  e.laughRate = e.duration ? e.laughs / (e.duration / 3600) : null;
  e.intro = e.firstQuestion != null ? e.firstQuestion / 60 : null;
  e.perQuestion = lengths.length ? mean(lengths) / 60 : null;
  e.topList = [];
  for (let i = 0; i < e.top.length; i += 2) e.topList.push([e.top[i], e.top[i + 1]]);
}

/* Colours follow each category's overall size and never change with filters: the eight series hues
   first, then greys. In part-to-whole charts a category's subcategories alternate two ladders of
   lighter tints of its hue (largest first, in the full hue), so neighbours stay apart and still read
   as one family without turning dark. */
const CAT_COUNTS = countBy(QUESTIONS, q => q.cat);
const SUB_COUNTS = countBy(QUESTIONS, q => q.sub);
// Subjects by size, then the comment cluster, then Other.
const rank = c => c.id === 'other' ? 2 : c.cluster ? 1 : 0;
const CAT_ORDER = CATEGORIES.slice().sort((a, b) => rank(a) - rank(b) || (CAT_COUNTS.get(b.id) || 0) - (CAT_COUNTS.get(a.id) || 0));
const SLOTS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7', 'h8', 'tail-1', 'tail-2', 'tail-3'];
const spread = (count, lo, hi, k) => count > 1 ? lo + (hi - lo) * k / (count - 1) : (lo + hi) / 2;
let slot = 0;
CAT_ORDER.forEach(c => {
  c.color = c.cluster ? 'var(--cluster)' : `var(--${SLOTS[Math.min(slot++, SLOTS.length - 1)]})`;
  c.subs = c.subcategories.map(sb => SUB.get(sb.id)).filter(sb => SUB_COUNTS.get(sb.id))
    .sort((a, b) => SUB_COUNTS.get(b.id) - SUB_COUNTS.get(a.id));
  const pale = Math.ceil((c.subs.length - 1) / 2), soft = Math.floor((c.subs.length - 1) / 2);
  c.subs.forEach((sb, j) => {
    sb.color = c.color;
    sb.tone = j === 0 ? c.color
      : j % 2 ? `color-mix(in oklab, ${c.color} ${Math.round(spread(pale, 58, 34, (j - 1) / 2))}%, var(--surface))`
      : `color-mix(in oklab, ${c.color} ${Math.round(spread(soft, 82, 66, j / 2 - 1))}%, var(--surface))`;
  });
});
const LIVE_CATS = CAT_ORDER.filter(c => CAT_COUNTS.get(c.id));
const TOPICS = LIVE_CATS.filter(c => c.id !== 'other' && !c.cluster);
const SUBTOPIC_COUNT = sum(TOPICS.map(c => c.subs.length));
const colorOf = key => (CAT.get(key) || SUB.get(key) || {}).color || 'var(--acc)';
const catStyle = key => `--cat:${colorOf(key)}`;

/* ---------- Search: titles, subjects, places and openings, folded to plain lower-case words ---------- */
const fold = text => String(text || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[‘’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const regionsOf = q => [...new Set(q.places.map(i => PLACES[i].region))];
for (const q of QUESTIONS) {
  q.key = `${q.ep}.${q.order}`;
  q.foldTitle = ` ${fold(q.title)} `;
  q.foldMore = ` ${fold([q.catName, q.subName, ...q.also.map(subName), ...q.places.map(i => PLACES[i].name), ...q.cities.map(i => CITIES[i].name)].join(' '))} `;
  q.foldOpening = ` ${fold(`${q.excerpt} ${q.excerptEn || ''}`)} `;
}
const BY_KEY = new Map(QUESTIONS.map(q => [q.key, q]));
// Each term must turn up somewhere, at the start of a word; matches in the title count most.
function searchTerms(text) { return [...new Set(fold(text).split(' ').filter(Boolean))]; }
function matchScore(q, terms) {
  let score = 0;
  for (const term of terms) {
    const at = ` ${term}`;
    if (q.foldTitle.includes(at)) score += q.foldTitle.includes(`${at} `) ? 6 : 4;
    else if (q.foldMore.includes(at)) score += 3;
    else if (q.foldOpening.includes(at)) score += 1;
    else return 0;
  }
  return score;
}

/* ---------- State and URL hash ---------- */
const SORTS = {
  relevance: { label: 'Best match', compare: (a, b) => (b.score || 0) - (a.score || 0) || b.ep - a.ep || a.order - b.order },
  newest: { label: 'Newest first', compare: (a, b) => b.ep - a.ep || a.order - b.order },
  episode: { label: 'Oldest first', compare: (a, b) => a.ep - b.ep || a.order - b.order },
  longest: { label: 'Longest answer', compare: (a, b) => (b.length ?? -1) - (a.length ?? -1) },
  shortest: { label: 'Shortest answer', compare: (a, b) => (a.length ?? Infinity) - (b.length ?? Infinity) },
  title: { label: 'Title A–Z', compare: (a, b) => a.title.localeCompare(b.title) },
};
// The Questions tab narrows the list further by who asked, where, when and how long the answer ran.
const AGE_FILTERS = [['', 'Any age'], ['stated', 'Age stated'], ['teen', 'Under 18'], ['18-25', '18–25'], ['26-35', '26–35'], ['36+', '36 and over']];
const AGE_TEST = { stated: a => a != null, teen: a => a != null && a < 18, '18-25': a => a >= 18 && a <= 25, '26-35': a => a >= 26 && a <= 35, '36+': a => a >= 36 };
const LENGTH_FILTERS = [['', 'Any length'], ['quick', 'Under 5 min'], ['mid', '5 to 10 min'], ['long', 'Over 10 min']];
const LENGTH_TEST = { quick: s => s != null && s < 300, mid: s => s >= 300 && s <= 600, long: s => s > 600 };
const REGIONS = [...new Set(PLACES.map(p => p.region))];
const PLACE_FILTERS = [['', 'Anywhere'], ['named', 'Names a place'], ['abroad', 'Abroad'], ...REGIONS.map(r => [r, r])];
const PLACE_TEST = { named: q => q.places.length > 0, abroad: q => regionsOf(q).some(r => r !== 'Pakistan') };
const ERAS = eras(EPISODES);
const ERA_FILTERS = [['', 'All episodes'], ...ERAS.map(e => [`${e.from}-${e.to}`, `Episodes ${e.label}`])];
const optionKeys = list => new Set(list.map(([key]) => key));
const state = {
  tab: 'overview', cat: '', sub: '', sort: 'relevance', openings: true, share: true, script: 'roman',
  q: '', age: '', place: '', era: '', len: '',
};
// The openings' language (Roman Urdu or English) carries over between visits.
try {
  const saved = localStorage.getItem('ganji-script');
  if ((DATA.meta.scripts || []).includes(saved)) state.script = saved;
} catch (error) { /* storage unavailable */ }
let lastHash = '';
// An old link to the episode explorer opens that episode's profile over the Episodes tab.
let pendingEpisode = null;

function readHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  let tab = p.get('tab');
  // Links to the old search tab land on the question list, and to the old episode explorer on the episodes.
  if (tab === 'search') tab = 'questions';
  if (tab === 'episode') {
    tab = 'episodes';
    if (BY_EP.has(Number(p.get('ep')))) pendingEpisode = Number(p.get('ep'));
  }
  state.tab = TABS.includes(tab) ? tab : 'overview';
  state.sub = SUB.has(p.get('sub')) ? p.get('sub') : '';
  state.cat = CAT.has(p.get('cat')) ? p.get('cat') : (state.sub ? SUB.get(state.sub).cat : '');
  if (state.sub && SUB.get(state.sub).cat !== state.cat) state.sub = '';
  state.sort = SORTS[p.get('sort')] ? p.get('sort') : 'relevance';
  state.q = (p.get('q') || '').slice(0, 120);
  state.age = optionKeys(AGE_FILTERS).has(p.get('age')) ? p.get('age') : '';
  state.place = optionKeys(PLACE_FILTERS).has(p.get('place')) ? p.get('place') : '';
  state.era = optionKeys(ERA_FILTERS).has(p.get('era')) ? p.get('era') : '';
  state.len = optionKeys(LENGTH_FILTERS).has(p.get('len')) ? p.get('len') : '';
}
function writeHash(push = false) {
  const p = new URLSearchParams({ tab: state.tab });
  if (FILTER_TABS.has(state.tab)) { if (state.cat) p.set('cat', state.cat); if (state.sub) p.set('sub', state.sub); }
  if (state.tab === 'questions') {
    for (const key of ['q', 'age', 'place', 'era', 'len']) if (state[key]) p.set(key, state[key]);
    if (state.sort !== 'relevance') p.set('sort', state.sort);
  }
  const hash = `#${p}`;
  if (location.hash !== hash) history[push ? 'pushState' : 'replaceState'](null, '', hash);
  lastHash = location.hash;
}
const inScope = q => (!state.cat || q.cat === state.cat) && (!state.sub || q.sub === state.sub);
const scopedQuestions = () => QUESTIONS.filter(inScope);
const scopeName = () => state.sub ? subName(state.sub) : state.cat ? catName(state.cat) : '';
// The Questions tab's own filters, apart from the category: each can be left out to count what it would add.
const FILTER_TESTS = {
  age: value => q => AGE_TEST[value](q.age),
  len: value => q => LENGTH_TEST[value](q.length),
  place: value => PLACE_TEST[value] || (q => regionsOf(q).includes(value)),
  era: value => { const [from, to] = value.split('-').map(Number); return q => q.ep >= from && q.ep <= to; },
};
const testCache = new Map();
function filterTest(key, value) {
  const id = `${key}:${value}`;
  if (!testCache.has(id)) testCache.set(id, FILTER_TESTS[key](value));
  return testCache.get(id);
}
function passes(q, skip = '') {
  for (const key of ['age', 'len', 'place', 'era']) if (key !== skip && state[key] && !filterTest(key, state[key])(q)) return false;
  return true;
}
// A question's opening in Roman Urdu, as spoken, or in the English translation when chosen and there.
const excerptOf = q => state.script === 'english' && q.excerptEn ? q.excerptEn : q.excerpt;
function setScript(script) {
  state.script = script;
  try { localStorage.setItem('ganji-script', script); } catch (error) { /* storage unavailable */ }
}
const SCRIPT_NAMES = { roman: 'Roman Urdu', english: 'English' };
const SCRIPTS = (DATA.meta.scripts || ['roman']).filter(sc => SCRIPT_NAMES[sc]);

/* ---------- DOM helpers ---------- */
function append(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}
function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'text') el.textContent = value;
    else if (key === 'style') el.style.cssText = value;
    else if (key === 'on') for (const [type, fn] of Object.entries(value)) el.addEventListener(type, fn);
    else el.setAttribute(key, value === true ? '' : value);
  }
  return append(el, children);
}
const SVG_NS = 'http://www.w3.org/2000/svg';
function s(tag, attrs, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs || {})) if (value != null) el.setAttribute(key, value);
  return append(el, children);
}
function icon(d) {
  return s('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' }, s('path', { d }));
}
const strong = text => h('strong', { text });

/* ---------- Formatting ---------- */
const NF = new Intl.NumberFormat('en-US');
const pad2 = v => String(v).padStart(2, '0');
const fmtInt = v => v == null || !Number.isFinite(v) ? '–' : NF.format(Math.round(v));
const fmt1 = v => v == null || !Number.isFinite(v) ? '–' : v.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fmtPct = (v, digits = 0) => v == null || !Number.isFinite(v) ? '–' : `${(v * 100).toFixed(digits)}%`;
const fmtShare = v => fmtPct(v, v > 0 && v < 0.1 ? 1 : 0);
function fmtCompact(v) {
  if (v == null || !Number.isFinite(v)) return '–';
  const abs = Math.abs(v);
  const trim = x => String(Math.round(x * 10) / 10);
  if (abs >= 1e6) return `${trim(v / 1e6)}M`;
  if (abs >= 1e4) return `${trim(v / 1e3)}K`;
  if (abs < 10 && !Number.isInteger(v)) return trim(v);
  return fmtInt(v);
}
function fmtClock(seconds) {
  const t = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(t / 3600), minutes = Math.floor(t % 3600 / 60), secs = t % 60;
  return hours ? `${hours}:${pad2(minutes)}:${pad2(secs)}` : `${minutes}:${pad2(secs)}`;
}
function fmtDuration(seconds) {
  if (seconds == null || !Number.isFinite(seconds)) return '–';
  if (seconds < 60) return `${Math.round(seconds)} s`;
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${pad2(minutes % 60)} min`;
}
const fmtMinutes = v => v == null ? '–' : `${v < 10 ? fmt1(v) : fmtInt(v)} min`;
const fmtPoints = v => `${v >= 0 ? '+' : '−'}${fmt1(Math.abs(v))} pts`;
const plural = (n, word, many = word + 's') => `${fmtInt(n)} ${n === 1 ? word : many}`;

/* ---------- Navigation ---------- */
function navigate(changes, push = true) {
  Object.assign(state, changes);
  render(push);
}
function go(tab, changes = {}) {
  navigate({ ...changes, tab });
  window.scrollTo({ top: 0 });
  closeRail();
}
const setFilter = (cat, sub = '') => navigate({ cat, sub });
// The sidebar tree filters the current tab when it can, and opens the category page otherwise.
const pickCategory = (cat, sub = '') => go(FILTER_TABS.has(state.tab) ? state.tab : 'categories', { cat, sub });
// The question list for a subject, or a word, with the Questions tab's other filters cleared.
const NO_FILTERS = { q: '', age: '', place: '', era: '', len: '' };
const browse = (cat = '', sub = '', q = '') => go('questions', { ...NO_FILTERS, cat, sub, q, sort: 'relevance' });
// Questions and episodes open in a detail sheet over the page (see "Detail sheet" below).
function openQuestion(q) { sheet.question(q); }
function openEpisode(n) { sheet.episode(n); }

/* Nothing plays inside the app: each answer links to its moment in the original video, on YouTube. */
function watchUrl(ep, t) {
  const e = BY_EP.get(ep);
  if (!e || !e.video) return null;
  return `https://www.youtube.com/watch?v=${encodeURIComponent(e.video)}${t != null ? `&t=${Math.max(0, Math.floor(t))}s` : ''}`;
}
const EXTERNAL = 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5';
function youtubeLink(ep, t, label, cls = 'yt-link') {
  const url = watchUrl(ep, t);
  return url ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', class: cls, title: 'Opens the original video on YouTube, in a new tab' }, label, icon(EXTERNAL)) : null;
}
// "Watch at 12:34" for a question; the whole episode when it has no timestamp.
const watchLink = (q, cls = 'watch-link') => youtubeLink(q.ep, q.start, q.start == null ? 'Watch the episode' : `Watch at ${fmtClock(q.start)}`, cls);
function episodeLink(n, label = `Episode ${n}`) {
  return h('a', { href: `#tab=episodes`, title: 'Episode details', on: { click: ev => { ev.preventDefault(); openEpisode(n); } } }, label);
}
function subTag(q) {
  return h('a', { class: 'tag primary', href: `#tab=questions&cat=${q.cat}&sub=${q.sub}`, style: catStyle(q.cat), title: (SUB.get(q.sub) || {}).description || '',
    on: { click: ev => { ev.preventDefault(); sheet.close(); browse(q.cat, q.sub); } } },
  h('span', { class: 'dot' }), CAT.get(q.cat)?.cluster ? q.catName : `${q.catName} › ${q.subName}`);
}

/* ---------- Tooltip ---------- */
const tooltip = document.getElementById('tooltip');
function showTip(point, title, rows = [], notes = null) {
  tooltip.replaceChildren();
  if (title) tooltip.append(h('div', { class: 'tt-title', text: title }));
  for (const row of rows) {
    if (!row) continue;
    tooltip.append(h('div', { class: 'tt-row' },
      row.color ? h('span', { class: 'tt-key', style: `background:${row.color};opacity:${row.shade || 1}` }) : null,
      h('strong', { text: row.value }),
      row.label ? h('span', { text: row.label }) : null));
  }
  for (const note of [].concat(notes || [])) if (note) tooltip.append(h('div', { class: 'tt-note', text: note }));
  tooltip.hidden = false;
  const pad = 14, box = tooltip.getBoundingClientRect();
  let x = point.clientX + pad, y = point.clientY + pad;
  if (x + box.width > window.innerWidth - 8) x = point.clientX - box.width - pad;
  if (y + box.height > window.innerHeight - 8) y = point.clientY - box.height - pad;
  tooltip.style.left = `${Math.max(8, x)}px`;
  tooltip.style.top = `${Math.max(8, y)}px`;
}
function pointOf(el) {
  const box = el.getBoundingClientRect();
  return { clientX: box.left + Math.min(box.width / 2, 120), clientY: box.bottom - 4 };
}
function hideTip() { tooltip.hidden = true; }
function attachTip(el, content) {
  el.addEventListener('pointermove', ev => showTip(ev, ...content()));
  el.addEventListener('pointerleave', hideTip);
  el.addEventListener('focus', () => showTip(pointOf(el), ...content()));
  el.addEventListener('blur', hideTip);
}

/* ---------- Chart registry: charts redraw on width changes ---------- */
let activeCharts = [];
const hoverBus = new Set();
function registerChart(draw, fill = null) {
  activeCharts.push(draw);
  let height = null;
  // Charts measure their container, so draw after the current render has attached the card.
  queueMicrotask(() => {
    if (!activeCharts.includes(draw)) return;
    if (fill) height = Math.round(fill.clientHeight);
    draw();
  });
  // A chart that fills its card redraws when the card's height changes, as when the cards beside it grow.
  if (fill) {
    const watch = new ResizeObserver(([entry]) => {
      if (!activeCharts.includes(draw)) { watch.disconnect(); return; }
      const next = Math.round(entry.contentRect.height);
      if (height !== null && Math.abs(next - height) > 1) { height = next; draw(); }
    });
    watch.observe(fill);
  }
}
// The chart takes whatever height its card has to spare in its row, and at least its natural height.
function fillCard(container, natural) {
  container.classList.add('fill');
  container.style.setProperty('--fill-min', `${natural}px`);
  return () => Math.max(natural, Math.floor(container.clientHeight));
}
let lastWidth = 0;
const redraw = debounce(() => activeCharts.forEach(draw => draw()), 120);
new ResizeObserver(entries => {
  const width = Math.round(entries[0].contentRect.width);
  if (width !== lastWidth) { lastWidth = width; redraw(); }
}).observe(main);

/* ---------- Building blocks ---------- */
// A card's takeaway, when given, says what its figure shows in one line, under the title.
function card({ title, subtitle, legend, takeaway, span = 'span-12', cls = '' }) {
  const body = h('div', { class: 'chart' });
  const actions = h('div', { class: 'card-actions' });
  const el = h('section', { class: `card ${span} ${cls}`.trim() },
    h('div', { class: 'card-head' },
      h('div', { class: 'card-titles' }, h('h3', { text: title }), subtitle ? h('p', { class: 'subtitle', text: subtitle }) : null),
      actions),
    takeaway ? h('p', { class: 'takeaway' }, takeaway) : null, legend || null, body);
  return { el, body, actions };
}
function simpleTable({ columns, rows }) {
  return h('table', {},
    h('thead', {}, h('tr', {}, columns.map(c => h('th', { class: c.num ? 'num' : null, scope: 'col', text: c.label })))),
    h('tbody', {}, rows.map(row => h('tr', {}, row.map((cell, i) => h('td', { class: columns[i].num ? 'num' : null }, cell))))));
}
function kpi(label, value, sub) {
  const wordy = /[a-z]{3}/i.test(value) && value.length > 9;
  return h('div', { class: 'kpi' },
    h('div', { class: 'kpi-label', text: label }),
    h('div', { class: wordy ? 'kpi-value text' : 'kpi-value', text: value, title: value }),
    sub ? h('div', { class: 'kpi-sub', text: sub }) : null);
}
function notice(...children) { return h('p', { class: 'notice span-12' }, ...children); }
function legendBar(color) {
  return h('div', { class: 'legend' },
    h('span', {}, h('span', { class: 'key-rect', style: color ? `background:${color};opacity:.42` : null }), 'Per episode'),
    h('span', {}, h('span', { class: 'key-line', style: color ? `background:${color}` : null }), `${AVG}-episode average`));
}
function seriesLegend(series) {
  return h('div', { class: 'legend' }, series.map(sr => h('span', {}, h('span', { class: 'swatch', style: `background:${sr.color};opacity:${sr.shade || 1}` }), sr.label)));
}
function chipButton(label, count, pressed, onClick, color) {
  return h('button', { class: 'chip', type: 'button', 'aria-pressed': String(pressed), style: color ? `--cat:${color}` : null, on: { click: onClick } },
    color ? h('span', { class: 'dot' }) : null, label, count == null ? null : h('span', { class: 'count', text: fmtInt(count) }));
}
function segmented(label, options, value, onChange) {
  const box = h('div', { class: 'segmented', role: 'group', 'aria-label': label });
  for (const [text, v] of options) {
    box.append(h('button', { type: 'button', 'aria-pressed': String(v === value), text, on: { click: () => {
      for (const b of box.children) b.setAttribute('aria-pressed', String(b.textContent === text));
      onChange(v);
    } } }));
  }
  return box;
}

/* ---------- Scales ---------- */
function niceTicks(max, count = 4) {
  if (!(max > 0)) return { max: 1, ticks: [0, 1] };
  const raw = max / count, mag = 10 ** Math.floor(Math.log10(raw)), norm = raw / mag;
  const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
  const top = Math.ceil(max / step - 1e-9) * step;
  const ticks = [];
  for (let v = 0; v <= top + step / 2; v += step) ticks.push(Number(v.toFixed(10)));
  return { max: top, ticks };
}
function episodeTicks(eps, step) {
  const every = [1, 2, 5, 10, 20, 25, 50, 100].find(k => k * step >= 36) || 100;
  const ticks = [];
  eps.forEach((e, i) => { if (e.n % every === 0) ticks.push(i); });
  return ticks.length ? ticks : [0];
}
function rolling(values, size) {
  const before = Math.floor(size / 2), after = size - before - 1;
  return values.map((_, i) => {
    let total = 0, count = 0;
    for (let j = i - before; j <= i + after; j++) {
      const v = values[j];
      if (v != null && Number.isFinite(v)) { total += v; count++; }
    }
    return count ? total / count : null;
  });
}
function columnPath(x, y, width, height, radius) {
  if (!(height > 0)) return '';
  const r = Math.min(radius, height, width / 2);
  if (r < 0.75) return `M${r2(x)},${r2(y + height)}V${r2(y)}H${r2(x + width)}V${r2(y + height)}Z`;
  return `M${r2(x)},${r2(y + height)}V${r2(y + r)}Q${r2(x)},${r2(y)} ${r2(x + r)},${r2(y)}H${r2(x + width - r)}Q${r2(x + width)},${r2(y)} ${r2(x + width)},${r2(y + r)}V${r2(y + height)}Z`;
}
function linePath(points) {
  let d = '', pen = false;
  for (const p of points) {
    if (!p) { pen = false; continue; }
    d += `${pen ? 'L' : 'M'}${r2(p[0])},${r2(p[1])}`;
    pen = true;
  }
  return d;
}
function arcPath(c, r0, r1, a0, a1) {
  const pt = (r, a) => `${r2(c + r * Math.sin(a))},${r2(c - r * Math.cos(a))}`;
  if (a1 - a0 >= Math.PI * 2 - 1e-6) {
    return `M${pt(r1, 0)}A${r1},${r1} 0 1 1 ${pt(r1, Math.PI)}A${r1},${r1} 0 1 1 ${pt(r1, 0)}Z`
      + `M${pt(r0, 0)}A${r0},${r0} 0 1 0 ${pt(r0, Math.PI)}A${r0},${r0} 0 1 0 ${pt(r0, 0)}Z`;
  }
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M${pt(r1, a0)}A${r1},${r1} 0 ${large} 1 ${pt(r1, a1)}L${pt(r0, a1)}A${r0},${r0} 0 ${large} 0 ${pt(r0, a0)}Z`;
}
function eras(eps, count = 10) {
  const size = Math.max(1, Math.ceil(eps.length / count));
  const out = [];
  for (let i = 0; i < eps.length; i += size) {
    const chunk = eps.slice(i, i + size);
    out.push({ key: i, label: chunk.length > 1 ? `${chunk[0].n}–${chunk[chunk.length - 1].n}` : `${chunk[0].n}`, from: chunk[0].n, to: chunk[chunk.length - 1].n });
  }
  return out;
}

/* ---------- Sunburst: categories inside, their subcategories outside; click to zoom ---------- */
let glows = 0;
function sunburst(container, { cat, sub, onPick, onBack }) {
  const glow = `sunburst-glow-${++glows}`;
  const focus = cat ? CAT.get(cat) : null;
  const qs = focus ? QUESTIONS.filter(q => q.cat === cat) : QUESTIONS;
  const total = qs.length;
  const subCounts = countBy(qs, q => q.sub);
  const parents = focus ? [] : LIVE_CATS.map(c => ({ key: c.id, cat: c.id, label: c.name, value: CAT_COUNTS.get(c.id), color: c.color, shade: 1 }));
  const children = (focus ? [focus] : LIVE_CATS).flatMap(c => c.subs.filter(sb => subCounts.get(sb.id))
    .map(sb => ({ key: sb.id, cat: c.id, label: sb.name, value: subCounts.get(sb.id), color: sb.tone, shade: 1 })));
  const items = focus ? children : parents;
  const byKey = new Map([...parents, ...children].map(it => [it.key, it]));
  const selected = sub || null;
  const slices = new Map(), rows = new Map();
  let hovered = null, centre = () => {};

  // A category lights up with its subcategories, and a subcategory with its category.
  const related = (k, key) => k === key || catOf(k) === key || (CAT.has(k) && catOf(key) === k);
  function paint() {
    const key = hovered || selected;
    for (const [k, el] of slices) el.classList.toggle('faded', !!key && !related(k, key));
    for (const [k, el] of rows) el.classList.toggle('hot', k === hovered);
    centre(hovered);
  }
  function tip(it) {
    if (SUB.has(it.key)) {
      return [`${catName(it.cat)} › ${it.label}`, [
        { value: fmtInt(it.value), label: 'questions', color: it.color, shade: it.shade },
        { value: fmtShare(it.value / CAT_COUNTS.get(it.cat)), label: `of ${catName(it.cat)}` },
        { value: fmtShare(it.value / QUESTIONS.length), label: 'of all questions' }],
      [SUB.get(it.key).description, focus && selected === it.key ? 'Click to show the whole category' : 'Click to filter by this subcategory']];
    }
    const lead = CAT.get(it.key).subs[0];
    return [it.label, [
      { value: fmtInt(it.value), label: 'questions', color: it.color },
      { value: fmtShare(it.value / total), label: 'of all questions' },
      lead ? { value: fmtInt(SUB_COUNTS.get(lead.id)), label: `in the largest, ${lead.name}` } : null],
    [CAT.get(it.key).description, 'Click to zoom into this category']];
  }
  const pick = it => onPick(it.cat, SUB.has(it.key) ? (focus && selected === it.key ? '' : it.key) : '');
  const hover = key => { if (hovered !== key) { hovered = key; paint(); } };

  const chartBox = h('div', { class: 'donut-chart' });
  const legendBox = h('div', { class: 'donut-legend' },
    h('div', { class: 'legend-head', 'aria-hidden': 'true' }, h('span'), h('span', { text: focus ? 'Subcategory' : 'Category' }), h('span'),
      h('span', { class: 'num', text: 'Questions' }), h('span', { class: 'pct', text: 'Share' })));
  const largest = Math.max(1, ...items.map(it => it.value));
  for (const it of items) {
    const row = h('button', { class: 'legend-row', type: 'button', style: `--cat:${it.color}`, 'aria-pressed': String(selected === it.key) },
      h('span', { class: 'swatch', style: `opacity:${it.shade}` }),
      h('span', { class: 'name', text: it.label }),
      h('span', { class: 'share-track' }, h('span', { class: 'share-bar', style: `width:${r2(it.value / largest * 100)}%` })),
      h('span', { class: 'num', text: fmtInt(it.value) }),
      h('span', { class: 'pct', text: fmtShare(it.value / total) }));
    row.addEventListener('pointerenter', () => hover(it.key));
    row.addEventListener('pointerleave', () => hover(null));
    row.addEventListener('focus', () => hover(it.key));
    row.addEventListener('blur', () => hover(null));
    row.addEventListener('click', () => pick(it));
    rows.set(it.key, row);
    legendBox.append(row);
  }
  container.classList.add('donut-host');
  container.replaceChildren(h('div', { class: 'donut-wrap' }, chartBox, legendBox));

  function draw() {
    chartBox.replaceChildren();
    slices.clear();
    const S = Math.round(Math.max(240, Math.min(420, chartBox.clientWidth || 320)));
    const c = S / 2, TAU = Math.PI * 2;
    const svg = s('svg', { viewBox: `0 0 ${S} ${S}`, width: S, height: S, role: 'img',
      'aria-label': focus ? `${focus.name}: questions by subcategory` : 'Questions by category and subcategory' });
    // Translucent rings over a soft halo of their own colours.
    svg.append(s('defs', {}, s('filter', { id: glow, x: '-25%', y: '-25%', width: '150%', height: '150%', 'color-interpolation-filters': 'sRGB' },
      s('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: r2(S * 0.03), result: 'blur' }),
      s('feComponentTransfer', { in: 'blur', result: 'halo' }, s('feFuncA', { type: 'linear', slope: 0.9 })),
      s('feMerge', {}, s('feMergeNode', { in: 'halo' }), s('feMergeNode', { in: 'SourceGraphic' })))));
    const rings = s('g', { class: 'rings', filter: `url(#${glow})` });
    svg.append(rings);
    const add = (it, r0, r1, a0, a1) => {
      const path = s('path', { class: 'slice', d: arcPath(c, r0, r1, a0, a1), 'fill-rule': 'evenodd', style: `fill:${it.color}` });
      path.addEventListener('pointermove', ev => { hover(it.key); showTip(ev, ...tip(it)); });
      path.addEventListener('pointerleave', () => { hover(null); hideTip(); });
      path.addEventListener('click', () => { hideTip(); pick(it); });
      rings.append(path);
      slices.set(it.key, path);
    };
    let a = 0;
    if (focus) {
      for (const it of children) { const a1 = a + it.value / total * TAU; add(it, S * 0.3, S * 0.48, a, a1); a = a1; }
    } else {
      for (const p of parents) {
        const a1 = a + p.value / total * TAU;
        add(p, S * 0.22, S * 0.345, a, a1);
        let b = a;
        for (const ch of children) {
          if (ch.cat !== p.key) continue;
          const b1 = b + ch.value / total * TAU;
          add(ch, S * 0.355, S * 0.48, b, b1);
          b = b1;
        }
        a = a1;
      }
    }
    const hole = (focus ? 0.3 : 0.22) * S;
    const g = s('g', { class: focus ? 'donut-centre donut-back' : 'donut-centre' });
    const num = s('text', { class: 'donut-center-number', x: c, 'text-anchor': 'middle' });
    const label = s('text', { class: 'donut-center-label', x: c, 'text-anchor': 'middle' });
    const note = s('text', { class: 'donut-center-note', x: c, 'text-anchor': 'middle' });
    g.append(s('circle', { class: 'centre-hit', cx: c, cy: c, r: r2(hole - 4) }), num, label, note);
    if (focus) {
      g.setAttribute('role', 'button');
      g.setAttribute('tabindex', '0');
      g.setAttribute('aria-label', 'Back to all categories');
      g.addEventListener('click', onBack);
      g.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); onBack(); } });
    }
    svg.append(g);
    const fit = Math.max(10, Math.floor(hole * 2 / 7.4));
    // Long names take two lines in the centre rather than being cut short.
    function lines(text) {
      if (text.length <= fit) return [text];
      const words = text.split(' ');
      let first = '';
      while (words.length && `${first} ${words[0]}`.trim().length <= fit) first = `${first} ${words.shift()}`.trim();
      return first ? [first, shorten(words.join(' '), fit)] : [shorten(text, fit)];
    }
    function setCentre(value, name, detail) {
      const parts = lines(name), top = c - (parts.length > 1 ? 10 : 2);
      num.textContent = value;
      num.setAttribute('y', r2(top));
      label.replaceChildren(...parts.map((part, i) => s('tspan', { x: c, y: r2(top + 20 + i * 15) }, part)));
      note.textContent = detail;
      note.setAttribute('y', r2(top + 37 + (parts.length - 1) * 15));
    }
    centre = key => {
      const it = byKey.get(key || selected);
      if (it) {
        setCentre(fmtInt(it.value), it.label, SUB.has(it.key) ? `${fmtShare(it.value / CAT_COUNTS.get(it.cat))} of ${focus ? 'the category' : shorten(catName(it.cat), fit - 8)}` : `${fmtShare(it.value / total)} of all`);
      } else {
        setCentre(fmtInt(total), focus ? focus.name : 'questions', focus ? '↩ all categories' : `in ${TOPICS.length} categories`);
      }
    };
    chartBox.append(svg);
    paint();
  }
  registerChart(draw);
}

/* ---------- Subject map: every question a dot around its subcategory, each subcategory around its category,
   and lines between the subcategories asked about together, like a graph of linked notes. The layout is a small
   force simulation of the 70-odd subjects alone; the questions sit in a sunflower spiral inside their subject. ---------- */
// Subcategory pairs tagged on the same question: its subcategory and each second subject.
const MAP_LINKS = (() => {
  const counts = new Map();
  for (const q of QUESTIONS) {
    for (const code of q.also) {
      if (code === q.sub || !SUB_COUNTS.get(code) || !SUB_COUNTS.get(q.sub)) continue;
      const key = [q.sub, code].sort().join('|');
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  return [...counts.entries()].map(([key, w]) => { const [a, b] = key.split('|'); return { a, b, w }; }).sort((x, y) => y.w - x.w);
})();
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const mapLayouts = new Map();
function mapLayout(aspect) {
  if (mapLayouts.has(aspect)) return mapLayouts.get(aspect);
  const hubs = LIVE_CATS.map(c => ({ hub: true, key: c.id, cat: c.id, r: 2.2, x: 0, y: 0 }));
  const subs = LIVE_CATS.flatMap(c => c.subs.map(sb => ({ key: sb.id, cat: c.id, n: SUB_COUNTS.get(sb.id), r: Math.sqrt(SUB_COUNTS.get(sb.id)) + 1.1, x: 0, y: 0 })));
  const nodes = [...hubs, ...subs], byKey = new Map(nodes.map(n => [n.key, n]));
  // Start the categories on an ellipse as wide as the card, with their subcategories close by.
  const area = sum(subs.map(n => Math.PI * (n.r + 1.6) ** 2)) * 2;
  const B = Math.sqrt(area / (Math.PI * aspect)), A = B * aspect;
  hubs.forEach((n, i) => { const a = 2 * Math.PI * i / hubs.length - Math.PI / 2; n.x = Math.cos(a) * A * 0.6; n.y = Math.sin(a) * B * 0.6; });
  subs.forEach((n, i) => { const hub = byKey.get(n.cat), a = i * GOLDEN; n.x = hub.x + Math.cos(a) * 5; n.y = hub.y + Math.sin(a) * 5; });
  const springs = subs.map(n => [byKey.get(n.cat), n, 0.07])
    .concat(MAP_LINKS.map(l => [byKey.get(l.a), byKey.get(l.b), 0.001 + 0.006 * Math.min(l.w, 8) / 8]));
  const STEPS = 360;
  for (let step = 0; step < STEPS; step++) {
    const alpha = 1 - step / STEPS;
    for (const [a, b, k] of springs) {
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.01;
      const f = (d - (a.r + b.r + 2.5)) / d * k * alpha;
      a.x += dx * f; a.y += dy * f; b.x -= dx * f; b.y -= dy * f;
    }
    // No overlaps, with more room between families than within one.
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i], b = nodes[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.01;
        const least = a.r + b.r + (a.cat === b.cat ? 1.2 : 5);
        if (d < least) { const push = (least - d) / d / 2; a.x -= dx * push; a.y -= dy * push; b.x += dx * push; b.y += dy * push; }
      }
    }
    // A pull to the middle, weaker across than down, so the map keeps the card's shape.
    for (const n of nodes) { n.x -= n.x * 0.012 * alpha / aspect; n.y -= n.y * 0.012 * alpha * aspect; }
  }
  const layout = { hubs, subs, byKey };
  mapLayouts.set(aspect, layout);
  return layout;
}
/* The map is a canvas of its own: a camera moves over it, kept between redraws so the view glides from one focus
   to the next. Dragging pans it, with some give past its edges and a glide when let go mid-swipe; two fingers
   pinch it, and Ctrl (or ⌘) with the wheel zooms it, while plain scrolling still scrolls the page. Full screen
   gives it the whole window, where the wheel zooms by itself. */
const mapView = { k: 1, x: 0, y: 0, key: null, W: 0, H: 0, full: false };
const MAP_ZMAX = 16;
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
function setMapFull(on) {
  mapView.full = on;
  document.documentElement.classList.toggle('map-open', on);
}
// Past an edge the map gives, less the further it is pulled, as a phone's lists do.
const mapGive = (d, span) => { const s = Math.max(140, span * 0.5); return (1 - 1 / (d * 0.55 / s + 1)) * s; };
const mapUngive = (g, span) => { const s = Math.max(140, span * 0.5), u = Math.min(g / s, 0.98); return (1 / (1 - u) - 1) * s / 0.55; };
const rubber = (v, lo, hi, span) => v < lo ? lo - mapGive(lo - v, span) : v > hi ? hi + mapGive(v - hi, span) : v;
const unrubber = (v, lo, hi, span) => v < lo ? lo - mapUngive(lo - v, span) : v > hi ? hi + mapUngive(v - hi, span) : v;
const clampTo = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// A title cut to about n characters, at a word where it can be.
function clipText(text, n) {
  if (text.length <= n) return text;
  const cut = text.slice(0, n - 1), space = cut.lastIndexOf(' ');
  return `${(space > n * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.;:–-]+$/, '')}…`;
}

// The map draws on a canvas, so a frame of a zoom or a drag is one quick pass and the screen is never caught
// half drawn. Its colours come from the theme; a change of theme repaints it.
const darkScheme = matchMedia('(prefers-color-scheme: dark)');
let mapRepaint = null;
new MutationObserver(() => mapRepaint && mapRepaint()).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
darkScheme.addEventListener('change', () => mapRepaint && mapRepaint());
const mapPaletteKey = () => `${document.documentElement.dataset.theme || ''}|${darkScheme.matches}`;
function mapPalette(host) {
  const probe = h('span', { hidden: true });
  host.append(probe);
  const read = value => { probe.style.color = value; return getComputedStyle(probe).color; };
  const cats = new Map(LIVE_CATS.map(c => [c.id, read(c.color)]));
  const pal = { key: mapPaletteKey(), surface: read('var(--surface)'), ink: read('var(--ink)'), inkSoft: read('var(--ink-soft)'),
    muted: read('var(--muted)'), lineHot: read('var(--line-hot)'), acc: read('var(--acc)') };
  pal.cat = id => cats.get(id) || pal.acc;
  probe.remove();
  return pal;
}

function subjectMap(container) {
  const view = mapView;
  function draw() {
    // The canvas fills its frame inside the frame's 1px border, or the whole window in full screen.
    const full = view.full, edge = full ? 0 : 2;
    const W = Math.max(260, full ? innerWidth : container.clientWidth - edge);
    const H = full ? innerHeight : W < 640 ? 420 : Math.round(clampTo(innerHeight * 0.66, 440, 600));
    const compact = W < 640, stacked = W < 760;
    const { hubs, subs, byKey } = mapLayout(Math.round(W / H * 10) / 10);
    // The world: the subjects, their dots and room for the labels fitted to the canvas at zoom 1.
    const pad = full ? 56 : 34, minX = Math.min(...subs.map(n => n.x - n.r)), maxX = Math.max(...subs.map(n => n.x + n.r));
    const minY = Math.min(...subs.map(n => n.y - n.r)), maxY = Math.max(...subs.map(n => n.y + n.r));
    // The map stretches to the canvas's width and height; the clusters keep their round shape at the smaller scale.
    const kx = (W - 2 * pad) / (maxX - minX), ky = (H - 2 * pad) / (maxY - minY), k = Math.min(kx, ky);
    const X = x => r2(pad + (x - minX) * kx), Y = y => r2(pad + (y - minY) * ky);
    const dotR = r2(Math.max(1.3, Math.min(3.2, k * 0.36)));
    const extent = { x0: pad - 10, y0: pad - 24, x1: W - pad + 10, y1: H - pad + 24 };
    const dpr = Math.min(2.5, window.devicePixelRatio || 1), TAU = Math.PI * 2;
    const cv = h('canvas', { class: 'subject-map', width: Math.round(W * dpr), height: Math.round(H * dpr), style: `width:${W}px;height:${H}px`, role: 'img',
      'aria-label': `A map of all ${fmtInt(QUESTIONS.length)} questions, grouped by subcategory and category, with lines between subjects asked about together` });
    const ctx = cv.getContext('2d');
    const font = getComputedStyle(container).fontFamily || 'system-ui, sans-serif';

    // How much each part shows, easing toward where it should be a frame at a time: a subject fading back while
    // another is traced, a name appearing, the far view taking over, a subject spreading out.
    const fading = new Set();
    const ease = (v, tau = 90) => ({ v, t: v, tau });
    const aim = (e, t) => { if (e.t !== t) { e.t = t; fading.add(e); } };
    const farE = ease(0, 110), focusE = ease(0, 90);
    let pal = null, raf = 0, lastT = 0, hoverDot = -1, hoverQ = -1;

    // Lines between subjects asked about together, with a gentle bend always to the same side so crossing lines
    // stay apart; pairs asked about once show only while tracing a subject.
    const strongest = Math.max(1, ...MAP_LINKS.map(l => l.w));
    const bend = (ax, ay, bx, by, b) => [r2((ax + bx) / 2 - (by - ay) * b), r2((ay + by) / 2 + (bx - ax) * b)];
    const links = MAP_LINKS.map(l => {
      const a = byKey.get(l.a), b = byKey.get(l.b), ax = X(a.x), ay = Y(a.y), bx = X(b.x), by = Y(b.y), [cx, cy] = bend(ax, ay, bx, by, 0.12);
      const share = Math.sqrt(l.w / strongest);
      return { ax, ay, bx, by, cx, cy, weak: l.w <= 1, width: 0.6 + 2.2 * share, op: 0.35 + 0.5 * share, on: ease(0, 70),
        x0: Math.min(ax, bx, cx), x1: Math.max(ax, bx, cx), y0: Math.min(ay, by, cy), y1: Math.max(ay, by, cy) };
    });
    // From far away the map is its categories: one line for each pair of categories asked about together.
    const catPairs = new Map();
    for (const l of MAP_LINKS) {
      const a = catOf(l.a), b = catOf(l.b);
      if (a === b || !byKey.has(a) || !byKey.has(b)) continue;
      const pair = [a, b].sort().join('|');
      catPairs.set(pair, (catPairs.get(pair) || 0) + l.w);
    }
    const catTop = Math.max(1, ...catPairs.values());
    const catLinks = [...catPairs].map(([pair, w]) => {
      const [ca, cb] = pair.split('|'), a = byKey.get(ca), b = byKey.get(cb), ax = X(a.x), ay = Y(a.y), bx = X(b.x), by = Y(b.y);
      const [cx, cy] = bend(ax, ay, bx, by, 0.1);
      return { ca, cb, ax, ay, bx, by, cx, cy, width: 1 + 4 * Math.sqrt(w / catTop), grad: null };
    });
    // The subjects, each a spiral of its questions' dots, and every name on the map with its place and rough size,
    // so the ones that would collide can be left out.
    const labels = [], dots = [], dotXY = [], dotCl = [], clusterInfo = [];
    for (const n of subs) {
      const sub = SUB.get(n.key), cat = CAT.get(n.cat), hub = byKey.get(n.cat), cx = X(n.x), cy = Y(n.y);
      const list = QUESTIONS.filter(q => q.sub === n.key).sort((a, b) => a.ep - b.ep || a.order - b.order);
      const c = { key: n.key, cat: n.cat, cx, cy, r: (n.r + 0.3) * k, areaR: (n.r + 0.6) * k, glowR: (n.r + 2.2) * k, hx: X(hub.x), hy: Y(hub.y),
        start: dots.length, count: list.length, alpha: ease(1), main: ease(0), near: false, amt: ease(0, 120), f: 1, label: null };
      list.forEach((q, i) => {
        const radius = Math.sqrt(i + 0.6) * k, angle = i * GOLDEN;
        dots.push(q);
        dotXY.push(r2(cx + Math.cos(angle) * radius), r2(cy + Math.sin(angle) * radius));
        dotCl.push(clusterInfo.length);
      });
      // One-subcategory clusters carry their category's name already.
      if (cat.subs.length > 1) {
        c.label = { c, sub: n.key, n: n.n, x: cx, y: cy, r: c.r, text: sub.name, w: sub.name.length * 6.3 + 10, h: 15, at: 'below', show: ease(0, 70) };
        labels.push(c.label);
      }
      clusterInfo.push(c);
    }
    const hubInfo = hubs.map(n => {
      const cat = CAT.get(n.cat), x = X(n.x), y = Y(n.y), count = fmtInt(CAT_COUNTS.get(n.cat)), w = cat.name.length * (compact ? 6.6 : 7.5) + 8;
      const hb = { cat: n.cat, x, y, hr: 10 + Math.sqrt(CAT_COUNTS.get(n.cat)) * 1.1, alpha: ease(1) };
      hb.label = { hub: hb, cat: n.cat, x, y, r: 0, text: cat.name, count, w, wFar: w + (count.length + 1) * 7.5, h: 16, at: 'hubAbove', show: ease(0, 70), nameW: 0, countW: 0 };
      labels.push(hb.label);
      return hb;
    });

    // The canvas and what floats over it: the tools, the panel for what is chosen, a small map and a hint.
    const selection = state.sub ? { sub: state.sub } : state.cat ? { cat: state.cat } : {};
    const key = selection.sub || selection.cat || '';
    const tool = (label, d, on, extra = {}) => h('button', { class: 'map-tool', type: 'button', title: label, 'aria-label': label, ...extra, on: { click: on } }, icon(d));
    const tools = h('div', { class: 'map-hud map-tools', role: 'group', 'aria-label': 'Map view' },
      tool('Zoom out (−)', 'M6 12h12', () => zoomBy(1 / 1.6)),
      tool('Zoom in (+)', 'M6 12h12M12 6v12', () => zoomBy(1.6)),
      tool('Fit the map (0)', 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', () => camTo(home)),
      tool(full ? 'Leave full screen (Esc)' : 'Full screen (F)', full ? 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5' : 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M9 9l-5-5M15 9l5-5M9 15l-5 5M15 15l5 5',
        () => { setMapFull(!view.full); draw(); }, { class: 'map-tool map-tool-full' }));
    const mini = s('svg', { class: 'map-hud map-mini', viewBox: `0 0 ${W} ${H}`, 'aria-label': 'The whole map: press to go there', role: 'img' },
      ...subs.map(n => s('circle', { cx: X(n.x), cy: Y(n.y), r: r2(Math.max(4, n.r * k)), style: `fill:${CAT.get(n.cat).color}` })));
    const miniView = s('rect', { class: 'map-mini-view', rx: 6 });
    mini.append(miniView);
    const hint = h('div', { class: 'map-hint', 'aria-hidden': 'true' });
    const here = h('button', { class: 'map-hud map-here', type: 'button', hidden: true, title: 'Focus on this subject',
      on: { click: () => { const code = here.dataset.sub; if (code) setFilter(catOf(code), code); } } });
    const panel = key ? focusPanel(selection, selection.sub ? () => zoomToSpread(selection.sub) : null) : null;
    // The dot grid under the map: a second, finer grid fades in between its dots as they open up, so it never jumps.
    const grid = h('div', { class: 'map-grid', 'aria-hidden': 'true' }), gridFine = h('div', { class: 'map-grid fine', 'aria-hidden': 'true' });
    const canvas = h('div', { class: 'map-canvas', tabindex: '0', role: 'group', 'aria-roledescription': 'map', style: `height:${H + edge}px`,
      'aria-label': 'Map of the questions. Drag to move, plus and minus to zoom, 0 to fit, F for full screen.' },
      grid, gridFine, cv, tools, stacked && !full ? null : panel, mini, hint, here);
    const wrap = h('div', { class: `map-wrap${stacked ? ' stacked' : ''}${full ? ' full' : ''}` }, canvas, stacked && !full ? panel : null);

    // Tracing: the chosen subjects in full, the subjects they are asked about with half lit and named, the lines
    // between them in the chosen subject's colour, and everything else as a faint backdrop. A whole category shows
    // the pairs asked about more than once; one subcategory shows all of its pairs.
    let current = { main: new Set(), near: new Map(), mainCats: new Set(), nearCats: new Set(), sub: '' }, focusCat = '';
    function focus({ sub, cat } = {}) {
      const main = new Set(sub ? [sub] : cat && CAT.has(cat) ? CAT.get(cat).subs.map(sb => sb.id) : []);
      const near = new Map(), lit = new Set();
      MAP_LINKS.forEach((l, i) => {
        const a = main.has(l.a), b = main.has(l.b);
        if (!a && !b || (!sub && l.w < 2 && !(a && b))) return;
        lit.add(i);
        for (const [code, inside] of [[l.a, a], [l.b, b]]) if (!inside) near.set(code, (near.get(code) || 0) + l.w);
      });
      const focusing = main.size > 0;
      aim(focusE, focusing ? 1 : 0);
      if (focusing) focusCat = catOf(sub || cat);
      for (const c of clusterInfo) {
        c.near = near.has(c.key);
        aim(c.alpha, !focusing || main.has(c.key) ? 1 : c.near ? 0.72 : 0.08);
        aim(c.main, main.has(c.key) ? 1 : 0);
      }
      const mainCats = new Set([...main].map(catOf)), nearCats = new Set([...near.keys()].map(catOf));
      for (const hb of hubInfo) aim(hb.alpha, !focusing || mainCats.has(hb.cat) ? 1 : nearCats.has(hb.cat) ? 0.6 : 0.08);
      links.forEach((l, i) => aim(l.on, lit.has(i) ? 1 : 0));
      current = { main, near, mainCats, nearCats, sub };
      aim(farE, view.k < 0.97 && !focusing ? 1 : 0);
      declutter();
      return current;
    }
    // The map's detail follows the zoom. From far away: the categories, their sizes and the lines between them.
    // In the middle: the subcategories and what each is asked about with. Up close: the questions themselves,
    // numbered by episode and named where their titles fit.
    // Names are placed in order of importance, and any that would overlap one already placed, or the panel and
    // tools over the map, is left out (its tooltip still names it): the categories in view first, then the chosen
    // subjects, then the ones linked to them, then the questions nearest the middle of the view. Names come and go
    // with a short fade, never all at once.
    let blockers = null, target = null, deep = false;
    function declutter() {
      const { main, near, mainCats, nearCats, sub } = current, focusing = main.size > 0;
      const far = view.k < 0.97 && !focusing;
      // A chosen subcategory's own name comes before its category's; a chosen category's before its subcategories'.
      // A subject spread out is named in the chip under the map, and close in on one, the rest go unnamed.
      const rank = l => deep || (l.c && l.c.amt.t > 0) ? -1
        : l.hub ? (!focusing ? 1 : mainCats.has(l.cat) ? (sub ? 1 : 0) : nearCats.has(l.cat) ? 2 : -1)
          : focusing ? (main.has(l.sub) ? (sub ? 0 : 1) : near.has(l.sub) ? 3 : -1)
            : far ? -1 : (!compact || view.k > 1.6) && l.n >= (view.k > 1.6 ? 1 : 24) ? 2 : -1;
      const order = labels.map(l => [l, rank(l)]).filter(([, r]) => r >= 0)
        .sort((a, b) => a[1] - b[1] || (b[0].n || 0) - (a[0].n || 0) || (near.get(b[0].sub) || 0) - (near.get(a[0].sub) || 0));
      // What floats over the map is measured once it is on the page, and only once.
      if (!blockers && canvas.isConnected) {
        blockers = [tools, panel && panel.parentNode === canvas ? panel : null].filter(el => el && el.offsetWidth)
          .map(el => ({ x: el.offsetLeft + el.offsetWidth / 2, y: el.offsetTop + el.offsetHeight / 2, w: el.offsetWidth + 8, h: el.offsetHeight + 8 }));
      }
      const placed = [...(blockers || [])];
      const fits = (x, y, w, hh) => x - w / 2 > 2 && x + w / 2 < W - 2 && y - hh / 2 > 2 && y + hh / 2 < H - 2
        && !placed.some(b => Math.abs(b.x - x) * 2 < b.w + w && Math.abs(b.y - y) * 2 < b.h + hh);
      // The category dots in view are kept clear too.
      for (const l of labels) {
        if (!l.hub || (focusing && !mainCats.has(l.cat) && !nearCats.has(l.cat))) continue;
        placed.push({ x: view.x + l.x * view.k, y: view.y + l.y * view.k, w: 18, h: 18 });
      }
      const shown = new Set();
      for (const [l] of order) {
        const sx = view.x + l.x * view.k, sy = view.y + l.y * view.k, sr = l.r * view.k, w = l.hub && far ? l.wFar : l.w;
        // The first free place, in order: under its dots, over them, to the right, to the left. A subcategory seen
        // up close is named over its middle; a category over its dot, or else under it.
        const spots = l.hub ? [['hubAbove', sx, sy - 18, w], ['hubBelow', sx, sy + 18, w]]
          : [...(sr > 56 ? [['core', sx, sy - 15, w * 1.22]] : []), ['below', sx, sy + sr + 9.5, w], ['above', sx, sy - sr - 9.5, w],
            ['right', sx + sr + 6 + w / 2, sy, w], ['left', sx - sr - 6 - w / 2, sy, w]];
        const spot = spots.find(([, x, y, sw]) => fits(x, y, sw, l.h));
        if (!spot) continue;
        placed.push({ x: spot[1], y: spot[2], w: spot[3], h: l.h });
        shown.add(l);
        l.at = spot[0];
      }
      for (const l of labels) aim(l.show, shown.has(l) ? 1 : 0);
      questionLabels(fits, placed, focusing ? new Set([...main, ...near.keys()]) : null);
      wake();
    }
    // Up close, each question's dot carries its episode number once the dots are large enough to hold one, and in
    // a spread subject each question is named beside its dot where its title fits, nearest the middle first, cut
    // to the room there is; zoom in further and the room grows.
    const eps = new Map(), qlab = new Map();
    function questionLabels(fits, placed, lit) {
      const z = view.k, rs = dotR * z, nextEp = new Set(), nextQ = new Set();
      const ofSpread = target ? i => i >= target.start && i < target.start + target.count : null;
      const inView = [];
      for (let i = 0; i < dots.length && inView.length <= 600; i++) {
        if (ofSpread ? !ofSpread(i) : lit && !lit.has(dots[i].sub)) continue;
        const [x, y] = spreadPos(i), sx = view.x + x * z, sy = view.y + y * z;
        if (sx >= -rs && sx <= W + rs && sy >= -rs && sy <= H + rs) inView.push([i, sx, sy, (sx - W / 2) ** 2 + (sy - H / 2) ** 2]);
      }
      if (rs >= 8.5 && inView.length <= 600) for (const [i] of inView) nextEp.add(i);
      const gap = target ? 1.77 * k * z * spreadAt(z) : 0;
      if (target && gap >= 34) {
        for (const [, sx, sy] of inView) placed.push({ x: sx, y: sy, w: 2 * rs + 4, h: 2 * rs + 4 });
        inView.sort((a, b) => a[3] - b[3]);
        const budget = clampTo(Math.round(gap / 6.2) + 6, 14, 48), numbered = rs < 8.5;
        for (const [i, sx, sy] of inView) {
          // As much of the title as there is room for: the whole of it where the space allows, else shorter.
          const q = dots[i], full = displayTitle(q), extra = numbered ? String(q.ep).length * 6.6 + 6 : 0;
          let text = '', w = 0, spot = null;
          for (const n of [...new Set([Math.max(budget * 2.4, 40), budget * 1.6, budget].map(Math.round))]) {
            text = clipText(full, n); w = text.length * 6 + extra + 6;
            spot = [['right', sx + rs + 5 + w / 2, sy], ['left', sx - rs - 5 - w / 2, sy], ['below', sx, sy + rs + 10], ['above', sx, sy - rs - 10]]
              .find(([, x, y]) => fits(x, y, w, 14));
            if (spot || text === full) break;
          }
          if (!spot) continue;
          placed.push({ x: spot[1], y: spot[2], w, h: 14 });
          nextQ.add(i);
          let label = qlab.get(i);
          if (!label) { label = { show: ease(0, 80), spot: '', text: '', numbered: false, tw: 0, epW: 0, font: '', rect: null }; qlab.set(i, label); }
          if (label.text !== text || label.numbered !== numbered) { label.text = text; label.numbered = numbered; label.font = ''; }
          label.spot = spot[0];
        }
      }
      for (const i of nextEp) { if (!eps.has(i)) eps.set(i, ease(0, 70)); aim(eps.get(i), 1); }
      for (const [i, e] of eps) if (!nextEp.has(i)) { if (e.v === 0) eps.delete(i); else aim(e, 0); }
      for (const [i, label] of qlab) if (!nextQ.has(i)) { if (label.show.v === 0) qlab.delete(i); else aim(label.show, 0); } else aim(label.show, 1);
    }

    // The camera. The starting view shows the whole map, or frames what is chosen beside its panel.
    const traced = focus(selection);
    let home = { k: 1, x: 0, y: 0 };
    if (key) {
      const lit = subs.filter(n => traced.main.has(n.key) || traced.near.has(n.key));
      const x0 = Math.min(...lit.map(n => X(n.x) - n.r * k)), x1 = Math.max(...lit.map(n => X(n.x) + n.r * k));
      const y0 = Math.min(...lit.map(n => Y(n.y) - n.r * k)), y1 = Math.max(...lit.map(n => Y(n.y) + n.r * k));
      const left = stacked ? 0 : 336, bottom = stacked && full ? Math.min(H * 0.45, 300) : 0;
      const fit = clampTo(Math.min((W - left - 110) / (x1 - x0 || 1), (H - bottom - 64) / (y1 - y0 || 1)), 0.6, 2.2);
      home = { k: fit, x: left + (W - left) / 2 - (x0 + x1) / 2 * fit, y: (H - bottom) / 2 - (y0 + y1) / 2 * fit + 6 };
    }
    const zmin = Math.min(0.7, home.k * 0.85);
    // Where the camera may stand at a zoom: a map larger than the canvas pans until its edge is a third of the
    // canvas in from the canvas's edge; one that fits may move about within it.
    function range(z = view.k) {
      const mx = clampTo(Math.round(W * 0.34), 72, 320), my = clampTo(Math.round(H * 0.34), 64, 280);
      const ax = mx - extent.x0 * z, bx = W - mx - extent.x1 * z, ay = my - extent.y0 * z, by = H - my - extent.y1 * z;
      return { x0: Math.min(ax, bx), x1: Math.max(ax, bx), y0: Math.min(ay, by), y1: Math.max(ay, by) };
    }
    let free = false, anim = 0, glide = 0, rest = 0, settledAt = 0, gridD = 0, goal = null;
    // Which names fit and which subject spreads is worked out every few frames while the map moves, and once more
    // when it rests; the frames in between only draw.
    function settleView() {
      clearTimeout(rest); rest = 0;
      settledAt = performance.now();
      spreadCheck();
      declutter();
    }
    // Close in on a subject and its questions move apart: each keeps its place in the spiral around the subject's
    // middle, but the gaps between them grow faster than the zoom, so there is room to name them. The subject
    // nearest the middle of the view spreads, the rest of the map steps back, and zooming out draws it back in.
    const spreadAt = z => clampTo(Math.pow(1.77 * k * z / 14, 0.8), 1, 4.5);
    function spreadCheck() {
      const z = view.k, f = spreadAt(z), { main } = current, focusing = main.size > 0;
      const left = panel && panel.parentNode === canvas ? 336 : 0, mx = left + (W - left) / 2, my = H / 2;
      let best = null, bestD = Infinity;
      if (f > 1.03) for (const c of clusterInfo) {
        if (focusing && !main.has(c.key)) continue;
        const keep = target === c, R = c.r * z * f;
        const d = Math.hypot(view.x + c.cx * z - mx, view.y + c.cy * z - my);
        if (d > Math.max(R * (keep ? 1.1 : 0.8), keep ? 120 : 80)) continue;
        const score = d / Math.max(R, 1) - (keep ? 0.4 : 0);
        if (score < bestD) { bestD = score; best = c; }
      }
      if (best !== target) { target = best; for (const c of clusterInfo) aim(c.amt, c === best ? 1 : 0); }
      deep = !!best && f > 1.47;
      here.hidden = !best || (panel && state.sub === best.key);
      if (best && here.dataset.sub !== best.key) {
        here.dataset.sub = best.key;
        here.style.setProperty('--cat', colorOf(best.key));
        here.replaceChildren(h('span', { class: 'dot' }), h('strong', { text: subName(best.key) }), ` · ${plural(best.count, 'question')}`);
      }
    }
    // Where a question's dot will stand once the subject spreading now has spread: its place in the spiral, pushed
    // out from the subject's middle.
    function spreadPos(i) {
      const x = dotXY[2 * i], y = dotXY[2 * i + 1];
      if (!target || i < target.start || i >= target.start + target.count) return [x, y];
      const f = spreadAt(view.k);
      return [target.cx + (x - target.cx) * f, target.cy + (y - target.cy) * f];
    }
    // From the panel: close in on a subject until, spread out, it fills the room beside the panel.
    function zoomToSpread(code) {
      const c = clusterInfo.find(info => info.key === code);
      if (!c) return;
      const left = panel && panel.parentNode === canvas ? 336 : 0, room = Math.min(H - 60, W - left - 70) / 2;
      let lo = zmin, hi = MAP_ZMAX;
      for (let n = 0; n < 30; n++) { const mid = (lo + hi) / 2; if (c.r * mid * spreadAt(mid) > room) hi = mid; else lo = mid; }
      const z = Math.max(lo, 30 / (1.77 * k));
      camTo({ k: z, x: left + (W - left) / 2 - c.cx * z, y: H / 2 - c.cy * z }, 650);
    }

    // Drawing. One frame paints everything from the back: the lines between categories, the lines between subjects,
    // the subjects with their dots, then the names, the episode numbers, the categories and the question titles.
    function wake() { if (!raf) raf = requestAnimationFrame(tick); }
    function tick(now) {
      raf = 0;
      if (!cv.isConnected) return;
      const dt = lastT ? Math.min(50, now - lastT) : 16, still = reducedMotion();
      for (const e of fading) {
        const d = e.t - e.v;
        if (still || Math.abs(d) < 0.003) { e.v = e.t; fading.delete(e); } else e.v += d * (1 - Math.exp(-dt / e.tau));
      }
      render();
      if (fading.size) { lastT = now; wake(); } else lastT = 0;
    }
    const circle = (x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); };
    function words(str, x, y, align, fill, halo, alpha) {
      ctx.textAlign = align;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = halo; ctx.strokeStyle = pal.surface; ctx.strokeText(str, x, y);
      ctx.fillStyle = fill; ctx.fillText(str, x, y);
    }
    function render() {
      if (!pal || pal.key !== mapPaletteKey()) { pal = mapPalette(canvas); for (const l of catLinks) l.grad = null; }
      const { x, y, k: z } = view, far = farE.v, focusing = focusE.v, fz = spreadAt(z);
      // The subject spreading out now, and how far the rest of the map has stepped back for it.
      let fade = 0;
      const front = [];
      for (const c of clusterInfo) {
        if (c.amt.v > 0) { c.f = 1 + (fz - 1) * c.amt.v; front.push(c); fade = Math.max(fade, clampTo((c.f - 1.12) / 0.7, 0, 1)); } else c.f = 1;
      }
      canvas.classList.toggle('spreading', fade > 0.5);
      const back = 1 - 0.85 * fade, backHub = 1 - 0.86 * fade;
      const shown = c => c.alpha.v * (c.amt.v > 0 ? back + (1 - back) * c.amt.v : back);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cv.width, cv.height);
      // In the map's own units, culled to what is in view.
      ctx.setTransform(dpr * z, 0, 0, dpr * z, dpr * x, dpr * y);
      const vx0 = -x / z, vy0 = -y / z, vx1 = (W - x) / z, vy1 = (H - y) / z;
      const out = (x0, y0, x1, y1) => x1 < vx0 || x0 > vx1 || y1 < vy0 || y0 > vy1;
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      if (far > 0.004) {
        ctx.globalAlpha = 0.5 * far * back;
        for (const l of catLinks) {
          if (!l.grad) { l.grad = ctx.createLinearGradient(l.ax, l.ay, l.bx, l.by); l.grad.addColorStop(0, pal.cat(l.ca)); l.grad.addColorStop(1, pal.cat(l.cb)); }
          ctx.strokeStyle = l.grad; ctx.lineWidth = l.width / z;
          ctx.beginPath(); ctx.moveTo(l.ax, l.ay); ctx.quadraticCurveTo(l.cx, l.cy, l.bx, l.by); ctx.stroke();
        }
      }
      const linkShow = (1 - far) * back;
      if (linkShow > 0.004) {
        const dim = 1 - 0.96 * focusing;
        ctx.strokeStyle = pal.lineHot;
        for (const l of links) {
          const a = l.op * linkShow * dim * (1 - l.on.v);
          if (l.weak || a < 0.004 || out(l.x0, l.y0, l.x1, l.y1)) continue;
          ctx.globalAlpha = a; ctx.lineWidth = l.width / z;
          ctx.beginPath(); ctx.moveTo(l.ax, l.ay); ctx.quadraticCurveTo(l.cx, l.cy, l.bx, l.by); ctx.stroke();
        }
        ctx.strokeStyle = pal.cat(focusCat);
        for (const l of links) {
          if (l.on.v < 0.004 || out(l.x0, l.y0, l.x1, l.y1)) continue;
          ctx.globalAlpha = l.op * l.on.v * linkShow; ctx.lineWidth = l.width / z;
          ctx.beginPath(); ctx.moveTo(l.ax, l.ay); ctx.quadraticCurveTo(l.cx, l.cy, l.bx, l.by); ctx.stroke();
        }
      }
      const drawCluster = c => {
        const a = shown(c), f = c.f, sp = c.amt.v, { cx, cy } = c, color = pal.cat(c.cat);
        if (a < 0.004) return;
        ctx.fillStyle = color; ctx.strokeStyle = color;
        if (!out(Math.min(c.hx, cx), Math.min(c.hy, cy), Math.max(c.hx, cx), Math.max(c.hy, cy))) {
          ctx.globalAlpha = a * 0.45; ctx.lineWidth = 1.2 / z;
          ctx.beginPath(); ctx.moveTo(c.hx, c.hy); ctx.lineTo(cx, cy); ctx.stroke();
        }
        const R = c.glowR * f;
        if (out(cx - R, cy - R, cx + R, cy + R)) return;
        const glow = 0.12 * c.main.v * focusing * (1 - sp), area = 0.12 * far + 0.035 * sp;
        if (glow > 0.003) { ctx.globalAlpha = a * glow; circle(cx, cy, R); ctx.fill(); }
        if (area > 0.003) { ctx.globalAlpha = a * area; circle(cx, cy, c.areaR * f); ctx.fill(); }
        const end = c.start + c.count, ray = (0.16 + 0.12 * c.main.v * focusing) * (1 - far) * (1 - sp);
        if (ray > 0.003) {
          ctx.globalAlpha = a * ray; ctx.lineWidth = 0.6 / z; ctx.beginPath();
          for (let i = c.start; i < end; i++) { ctx.moveTo(cx, cy); ctx.lineTo(cx + (dotXY[2 * i] - cx) * f, cy + (dotXY[2 * i + 1] - cy) * f); }
          ctx.stroke();
        }
        ctx.globalAlpha = a * (1 - 0.45 * far); ctx.beginPath();
        for (let i = c.start; i < end; i++) {
          const px = cx + (dotXY[2 * i] - cx) * f, py = cy + (dotXY[2 * i + 1] - cy) * f;
          ctx.moveTo(px + dotR, py); ctx.arc(px, py, dotR, 0, TAU);
        }
        ctx.fill();
        ctx.globalAlpha = a; circle(cx, cy, 3.6 / z);
        ctx.fillStyle = pal.surface; ctx.fill(); ctx.lineWidth = 1.6 / z; ctx.stroke();
      };
      for (const c of clusterInfo) if (c.amt.v === 0) drawCluster(c);
      for (const c of front) drawCluster(c);
      if (hoverDot >= 0) {
        const c = clusterInfo[dotCl[hoverDot]];
        ctx.globalAlpha = 1; ctx.strokeStyle = pal.ink; ctx.lineWidth = 1.5 / z;
        circle(c.cx + (dotXY[2 * hoverDot] - c.cx) * c.f, c.cy + (dotXY[2 * hoverDot + 1] - c.cy) * c.f, dotR); ctx.stroke();
      }
      // On screen, at the same size whatever the zoom.
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const at = i => { const c = clusterInfo[dotCl[i]]; return [x + (c.cx + (dotXY[2 * i] - c.cx) * c.f) * z, y + (c.cy + (dotXY[2 * i + 1] - c.cy) * c.f) * z, c]; };
      for (const l of labels) {
        if (l.hub || l.show.v < 0.01) continue;
        const c = l.c, a = l.show.v * shown(c), sx = x + l.x * z, sy = y + l.y * z, sr = l.r * z, core = l.at === 'core';
        const chosen = current.main.has(c.key);
        ctx.font = core ? `700 12.5px ${font}` : `${chosen ? 650 : 500} 10.5px ${font}`;
        const fill = core || chosen ? pal.ink : c.near && current.main.size ? pal.muted : pal.inkSoft;
        if (l.at === 'core') words(l.text, sx, sy - 10.6, 'center', fill, 4, a);
        else if (l.at === 'above') words(l.text, sx, sy - sr - 6.3, 'center', fill, 3, a);
        else if (l.at === 'right') words(l.text, sx + sr + 5.25, sy + 3.7, 'left', fill, 3, a);
        else if (l.at === 'left') words(l.text, sx - sr - 5.25, sy + 3.7, 'right', fill, 3, a);
        else words(l.text, sx, sy + sr + 13.1, 'center', fill, 3, a);
      }
      if (eps.size) {
        const size = Math.min(dotR * z * 0.95, 13);
        ctx.font = `700 ${r2(size)}px ${font}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineWidth = 1.2; ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)'; ctx.fillStyle = '#fff';
        for (const [i, e] of eps) {
          if (e.v < 0.01) continue;
          const [px, py, c] = at(i);
          if (px < -20 || px > W + 20 || py < -20 || py > H + 20) continue;
          ctx.globalAlpha = e.v * shown(c);
          const t = String(dots[i].ep);
          ctx.strokeText(t, px, py + 0.5); ctx.fillText(t, px, py + 0.5);
        }
        ctx.textBaseline = 'alphabetic';
      }
      for (const hb of hubInfo) {
        const a = hb.alpha.v * backHub, sx = x + hb.x * z, sy = y + hb.y * z, hr = 15 + (hb.hr - 15) * far;
        if (a < 0.004 || sx < -hr || sx > W + hr || sy < -hr || sy > H + hr) continue;
        ctx.fillStyle = pal.cat(hb.cat);
        ctx.globalAlpha = a * (0.16 + 0.06 * far); circle(sx, sy, hr); ctx.fill();
        ctx.globalAlpha = a; circle(sx, sy, 6.5); ctx.fill();
        ctx.lineWidth = 2.5; ctx.strokeStyle = pal.surface; ctx.stroke();
      }
      // A category's name, and from far away its number of questions beside it, easing in as the view pulls back.
      const hubSize = compact ? 11 : 12.5, hubFont = `700 ${hubSize}px ${font}`, countFont = `600 ${hubSize}px ${font}`;
      for (const hb of hubInfo) {
        const l = hb.label, a = l.show.v * hb.alpha.v * backHub;
        if (a < 0.01) continue;
        const sx = x + l.x * z, sy = y + l.y * z, ty = l.at === 'hubBelow' ? sy + 1.7 * hubSize : sy - 1.1 * hubSize;
        ctx.font = hubFont;
        if (!l.nameW) l.nameW = ctx.measureText(l.text).width;
        if (far > 0.01) { ctx.font = countFont; if (!l.countW) l.countW = ctx.measureText(` ${l.count}`).width; }
        const left = sx - (l.nameW + l.countW * far) / 2;
        if (far > 0.01) words(` ${l.count}`, left + l.nameW, ty, 'left', pal.muted, 4, a * far);
        ctx.font = hubFont;
        words(l.text, left, ty, 'left', pal.ink, 4, a);
      }
      // The question titles, each with its episode's number on the side nearest its dot.
      if (qlab.size) {
        const plain = `400 11.5px ${font}`, bold = `700 11.5px ${font}`;
        for (const [i, q] of qlab) {
          if (q.show.v < 0.01) { q.rect = null; continue; }
          const [px, py, c] = at(i), rs = dotR * z;
          if (q.font !== font) {
            ctx.font = plain; q.tw = ctx.measureText(q.text).width;
            ctx.font = bold; q.epW = q.numbered ? ctx.measureText(String(dots[i].ep)).width + 4 : 0;
            q.font = font;
          }
          const total = q.tw + q.epW;
          const left = q.spot === 'right' ? px + rs + 5.2 : q.spot === 'left' ? px - rs - 5.2 - total : px - total / 2;
          const ty = q.spot === 'below' ? py + rs + 13.2 : q.spot === 'above' ? py - rs - 5.8 : py + 4;
          const a = q.show.v * shown(c), hot = hoverQ === i, textX = q.spot === 'left' ? left : left + q.epW;
          if (q.numbered) { ctx.font = bold; words(String(dots[i].ep), q.spot === 'left' ? left + q.tw + 4 : left, ty, 'left', pal.cat(c.cat), 3.5, a); }
          ctx.font = plain;
          words(q.text, textX, ty, 'left', hot ? pal.acc : pal.inkSoft, 3.5, a);
          if (hot) { ctx.fillStyle = pal.acc; ctx.fillRect(textX, ty + 2, q.tw, 1); }
          q.rect = [left - 3, ty - 11, left + total + 3, ty + 4];
        }
      }
      ctx.globalAlpha = 1;
    }
    // What is under a point of the canvas: a question's title, a category, a question's dot or a subject.
    function pick(px, py) {
      for (const [i, q] of qlab) { const r = q.rect; if (r && q.show.t === 1 && px >= r[0] && px <= r[2] && py >= r[1] && py <= r[3]) return { q: i }; }
      const z = view.k, far = farE.v;
      if (!deep) for (const hb of hubInfo) {
        const sx = view.x + hb.x * z, sy = view.y + hb.y * z, hr = 15 + (hb.hr - 15) * far, l = hb.label;
        if ((px - sx) ** 2 + (py - sy) ** 2 <= hr * hr) return { hub: hb };
        const ty = l.at === 'hubBelow' ? sy + 18 : sy - 18, w = far > 0.5 ? l.wFar : l.w;
        if (l.show.t === 1 && Math.abs(px - sx) * 2 <= w && Math.abs(py - ty) <= 9) return { hub: hb };
      }
      const wx = (px - view.x) / z, wy = (py - view.y) / z, near = dotR + 2 / z;
      const order = [...clusterInfo.filter(c => c.amt.v > 0), ...clusterInfo.filter(c => c.amt.v === 0).reverse()];
      for (const c of order) {
        if (deep && c !== target) continue;
        const f = c.f, d = Math.hypot(wx - c.cx, wy - c.cy);
        if (d > c.areaR * f + near) continue;
        let best = -1, bestD = near * near;
        for (let i = c.start; i < c.start + c.count; i++) {
          const dx = c.cx + (dotXY[2 * i] - c.cx) * f - wx, dy = c.cy + (dotXY[2 * i + 1] - c.cy) * f - wy;
          if (dx * dx + dy * dy < bestD) { bestD = dx * dx + dy * dy; best = i; }
        }
        if (best >= 0) return { dot: best, cluster: c };
        if (d <= c.areaR * f) return { cluster: c };
      }
      return null;
    }

    function paint(now = false) {
      if (!free) { const r = range(); view.x = clampTo(view.x, r.x0, r.x1); view.y = clampTo(view.y, r.y0, r.y1); }
      const { x, y, k: z } = view;
      // The dot grid moves with the map, on layers of their own; its dots keep between 24 and 48 pixels apart, and
      // the finer grid between them fades in as they open up.
      let d = 24 * z;
      while (d >= 48) d /= 2;
      while (d < 24) d *= 2;
      if (Math.abs(d - gridD) > 0.01) {
        gridD = d;
        const size = `${r2(d)}px ${r2(d)}px`, half = r2(d / 2);
        grid.style.backgroundSize = gridFine.style.backgroundSize = size;
        gridFine.style.backgroundPosition = `${half}px 0, 0 ${half}px, ${half}px ${half}px`;
        gridFine.style.opacity = r2((d - 24) / 24);
      }
      grid.style.transform = gridFine.style.transform = `translate3d(${r2(((x % d) + d) % d - d)}px, ${r2(((y % d) + d) % d - d)}px, 0)`;
      // The small map shows where the view is; with the whole map in view there is nothing for it to find.
      miniView.setAttribute('x', r2(-x / z)); miniView.setAttribute('y', r2(-y / z));
      miniView.setAttribute('width', r2(W / z)); miniView.setAttribute('height', r2(H / z));
      const whole = x + extent.x0 * z >= -2 && y + extent.y0 * z >= -2 && x + extent.x1 * z <= W + 2 && y + extent.y1 * z <= H + 2;
      mini.classList.toggle('idle', whole);
      aim(farE, z < 0.97 && !current.main.size ? 1 : 0);
      wake();
      clearTimeout(rest);
      if (now || performance.now() - settledAt > 150) settleView(); else rest = setTimeout(settleView, 90);
    }
    const paintSoon = () => paint();
    const stop = () => { cancelAnimationFrame(anim); cancelAnimationFrame(glide); anim = 0; free = false; };
    // The zoom moves by even ratios and the middle of the view in a straight line across the map, so a move feels
    // the same pace from start to end; a zoom about a point (a wheel's notch, a double tap) keeps that point still.
    function camTo(to, ms = 480, anchor = null) {
      stop();
      goal = to;
      if (!ms || reducedMotion()) { Object.assign(view, { k: to.k, x: to.x, y: to.y }); goal = null; paint(true); return; }
      const k0 = view.k, k1 = to.k, start = performance.now();
      const c0 = [(W / 2 - view.x) / k0, (H / 2 - view.y) / k0], c1 = [(W / 2 - to.x) / k1, (H / 2 - to.y) / k1];
      const step = now => {
        const p = Math.min(1, (now - start) / ms), e = 1 - Math.pow(1 - p, 3), z = k0 * Math.pow(k1 / k0, e);
        if (p < 1) anim = requestAnimationFrame(step); else { anim = 0; goal = null; }
        if (p >= 1) Object.assign(view, { k: to.k, x: to.x, y: to.y });
        else if (anchor) Object.assign(view, { k: z, x: anchor.px - anchor.wx * z, y: anchor.py - anchor.wy * z });
        else Object.assign(view, { k: z, x: W / 2 - (c0[0] + (c1[0] - c0[0]) * e) * z, y: H / 2 - (c0[1] + (c1[1] - c0[1]) * e) * z });
        paint(p >= 1);
      };
      anim = requestAnimationFrame(step);
    }
    function zoomAt(px, py, z) {
      z = clampTo(z, zmin, MAP_ZMAX);
      const wx = (px - view.x) / view.k, wy = (py - view.y) / view.k;
      view.k = z; view.x = px - wx * z; view.y = py - wy * z;
    }
    function zoomBy(f) {
      const z = clampTo((anim && goal ? goal.k : view.k) * f, zmin, MAP_ZMAX), wx = (W / 2 - view.x) / view.k, wy = (H / 2 - view.y) / view.k;
      camTo({ k: z, x: W / 2 - wx * z, y: H / 2 - wy * z }, 320, { px: W / 2, py: H / 2, wx, wy });
    }
    // Back inside the edges where a drag or a glide left the map past them.
    function settle() {
      const r = range();
      camTo({ k: view.k, x: clampTo(view.x, r.x0, r.x1), y: clampTo(view.y, r.y0, r.y1) }, 360);
    }
    // Let go mid-swipe: the map carries on and slows, and a spring brings it back if it runs past an edge.
    function glideFrom(vx, vy) {
      let last = performance.now();
      free = true;
      const axis = (p, v, lo, hi, dt) => {
        if (p >= lo && p <= hi) return [p + v * dt * Math.pow(0.95, dt / 16), v * Math.pow(0.95, dt / 16)];
        const edge = p < lo ? lo : hi, w = 0.012;
        v += (-w * w * (p - edge) - 2 * w * v) * dt;
        p += v * dt;
        if ((p - edge) * (edge === lo ? 1 : -1) >= 0 && Math.abs(v) < 0.4) { p = edge; v = 0; }
        return [p, v];
      };
      const step = now => {
        let dt = Math.min(48, now - last); last = now;
        const r = range();
        while (dt > 0) { const t = Math.min(4, dt); dt -= t; [view.x, vx] = axis(view.x, vx, r.x0, r.x1, t); [view.y, vy] = axis(view.y, vy, r.y0, r.y1, t); }
        const going = Math.hypot(vx, vy) > 0.012 || Math.max(r.x0 - view.x, view.x - r.x1, r.y0 - view.y, view.y - r.y1, 0) > 0.5;
        if (going) glide = requestAnimationFrame(step); else free = false;
        paint(!going);
      };
      glide = requestAnimationFrame(step);
    }

    // Moving between views: a new size starts at its own view, a new choice glides there from the last one. The
    // first frame shows the map as it is, with nothing easing in.
    const sameSize = view.W === W && view.H === H, moving = sameSize && view.key !== key;
    if (!sameSize) Object.assign(view, { k: home.k, x: home.x, y: home.y });
    Object.assign(view, { key, W, H });
    container.replaceChildren(wrap);
    mapRepaint = wake;
    paint(true);
    for (const e of fading) e.v = e.t;
    fading.clear();
    render();
    if (moving) camTo(home, 650);

    // Pointers: one drags, two pinch; a press that hardly moves is a click.
    const over = el => el.closest('.map-hud, .map-focus');
    const pts = new Map();
    let pan = null, pinch = null, moved = false, trace = [], dragged = 0, hovered = '', hintTimer = 0;
    const local = ev => { const b = canvas.getBoundingClientRect(); return [ev.clientX - b.left, ev.clientY - b.top]; };
    const grab = (x, y) => { const r = range(); return { x, y, cx: unrubber(view.x, r.x0, r.x1, W), cy: unrubber(view.y, r.y0, r.y1, H) }; };
    const point = (dot, q) => { if (dot !== hoverDot || q !== hoverQ) { hoverDot = dot; hoverQ = q; wake(); } };
    canvas.addEventListener('pointerdown', ev => {
      if (ev.button > 1 || over(ev.target)) return;
      stop();
      pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (pts.size === 1) { pan = grab(ev.clientX, ev.clientY); moved = false; trace = []; }
      else if (pts.size === 2) {
        const [p, q] = [...pts.values()], b = canvas.getBoundingClientRect();
        pinch = { d: Math.hypot(p.x - q.x, p.y - q.y) || 1, left: b.left, top: b.top, mx: (p.x + q.x) / 2 - b.left, my: (p.y + q.y) / 2 - b.top, cam: { ...view } };
        moved = true;
        hideTip();
        for (const id of pts.keys()) try { canvas.setPointerCapture(id); } catch (_) { /* already released */ }
      }
    });
    canvas.addEventListener('pointermove', ev => {
      if (pts.has(ev.pointerId)) {
        pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
        if (pinch && pts.size >= 2) {
          const [p, q] = [...pts.values()];
          const d = Math.hypot(p.x - q.x, p.y - q.y) || 1, mx = (p.x + q.x) / 2 - pinch.left, my = (p.y + q.y) / 2 - pinch.top;
          const z = clampTo(pinch.cam.k * d / pinch.d, zmin, MAP_ZMAX);
          const wx = (pinch.mx - pinch.cam.x) / pinch.cam.k, wy = (pinch.my - pinch.cam.y) / pinch.cam.k;
          view.k = z; view.x = mx - wx * z; view.y = my - wy * z;
          paintSoon();
          return;
        }
        if (pan) {
          let dx = ev.clientX - pan.x, dy = ev.clientY - pan.y;
          if (!moved) {
            if (Math.hypot(dx, dy) < (ev.pointerType === 'mouse' ? 4 : 8)) return;
            // The drag starts from here, so the map does not leap by the few pixels it took to tell it from a click.
            moved = true; pan.x = ev.clientX; pan.y = ev.clientY; dx = 0; dy = 0;
            try { canvas.setPointerCapture(ev.pointerId); } catch (_) { /* already released */ }
            canvas.classList.add('grabbing');
            canvas.classList.remove('pointing');
            hideTip(); point(-1, -1);
          }
          const r = range();
          free = true;
          view.x = rubber(pan.cx + dx, r.x0, r.x1, W); view.y = rubber(pan.cy + dy, r.y0, r.y1, H);
          paintSoon();
          const now = performance.now();
          trace.push({ t: now, x: ev.clientX, y: ev.clientY });
          while (trace.length > 2 && now - trace[0].t > 100) trace.shift();
          return;
        }
      }
      // A mouse resting on the map traces what it points at.
      if (ev.pointerType !== 'mouse' || pts.size || over(ev.target)) return;
      const [px, py] = local(ev), hit = pick(px, py), group = hit && hit.cluster, hub = hit && hit.hub;
      const at = group ? `sub:${group.key}` : hub ? `cat:${hub.cat}` : '';
      if (at !== hovered) { hovered = at; focus(group ? { sub: group.key } : hub ? { cat: hub.cat } : selection); }
      point(hit && hit.dot != null ? hit.dot : -1, hit && hit.q != null ? hit.q : -1);
      canvas.classList.toggle('pointing', !!hit);
      const qi = hit ? (hit.dot != null ? hit.dot : hit.q != null ? hit.q : -1) : -1;
      if (qi >= 0) {
        const q = dots[qi];
        showTip(ev, displayTitle(q), [{ value: `Ep ${q.ep} · Q${q.order}`, label: q.subName, color: colorOf(q.cat) },
          q.length != null ? { value: fmtDuration(q.length), label: 'answer' } : null], 'Click for its details');
      } else if (group) {
        const code = group.key, n = SUB_COUNTS.get(code);
        const near = MAP_LINKS.filter(l => l.a === code || l.b === code).slice(0, 3);
        showTip(ev, subName(code), [{ value: fmtInt(n), label: `questions, ${fmtShare(n / QUESTIONS.length)} of all`, color: colorOf(code) },
          ...near.map(l => ({ value: fmtInt(l.w), label: `also about ${subName(l.a === code ? l.b : l.a)}` }))], 'Click to focus on it');
      } else if (hub) {
        const cat = CAT.get(hub.cat);
        showTip(ev, cat.name, [{ value: fmtInt(CAT_COUNTS.get(cat.id)), label: 'questions', color: cat.color },
          { value: fmtInt(cat.subs.length), label: cat.subs.length === 1 ? 'group' : 'subcategories' }], 'Click to focus on it');
      } else hideTip();
    });
    const up = ev => {
      if (!pts.has(ev.pointerId)) return;
      pts.delete(ev.pointerId);
      if (pinch && pts.size < 2) {
        pinch = null;
        const [p] = [...pts.values()];
        if (p) pan = grab(p.x, p.y); else { pan = null; dragged = performance.now(); settle(); }
        trace = [];
        return;
      }
      if (pts.size) return;
      canvas.classList.remove('grabbing');
      pan = null;
      if (!moved) return;
      dragged = performance.now();
      const a = trace[0], b = trace[trace.length - 1];
      if (a && b && b.t - a.t > 10 && performance.now() - b.t < 80 && !reducedMotion()) glideFrom((b.x - a.x) / (b.t - a.t), (b.y - a.y) / (b.t - a.t));
      else settle();
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('lostpointercapture', ev => { if (ev.target === canvas && pts.has(ev.pointerId) && ev.pointerType !== 'mouse') up(ev); });
    canvas.addEventListener('pointerleave', ev => {
      if (ev.pointerType !== 'mouse' || pts.size) return;
      hovered = ''; focus(selection); hideTip(); point(-1, -1); canvas.classList.remove('pointing');
    });
    canvas.addEventListener('click', ev => {
      if (performance.now() - dragged < 250 || over(ev.target)) return;
      const [px, py] = local(ev), hit = pick(px, py);
      hideTip();
      if (!hit) return;
      if (hit.dot != null || hit.q != null) openQuestion(dots[hit.dot != null ? hit.dot : hit.q]);
      else if (hit.cluster) setFilter(catOf(hit.cluster.key), state.sub === hit.cluster.key ? '' : hit.cluster.key);
      else if (hit.hub) setFilter(state.cat === hit.hub.cat && !state.sub ? '' : hit.hub.cat, '');
    });
    canvas.addEventListener('dblclick', ev => {
      if (over(ev.target)) return;
      const [px, py] = local(ev), hit = pick(px, py);
      if (hit && hit.q == null) return;
      const z = clampTo(view.k * 2, zmin, MAP_ZMAX), wx = (px - view.x) / view.k, wy = (py - view.y) / view.k;
      camTo({ k: z, x: px - wx * z, y: py - wy * z }, 360, { px, py, wx, wy });
    });
    // In the page, the wheel scrolls the page unless Ctrl or ⌘ is held (a trackpad's pinch holds Ctrl); in full
    // screen a mouse's wheel zooms and two fingers on a trackpad pan.
    canvas.addEventListener('wheel', ev => {
      if (over(ev.target)) return;
      const zoomKey = ev.ctrlKey || ev.metaKey;
      if (!view.full && !zoomKey) {
        hint.textContent = `Hold ${/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'} and scroll to zoom, or open full screen`;
        canvas.classList.add('hinting');
        clearTimeout(hintTimer);
        hintTimer = setTimeout(() => canvas.classList.remove('hinting'), 1400);
        return;
      }
      ev.preventDefault();
      const base = anim && goal ? goal.k : view.k;
      stop();
      const [px, py] = local(ev), unit = ev.deltaMode === 1 ? 18 : ev.deltaMode === 2 ? H : 1;
      const dx = ev.deltaX * unit, dy = ev.deltaY * unit, notched = ev.deltaMode !== 0 || (dx === 0 && Math.abs(dy) >= 50);
      // A mouse's notch glides to its zoom rather than jumping there; notches in quick succession add up. A
      // trackpad's pinch, in its many small steps, follows the fingers.
      if (notched && !ev.shiftKey) {
        const z = clampTo(base * Math.exp(-dy * 0.0024), zmin, MAP_ZMAX), wx = (px - view.x) / view.k, wy = (py - view.y) / view.k;
        camTo({ k: z, x: px - wx * z, y: py - wy * z }, 240, { px, py, wx, wy });
        return;
      }
      if (zoomKey) zoomAt(px, py, view.k * Math.exp(-dy * 0.012));
      else { view.x -= ev.shiftKey && !dx ? dy : dx; view.y -= ev.shiftKey && !dx ? 0 : dy; }
      paintSoon();
    }, { passive: false });
    canvas.addEventListener('keydown', ev => {
      if (ev.target !== canvas) return;
      const keys = { '+': () => zoomBy(1.6), '=': () => zoomBy(1.6), '-': () => zoomBy(1 / 1.6), '0': () => camTo(home),
        f: () => { setMapFull(!view.full); draw(); }, Escape: () => { if (view.full) { setMapFull(false); draw(); } },
        ArrowLeft: () => camTo({ ...view, x: view.x + 80 }, 200), ArrowRight: () => camTo({ ...view, x: view.x - 80 }, 200),
        ArrowUp: () => camTo({ ...view, y: view.y + 80 }, 200), ArrowDown: () => camTo({ ...view, y: view.y - 80 }, 200) };
      const act = keys[ev.key] || keys[ev.key.toLowerCase()];
      if (act && !ev.ctrlKey && !ev.metaKey && !ev.altKey) { ev.preventDefault(); act(); }
    });
    // The small map: a press or a drag on it goes there.
    const goMini = ev => {
      const b = mini.getBoundingClientRect(), wx = (ev.clientX - b.left) / b.width * W, wy = (ev.clientY - b.top) / b.height * H;
      stop();
      view.x = W / 2 - wx * view.k; view.y = H / 2 - wy * view.k;
      paintSoon();
    };
    mini.addEventListener('pointerdown', ev => { mini.setPointerCapture(ev.pointerId); goMini(ev); });
    mini.addEventListener('pointermove', ev => { if (mini.hasPointerCapture(ev.pointerId)) goMini(ev); });
    if (view.full) requestAnimationFrame(() => canvas.focus({ preventScroll: true }));
  }
  // Escape leaves full screen wherever the focus is.
  document.addEventListener('keydown', function leave(ev) {
    if (!activeCharts.includes(draw)) { document.removeEventListener('keydown', leave); return; }
    if (ev.key === 'Escape' && mapView.full && !document.querySelector('dialog[open]')) { setMapFull(false); draw(); }
  });
  registerChart(draw);
}
// The findings over the map. With nothing chosen they are about the whole map; with a subject or a category
// chosen, about that one: what it is asked with, when it comes up most, who asks, and questions worth opening.
// Each is a button that takes the next step: focus the map, open the questions, or open one question.
function mapFindings() {
  return state.sub || state.cat ? subjectFindings(state.sub, state.cat) : wholeMapFindings();
}
const findName = code => h('span', { class: 'find-name', style: `--cat:${colorOf(code)}` }, h('span', { class: 'dot' }), SUB.has(code) ? subName(code) : catName(code));
// The findings fold away under the line that sums them up, and stay open or shut as they were left while the
// map's choice changes.
let findingsOpen = false;
function findingsBox(lead, cards) {
  const n = Math.min(5, cards.length), label = h('span');
  const row = h('div', { class: 'find-row', style: `--cards:${n}`, hidden: !findingsOpen }, cards.slice(0, 5));
  const set = () => { row.hidden = !findingsOpen; toggle.setAttribute('aria-expanded', String(findingsOpen)); label.textContent = findingsOpen ? 'Hide findings' : `Show ${n} findings`; };
  const toggle = h('button', { class: 'findings-toggle', type: 'button', on: { click: () => { findingsOpen = !findingsOpen; set(); } } }, label, icon('M6 9l6 6 6-6'));
  set();
  return h('div', { class: 'findings' }, h('div', { class: 'findings-bar' }, h('p', { class: 'findings-lead' }, ...lead), n ? toggle : null), row);
}
function findCard({ kicker, body, note, go, on = false, color, click, title }) {
  return h('button', { class: 'find-card', type: 'button', 'aria-pressed': String(on), style: `--cat:${color}`, title, on: { click } },
    h('span', { class: 'find-kicker', text: kicker }), h('span', { class: 'find-body' }, body), h('span', { class: 'find-note' }, note),
    h('span', { class: 'find-go' }, go, icon('M5 12h14M13 6l6 6-6 6')));
}
function wholeMapFindings() {
  const partners = new Map();
  for (const l of MAP_LINKS) for (const [a, b] of [[l.a, l.b], [l.b, l.a]]) { if (!partners.has(a)) partners.set(a, new Set()); partners.get(a).add(b); }
  const plain = code => !CAT.get(catOf(code))?.cluster && catOf(code) !== 'other';
  const across = MAP_LINKS.find(l => catOf(l.a) !== catOf(l.b)), within = MAP_LINKS.find(l => catOf(l.a) === catOf(l.b));
  const hub = [...partners].filter(([code]) => plain(code)).sort((a, b) => b[1].size - a[1].size)[0];
  const reach = LIVE_CATS.filter(c => plain(c.subs[0].id)).map(c => {
    const qs = QUESTIONS.filter(q => q.cat === c.id);
    return { c, n: qs.length, share: qs.filter(q => q.also.some(code => catOf(code) !== c.id)).length / qs.length };
  }).sort((a, b) => b.share - a.share)[0];
  const alone = [...SUB_COUNTS].filter(([code, n]) => n >= 20 && plain(code))
    .map(([code, n]) => ({ code, n, share: QUESTIONS.filter(q => q.sub === code && q.also.length).length / n })).sort((a, b) => a.share - b.share)[0];
  const touching = QUESTIONS.filter(q => q.also.length).length;
  const pair = l => [findName(l.a), h('span', { class: 'find-and', text: 'and' }), findName(l.b)];
  const show = (cat, sub = '') => ({ color: colorOf(sub || cat), go: 'Show on the map', title: 'Show this on the map', click: () => setFilter(cat, sub) });
  const cards = [
    across && findCard({ kicker: 'Strongest link across categories', body: pair(across), note: [strong(plural(across.w, 'question')), ' are about both'], ...show(catOf(across.a), across.a) }),
    within && findCard({ kicker: 'Strongest link within a category', body: pair(within), note: [strong(plural(within.w, 'question')), ` are about both, inside ${catName(catOf(within.a))}`], ...show(catOf(within.a), within.a) }),
    hub && findCard({ kicker: 'Most connected subject', body: findName(hub[0]), note: ['Asked about with ', strong(`${hub[1].size} other subjects`)], ...show(catOf(hub[0]), hub[0]) }),
    reach && findCard({ kicker: 'Reaches out the most', body: findName(reach.c.id), note: [strong(fmtPct(reach.share)), ` of its ${fmtInt(reach.n)} questions also touch another category`], ...show(reach.c.id) }),
    alone && findCard({ kicker: 'Keeps to itself', body: findName(alone.code), note: alone.share ? ['Only ', strong(fmtPct(alone.share)), ` of its ${fmtInt(alone.n)} questions touch a second subject`]
      : [strong('None'), ` of its ${fmtInt(alone.n)} questions touch a second subject`], ...show(catOf(alone.code), alone.code) }),
  ].filter(Boolean);
  return findingsBox([strong(fmtPct(touching / QUESTIONS.length)), ' of questions touch a second subject. Click any subject on the map to trace it.'], cards);
}
function subjectFindings(sub, cat) {
  const key = sub || cat, color = colorOf(key), name = sub ? subName(sub) : catName(cat);
  const qs = QUESTIONS.filter(q => sub ? q.sub === sub : q.cat === cat);
  const filtered = changes => go('questions', { ...NO_FILTERS, cat: sub ? catOf(sub) : cat, sub: sub || '', sort: 'relevance', ...changes });
  const question = (kicker, q, note) => findCard({ kicker, color, go: 'Open the question', title: 'Open this question',
    body: h('span', { class: 'find-quote', text: clipText(displayTitle(q), 64) }), note, click: () => openQuestion(q) });
  const cards = [];
  // A category: its biggest subject inside. A subcategory: its neighbour in the same category, asked about most with it.
  if (!sub) {
    const inside = [...countBy(qs, q => q.sub)].sort((a, b) => b[1] - a[1])[0];
    if (inside && CAT.get(cat).subs.length > 1) cards.push(findCard({ kicker: 'Biggest subject inside', body: findName(inside[0]), color: colorOf(inside[0]),
      note: [strong(fmtInt(inside[1])), ` of its ${fmtInt(qs.length)} questions (${fmtPct(inside[1] / qs.length)})`], go: 'Focus on it', title: 'Focus the map on it', click: () => setFilter(cat, inside[0]) }));
  }
  const totals = new Map();
  for (const l of MAP_LINKS) for (const [mine, other] of [[l.a, l.b], [l.b, l.a]]) {
    if (sub ? mine !== sub : catOf(mine) !== cat || catOf(other) === cat) continue;
    const to = sub ? other : catOf(other);
    totals.set(to, (totals.get(to) || 0) + l.w);
  }
  const partner = [...totals].sort((a, b) => b[1] - a[1])[0];
  if (partner) cards.push(findCard({ kicker: 'Most often asked with', body: findName(partner[0]), color: colorOf(partner[0]),
    note: [strong(plural(partner[1], 'question')), sub ? ' are about both' : ` also touch ${catName(partner[0])}`],
    go: 'Focus on it', title: 'Focus the map on it', click: () => setFilter(sub ? catOf(partner[0]) : partner[0], sub ? partner[0] : '') }));
  else cards.push(findCard({ kicker: 'Keeps to itself', body: findName(key), color, note: [strong('None'), ` of its ${plural(qs.length, 'question')} touch a second subject`],
    go: 'See the questions', click: () => filtered({}) }));
  // When it comes up most: the block of episodes with the most of its questions.
  const peak = ERAS.map(e => ({ e, n: qs.filter(q => q.ep >= e.from && q.ep <= e.to).length })).sort((a, b) => b.n - a.n)[0];
  if (peak && peak.n > 1) cards.push(findCard({ kicker: 'When it comes up most', body: h('span', { class: 'find-big', text: `Episodes ${peak.e.label}` }), color,
    note: [strong(fmtInt(peak.n)), ` of its questions (${fmtPct(peak.n / qs.length)}), first asked in episode ${Math.min(...qs.map(q => q.ep))}`],
    go: 'See those questions', title: 'Open these questions in the Questions tab', click: () => filtered({ era: `${peak.e.from}-${peak.e.to}` }) }));
  // Who asks: the age group most of those who gave an age fall in.
  const ages = qs.map(q => q.age).filter(Boolean);
  const bands = [['teen', 'Under 18'], ['18-25', '18 to 25'], ['26-35', '26 to 35'], ['36+', '36 and over']]
    .map(([id, label]) => ({ id, label, n: ages.filter(AGE_TEST[id]).length })).sort((a, b) => b.n - a.n);
  if (ages.length >= 3) {
    const mid = [...ages].sort((a, b) => a - b)[Math.floor(ages.length / 2)];
    cards.push(findCard({ kicker: 'Who asks', body: h('span', { class: 'find-big', text: `Aged ${bands[0].label}` }), color,
      note: [strong(fmtPct(bands[0].n / ages.length)), ` of the ${fmtInt(ages.length)} who gave an age · middle age `, strong(String(mid))],
      go: 'See their questions', title: 'Open these questions in the Questions tab', click: () => filtered({ age: bands[0].id }) }));
  }
  // Two questions worth opening: the newest, and the one with the longest answer.
  const newest = [...qs].sort((a, b) => b.ep - a.ep || b.order - a.order)[0];
  const longest = qs.filter(q => q.length != null).sort((a, b) => b.length - a.length)[0];
  if (newest) cards.push(question('Newest question', newest, [`Episode ${newest.ep}`, newest.length != null ? ` · ${fmtDuration(newest.length)} answer` : '']));
  if (longest && longest !== newest) cards.push(question('Longest answer', longest, [strong(fmtDuration(longest.length)), ` in episode ${longest.ep}`]));
  return findingsBox([h('span', { class: 'find-name', style: `--cat:${color}` }, h('span', { class: 'dot' }), name), ': ',
    strong(plural(qs.length, 'question')), `, ${fmtShare(qs.length / QUESTIONS.length)} of all.`,
    h('button', { class: 'findings-back', type: 'button', on: { click: () => setFilter('', '') } }, 'Back to the whole map')], cards);
}
// The panel beside a chosen subject: its size, and the subjects it is most often asked about with. A category
// lists the other categories its questions also touch; a subcategory, the other subcategories.
function focusPanel({ sub, cat }, onSpread = null) {
  const key = sub || cat, n = sub ? SUB_COUNTS.get(sub) : CAT_COUNTS.get(cat);
  const totals = new Map();
  for (const l of MAP_LINKS) {
    for (const [mine, other] of [[l.a, l.b], [l.b, l.a]]) {
      if (sub ? mine !== sub : catOf(mine) !== cat || catOf(other) === cat) continue;
      const to = sub ? other : catOf(other);
      totals.set(to, (totals.get(to) || 0) + l.w);
    }
  }
  const rows = [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5), top = rows.length ? rows[0][1] : 1;
  const name = code => sub ? subName(code) : catName(code);
  return h('aside', { class: 'map-focus', style: `--cat:${colorOf(key)}` },
    h('div', { class: 'map-focus-head' },
      h('span', { class: 'dot' }),
      h('div', {}, h('div', { class: 'map-focus-name', text: name(key) }),
        h('div', { class: 'map-focus-sub', text: `${plural(n, 'question')} · ${fmtShare(n / QUESTIONS.length)} of all${sub ? ` · ${catName(catOf(sub))}` : ''}` })),
      h('button', { class: 'icon-button', type: 'button', text: '×', title: 'Show the whole map', 'aria-label': 'Show the whole map', on: { click: () => setFilter('', '') } })),
    rows.length ? h('div', { class: 'map-focus-label', text: 'Most often asked with' })
      : h('p', { class: 'map-focus-sub', text: 'Not asked about together with another subject.' }),
    rows.map(([other, w]) => h('button', { class: 'map-focus-row', type: 'button', style: `--cat:${colorOf(other)}`, title: `Focus on ${name(other)}`,
      on: { click: () => setFilter(catOf(other), sub ? other : '') } },
      h('span', { class: 'dot' }), h('span', { class: 'map-focus-row-name', text: name(other) }),
      h('span', { class: 'map-focus-bar' }, h('span', { style: `width:${Math.max(6, w / top * 100).toFixed(1)}%` })),
      h('span', { class: 'map-focus-count', text: fmtInt(w) }))),
    h('div', { class: 'map-focus-actions' },
      onSpread ? h('button', { class: 'map-focus-spread', type: 'button', on: { click: onSpread } }, icon('M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6'), 'Zoom in on its questions') : null,
      h('button', { class: 'map-focus-more', type: 'button', on: { click: () => browse(sub ? catOf(sub) : cat, sub || '') } },
        `See the ${plural(n, 'question')}`, icon('M5 12h14M13 6l6 6-6 6'))));
}

/* ---------- Stacked columns: each block of episodes split by subject ---------- */
function stackedColumns(container, { qs, series, groupOf, selected, onPick }) {
  let shareMode = state.share;
  const height = fillCard(container, 290);
  function draw() {
    container.replaceChildren();
    const W = Math.max(260, container.clientWidth), H = height();
    const columns = eras(EPISODES, W < 420 ? 5 : W < 600 ? 7 : 10);
    const cells = columns.map(col => {
      const list = qs.filter(q => q.ep >= col.from && q.ep <= col.to);
      return { col, total: list.length, counts: countBy(list, groupOf) };
    });
    const m = { t: 8, r: 4, b: 24, l: 40 };
    const pw = W - m.l - m.r, ph = H - m.t - m.b;
    const scale = shareMode ? { max: 1, ticks: [0, 0.25, 0.5, 0.75, 1] } : niceTicks(Math.max(1, ...cells.map(cell => cell.total)), 4);
    const Y = v => m.t + ph - v / scale.max * ph;
    const step = pw / columns.length, bw = Math.min(64, step * 0.74);
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': 'Questions by subject in each block of episodes' });
    for (const t of scale.ticks) {
      svg.append(s('line', { class: t === 0 ? 'baseline' : 'gridline', x1: m.l, x2: W - m.r, y1: r2(Y(t)), y2: r2(Y(t)) }));
      svg.append(s('text', { class: 'tick', x: m.l - 6, y: Y(t) + 4, 'text-anchor': 'end' }, shareMode ? fmtPct(t) : fmtCompact(t)));
    }
    const segs = [];
    const emphasise = key => segs.forEach(([k, el]) => el.classList.toggle('faded', !!key && k !== key));
    cells.forEach((cell, i) => {
      const x = m.l + i * step + (step - bw) / 2;
      let acc = 0;
      for (const sr of series) {
        const n = cell.counts.get(sr.key) || 0;
        if (!n) continue;
        const v = shareMode ? n / cell.total : n;
        const top = Y(acc + v), bottom = Y(acc);
        const rect = s('rect', { class: 'stack-seg', x: r2(x), y: r2(top), width: r2(bw), height: r2(Math.max(0.5, bottom - top)), style: `fill:${sr.color};fill-opacity:${sr.shade || 1}` });
        rect.addEventListener('pointermove', ev => {
          emphasise(sr.key);
          showTip(ev, `Episodes ${cell.col.label}`, [
            { value: fmtShare(n / cell.total), label: sr.label, color: sr.color, shade: sr.shade },
            { value: fmtInt(n), label: `of ${plural(cell.total, 'question')} in these episodes` }], onPick ? 'Click to filter by this subject' : null);
        });
        rect.addEventListener('pointerleave', () => { emphasise(selected); hideTip(); });
        if (onPick) rect.addEventListener('click', () => { hideTip(); onPick(sr.key); });
        segs.push([sr.key, rect]);
        svg.append(rect);
        acc += v;
      }
      svg.append(s('text', { class: 'tick', x: r2(x + bw / 2), y: H - 6, 'text-anchor': 'middle' }, cell.col.label));
    });
    container.append(svg);
    emphasise(selected);
  }
  registerChart(draw, container);
  return { setShare(on) { shareMode = on; draw(); } };
}

/* ---------- Episode column chart (columns + rolling average, crosshair, click to open) ---------- */
function episodeChart(container, cfg) {
  let setCross = null;
  const height = fillCard(container, cfg.height || 200);
  function draw() {
    if (setCross) hoverBus.delete(setCross);
    container.replaceChildren();
    const eps = cfg.episodes;
    const values = eps.map(e => { const v = cfg.value(e); return v == null || !Number.isFinite(v) ? null : v; });
    const defined = values.filter(v => v != null);
    if (!defined.length) { container.append(h('p', { class: 'muted', text: 'No data to show.' })); return; }
    const W = Math.max(260, container.clientWidth), H = height();
    const m = { t: 8, r: 6, b: 22, l: 42 };
    const pw = W - m.l - m.r, ph = H - m.t - m.b;
    const { max, ticks } = niceTicks(Math.max(...defined), 4);
    const n = eps.length, step = pw / n;
    const gap = step >= 8 ? 2 : step >= 3 ? 1 : 0;
    const bw = Math.max(1, Math.min(24, step - gap));
    const X = i => m.l + i * step + step / 2;
    const Y = v => m.t + ph - (v / max) * ph;
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': `${cfg.label} by episode`,
      style: cfg.color ? `--series-fill:${cfg.color};--series-opacity:.42;--series-line:${cfg.color}` : null });
    for (const t of ticks) {
      svg.append(s('line', { class: t === 0 ? 'baseline' : 'gridline', x1: m.l, x2: W - m.r, y1: r2(Y(t)), y2: r2(Y(t)) }));
      svg.append(s('text', { class: 'tick', x: m.l - 6, y: Y(t) + 4, 'text-anchor': 'end' }, (cfg.tick || fmtCompact)(t)));
    }
    for (const i of episodeTicks(eps, step)) svg.append(s('text', { class: 'tick', x: r2(X(i)), y: H - 5, 'text-anchor': 'middle' }, String(eps[i].n)));
    const columns = s('g');
    values.forEach((v, i) => { if (v > 0) columns.append(s('path', { class: 'col', d: columnPath(X(i) - bw / 2, Y(v), bw, Y(0) - Y(v), 4) })); });
    svg.append(columns);
    const average = n >= AVG ? rolling(values, AVG) : null;
    if (average) svg.append(s('path', { class: 'trend', d: linePath(average.map((v, i) => v == null ? null : [X(i), Y(v)])) }));
    const highlight = s('path', { class: 'col-hl', d: '' });
    const cross = s('line', { class: 'crosshair', x1: 0, x2: 0, y1: m.t, y2: m.t + ph, visibility: 'hidden' });
    const hit = s('rect', { class: cfg.onSelect ? 'hit-area clickable' : 'hit-area', x: m.l, y: m.t, width: pw, height: ph });
    svg.append(highlight, cross, hit);
    // While another chart on the page is hovered, this one shows its own figures for that episode beside its crosshair.
    const peek = h('div', { class: 'peek', hidden: true, 'aria-hidden': 'true' });
    container.append(svg, peek);

    const indexAt = ev => {
      const box = svg.getBoundingClientRect();
      const x = (ev.clientX - box.left) * (W / box.width);
      return Math.max(0, Math.min(n - 1, Math.floor((x - m.l) / step)));
    };
    const mark = i => {
      if (i == null || i < 0) { cross.setAttribute('visibility', 'hidden'); highlight.setAttribute('d', ''); return; }
      cross.setAttribute('x1', r2(X(i))); cross.setAttribute('x2', r2(X(i))); cross.setAttribute('visibility', 'visible');
      const v = values[i];
      highlight.setAttribute('d', v > 0 ? columnPath(X(i) - bw / 2, Y(v), bw, Y(0) - Y(v), 4) : '');
    };
    const colKey = cfg.color ? { color: cfg.color, shade: 0.42 } : { color: 'var(--acc-dim)' };
    const avgKey = { color: cfg.color || 'var(--acc-hi)' };
    const rowsAt = i => [{ value: values[i] == null ? '–' : cfg.format(values[i]), label: cfg.label, ...colKey }]
      .concat(average && average[i] != null ? [{ value: cfg.format(average[i]), label: `${AVG}-episode average`, ...avgKey }] : []);
    const showPeek = i => {
      if (i == null || i < 0) { peek.hidden = true; return; }
      peek.replaceChildren(h('div', { class: 'tt-title', text: `Episode ${eps[i].n}` }), ...rowsAt(i).map(row => h('div', { class: 'tt-row' },
        h('span', { class: 'tt-key', style: `background:${row.color};opacity:${row.shade || 1}` }), h('strong', { text: row.value }), h('span', { text: row.label }))));
      peek.hidden = false;
      // Beside the crosshair, on whichever side has room.
      const x = X(i), width = peek.offsetWidth;
      peek.style.left = `${Math.round(x + 10 + width <= W - m.r ? x + 10 : Math.max(0, x - 10 - width))}px`;
      peek.style.top = `${m.t}px`;
    };
    setCross = ep => {
      const i = ep == null ? null : eps.findIndex(e => e.n === ep);
      mark(i);
      showPeek(i);
    };
    hoverBus.add(setCross);
    const broadcast = ep => hoverBus.forEach(fn => { if (fn !== setCross) fn(ep); });
    hit.addEventListener('pointermove', ev => {
      const i = indexAt(ev), e = eps[i];
      mark(i);
      broadcast(e.n);
      showTip(ev, `Episode ${e.n}`, rowsAt(i).concat(cfg.extra ? cfg.extra(e) : []), cfg.onSelect ? 'Click to open this episode' : null);
    });
    hit.addEventListener('click', ev => { if (cfg.onSelect) { hideTip(); cfg.onSelect(eps[indexAt(ev)].n); } });
    hit.addEventListener('pointerleave', () => { mark(null); broadcast(null); hideTip(); });
  }
  registerChart(draw, container);
}
function episodeCard(eps, spec) {
  const c = card({ title: spec.title, subtitle: spec.subtitle, legend: legendBar(spec.color), span: spec.span });
  episodeChart(c.body, {
    episodes: eps, value: spec.value, format: spec.format, label: spec.label, tick: spec.tick, extra: spec.extra,
    height: spec.height, color: spec.color, onSelect: n => openEpisode(n),
  });
  return c.el;
}

/* ---------- Horizontal bars ---------- */
function barList(container, { items, format, valueLabel, onSelect, selected }) {
  if (!items.length) { container.replaceChildren(h('p', { class: 'muted', text: 'Nothing to show for this selection.' })); return; }
  // An item's ref, when given, is a tick on the same scale: the value to compare the bar with.
  const max = Math.max(0, ...items.map(it => Math.max(it.value, it.ref || 0))) || 1;
  const box = h('div', { class: 'bars' });
  for (const it of items) {
    const classes = ['bar-row'];
    if (selected) classes.push(selected === it.key ? 'selected' : 'dimmed');
    const row = h(onSelect ? 'button' : 'div', {
      class: classes.join(' '), type: onSelect ? 'button' : null, style: it.color ? `--cat:${it.color}` : null,
      'aria-pressed': onSelect && selected ? String(selected === it.key) : null, tabindex: onSelect ? null : '0',
    },
    h('span', { class: 'bar-label', title: it.label }, h('span', { class: 'bar-text', text: it.label }), it.lang ? h('span', { class: 'lang', text: it.lang }) : null),
    h('span', { class: 'bar-track' }, h('span', { class: 'bar-fill', style: `width:${(Math.max(0, it.value) / max * 100).toFixed(2)}%` }),
      it.ref != null ? h('span', { class: 'bar-ref', style: `left:${(it.ref / max * 100).toFixed(2)}%` }) : null),
    h('span', { class: 'bar-value', text: format(it.value) }));
    attachTip(row, () => [it.title || it.label, [{ value: format(it.value), label: valueLabel, color: it.color }].concat(it.rows || []), it.note]);
    if (onSelect) row.addEventListener('click', () => { hideTip(); onSelect(it.key); });
    box.append(row);
  }
  container.replaceChildren(box);
}

/* ---------- Ranges: the middle half of each group's values, with the median, on one shared scale ---------- */
function quantile(sorted, p) {
  if (!sorted.length) return null;
  const at = (sorted.length - 1) * p, low = Math.floor(at);
  return sorted[low] + (sorted[Math.min(low + 1, sorted.length - 1)] - sorted[low]) * (at - low);
}
function rangeList(container, { items }) {
  if (!items.length) { container.replaceChildren(h('p', { class: 'muted', text: 'Not enough stated ages for this selection.' })); return; }
  const lo = Math.floor(Math.min(...items.map(it => it.low)) / 5) * 5, hi = Math.max(lo + 5, Math.ceil(Math.max(...items.map(it => it.high)) / 5) * 5);
  const at = v => ((v - lo) / (hi - lo) * 100).toFixed(2);
  const box = h('div', { class: 'bars ranges' });
  for (const it of items) {
    const row = h('div', { class: 'bar-row', tabindex: '0', style: `--cat:${it.color}` },
      h('span', { class: 'bar-label', title: it.label }, h('span', { class: 'bar-text', text: it.label })),
      h('span', { class: 'range-track' },
        h('span', { class: 'range-band', style: `left:${at(it.low)}%;width:${(at(it.high) - at(it.low)).toFixed(2)}%` }),
        h('span', { class: 'range-median', style: `left:${at(it.median)}%` })),
      h('span', { class: 'bar-value' }, h('span', { class: 'range-span', text: `${fmtInt(it.low)}–${fmtInt(it.high)}` }), fmtInt(it.median)));
    attachTip(row, () => [it.label, [
      { value: fmtInt(it.median), label: 'median age', color: it.color },
      { value: `${fmtInt(it.low)}–${fmtInt(it.high)}`, label: 'the middle half of stated ages' },
      { value: fmtInt(it.n), label: 'stated ages' }]]);
    box.append(row);
  }
  // The shared age scale, under the last row.
  const ticks = [];
  for (let t = lo; t <= hi; t += 5) ticks.push(t);
  box.append(h('div', { class: 'range-axis', 'aria-hidden': 'true' }, ticks.map(t => h('span', { style: `left:${at(t)}%`, text: String(t) }))));
  container.replaceChildren(box);
}

/* ---------- Diverging bars: change in share between the first and second half of all episodes ---------- */
function divergingBars(container, { items, onSelect }) {
  if (!items.length) { container.replaceChildren(h('p', { class: 'muted', text: 'Not enough questions to compare.' })); return; }
  const max = Math.max(0.5, ...items.map(it => Math.abs(it.value)));
  const box = h('div', { class: 'diverge' });
  for (const it of items) {
    const row = h(onSelect ? 'button' : 'div', { class: 'div-row', type: onSelect ? 'button' : null, tabindex: onSelect ? null : '0' },
      h('span', { class: 'bar-label', title: it.label }, h('span', { class: 'bar-text', text: it.label })),
      h('span', { class: 'div-track' }, h('span', { class: `div-bar ${it.value >= 0 ? 'up' : 'down'}`, style: `width:${(Math.abs(it.value) / max * 50).toFixed(2)}%` })),
      h('span', { class: 'div-value', text: fmtPoints(it.value) }));
    attachTip(row, () => [it.label, [{ value: fmtPoints(it.value), label: 'change in share of questions', color: it.value >= 0 ? 'var(--rise)' : 'var(--fall)' }, { value: it.note, label: '' }]]);
    if (onSelect) row.addEventListener('click', () => { hideTip(); onSelect(it.key); });
    box.append(row);
  }
  container.replaceChildren(box);
}
function divergingLegend(first, second) {
  return h('div', { class: 'legend' },
    h('span', {}, h('span', { class: 'key-rect', style: 'background:var(--rise)' }), `Bigger share in ${second}`),
    h('span', {}, h('span', { class: 'key-rect', style: 'background:var(--fall)' }), `Smaller share than in ${first}`));
}

/* ---------- Heatmap ---------- */
function heatmap(container, { rows, cols, cell, title, colName = c => `episodes ${c.label}`, shareOf = 'of the questions in these episodes' }) {
  // Rows share the height the card has to spare, so a grid beside a taller card fills it.
  const grid = h('div', { class: 'heatmap', role: 'group', 'aria-label': title,
    style: `grid-template-columns:minmax(150px,max-content) repeat(${cols.length},minmax(46px,1fr));grid-template-rows:auto repeat(${rows.length},minmax(30px,1fr))` });
  grid.append(h('div'));
  for (const c of cols) grid.append(h('div', { class: 'heat-head', text: c.label }));
  const values = rows.flatMap(r => cols.map(c => cell(r, c).share));
  const max = Math.max(0, ...values) || 1;
  for (const r of rows) {
    grid.append(h('div', { class: 'heat-label', title: r.label, style: r.color ? `--cat:${r.color}` : null }, r.color ? h('span', { class: 'dot' }) : null, h('span', { class: 'heat-name', text: r.label })));
    for (const c of cols) {
      const v = cell(r, c);
      const step = v.count ? 1 + Math.min(6, Math.floor(v.share / max * 7)) : 0;
      const el = h('div', { class: `heat-cell s${step}`, tabindex: '0', text: v.count ? fmtPct(v.share) : '', 'aria-label': `${r.label}, ${colName(c)}: ${fmtPct(v.share, 1)}` });
      attachTip(el, () => [`${r.label} · ${colName(c)}`, [
        { value: fmtPct(v.share, 1), label: shareOf },
        { value: fmtInt(v.count), label: `of ${plural(v.total, 'question')}` }]]);
      grid.append(el);
    }
  }
  const scale = h('div', { class: 'scale' }, h('span', { text: '0%' }),
    h('span', { class: 'scale-steps' }, [1, 2, 3, 4, 5, 6, 7].map(i => h('span', { style: `background:var(--seq-${i})` }))),
    h('span', { text: fmtPct(max) }));
  container.replaceChildren(grid, scale);
}

/* ---------- Sankey: groups of questions flowing from one set of subjects (left) to another (right) ----------
   Nodes are { key, label, color, note, hint, onPick, pinned }; links { from, to, value, color, questions }. Left nodes
   keep their order; right nodes sit by the average height of the questions reaching them, pinned ones last. A band
   with its questions lists them under the chart when clicked; openFlow(from, to) does the same from elsewhere. */
function sankey(container, { left, right, links, heads, selected = null, label }) {
  const byKey = new Map([...left, ...right].map(n => [n.key, { ...n, value: 0, out: [], in: [] }]));
  const flows = links.filter(l => l.value > 0 && byKey.has(l.from) && byKey.has(l.to))
    .map(l => ({ ...l, source: byKey.get(l.from), target: byKey.get(l.to) }));
  if (!flows.length) { container.replaceChildren(h('p', { class: 'muted', text: 'No questions to show for this selection.' })); return { openFlow() {} }; }
  for (const f of flows) { f.source.value += f.value; f.target.value += f.value; f.source.out.push(f); f.target.in.push(f); }
  const lefts = left.map(n => byKey.get(n.key)).filter(n => n.value);
  const rights = right.map(n => byKey.get(n.key)).filter(n => n.value);
  const total = sum(flows.map(f => f.value));
  const questions = n => (n === 1 ? 'question' : 'questions');
  const bands = [], marks = new Map();
  let hovered = null, chosen = null;

  // The chosen band's questions, under the chart; the band stays lit until the list is closed.
  const detail = h('div', { class: 'flow-detail', hidden: true });
  container.after(detail);
  function openFlow(f) {
    if (!f || !f.questions) return;
    if (chosen === f) { closeFlow(); return; }
    chosen = f;
    const list = f.questions.slice().sort(SORTS.newest.compare), box = h('div');
    detail.replaceChildren(h('div', { class: 'flow-head' },
      h('div', {},
        h('h4', {}, h('span', { class: 'dot', style: `--cat:${f.source.color}` }), f.source.label, h('span', { class: 'flow-arrow', text: '→' }),
          h('span', { class: 'dot', style: `--cat:${f.target.color}` }), f.target.label),
        h('p', { class: 'subtitle', text: `${plural(list.length, 'question')} · newest first · click one for its details` })),
      h('button', { class: 'small-button', type: 'button', text: 'Close', on: { click: closeFlow } })), box);
    questionList(box, list, 6);
    detail.hidden = false;
    paint();
    detail.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  function closeFlow() {
    chosen = null;
    detail.hidden = true;
    detail.replaceChildren();
    paint();
  }

  // A node lights up with its own bands and the nodes at their other ends; a band with its two nodes.
  const touches = (f, key) => f.source.key === key || f.target.key === key;
  function paint() {
    const active = hovered || (chosen ? { flow: chosen } : selected && byKey.has(selected) ? { node: selected } : null);
    const lit = f => !active || (active.flow ? f === active.flow : touches(f, active.node));
    for (const [f, path] of bands) {
      path.classList.toggle('hot', !!active && lit(f));
      path.classList.toggle('faded', !lit(f));
    }
    for (const [key, g] of marks) g.classList.toggle('faded', !!active && active.node !== key && !flows.some(f => lit(f) && touches(f, key)));
  }
  const hover = next => {
    if ((next && next.flow) === (hovered && hovered.flow) && (next && next.node) === (hovered && hovered.node)) return;
    hovered = next;
    paint();
  };
  function nodeTip(n, outgoing) {
    const ends = (outgoing ? n.out : n.in).slice().sort((a, b) => b.value - a.value).slice(0, 3);
    return [n.label, [
      { value: fmtInt(n.value), label: questions(n.value), color: n.color },
      { value: fmtShare(n.value / total), label: `of the ${fmtInt(total)} shown` }]
      .concat(ends.map(f => { const other = outgoing ? f.target : f.source; return { value: fmtInt(f.value), label: `${outgoing ? '→' : '←'} ${other.label}`, color: other.color }; })),
    [n.note, n.onPick ? n.hint : null]];
  }
  const flowTip = f => [`${f.source.label} → ${f.target.label}`, [
    { value: fmtInt(f.value), label: questions(f.value), color: f.color || f.source.color },
    { value: fmtShare(f.value / f.source.value), label: `of ${f.source.label}` },
    { value: fmtShare(f.value / f.target.value), label: `of ${f.target.label}` }],
  f.questions ? (chosen === f ? 'Click to close the list' : `Click to list ${f.value === 1 ? 'this question' : `these ${fmtInt(f.value)} questions`}`) : null];

  function draw() {
    container.replaceChildren();
    bands.length = 0;
    marks.clear();
    const W = Math.max(300, container.clientWidth);
    // Each side keeps a column for its labels, which wrap onto more lines rather than being cut short. The column
    // is only as wide as its longest line, measured in this device's font, so the bands get the rest of the width.
    const side = Math.round(Math.min(230, Math.max(96, W * (W < 520 ? 0.33 : 0.27))));
    const barW = 10, LINE = 15, top = heads ? 28 : 6;
    const chars = Math.max(10, Math.floor((side - 18) / 6.4));
    const k = Math.min(6, Math.max(160, Math.min(380, total * 1.2)) / total);
    // The count stays with the last word, and an ampersand with the word before it (no-break spaces).
    for (const n of byKey.values()) { n.count = fmtInt(n.value); n.lines = wrapWords(`${n.label.replace(/ &/g, ' &')} ${n.count}`, chars); }
    labelRuler.font = `12.5px ${getComputedStyle(document.body).fontFamily}`;
    const widest = nodes => Math.max(48, ...nodes.flatMap(n => n.lines.map(line => labelRuler.measureText(line).width)));
    const x0 = Math.min(side, Math.ceil(widest(lefts)) + 12 + barW) - barW, x1 = W - Math.min(side, Math.ceil(widest(rights)) + 12 + barW);
    // Gaps keep neighbouring labels apart; each column's bars add up to the same total.
    const column = nodes => {
      const gaps = nodes.slice(1).map((n, i) => Math.max(10, (nodes[i].lines.length + n.lines.length) * LINE / 2 + 5 - (nodes[i].value + n.value) * k / 2));
      return { nodes, gaps, height: total * k + sum(gaps) };
    };
    const stack = (col, from) => {
      let y = from;
      col.nodes.forEach((n, i) => { n.y = y; n.h = n.value * k; y += n.h + (col.gaps[i] || 0); });
    };
    const L = column(lefts);
    stack(L, 0);
    const centre = n => n.y + n.h / 2;
    const placed = rights.filter(n => !n.pinned).map(n => [sum(n.in.map(f => f.value * centre(f.source))) / n.value, n]).sort((a, b) => a[0] - b[0]).map(([, n]) => n);
    const R = column(placed.concat(rights.filter(n => n.pinned)));
    const inner = Math.max(L.height, R.height), H = Math.round(top + inner + 8);
    stack(L, top + (inner - L.height) / 2);
    stack(R, top + (inner - R.height) / 2);
    // Bands leave and reach each bar in the order of their other ends, so they cross as little as possible.
    for (const n of L.nodes) { let y = n.y; for (const f of n.out.slice().sort((a, b) => a.target.y - b.target.y)) { f.y0 = y; y += f.value * k; } }
    for (const n of R.nodes) { let y = n.y; for (const f of n.in.slice().sort((a, b) => a.source.y - b.source.y)) { f.y1 = y; y += f.value * k; } }

    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'group', 'aria-label': label });
    if (heads) {
      svg.append(s('text', { class: 'sankey-head', x: x0 + barW, y: 12, 'text-anchor': 'end' }, heads[0]),
        s('text', { class: 'sankey-head', x: x1, y: 12 }, heads[1]));
    }
    const xa = x0 + barW, xb = x1, xm = (xa + xb) / 2;
    const linkLayer = s('g'), nodeLayer = s('g');
    for (const f of flows) {
      const w = f.value * k;
      const path = s('path', { class: f.questions ? 'sankey-link clickable' : 'sankey-link', style: `fill:${f.color || f.source.color}`,
        d: `M${r2(xa)},${r2(f.y0)}C${r2(xm)},${r2(f.y0)} ${r2(xm)},${r2(f.y1)} ${r2(xb)},${r2(f.y1)}V${r2(f.y1 + w)}C${r2(xm)},${r2(f.y1 + w)} ${r2(xm)},${r2(f.y0 + w)} ${r2(xa)},${r2(f.y0 + w)}Z` });
      path.addEventListener('pointermove', ev => { hover({ flow: f }); showTip(ev, ...flowTip(f)); });
      path.addEventListener('pointerleave', () => { hover(null); hideTip(); });
      if (f.questions) path.addEventListener('click', () => { hideTip(); openFlow(f); });
      linkLayer.append(path);
      bands.push([f, path]);
    }
    const place = (n, onLeft) => {
      const x = onLeft ? x0 : x1, cy = n.y + n.h / 2;
      const g = s('g', { class: n.onPick ? 'sankey-node clickable' : 'sankey-node' });
      g.append(s('rect', { class: 'sankey-bar', x: r2(x), y: r2(n.y), width: barW, height: r2(Math.max(1.5, n.h)), rx: 2, style: `fill:${n.color}` }));
      // The count follows the name on its last line, in a quieter ink.
      const text = s('text', { class: 'sankey-label', 'text-anchor': onLeft ? 'end' : 'start' });
      const tx = onLeft ? x - 8 : x + barW + 8, first = cy - (n.lines.length - 1) * LINE / 2 + 4;
      n.lines.forEach((line, i) => text.append(s('tspan', { x: r2(tx), y: r2(first + i * LINE) }, i === n.lines.length - 1 ? line.slice(0, line.lastIndexOf(' ') + 1) : line)));
      text.append(s('tspan', { class: 'sankey-count' }, n.count));
      const reach = Math.max(n.h, n.lines.length * LINE + 4);
      const hit = s('rect', { class: 'sankey-hit', x: onLeft ? 0 : x, y: r2(cy - reach / 2), width: onLeft ? x + barW : W - x, height: r2(reach),
        tabindex: '0', role: n.onPick ? 'button' : null, 'aria-label': `${n.label}: ${fmtInt(n.value)} ${questions(n.value)}` });
      const tip = () => nodeTip(n, onLeft);
      hit.addEventListener('pointermove', ev => { hover({ node: n.key }); showTip(ev, ...tip()); });
      hit.addEventListener('pointerleave', () => { hover(null); hideTip(); });
      hit.addEventListener('focus', () => { hover({ node: n.key }); showTip(pointOf(hit), ...tip()); });
      hit.addEventListener('blur', () => { hover(null); hideTip(); });
      if (n.onPick) {
        hit.addEventListener('click', () => { hideTip(); n.onPick(); });
        hit.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); hideTip(); n.onPick(); } });
      }
      g.append(text, hit);
      nodeLayer.append(g);
      marks.set(n.key, g);
    };
    L.nodes.forEach(n => place(n, true));
    R.nodes.forEach(n => place(n, false));
    svg.append(linkLayer, nodeLayer);
    container.append(svg);
    paint();
  }
  registerChart(draw);
  return { openFlow: (from, to) => openFlow(flows.find(f => f.from === from && f.to === to)) };
}

/* ---------- Strip plot: one dot per question, a tick at the median ---------- */
function stripPlot(container, { rows, onPick }) {
  function draw() {
    container.replaceChildren();
    if (!rows.length) { container.append(h('p', { class: 'muted', text: 'Not enough timed answers for this selection.' })); return; }
    const W = Math.max(300, container.clientWidth), rowH = 30;
    const m = { t: 6, r: 16, b: 26, l: Math.round(Math.min(230, Math.max(120, W * 0.24))) };
    const H = m.t + rows.length * rowH + m.b, pw = W - m.l - m.r;
    const { max, ticks } = niceTicks(Math.max(...rows.flatMap(r => r.items.map(it => it.value))), 6);
    const X = v => m.l + Math.min(v, max) / max * pw;
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': 'Answer length of every question, grouped' });
    for (const t of ticks) {
      svg.append(s('line', { class: t === 0 ? 'baseline' : 'gridline', x1: r2(X(t)), x2: r2(X(t)), y1: m.t, y2: H - m.b }));
      svg.append(s('text', { class: 'tick', x: r2(X(t)), y: H - 8, 'text-anchor': 'middle' }, t === 0 ? '0' : `${t} min`));
    }
    const maxChars = Math.max(10, Math.floor((m.l - 14) / 6.6));
    const hot = s('circle', { class: 'strip-dot hot', r: 5, cx: -20, cy: -20, visibility: 'hidden' });
    rows.forEach((row, i) => {
      const cy = m.t + i * rowH + rowH / 2;
      const group = s('g', { style: `--cat:${row.color || 'var(--acc)'}` });
      group.append(s('text', { class: 'strip-label', x: m.l - 10, y: r2(cy + 4), 'text-anchor': 'end' }, shorten(row.label, maxChars)));
      row.items.forEach((it, j) => {
        it.cx = X(it.value);
        it.cy = cy + ((((j + 1) * 2654435761) % 1000) / 1000 - 0.5) * 16;
        group.append(s('circle', { class: 'strip-dot', cx: r2(it.cx), cy: r2(it.cy), r: 3.5 }));
      });
      const med = median(row.items.map(it => it.value));
      group.append(s('line', { class: 'median-tick', x1: r2(X(med)), x2: r2(X(med)), y1: r2(cy - 11), y2: r2(cy + 11) }));
      svg.append(group);
      const hit = s('rect', { class: onPick ? 'hit-area clickable' : 'hit-area', x: m.l - 6, y: r2(cy - rowH / 2), width: pw + 12, height: rowH });
      const nearest = ev => {
        const box = svg.getBoundingClientRect();
        const x = (ev.clientX - box.left) * (W / box.width);
        return row.items.reduce((best, it) => !best || Math.abs(it.cx - x) < Math.abs(best.cx - x) ? it : best, null);
      };
      hit.addEventListener('pointermove', ev => {
        const it = nearest(ev);
        hot.style.fill = row.color || 'var(--acc)';
        hot.setAttribute('cx', r2(it.cx)); hot.setAttribute('cy', r2(it.cy)); hot.setAttribute('visibility', 'visible');
        showTip(ev, it.q.title, [
          { value: fmtDuration(it.q.length), label: 'until the next question', color: row.color },
          { value: `Ep ${it.q.ep} · Q${it.q.order}`, label: it.q.subName },
          { value: fmtMinutes(med), label: `median for ${row.label}` }], onPick ? 'Click for this question’s details' : null);
      });
      hit.addEventListener('pointerleave', () => { hot.setAttribute('visibility', 'hidden'); hideTip(); });
      if (onPick) hit.addEventListener('click', ev => { hideTip(); onPick(nearest(ev).q); });
      svg.append(hit);
    });
    svg.append(hot);
    container.append(svg);
  }
  registerChart(draw);
}

/* ---------- Columns for a handful of ordered groups (ages, positions) ---------- */
const labelRuler = document.createElement('canvas').getContext('2d');
// Each label has its column's width to itself, measured in this device's font. One too wide for that wraps at its
// spaces, and if a word is still too wide, all the labels get a little smaller, so none runs into the next.
function fitColumnLabels(labels, room) {
  const SIZE = 11, SMALLEST = 9;   // SIZE as .col-label in app.css
  labelRuler.font = `${SIZE}px ${getComputedStyle(document.body).fontFamily}`;
  const width = text => labelRuler.measureText(text).width;
  const lines = labels.map(text => width(text) > room ? text.split(' ') : [text]);
  const size = Math.max(SMALLEST, Math.min(SIZE, SIZE * room / Math.max(...lines.flat().map(width))));
  return { lines, size: r2(size), rowHeight: Math.round(size * 1.2), rows: Math.max(...lines.map(parts => parts.length)) };
}
function ordinalColumns(container, { items, format, label, height = 220 }) {
  const fit = fillCard(container, height);
  function draw() {
    container.replaceChildren();
    if (!items.some(it => it.value > 0)) { container.append(h('p', { class: 'muted', text: 'Nothing to show for this selection.' })); return; }
    const W = Math.max(240, container.clientWidth), H = fit();
    const m = { t: 20, r: 6, b: 24, l: 34 };
    const step = (W - m.l - m.r) / items.length, bw = Math.min(44, step * 0.62);
    const fitted = fitColumnLabels(items.map(it => it.label), step - 4);
    m.b += (fitted.rows - 1) * fitted.rowHeight;
    const ph = H - m.t - m.b;
    const { max, ticks } = niceTicks(Math.max(0, ...items.map(it => it.value)), 4);
    const Y = v => m.t + ph - (v / max) * ph;
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': label });
    for (const t of ticks) {
      svg.append(s('line', { class: t === 0 ? 'baseline' : 'gridline', x1: m.l, x2: W - m.r, y1: r2(Y(t)), y2: r2(Y(t)) }));
      svg.append(s('text', { class: 'tick', x: m.l - 6, y: Y(t) + 4, 'text-anchor': 'end' }, fmtCompact(t)));
    }
    items.forEach((it, i) => {
      const x = m.l + i * step + (step - bw) / 2;
      if (it.value > 0) svg.append(s('path', { class: 'col solid', d: columnPath(x, Y(it.value), bw, Y(0) - Y(it.value), 4) }));
      svg.append(s('text', { class: 'col-value', x: r2(x + bw / 2), y: r2(Y(it.value) - 6), 'text-anchor': 'middle' }, it.value > 0 ? format(it.value) : ''));
      svg.append(s('text', { class: 'col-label', 'text-anchor': 'middle', style: `font-size:${fitted.size}px` },
        fitted.lines[i].map((part, row) => s('tspan', { x: r2(x + bw / 2), y: H - m.b + 17 + row * fitted.rowHeight }, part))));
      const hit = s('rect', { class: 'hit-area', x: r2(m.l + i * step), y: m.t, width: r2(step), height: ph, tabindex: '0' });
      attachTip(hit, () => [it.title || it.label, [{ value: format(it.value), label, color: 'var(--acc)' }].concat(it.rows || [])]);
      svg.append(hit);
    });
    container.append(svg);
  }
  registerChart(draw, container);
}

/* ---------- Sparkline: share of questions in each block of episodes ---------- */
function sparkline(values, labels, title) {
  const n = values.length, max = Math.max(...values) || 1, w = 100 / n;
  const svg = s('svg', { class: 'spark', viewBox: '0 0 100 30', preserveAspectRatio: 'none', role: 'img', 'aria-label': title });
  values.forEach((v, i) => {
    const height = Math.max(1, v / max * 28);
    svg.append(s('rect', { class: i === n - 1 ? 'last' : null, x: r2(i * w + w * 0.15), y: r2(30 - height), width: r2(w * 0.7), height: r2(height) },
      s('title', {}, `Episodes ${labels[i]}: ${fmtPct(v, 1)}`)));
  });
  return svg;
}

/* ---------- Sortable, paged table ---------- */
function dataTable(container, { columns, rows, sortKey, sortDir = 'asc', pageSize = 50, empty = 'Nothing matches.', cls = null }) {
  let key = sortKey, dir = sortDir, shown = pageSize;
  function compare(a, b) {
    if (a == null && b == null) return 0;
    if (a == null) return 1;
    if (b == null) return -1;
    return typeof a === 'string' ? a.localeCompare(b) : a - b;
  }
  function draw() {
    const col = columns.find(c => c.key === key);
    const sorted = col ? rows.slice().sort((a, b) => {
      const va = col.sort(a), vb = col.sort(b);
      if (va == null || vb == null) return compare(va, vb);
      return compare(va, vb) * (dir === 'asc' ? 1 : -1);
    }) : rows;
    const head = h('tr', {}, columns.map(c => {
      const active = c.key === key;
      const th = h('th', { scope: 'col', class: c.num ? 'num' : null, 'aria-sort': active ? (dir === 'asc' ? 'ascending' : 'descending') : null });
      if (c.sort) {
        th.append(h('button', { class: 'sort-button', type: 'button', on: { click: () => {
          if (key === c.key) dir = dir === 'asc' ? 'desc' : 'asc';
          else { key = c.key; dir = c.firstDir || (c.num ? 'desc' : 'asc'); }
          draw();
        } } }, c.label, h('span', { class: 'arrow', text: active ? (dir === 'asc' ? '▲' : '▼') : '↕' })));
      } else th.textContent = c.label;
      return th;
    }));
    // Each cell carries its column's name, for layouts that stack a row's cells as labelled figures.
    const body = h('tbody', {}, sorted.slice(0, shown).map(row => h('tr', {}, columns.map(c => h('td', { class: c.num ? 'num' : null, 'data-label': c.label }, c.render ? c.render(row) : c.sort(row))))));
    if (!rows.length) body.append(h('tr', {}, h('td', { colspan: String(columns.length), class: 'muted', text: empty })));
    const footer = h('div', { class: 'table-footer' }, h('span', { text: rows.length ? `Showing ${fmtInt(Math.min(shown, rows.length))} of ${fmtInt(rows.length)}` : '' }));
    if (shown < rows.length) {
      footer.append(h('button', { class: 'small-button', type: 'button', text: `Show ${fmtInt(Math.min(pageSize, rows.length - shown))} more`, on: { click: () => { shown += pageSize; draw(); } } }));
    }
    // Set column widths keep the columns steady while sorting and paging.
    const widths = columns.some(c => c.width) ? h('colgroup', {}, columns.map(c => h('col', { style: c.width ? `width:${c.width}` : null }))) : null;
    container.replaceChildren(h('div', { class: 'table-wrap' }, h('table', { class: cls }, widths, h('thead', {}, head), body)), footer);
  }
  draw();
}

/* ---------- Question cards ---------- */
// The search terms, marked wherever a word starts with one.
const escapeRe = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function highlight(text, terms) {
  if (!terms || !terms.length || !text) return text;
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])(${terms.map(escapeRe).join('|')})`, 'giu');
  const parts = [];
  let last = 0;
  text.replace(re, (match, before, word, offset) => {
    const at = offset + before.length;
    parts.push(text.slice(last, at), h('mark', { text: word }));
    last = at + word.length;
    return match;
  });
  parts.push(text.slice(last));
  return parts;
}
// The places a question names, most precise first: its cities, then countries and regions no city already covers.
function placeNames(q) {
  const cities = q.cities.map(i => CITIES[i]);
  const places = q.places.map(i => PLACES[i].name).filter(name => !cities.some(c => name.includes(c.name) || name.includes(c.country)));
  return [...new Set([...cities.map(c => c.name), ...places])];
}
// Answer length as a bar on one scale for every card: a full bar is 30 minutes or more.
const LENGTH_SCALE = 30 * 60;
function lengthMeter(q) {
  if (q.length == null) return h('span', { class: 'q-len muted', text: 'Untimed' });
  return h('span', { class: 'q-len', title: `${fmtDuration(q.length)} until the next question` },
    h('span', { class: 'q-len-track', 'aria-hidden': 'true' }, h('span', { style: `width:${Math.max(4, Math.min(100, q.length / LENGTH_SCALE * 100)).toFixed(1)}%` })),
    fmtDuration(q.length));
}
function questionCard(q, terms = null) {
  const who = [q.age ? `Age ${q.age}` : null, ...placeNames(q)].slice(0, 4);
  const comment = isComment(q);
  const el = h('article', { class: comment ? 'q-card comment-card' : 'q-card', style: catStyle(q.cat), tabindex: '0', 'aria-label': `${displayTitle(q)}. Episode ${q.ep}, segment ${q.order}. Open details.` },
    h('div', { class: 'q-top' },
      h('span', { class: 'q-where' }, episodeLink(q.ep, `Ep ${q.ep}`), h('span', { text: ` · Q${q.order}` })),
      lengthMeter(q)),
    h('h4', { class: 'q-title' }, highlight(displayTitle(q), terms)),
    comment ? h('div', { class: 'comment-source' }, icon(YOUTUBE), h('span', { text: 'Viewers’ comments and Super Chats from YouTube, read out on the show' }))
      : h('div', { class: 'q-meta' }, subTag(q), q.also.map(code => h('span', { class: 'tag', title: 'Also about', text: subName(code) }))),
    state.openings && excerptOf(q) ? h('p', { class: comment ? 'q-excerpt comment-quote' : 'q-excerpt' }, highlight(excerptOf(q), terms)) : null,
    h('div', { class: 'q-foot' },
      h('span', { class: 'q-who', text: who.join(' · ') }),
      h('span', { class: 'q-actions' },
        h('button', { class: 'link-button', type: 'button', text: 'Details', on: { click: () => openQuestion(q) } }),
        watchLink(q))));
  // A click or Enter anywhere on the card opens its details; its own links keep their jobs, and selecting text does nothing.
  el.addEventListener('click', ev => {
    if (ev.target.closest('a, button') || String(window.getSelection())) return;
    openQuestion(q);
  });
  el.addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target === el) openQuestion(q); });
  return el;
}
function questionList(container, list, pageSize = 24, { terms = null, empty = 'No questions in this selection. Clear the filter to see them all.' } = {}) {
  let shown = 0;
  const box = h('div', { class: 'q-list' });
  const count = h('span');
  const more = h('button', { class: 'small-button', type: 'button' });
  const showMore = () => {
    for (const q of list.slice(shown, shown + pageSize)) box.append(questionCard(q, terms));
    shown = Math.min(list.length, shown + pageSize);
    count.textContent = list.length ? `Showing ${fmtInt(shown)} of ${plural(list.length, 'question')}` : '';
    more.textContent = `Show ${fmtInt(Math.min(pageSize, list.length - shown))} more`;
    more.hidden = shown >= list.length;
  };
  more.addEventListener('click', showMore);
  container.replaceChildren(list.length ? box : h('p', { class: 'notice' }, empty), h('div', { class: 'list-footer' }, count, more));
  showMore();
}

/* ---------- Question analytics shared by several tabs ---------- */
function categoryItems(qs) {
  const counts = countBy(qs, q => q.cat), total = qs.length || 1;
  return LIVE_CATS.filter(c => counts.get(c.id)).map(c => ({
    key: c.id, label: c.name, value: counts.get(c.id), note: c.description, color: c.color,
    rows: [{ value: fmtShare(counts.get(c.id) / total), label: 'of these questions' }],
  })).sort((a, b) => (a.key === 'other') - (b.key === 'other') || b.value - a.value);
}
function subItems(qs, cat) {
  const counts = countBy(qs, q => q.sub), total = qs.length || 1;
  const subs = cat ? CAT.get(cat).subs : LIVE_CATS.flatMap(c => c.subs);
  return subs.filter(sb => counts.get(sb.id)).map(sb => ({
    key: sb.id, label: sb.name, value: counts.get(sb.id), note: sb.description, color: sb.color,
    rows: [{ value: fmtShare(counts.get(sb.id) / total), label: 'of these questions' }].concat(cat ? [] : [{ value: catName(sb.cat), label: '' }]),
  })).sort((a, b) => b.value - a.value);
}
function pairItems(qs, focus) {
  const counts = new Map();
  for (const q of qs) {
    for (const other of q.alsoCats) {
      if (focus && q.cat !== focus && other !== focus) continue;
      const pair = focus ? (q.cat === focus ? other : q.cat) : [q.cat, other].sort().join('+');
      counts.set(pair, (counts.get(pair) || 0) + 1);
    }
  }
  return [...counts.entries()].map(([key, value]) => ({
    key, value, color: focus ? colorOf(key) : null,
    label: focus ? catName(key) : key.split('+').map(catName).join(' + '),
  })).sort((a, b) => b.value - a.value);
}
function cityItems(qs) {
  const counts = new Map();
  for (const q of qs) for (const i of q.cities) counts.set(i, (counts.get(i) || 0) + 1);
  return [...counts.entries()].map(([i, value]) => ({ key: i, label: CITIES[i].name, value, country: CITIES[i].country })).sort((a, b) => b.value - a.value);
}
function regionItems(qs) {
  const counts = new Map();
  for (const q of qs) for (const region of new Set(q.places.map(i => PLACES[i].region))) counts.set(region, (counts.get(region) || 0) + 1);
  return [...counts.entries()].map(([key, value]) => ({ key, label: key, value })).sort((a, b) => b.value - a.value);
}
function wordItems(qs) {
  const counts = new Map();
  for (const q of qs) for (const w of q.words) counts.set(w, (counts.get(w) || 0) + 1);
  return [...counts.entries()].filter(([, v]) => v > 1).map(([key, value]) => ({ key, label: key, value })).sort((a, b) => b.value - a.value);
}
function halves(eps) {
  const mid = Math.ceil(eps.length / 2);
  const first = eps.slice(0, mid), second = eps.slice(mid);
  const label = part => part.length ? `episodes ${part[0].n}–${part[part.length - 1].n}` : '';
  return { first: new Set(first.map(e => e.n)), firstLabel: label(first), secondLabel: label(second) };
}
function shiftItems(qs, keyOf, keys, labelOf) {
  const { first } = halves(EPISODES);
  const a = qs.filter(q => first.has(q.ep)), b = qs.filter(q => !first.has(q.ep));
  if (!a.length || !b.length) return [];
  const ca = countBy(a, keyOf), cb = countBy(b, keyOf);
  return keys.map(key => {
    const pa = (ca.get(key) || 0) / a.length, pb = (cb.get(key) || 0) / b.length;
    return { key, label: labelOf(key), value: (pb - pa) * 100, a: pa, b: pb, n: (ca.get(key) || 0) + (cb.get(key) || 0),
      note: `${fmtPct(pa, 1)} → ${fmtPct(pb, 1)} of questions` };
  });
}
// Rising and falling subjects: categories overall, or the subcategories of the selected category.
function shiftsFor(minimum) {
  const scoped = state.cat ? QUESTIONS.filter(q => q.cat === state.cat) : QUESTIONS;
  const keys = state.cat ? CAT.get(state.cat).subs.map(sb => sb.id) : TOPICS.map(c => c.id);
  return shiftItems(scoped, state.cat ? q => q.sub : q => q.cat, keys, state.cat ? subName : catName)
    .filter(it => it.n >= minimum).sort((a, b) => b.value - a.value);
}
const AGE_BINS = [[13, 17, 'Under 18'], [18, 21, '18–21'], [22, 25, '22–25'], [26, 29, '26–29'], [30, 34, '30–34'], [35, 39, '35–39'], [40, 99, '40+']];
function ageItems(qs) {
  const ages = qs.map(q => q.age).filter(Boolean);
  return AGE_BINS.map(([lo, hi, label]) => {
    const n = ages.filter(a => a >= lo && a <= hi).length;
    return { key: label, label, value: n, title: `Age ${label}`, rows: [{ value: fmtPct(n / (ages.length || 1)), label: 'of stated ages' }] };
  });
}
function positionItems(qs) {
  const groups = [1, 2, 3, 4, 5, 6, 7, 8].map(p => ({ label: `Q${p}`, test: q => q.order === p })).concat([{ label: 'Q9+', test: q => q.order >= 9 }]);
  return groups.map(g => {
    const lengths = qs.filter(q => g.test(q) && q.length != null).map(q => q.length / 60);
    return { key: g.label, label: g.label, value: median(lengths) || 0, title: `Question ${g.label.slice(1)} in an episode`,
      rows: [{ value: fmtInt(lengths.length), label: 'timed answers' }] };
  });
}
/* ---------- Answer words: what stands out in the English translation of a subject's answers ---------- */
const ANSWER_GROUPS = (DATA.answerWords || {}).groups || {};
function answerItems(key) {
  const group = ANSWER_GROUPS[key];
  return group ? group.words.map(([word, inside, outside, uses]) => ({
    key: word, label: word, value: inside / group.answers, ref: outside / group.versus, color: colorOf(key),
    rows: [{ value: fmtPct(outside / group.versus), label: 'of all other answers', color: 'var(--ink-soft)' },
      { value: fmtInt(uses), label: `uses in ${plural(inside, 'answer')}` }],
  })) : [];
}
function answerCard(key, span) {
  const group = ANSWER_GROUPS[key], items = answerItems(key);
  const c = card({ title: 'What the answers talk about', subtitle: 'Words that set these answers apart, in the English translation · share of answers using each', span,
    legend: items.length ? h('div', { class: 'legend' },
      h('span', {}, h('span', { class: 'key-rect', style: `background:${colorOf(key)}` }), `These ${plural(group.answers, 'answer')}`),
      h('span', {}, h('span', { class: 'key-tick' }), 'All other answers')) : null });
  if (items.length) barList(c.body, { items: items.slice(0, 10), format: v => fmtPct(v), valueLabel: 'of these answers' });
  else c.body.append(h('p', { class: 'muted', text: group ? 'No word stands out clearly in these answers.' : 'Too few answers here to compare.' }));
  return c.el;
}

function findings(qs) {
  const items = [], total = qs.length;
  if (!state.cat) {
    const top = categoryItems(qs)[0];
    if (top) {
      const lead = subItems(qs.filter(q => q.cat === top.key), top.key)[0];
      items.push(['The biggest subject is ', strong(top.label), `, with ${plural(top.value, 'question')} (${fmtPct(top.value / total)})`,
        lead ? [', led by ', strong(lead.label), ` (${fmtInt(lead.value)})`] : '', '.']);
    }
  } else if (!state.sub) {
    const subs = subItems(qs, state.cat);
    if (subs.length) items.push(['Within ', strong(catName(state.cat)), ', the most common subject is ', strong(subs[0].label), ` (${plural(subs[0].value, 'question')}, ${fmtPct(subs[0].value / total)}).`]);
  } else {
    items.push([strong(subName(state.sub)), ` makes up ${fmtPct(total / CAT_COUNTS.get(state.cat))} of ${catName(state.cat)} questions and ${fmtShare(total / QUESTIONS.length)} of all questions.`]);
  }
  const standout = ANSWER_GROUPS[state.sub || state.cat];
  if (standout && standout.words.length >= 3) {
    const [first, second, third] = standout.words.map(([word]) => word);
    items.push(['The words that most set ', strong(scopeName()), ' answers apart are ', strong(first), ', ', strong(second), ' and ', strong(third), ', going by the English translation.']);
  }
  const shifts = shiftsFor(5);
  const { firstLabel, secondLabel } = halves(EPISODES);
  if (shifts.length >= 2 && shifts[0].value > 0) {
    const up = shifts[0], down = shifts[shifts.length - 1];
    items.push(['Comparing ', firstLabel, ' with ', secondLabel, ', ', strong(up.label), ` grew the most (${fmtPct(up.a)} → ${fmtPct(up.b)} of questions)`,
      down.value < 0 ? [' and ', strong(down.label), ` shrank the most (${fmtPct(down.a)} → ${fmtPct(down.b)})`] : '', '.']);
  }
  if (!state.sub) {
    const groups = (state.cat ? subItems(qs, state.cat) : categoryItems(qs).filter(c => c.key !== 'other' && !CAT.get(c.key).cluster)).map(it => {
      const lengths = qs.filter(q => (state.cat ? q.sub : q.cat) === it.key && q.length != null).map(q => q.length);
      return { label: it.label, n: lengths.length, med: median(lengths) };
    }).filter(g => g.n >= 5).sort((a, b) => b.med - a.med);
    if (groups.length >= 2) {
      items.push([strong(groups[0].label), ` questions get the longest answers (median ${fmtDuration(groups[0].med)}); `, strong(groups[groups.length - 1].label), ` the shortest (${fmtDuration(groups[groups.length - 1].med)}).`]);
    }
  }
  const ages = qs.map(q => q.age).filter(Boolean);
  if (ages.length >= 10) {
    items.push([`${plural(ages.length, 'asker')} state their age: the median is `, strong(String(median(ages))), `, and ${fmtPct(ages.filter(a => a < 30).length / ages.length)} are under 30.`]);
  }
  // Cities rather than countries: the cities in Pakistan, then the ones abroad.
  const cities = cityItems(qs);
  if (cities.length) {
    const named = list => list.map((c, i) => [i ? (i === list.length - 1 ? ' and ' : ', ') : '', strong(c.label), ` (${fmtInt(c.value)})`]);
    const home = cities.filter(c => c.country === 'Pakistan').slice(0, 3), away = cities.filter(c => c.country !== 'Pakistan').slice(0, 3);
    const first = home.length ? home : away;
    const abroad = qs.filter(q => q.places.some(i => PLACES[i].region !== 'Pakistan')).length;
    items.push([`The most mentioned ${first.length > 1 ? 'cities are' : 'city is'} `, named(first),
      home.length && away.length ? ['; abroad, it is ', named(away)] : '',
      `. ${fmtPct(abroad / total)} of these questions mention somewhere outside Pakistan.`]);
  }
  const multi = qs.filter(q => q.alsoCats.length).length;
  const pairs = pairItems(qs, state.cat);
  if (multi && pairs.length) {
    items.push([`${fmtPct(multi / total)} of these questions touch a second subject; the most common pairing is `,
      strong(state.cat ? `${catName(state.cat)} + ${pairs[0].label}` : pairs[0].label), ` (${fmtInt(pairs[0].value)}).`]);
  }
  const answered = qs.filter(q => q.length != null);
  if (answered.length) {
    const top = answered.reduce((a, b) => b.length > a.length ? b : a);
    items.push(['The longest single answer: ', h('a', { href: '#tab=questions', on: { click: ev => { ev.preventDefault(); openQuestion(top); } } }, `“${top.title}”`),
      ` (episode ${top.ep}), ${fmtDuration(top.length)}.`]);
  }
  return h('ul', { class: 'findings' }, items.map(parts => h('li', {}, parts)));
}

/* ---------- Sidebar: sections with the category tree, the theme and the phone drawer ---------- */
const SECTIONS = {
  overview: { label: 'Overview', icon: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z' },
  categories: { label: 'Categories', icon: 'M11 5a8 8 0 1 0 8 8h-8zM13 3a8 8 0 0 1 8 8h-8z' },
  questions: { label: 'Questions', icon: 'M4 5h16v11H9l-5 4zM8 9h8M8 12h5' },
  insights: { label: 'Insights', icon: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.6.5 1 1.2 1 2v.2h5.2v-.2c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z' },
  episodes: { label: 'Episodes', icon: 'M4 20v-9M9.3 20V5M14.6 20v-6M20 20V8' },
  about: { label: 'About', icon: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8v.01' },
};
const navBox = document.getElementById('nav');
const navItems = new Map();
// The category tree hangs under its section, right below the Overview: categories, each with its
// subcategories below it.
const treeBody = h('div', { class: 'tree-body', id: 'tree' });
const treeToggle = h('button', { class: 'nav-expand', type: 'button', 'aria-controls': 'tree', 'aria-label': 'Show or hide the categories' },
  h('span', { class: 'chevron', 'aria-hidden': 'true' }));
for (const tab of TABS) {
  const item = h('button', { class: 'nav-item', type: 'button', 'data-tab': tab, on: { click: () => go(tab) } }, icon(SECTIONS[tab].icon), h('span', { text: SECTIONS[tab].label }));
  navItems.set(tab, item);
  navBox.append(tab === 'categories' ? h('div', { class: 'nav-group' }, h('div', { class: 'nav-row' }, item, treeToggle), treeBody) : item);
}
const openCats = new Set();
function setTreeOpen(open) {
  treeToggle.setAttribute('aria-expanded', String(open));
  treeBody.hidden = !open;
}
// The categories show whenever the sidebar has room for them, unless the reader opened or closed them on this
// visit; their subcategories stay folded until a category's arrow opens them.
let treeChoice = null;
function fitTree() {
  if (treeChoice != null || openCats.size) { setTreeOpen(treeChoice ?? true); return; }
  setTreeOpen(true);
  const rail = document.getElementById('rail');
  if (navBox.scrollHeight > navBox.clientHeight + 1 || rail.scrollHeight > rail.clientHeight + 1) setTreeOpen(false);
}
treeToggle.addEventListener('click', () => {
  treeChoice = treeToggle.getAttribute('aria-expanded') !== 'true';
  setTreeOpen(treeChoice);
});
try { localStorage.removeItem('ganji-tree'); } catch (error) { /* storage unavailable */ }
window.addEventListener('resize', debounce(fitTree, 150));
function renderTree() {
  const filtering = FILTER_TABS.has(state.tab);
  const all = h('button', { class: 'tree-row tree-all', type: 'button', style: '--cat:var(--ink-soft)', 'aria-current': filtering && !state.cat ? 'true' : null,
    on: { click: () => pickCategory('') } },
  h('span', { class: 'dot' }), h('span', { class: 'name', text: 'All questions' }), h('span', { class: 'count', text: fmtInt(QUESTIONS.length) }));
  const items = LIVE_CATS.map(c => {
    const open = openCats.has(c.id);
    const toggle = h('button', { class: 'tree-toggle', type: 'button', 'aria-expanded': String(open), 'aria-label': `${open ? 'Hide' : 'Show'} subcategories of ${c.name}` },
      h('span', { class: 'chevron', 'aria-hidden': 'true' }));
    toggle.addEventListener('click', () => {
      if (openCats.has(c.id)) openCats.delete(c.id); else openCats.add(c.id);
      renderTree();
    });
    const row = h('button', { class: 'tree-row', type: 'button', style: `--cat:${c.color}`, title: c.description,
      'aria-current': filtering && state.cat === c.id && !state.sub ? 'true' : null, on: { click: () => pickCategory(c.id) } },
    h('span', { class: 'dot' }), h('span', { class: 'name', text: c.name }), h('span', { class: 'count', text: fmtInt(CAT_COUNTS.get(c.id)) }));
    const subs = open ? h('div', { class: 'tree-subs' }, c.subs.map(sb => h('button', { class: 'tree-row', type: 'button', title: sb.description,
      'aria-current': filtering && state.sub === sb.id ? 'true' : null, on: { click: () => pickCategory(c.id, sb.id) } },
    h('span', { class: 'name', text: sb.name }), h('span', { class: 'count', text: fmtInt(SUB_COUNTS.get(sb.id)) })))) : null;
    return h('div', { class: 'tree-item' }, toggle, row, subs);
  });
  treeBody.replaceChildren(all, ...items);
  fitTree();
}

// The theme is picked in Settings (see the end of this file) and kept for the next visit.
const THEMES = [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']];
let currentTheme = 'auto';
function applyTheme(theme) {
  currentTheme = theme;
  if (theme === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  try { localStorage.setItem('ganji-theme', theme); } catch (error) { /* storage unavailable */ }
}
let savedTheme = 'auto';
try { savedTheme = localStorage.getItem('ganji-theme') || 'auto'; } catch (error) { /* storage unavailable */ }
applyTheme(THEMES.some(([t]) => t === savedTheme) ? savedTheme : 'auto');

const rail = document.getElementById('rail');
const scrim = document.getElementById('scrim');
const menuButton = document.getElementById('menu-button');
function openRail() {
  rail.classList.add('open');
  scrim.hidden = false;
  menuButton.setAttribute('aria-expanded', 'true');
  const current = navBox.querySelector('[aria-current="page"]');
  if (current) current.focus();
}
function closeRail() {
  if (!rail.classList.contains('open')) return;
  rail.classList.remove('open');
  scrim.hidden = true;
  menuButton.setAttribute('aria-expanded', 'false');
}
menuButton.addEventListener('click', () => rail.classList.contains('open') ? closeRail() : openRail());
scrim.addEventListener('click', closeRail);
document.getElementById('rail-close').addEventListener('click', () => { closeRail(); menuButton.focus(); });
document.addEventListener('keydown', ev => { if (ev.key === 'Escape') { hideTip(); if (!sheet.isOpen()) closeRail(); } });

/* ---------- Top bar: page title and active filter ---------- */
const pageTitle = document.getElementById('page-title');
const pageSub = document.getElementById('page-sub');
const chipBox = document.getElementById('filter-chip');
const SUBTITLES = {
  overview: () => `${fmtInt(QUESTIONS.length)} viewer questions from ${fmtInt(EPISODES.length)} episodes, in ${TOPICS.length} categories and ${SUBTOPIC_COUNT} subcategories`,
  categories: () => state.cat ? 'One category in detail: its subcategories, trends, connections and questions' : 'How the questions are grouped, and how each subject changed over the years',
  questions: () => `Search and filter all ${fmtInt(QUESTIONS.length)} questions, see what a selection has in common, and open any one for its details`,
  insights: () => 'Where the answer time goes, who asks, the places they mention and what is changing',
  episodes: () => 'Length, pace and subjects of every episode · click one for its profile',
  about: () => 'What this app shows, how to use it, and how the data was made',
};
function updateChrome() {
  for (const [tab, b] of navItems) {
    if (tab === state.tab) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  // The bar names the section; a category's own name and description head its page below.
  pageTitle.textContent = SECTIONS[state.tab].label;
  pageSub.textContent = SUBTITLES[state.tab]();
  document.title = `${state.tab === 'categories' && state.cat ? catName(state.cat) : SECTIONS[state.tab].label} · Ask Ganji Swag Analytics`;
  chipBox.replaceChildren();
  if (FILTER_TABS.has(state.tab) && state.cat && state.tab !== 'categories') {
    chipBox.append(h('span', { class: 'filter-chip', style: catStyle(state.cat) },
      h('span', { class: 'dot' }), h('span', { text: state.sub ? `${catName(state.cat)} › ${subName(state.sub)}` : catName(state.cat) }),
      h('button', { type: 'button', 'aria-label': 'Clear the category filter', title: 'Clear filter', text: '×', on: { click: () => setFilter('', '') } })));
  }
  renderTree();
}

/* ---------- Overview ---------- */
function renderOverview(panel) {
  const qs = scopedQuestions();
  const cat = state.cat ? CAT.get(state.cat) : null;
  const scope = scopeName();
  const ages = qs.map(q => q.age).filter(Boolean);

  const donut = card({ title: cat ? `Inside ${cat.name}` : 'What viewers ask about',
    subtitle: cat ? 'Subcategories by number of questions · click one to filter, or the centre to go back' : 'Categories in the inner ring, their subcategories outside · click a slice or a row to zoom in' });
  if (cat) donut.actions.prepend(h('button', { class: 'small-button', type: 'button', text: '← All categories', on: { click: () => setFilter('', '') } }));
  sunburst(donut.body, { cat: state.cat, sub: state.sub, onPick: (c, sb) => setFilter(c, sb), onBack: () => setFilter('', '') });
  panel.append(donut.el);

  // The map of every question: what each subject is asked about with, and the findings worth a look on it.
  const map = card({ title: 'How the questions connect',
    subtitle: 'Each dot is a question, grouped by subcategory around its category · lines join subjects asked about together · drag to move, pinch or Ctrl + scroll to zoom: closer shows the questions, further shows the categories',
    legend: h('div', { class: 'map-intro' }, mapFindings()) });
  subjectMap(map.body);
  panel.append(map.el);

  const series = cat ? cat.subs.map(sb => ({ key: sb.id, label: sb.name, color: sb.tone, shade: 1 }))
    : LIVE_CATS.map(c => ({ key: c.id, label: c.name, color: c.color, shade: 1 }));
  const blocks = eras(EPISODES);
  const pool = cat ? QUESTIONS.filter(q => q.cat === cat.id) : QUESTIONS;
  const groupOf = cat ? q => q.sub : q => q.cat;
  const trend = card({ title: cat ? `${cat.name} over time` : 'Subjects over time',
    subtitle: `Questions in each block of ${Math.ceil(EPISODES.length / blocks.length)} episodes · click a band to filter`, span: 'span-7', legend: seriesLegend(series),
  });
  const stacked = stackedColumns(trend.body, { qs: pool, series, groupOf, selected: state.sub || null,
    onPick: key => cat ? setFilter(cat.id, state.sub === key ? '' : key) : setFilter(key, '') });
  trend.actions.prepend(segmented('Measure', [['Share', true], ['Count', false]], state.share, on => { state.share = on; stacked.setShare(on); }));
  const summary = card({ title: 'Key findings', subtitle: scope ? `For questions about ${scope}` : 'Across all episodes', span: 'span-5' });
  summary.body.append(findings(qs));
  panel.append(trend.el, summary.el);

  const counts = countBy(qs, q => q.ep);
  panel.append(episodeCard(EPISODES, {
    title: scope ? `${scope}: questions per episode` : 'Questions per episode', subtitle: 'Index entries in each episode · click a column to open it',
    label: 'Questions', value: e => counts.get(e.n) || 0, format: fmtInt, color: cat ? cat.color : null, span: 'span-12', height: 300,
    extra: e => (QS_BY_EP.get(e.n) || []).filter(inScope).slice(0, 3).map(q => ({ value: `Q${q.order}`, label: shorten(q.title, 60) })),
  }));

  const top = cat ? null : subItems(qs).slice(0, 10);
  const second = cat
    ? card({ title: 'Often comes with', subtitle: 'Other categories tagged on the same questions · click to switch', span: 'span-4' })
    : card({ title: 'Most common subcategories', subtitle: 'Across every category · click to filter', span: 'span-4' });
  if (cat) barList(second.body, { items: pairItems(qs, cat.id).slice(0, 10), format: fmtInt, valueLabel: 'questions in both', onSelect: key => setFilter(key, '') });
  else barList(second.body, { items: top, format: fmtInt, valueLabel: 'questions', onSelect: key => setFilter(SUB.get(key).cat, key) });

  const shifts = shiftsFor(3);
  const movers = shifts.length > 12 ? shifts.slice(0, 6).concat(shifts.slice(-6)) : shifts;
  const { firstLabel, secondLabel } = halves(EPISODES);
  const change = card({ title: 'Rising and falling', subtitle: `Change in share of ${cat ? `${cat.name} questions` : 'questions'}, ${firstLabel} vs ${secondLabel}`, span: 'span-4',
    legend: divergingLegend(firstLabel, secondLabel) });
  divergingBars(change.body, { items: movers, onSelect: key => cat ? setFilter(cat.id, key) : setFilter(key, '') });

  const ageList = ageItems(qs);
  const agesCard = card({ title: 'How old are the askers?', subtitle: ages.length ? `${plural(ages.length, 'question')} state an age · median ${median(ages)}` : 'No ages stated in these questions', span: 'span-4' });
  ordinalColumns(agesCard.body, { items: ageList, format: fmtInt, label: 'questions', height: 250 });
  panel.append(second.el, change.el, agesCard.el);
}

/* ---------- Categories ---------- */
// Questions grouped by the band they make in a Sankey: pairOf(q) names its two ends as "from>to".
function bandsOf(qs, pairOf) {
  const groups = new Map();
  for (const q of qs) {
    for (const pair of [].concat(pairOf(q))) {
      if (!groups.has(pair)) groups.set(pair, []);
      groups.get(pair).push(q);
    }
  }
  return [...groups.entries()].map(([pair, questions]) => ({ pair: pair.split('>'), value: questions.length, questions })).sort((a, b) => b.value - a.value);
}
// The questions that also touch a second category, from their main category to that one.
function connectionsCard() {
  const links = bandsOf(QUESTIONS, q => q.alsoCats.map(other => `${q.cat}>${other}`)).map(l => ({ ...l, from: `from:${l.pair[0]}`, to: `to:${l.pair[1]}` }));
  const total = sum(links.map(l => l.value));
  const node = (end, c) => ({ key: `${end}:${c.id}`, label: c.name, color: c.color, note: c.description, hint: 'Click to open this category',
    onPick: () => go('categories', { cat: c.id, sub: '' }) });
  const flows = card({ title: 'How subjects connect', subtitle: `The ${plural(total, 'question')} that also touch a second category, from their main category to the other · click a band to list its questions, or a category to open it` });
  sankey(flows.body, { left: LIVE_CATS.map(c => node('from', c)), right: LIVE_CATS.map(c => node('to', c)), links,
    heads: ['Main category', 'Also about'], label: 'Questions by main category and the second category they touch' });
  return flows.el;
}
// A category's questions, from their subcategory to the second subject they are tagged with, if any.
function secondSubjectsCard(cat, inCat) {
  const links = bandsOf(inCat, q => `${q.sub}>${q.alsoCats[0] || (q.also.length ? 'same' : 'none')}`)
    .map(l => ({ ...l, from: l.pair[0], to: l.pair[1], color: l.pair[1] === 'none' ? 'var(--muted)' : null }));
  const left = cat.subs.map(sb => ({ key: sb.id, label: sb.name, color: sb.tone, note: sb.description,
    hint: state.sub === sb.id ? 'Click to show the whole category' : 'Click to narrow this page to it', onPick: () => setFilter(cat.id, state.sub === sb.id ? '' : sb.id) }));
  const right = LIVE_CATS.filter(c => c.id !== cat.id).map(c => ({ key: c.id, label: c.name, color: c.color, note: c.description,
    hint: 'Click to open this category', onPick: () => go('categories', { cat: c.id, sub: '' }) }))
    .concat([{ key: 'same', label: `Another ${cat.name} subject`, color: cat.color, note: `Tagged with a second subcategory of ${cat.name}`, pinned: true },
      { key: 'none', label: 'No second subject', color: 'var(--muted)', note: 'Questions about this subject alone', pinned: true }]);
  const toName = key => right.find(n => n.key === key).label;
  const flows = card({ title: 'Subcategories and second subjects', subtitle: 'Each band is a group of questions, from their subcategory to the other subject they also touch · click a band to list its questions, or either side to go there' });
  sankey(flows.body, { left, right, links, heads: ['Subcategory', 'Also about'], selected: state.sub || null, label: `${cat.name} questions by subcategory and second subject` });
  return flows.el;
}
function categoryCard(cat, eraList) {
  const inCat = QUESTIONS.filter(q => q.cat === cat.id);
  const answered = inCat.filter(q => q.length != null).map(q => q.length);
  const shares = eraList.map(era => {
    const inEra = QUESTIONS.filter(q => q.ep >= era.from && q.ep <= era.to);
    return inEra.length ? inEra.filter(q => q.cat === cat.id).length / inEra.length : 0;
  });
  return h('a', { class: 'cat-card', href: `#tab=categories&cat=${cat.id}`, style: `--cat:${cat.color}`,
    on: { click: ev => { ev.preventDefault(); go('categories', { cat: cat.id, sub: '' }); } } },
  h('div', { class: 'cat-card-top' },
    h('h3', {}, h('span', { class: 'dot' }), cat.name),
    h('div', {}, h('div', { class: 'cat-count', text: fmtInt(inCat.length) }), h('div', { class: 'cat-share', text: `${fmtShare(inCat.length / QUESTIONS.length)} of all` }))),
  h('p', { class: 'cat-desc', text: cat.description }),
  sparkline(shares, eraList.map(e => e.label), `${cat.name}: share of questions in each block of episodes`),
  h('div', { class: 'cat-subs' }, subItems(inCat, cat.id).slice(0, 4).map(it => h('div', { class: 'cat-sub' }, h('span', { text: it.label }), h('span', { text: fmtInt(it.value) })))),
  h('div', { class: 'cat-foot' }, h('span', { text: `${plural(cat.subs.length, 'subcategory', 'subcategories')} · median answer ${fmtDuration(median(answered))}` }), h('span', { text: 'Explore →' })));
}
function renderCategories(panel) {
  if (state.cat) { renderCategoryDetail(panel); return; }
  const eraList = eras(EPISODES);
  panel.append(connectionsCard());
  panel.append(h('div', { class: 'cat-grid' }, LIVE_CATS.map(c => categoryCard(c, eraList))));
}
function renderCategoryDetail(panel) {
  const cat = CAT.get(state.cat);
  const inCat = QUESTIONS.filter(q => q.cat === cat.id), qs = inCat.filter(inScope);
  const sub = state.sub ? SUB.get(state.sub) : null;
  const crumb = (label, onClick) => h('a', { href: '#', on: { click: ev => { ev.preventDefault(); onClick(); } } }, label);
  const answered = qs.filter(q => q.length != null).map(q => q.length);
  const ages = qs.map(q => q.age).filter(Boolean);
  const facts = [plural(qs.length, 'question'),
    sub ? `${fmtPct(qs.length / inCat.length)} of ${cat.name}` : `${fmtShare(qs.length / QUESTIONS.length)} of all questions`,
    `in ${fmtInt(new Set(qs.map(q => q.ep)).size)} of ${plural(EPISODES.length, 'episode')}`,
    answered.length ? `median answer ${fmtDuration(median(answered))}` : null];
  panel.append(h('div', { class: 'detail span-12' },
    h('nav', { class: 'crumbs', 'aria-label': 'Breadcrumb' },
      crumb('All categories', () => setFilter('', '')), h('span', { 'aria-hidden': 'true', text: '›' }),
      sub ? [crumb(cat.name, () => setFilter(cat.id, '')), h('span', { 'aria-hidden': 'true', text: '›' }), h('span', { text: sub.name })] : h('span', { text: cat.name })),
    h('div', { class: 'detail-head', style: `--cat:${cat.color}` }, h('span', { class: 'dot' }),
      h('div', {}, h('h2', { text: sub ? sub.name : cat.name }), h('p', { text: sub ? sub.description : cat.description }),
        h('p', { class: 'detail-facts', text: facts.filter(Boolean).join(' · ') })))));

  const subsCard = card({ title: 'Subcategories', subtitle: 'Click one to narrow this page', span: 'span-5' });
  barList(subsCard.body, { items: subItems(inCat, cat.id), format: fmtInt, valueLabel: 'questions', selected: state.sub, onSelect: key => setFilter(cat.id, state.sub === key ? '' : key) });
  const counts = countBy(qs, q => q.ep);
  panel.append(subsCard.el, episodeCard(EPISODES, {
    title: 'Over time', subtitle: `${sub ? sub.name : cat.name} questions per episode · click to open an episode`, label: 'Questions',
    value: e => counts.get(e.n) || 0, format: fmtInt, color: cat.color, span: 'span-7', height: 260,
    extra: e => (QS_BY_EP.get(e.n) || []).filter(inScope).slice(0, 3).map(q => ({ value: `Q${q.order}`, label: shorten(q.title, 60) })),
  }));

  if (!sub && cat.subs.length > 1) {
    const cols = eras(EPISODES);
    const rows = subItems(inCat, cat.id).map(it => ({ key: it.key, label: it.label }));
    const lists = new Map(cols.map(c => [c.key, inCat.filter(q => q.ep >= c.from && q.ep <= c.to)]));
    const cell = (r, c) => {
      const list = lists.get(c.key), count = list.filter(q => q.sub === r.key).length;
      return { count, total: list.length, share: list.length ? count / list.length : 0 };
    };
    const heat = card({ title: `What ${cat.name} questions were about, over time`, subtitle: 'Share of the category’s questions in each block of episodes' });
    heatmap(heat.body, { rows, cols, cell, title: 'Share of the category’s questions by block of episodes' });
    panel.append(heat.el);
  }
  panel.append(secondSubjectsCard(cat, inCat));

  // With the English translation, what the answers talk about; the flows above already show the second subjects.
  let pairCard;
  if (DATA.answerWords) pairCard = { el: answerCard(sub ? sub.id : cat.id, 'span-4') };
  else {
    const pairs = pairItems(qs, cat.id);
    pairCard = card({ title: 'Often comes with', subtitle: 'Other categories tagged on the same questions', span: 'span-4' });
    barList(pairCard.body, { items: pairs.slice(0, 8), format: fmtInt, valueLabel: 'questions in both', onSelect: key => go('categories', { cat: key, sub: '' }) });
  }
  const words = wordItems(qs);
  const wordCard = card({ title: 'Words in these questions', subtitle: 'Most frequent words in the question titles', span: 'span-4' });
  barList(wordCard.body, { items: words.slice(0, 10), format: fmtInt, valueLabel: 'titles' });
  const ageList = ageItems(qs);
  const agesCard = card({ title: 'Asker ages', subtitle: ages.length ? `${plural(ages.length, 'question')} state an age` : 'No ages stated', span: 'span-4' });
  ordinalColumns(agesCard.body, { items: ageList, format: fmtInt, label: 'questions', height: 250 });
  panel.append(pairCard.el, wordCard.el, agesCard.el);

  const list = card({ title: plural(qs.length, 'question'), subtitle: 'Newest first · click one for its details, or watch the answer on YouTube' });
  list.actions.append(h('button', { class: 'small-button', type: 'button', text: 'Search these →', on: { click: () => browse(cat.id, state.sub) } }));
  questionList(list.body, qs.slice().sort(SORTS.newest.compare), 16);
  panel.append(list.el);
}

/* ---------- Questions explorer ----------
   A search over titles, subjects, places and openings; filters for the subject, the asker's age, the place named,
   the era and the answer's length, each option showing how many questions it would leave; a summary of what the
   selection has in common; and the questions themselves, each opening its details or its moment on YouTube. */
const SEARCH_ICON = 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4.2-4.2';
const SHUFFLE_ICON = 'M16 4h4v4M4 20 20 4M20 16v4h-4M14.5 14.5 20 20M4 4l5 5';
const ALL_LENGTHS = QUESTIONS.map(q => q.length).filter(v => v != null).sort((a, b) => a - b);
const MEDIAN_LENGTH = median(ALL_LENGTHS);
const facetLabel = { age: 'Asker’s age', place: 'Place named', era: 'When', len: 'Answer length' };
const facetOptions = { age: AGE_FILTERS, place: PLACE_FILTERS, era: ERA_FILTERS, len: LENGTH_FILTERS };
// The most frequent title words, leaving out a word that only extends one already listed (pakistani after pakistan):
// a search for the shorter one finds both.
function distinctWords(items, count) {
  const kept = [];
  for (const it of items) {
    if (kept.some(k => (it.key.startsWith(k.key) || k.key.startsWith(it.key)) && Math.abs(it.key.length - k.key.length) <= 2)) continue;
    kept.push(it);
    if (kept.length === count) break;
  }
  return kept;
}
// How a typical answer here compares with all answers, in words.
function lengthVersus(value) {
  if (value == null || MEDIAN_LENGTH == null) return '';
  const diff = value - MEDIAN_LENGTH;
  return Math.abs(diff) < 45 ? 'about the usual length' : `${fmtDuration(Math.abs(diff))} ${diff > 0 ? 'longer' : 'shorter'} than usual`;
}
// Share of each block of episodes' questions in a selection, as a row of small columns.
function eraColumns(list, whole) {
  const box = h('div', { class: 'era-cols', role: 'img', 'aria-label': 'Questions in each block of episodes' });
  const cells = ERAS.map(era => {
    const all = QUESTIONS.filter(q => q.ep >= era.from && q.ep <= era.to).length;
    const n = list.filter(q => q.ep >= era.from && q.ep <= era.to).length;
    return { era, n, all, value: whole ? n : all ? n / all : 0 };
  });
  const max = Math.max(...cells.map(c => c.value)) || 1;
  const peak = cells.reduce((a, b) => b.value > a.value ? b : a);
  for (const c of cells) {
    const col = h('div', { class: c === peak && c.value ? 'era-col peak' : 'era-col', tabindex: '0' },
      h('span', { class: 'era-bar' }, h('span', { style: `height:${Math.max(c.n ? 4 : 0, c.value / max * 100).toFixed(1)}%` })),
      h('span', { class: 'era-label', text: String(c.era.from) }));
    attachTip(col, () => [`Episodes ${c.era.label}`, [
      { value: fmtInt(c.n), label: whole ? 'questions' : 'questions in this selection', color: 'var(--acc)' },
      whole ? null : { value: fmtShare(c.n / (c.all || 1)), label: `of the ${fmtInt(c.all)} asked in these episodes` }]]);
    box.append(col);
  }
  return { box, peak };
}
function renderQuestions(panel) {
  // The search: as you type, the list, the counts and the summary follow, and the address keeps the words.
  const input = h('input', { class: 'search-input', type: 'search', value: state.q, autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'search',
    placeholder: 'Search titles, subjects, places and openings: try “Canada”, “rishta” or “in-laws”', 'aria-label': `Search the ${fmtInt(QUESTIONS.length)} questions` });
  const surprise = h('button', { class: 'ghost-button surprise', type: 'button', title: 'Open a random question from this selection' }, icon(SHUFFLE_ICON), h('span', { text: 'Surprise me' }));
  const popular = distinctWords(wordItems(QUESTIONS), 12);
  panel.append(h('section', { class: 'search-hero span-12' },
    h('div', { class: 'search-row' }, h('div', { class: 'search-field' }, h('span', { class: 'search-icon', 'aria-hidden': 'true' }, icon(SEARCH_ICON)), input), surprise),
    h('div', { class: 'popular' }, h('span', { class: 'popular-label', text: 'Most asked about' }),
      popular.map(it => h('button', { class: 'chip chip-small', type: 'button', title: `In ${plural(it.value, 'title')}`, text: it.key, on: { click: () => setQuery(it.key) } })))));

  // Filters: the subject as chips, the rest as menus; every option says how many questions it would leave.
  const catRow = h('div', { class: 'chips' }), subRow = h('div', { class: 'chips' });
  const subWrap = h('div', { class: 'chip-row' }, h('span', { class: 'chips-label', text: 'Subcategory' }), subRow);
  // Each menu shows as a box with its name over the choice and its count; the native menu lies over it, unseen.
  const selects = {};
  const facets = h('div', { class: 'facets' }, Object.keys(facetLabel).map(key => {
    const select = h('select', { class: 'facet-select', 'aria-label': facetLabel[key], on: { change: () => { state[key] = select.value; commit(true); } } },
      facetOptions[key].map(([value, text]) => h('option', { value, text })));
    const text = h('span', { class: 'facet-text' }), count = h('span', { class: 'facet-count' });
    const box = h('label', { class: 'facet' }, h('span', { class: 'facet-label', text: facetLabel[key] }),
      h('span', { class: 'facet-value' }, text, count), h('span', { class: 'chevron', 'aria-hidden': 'true' }), select);
    selects[key] = { select, text, count, box };
    return box;
  }));
  const clear = h('button', { class: 'small-button', type: 'button', text: 'Clear all', on: { click: () => { Object.assign(state, NO_FILTERS, { cat: '', sub: '' }); input.value = ''; commit(true, true); } } });
  const filters = card({ title: 'Filter', subtitle: 'Every option shows how many questions it would leave' });
  filters.actions.append(clear);
  append(filters.body, [
    h('div', { class: 'chip-row first' }, h('span', { class: 'chips-label', text: 'Category' }), catRow),
    subWrap,
    h('div', { class: 'chip-row facet-row' }, h('span', { class: 'chips-label', text: 'Narrow down' }), facets)]);
  panel.append(filters.el);

  // What the selection has in common: headline figures, when it was asked, its subjects and its words.
  const summary = card({ title: 'What these questions have in common', subtitle: '…' });
  panel.append(summary.el);

  // The questions.
  const sort = h('select', { class: 'select', 'aria-label': 'Order of the questions' }, Object.entries(SORTS).map(([key, it]) => h('option', { value: key, text: it.label })));
  const openings = h('input', { type: 'checkbox', checked: state.openings });
  const language = SCRIPTS.length > 1 ? segmented('Language of the openings', SCRIPTS.map(sc => [SCRIPT_NAMES[sc], sc]), state.script, sc => { setScript(sc); update(); }) : null;
  const results = card({ title: 'Questions', subtitle: '…' });
  results.el.classList.add('results-card');
  results.actions.append(h('div', { class: 'controls' }, sort, h('label', { class: 'checkbox' }, openings, 'Openings'), language));
  panel.append(results.el);

  let list = [];
  function setQuery(text) { input.value = text; state.q = text; commit(true); input.focus(); }
  function pick(cat, sub) { state.cat = cat; state.sub = sub; commit(true, true); }
  // Save the selection in the address, then redraw; the page's chrome only when the category changed.
  function commit(push = false, chrome = false) {
    writeHash(push);
    if (chrome) updateChrome();
    update();
  }
  function update() {
    const terms = searchTerms(state.q);
    for (const q of QUESTIONS) q.score = terms.length ? matchScore(q, terms) : 0;
    const searched = terms.length ? QUESTIONS.filter(q => q.score > 0) : QUESTIONS;
    list = searched.filter(q => inScope(q) && passes(q)).sort(SORTS[state.sort].compare);

    // Chips and menus count what each choice would leave, with everything else as it is.
    const pool = searched.filter(q => passes(q));
    catRow.replaceChildren(chipButton('All', pool.length, !state.cat, () => pick('', '')),
      ...LIVE_CATS.map(c => {
        const n = pool.filter(q => q.cat === c.id).length;
        const chip = chipButton(c.name, n, state.cat === c.id, () => pick(state.cat === c.id ? '' : c.id, ''), c.color);
        if (!n && state.cat !== c.id) chip.classList.add('empty');
        return chip;
      }));
    subWrap.hidden = !state.cat;
    if (state.cat) {
      const inCat = pool.filter(q => q.cat === state.cat);
      subRow.replaceChildren(chipButton(`All of ${catName(state.cat)}`, inCat.length, !state.sub, () => pick(state.cat, '')),
        ...CAT.get(state.cat).subs.map(sb => {
          const n = inCat.filter(q => q.sub === sb.id).length;
          const chip = chipButton(sb.name, n, state.sub === sb.id, () => pick(state.cat, state.sub === sb.id ? '' : sb.id));
          if (!n && state.sub !== sb.id) chip.classList.add('empty');
          return chip;
        }));
    }
    for (const key of Object.keys(selects)) {
      const { select, text, count, box } = selects[key], left = searched.filter(q => inScope(q) && passes(q, key));
      facetOptions[key].forEach(([value, label], i) => {
        const n = value ? left.filter(filterTest(key, value)).length : left.length;
        select.options[i].textContent = `${label} · ${fmtInt(n)}`;
        if (value === state[key]) { text.textContent = label; count.textContent = fmtInt(n); }
      });
      select.value = state[key];
      box.classList.toggle('active', !!state[key]);
    }
    const narrowed = !!(state.cat || terms.length || ['age', 'place', 'era', 'len'].some(key => state[key]));
    clear.hidden = !narrowed;
    sort.value = state.sort;

    drawSummary(list, terms, narrowed);
    results.el.querySelector('h3').textContent = list.length === QUESTIONS.length ? `All ${plural(list.length, 'question')}` : `${plural(list.length, 'question')} match`;
    results.el.querySelector('.subtitle').textContent = `${SORTS[state.sort].label}${state.sort === 'relevance' && !terms.length ? ' (newest first until you search)' : ''} · click a question for its details, or watch the answer on YouTube`;
    surprise.disabled = !list.length;
    questionList(results.body, list, 24, { terms, empty: 'No questions match. Try fewer or shorter words, or clear a filter.' });
  }
  function drawSummary(qs, terms, narrowed) {
    const sub = summary.el.querySelector('.subtitle');
    if (!qs.length) { sub.textContent = 'Nothing matches yet'; summary.body.replaceChildren(h('p', { class: 'muted', text: 'Loosen the search or the filters to see a summary.' })); return; }
    const lengths = qs.map(q => q.length).filter(v => v != null), ages = qs.map(q => q.age).filter(Boolean);
    const places = new Map();
    for (const q of qs) for (const name of placeNames(q)) places.set(name, (places.get(name) || 0) + 1);
    const topPlace = [...places.entries()].sort((a, b) => b[1] - a[1])[0];
    const eps = [...new Set(qs.map(q => q.ep))].sort((a, b) => a - b);
    const typical = median(lengths);
    const { box: when, peak } = eraColumns(qs, !narrowed);
    sub.textContent = narrowed ? `For the ${plural(qs.length, 'question')} that match` : 'Across every question';
    const subjects = state.sub ? pairItems(qs, state.cat).slice(0, 6).map(it => ({ ...it, rows: [{ value: fmtShare(it.value / qs.length), label: 'of these questions' }] }))
      : (state.cat ? subItems(qs, state.cat) : categoryItems(qs)).slice(0, 6);
    const subjectBox = h('div', { class: 'summary-body' });
    barList(subjectBox, { items: subjects, format: fmtInt, valueLabel: 'questions', onSelect: key => state.sub ? pick(key, '') : state.cat ? pick(state.cat, key) : pick(key, '') });
    const words = distinctWords(wordItems(qs).filter(it => !terms.some(term => it.key.startsWith(term))), 6);
    const wordBox = h('div', { class: 'summary-body' });
    barList(wordBox, { items: words, format: fmtInt, valueLabel: 'titles', onSelect: word => setQuery(`${state.q} ${word}`.trim()) });
    const block = (title, subtitle, body) => h('div', { class: 'summary-block' }, h('h4', { text: title }), h('p', { class: 'subtitle', text: subtitle }), body);
    summary.body.replaceChildren(
      h('div', { class: 'summary-kpis' },
        kpi('Questions', fmtInt(qs.length), narrowed ? `${fmtShare(qs.length / QUESTIONS.length)} of all questions` : `${fmt1(qs.length / EPISODES.length)} per episode on average`),
        kpi('Typical answer', typical == null ? '–' : fmtDuration(typical), narrowed ? lengthVersus(typical) : `median of ${plural(lengths.length, 'timed answer')}`),
        kpi('Asker’s age', ages.length ? `${median(ages)}` : '–', ages.length ? `median of ${plural(ages.length, 'stated age')}` : 'no ages stated'),
        kpi('Most named place', topPlace ? topPlace[0] : '–', topPlace ? `in ${plural(topPlace[1], 'question')}` : 'no places named'),
        kpi('Episodes', fmtInt(eps.length), eps.length > 1 ? `episodes ${eps[0]}–${eps[eps.length - 1]}` : `episode ${eps[0]}`)),
      h('div', { class: 'summary-grid' },
        block(narrowed ? 'When they were asked' : 'Questions over time',
          narrowed ? `Share of each block of episodes’ questions · most in episodes ${peak.era.label}` : `Questions in each block of ${Math.ceil(EPISODES.length / ERAS.length)} episodes · most in episodes ${peak.era.label}`, when),
        block(state.sub ? 'Often comes with' : state.cat ? 'Subcategories' : 'Subjects',
          state.sub ? 'Second subjects tagged on these questions · click one to switch' : 'Questions in each · click one to narrow the list',
          subjects.length ? subjectBox : h('p', { class: 'muted', text: 'No second subjects tagged here.' })),
        block('Words in their titles', 'Titles using each word · click one to add it to the search',
          words.length ? wordBox : h('p', { class: 'muted', text: 'Too few titles to find common words.' }))));
  }

  input.addEventListener('input', debounce(() => { state.q = input.value.trim().slice(0, 120); commit(); }, 160));
  input.addEventListener('keydown', ev => { if (ev.key === 'Escape' && input.value) { ev.stopPropagation(); setQuery(''); } });
  surprise.addEventListener('click', () => { if (list.length) openQuestion(list[Math.floor(Math.random() * list.length)]); });
  sort.addEventListener('change', () => { state.sort = sort.value; commit(); });
  openings.addEventListener('change', () => { state.openings = openings.checked; update(); });
  update();
}

/* ---------- Insights ----------
   Each card answers one question about the show, and its takeaway line gives the answer before the figure.
   The subjects compared are the categories, or the subcategories of the chosen one; clicking one focuses on it. */
const AGE_BANDS = [[13, 21, 'Under 22'], [22, 25, '22–25'], [26, 29, '26–29'], [30, 34, '30–34'], [35, 99, '35 and over']];
const namesAbroad = q => q.places.some(i => PLACES[i].region !== 'Pakistan');
function insightGroups() {
  return state.cat
    ? CAT.get(state.cat).subs.map(sb => ({ key: sb.id, label: sb.name, color: sb.color, of: q => q.sub === sb.id, pick: () => setFilter(state.cat, state.sub === sb.id ? '' : sb.id) }))
    : TOPICS.map(c => ({ key: c.id, label: c.name, color: c.color, of: q => q.cat === c.id, pick: () => setFilter(c.id, '') }));
}
// Each subject's share of one list of questions, beside its share of another: what stands out in the first.
function compareShares(groups, list, rest) {
  return groups.map(g => {
    const n = list.filter(g.of).length;
    return { key: g.key, label: g.label, color: g.color, n, value: n / (list.length || 1), ref: rest.filter(g.of).length / (rest.length || 1) };
  });
}
const lift = it => it.value / Math.max(it.ref, 0.005);
const shareLegend = (bar, tick) => h('div', { class: 'legend' },
  h('span', {}, h('span', { class: 'key-rect' }), bar), h('span', {}, h('span', { class: 'key-tick' }), tick));
const insightHead = title => h('h2', { class: 'insight-head span-12', text: title });

function renderInsights(panel) {
  const qs = scopedQuestions();
  if (!qs.length) { panel.append(notice('No questions match this filter.')); return; }
  const groups = insightGroups(), pickKey = key => groups.find(g => g.key === key).pick();
  const timed = qs.filter(q => q.length != null);

  // How the time is spent: each subject's share of the answer time against its share of the questions.
  const totalTime = sum(timed.map(q => q.length)) || 1;
  const airtime = groups.map(g => {
    const list = timed.filter(g.of);
    return { key: g.key, label: g.label, color: g.color, n: list.length, value: sum(list.map(q => q.length)) / totalTime, ref: list.length / (timed.length || 1),
      rows: [{ value: fmtPct(list.length / (timed.length || 1)), label: 'of the questions', color: 'var(--ink-soft)' }, { value: fmtDuration(median(list.map(q => q.length))), label: 'typical answer' }] };
  }).filter(it => it.n).sort((a, b) => b.value - a.value);
  // A subject that gets clearly more, or less, time than its share of the questions, among those with a fair share.
  const ratios = airtime.filter(it => it.n >= 8 && it.ref >= 0.04).sort((a, b) => lift(b) - lift(a));
  const top = airtime[0], more = ratios.find(it => lift(it) >= 1.15 && it !== top), less = ratios.slice().reverse().find(it => lift(it) <= 0.87);
  const timeCard = card({ title: 'Where the answer time goes', subtitle: 'Each subject’s share of all answer time · click one to focus on it', span: 'span-6',
    legend: shareLegend('Share of answer time', 'Share of questions'),
    takeaway: top ? [strong(top.label), ` takes the most answer time: ${fmtPct(top.value)}, from ${fmtPct(top.ref)} of the questions. `,
      more || less ? [more ? [strong(more.label), ` gets more than its share (${fmtPct(more.value)} of the time, ${fmtPct(more.ref)} of the questions)`] : '',
        more && less ? ' and ' : '', less ? [strong(less.label), more ? ' less' : ' gets less than its share', ` (${fmtPct(less.value)} of the time, ${fmtPct(less.ref)} of the questions)`] : '', '.']
        : 'Otherwise the time splits much like the questions: no subject gets far more or less than its share.'] : null });
  barList(timeCard.body, { items: airtime, format: v => fmtPct(v), valueLabel: 'of answer time', onSelect: pickKey });

  const firstLengths = timed.filter(q => q.order === 1).map(q => q.length), laterLengths = timed.filter(q => q.order > 1).map(q => q.length);
  const first = median(firstLengths), later = median(laterLengths);
  const position = card({ title: 'Does the first question get the most time?', subtitle: 'Typical minutes per answer by the question’s place in its episode', span: 'span-6',
    takeaway: firstLengths.length >= 5 && laterLengths.length >= 5 ? ['The first question typically runs ', strong(fmtDuration(first)), ', against ', strong(fmtDuration(later)), ' for the ones after it',
      first > later * 1.15 ? `: about ${fmt1(first / later)} times as long.` : first < later / 1.15 ? ': shorter, not longer.' : ': about the same.'] : null });
  ordinalColumns(position.body, { items: positionItems(qs), format: v => fmt1(v), label: 'typical minutes', height: 240 });

  const rows = groups.map(g => ({ label: g.label, color: g.color, items: timed.filter(g.of).map(q => ({ value: q.length / 60, q })) }))
    .filter(r => r.items.length >= 3).sort((a, b) => median(b.items.map(it => it.value)) - median(a.items.map(it => it.value)));
  const typical = r => median(r.items.map(it => it.value));
  const seconds = timed.map(q => q.length).sort((a, b) => a - b);
  const strip = card({ title: 'How long each subject is discussed', subtitle: 'One dot per answer: minutes until the next question · the line marks the typical answer · click a dot for its details',
    takeaway: rows.length >= 2 ? [strong(rows[0].label), ` answers run longest (typically ${fmtDuration(typical(rows[0]) * 60)}) and `, strong(rows[rows.length - 1].label),
      ` shortest (${fmtDuration(typical(rows[rows.length - 1]) * 60)}). Half of all answers run between ${fmtDuration(quantile(seconds, 0.25))} and ${fmtDuration(quantile(seconds, 0.75))}.`] : null });
  stripPlot(strip.body, { rows, onPick: openQuestion });
  panel.append(insightHead('How the time is spent'), timeCard.el, position.el, strip.el);

  // Who asks: what each age group asks about, and the ages behind each subject.
  const aged = qs.filter(q => q.age);
  const bands = AGE_BANDS.map(([lo, hi, label]) => ({ key: label, label, list: aged.filter(q => q.age >= lo && q.age <= hi) })).filter(b => b.list.length);
  const standout = band => band && band.list.length >= 10
    ? compareShares(groups, band.list, aged).filter(it => it.n >= 3 && it.value >= 0.05 && lift(it) >= 1.2).sort((a, b) => lift(b) - lift(a))[0] : null;
  const young = standout(bands[0]), old = bands.length > 1 ? standout(bands[bands.length - 1]) : null;
  const who = card({ title: 'What each age group asks about', subtitle: `Share of each age group’s questions in each subject · read down a column · ${plural(aged.length, 'question')} state an age`, span: 'span-7',
    takeaway: young || old ? [young ? ['Askers ', bands[0].label.toLowerCase(), ' ask about ', strong(young.label), ` more than others (${fmtPct(young.value)} of their questions, against ${fmtPct(young.ref)} overall)`] : '',
      young && old ? '; askers ' : old ? 'Askers ' : '', old ? [bands[bands.length - 1].label.toLowerCase(), ' about ', strong(old.label), ` (${fmtPct(old.value)}, against ${fmtPct(old.ref)})`] : '', '.'] : null });
  const ageRows = groups.filter(g => aged.some(g.of));
  if (aged.length >= 20 && ageRows.length) {
    heatmap(who.body, { rows: ageRows, cols: bands, title: 'Share of each age group’s questions by subject',
      cell: (r, c) => { const count = c.list.filter(r.of).length; return { count, total: c.list.length, share: c.list.length ? count / c.list.length : 0 }; },
      colName: c => `askers ${c.label.toLowerCase()}`, shareOf: 'of this age group’s questions' });
  } else who.body.append(h('p', { class: 'muted', text: 'Too few stated ages here to compare age groups.' }));

  // Medians alone differ by a few years, so each subject shows the middle half of its stated ages too.
  const ageRanges = groups.map(g => {
    const list = aged.filter(g.of).map(q => q.age).sort((a, b) => a - b);
    return { key: g.key, label: g.label, color: g.color, n: list.length, median: median(list), low: quantile(list, 0.25), high: quantile(list, 0.75) };
  }).filter(it => it.n >= 4).sort((a, b) => b.median - a.median);
  const ageGroups = card({ title: 'Ages by subject', subtitle: 'The middle half of stated ages in each subject, and its median', span: 'span-5',
    legend: h('div', { class: 'legend' }, h('span', {}, h('span', { class: 'key-band' }), 'Middle half of the ages'), h('span', {}, h('span', { class: 'key-tick' }), 'Median')),
    takeaway: ageRanges.length >= 2 ? ['The oldest askers write about ', strong(ageRanges[0].label), ` (median ${fmtInt(ageRanges[0].median)}), the youngest about `,
      strong(ageRanges[ageRanges.length - 1].label), ` (${fmtInt(ageRanges[ageRanges.length - 1].median)}).`] : null });
  rangeList(ageGroups.body, { items: ageRanges });
  panel.append(insightHead('Who asks'), who.el, ageGroups.el);

  // Places they mention: the cities named, and what the questions naming somewhere abroad are about.
  const away = qs.filter(namesAbroad), home = qs.filter(q => !namesAbroad(q));
  const regions = regionItems(qs).filter(it => it.key !== 'Pakistan');
  const cities = cityItems(qs).map(c => ({ ...c, note: c.country }));
  const cityCard = card({ title: 'Cities mentioned', subtitle: 'Named in the title or the first 45 seconds of the answer', span: 'span-6',
    takeaway: [strong(fmtPct(away.length / qs.length)), ' of these questions name a place outside Pakistan',
      regions.length ? ['; ', strong(regions[0].label), regions[1] ? [' and ', strong(regions[1].label)] : '', ' come up most'] : '', '.'] });
  barList(cityCard.body, { items: cities.slice(0, 10), format: fmtInt, valueLabel: 'questions' });
  const abroadItems = compareShares(groups, away, home).filter(it => it.n).sort((a, b) => b.value - a.value);
  for (const it of abroadItems) it.rows = [{ value: fmtPct(it.ref), label: 'of the other questions', color: 'var(--ink-soft)' }, { value: fmtInt(it.n), label: 'questions naming somewhere abroad' }];
  const over = abroadItems.filter(it => it.n >= 5).sort((a, b) => lift(b) - lift(a));
  const abroadCard = card({ title: 'Questions that name a place abroad', subtitle: 'What they are about, against all other questions · click one to focus on it', span: 'span-6',
    legend: shareLegend('Questions naming a place abroad', 'All the others'),
    takeaway: away.length >= 10 && over.length ? [strong(over[0].label), ` comes up ${fmt1(lift(over[0]))} times as often in them (${fmtPct(over[0].value)}, against ${fmtPct(over[0].ref)})`,
      over[1] && lift(over[1]) > 1.2 && over[1].value >= 0.05 ? [', then ', strong(over[1].label), ` (${fmtPct(over[1].value)}, against ${fmtPct(over[1].ref)})`] : '', '.'] : null });
  if (away.length >= 10) barList(abroadCard.body, { items: abroadItems.slice(0, 10), format: v => fmtPct(v), valueLabel: 'of questions naming somewhere abroad', onSelect: pickKey });
  else abroadCard.body.append(h('p', { class: 'muted', text: 'Too few questions here name somewhere abroad to compare.' }));
  panel.append(insightHead('Places they mention'), cityCard.el, abroadCard.el);

  // What each subject's answers talk about, from the English translation.
  const subjects = groups.filter(g => answerItems(g.key).length);
  if (subjects.length) {
    const map = card({ title: 'What the answers talk about', subtitle: 'The words that most set each subject’s answers apart, in the English translation · click a subject for its page' });
    map.body.append(h('div', { class: 'word-map' }, subjects.map(g => {
      const [cat, sub] = SUB.has(g.key) ? [SUB.get(g.key).cat, g.key] : [g.key, ''];
      return h('div', { class: 'word-tile', style: `--cat:${g.color}` },
        h('a', { class: 'word-subject', href: `#tab=categories&cat=${cat}${sub ? `&sub=${sub}` : ''}`, on: { click: ev => { ev.preventDefault(); go('categories', { cat, sub }); } } },
          h('span', { class: 'dot' }), g.label),
        h('div', { class: 'chips' }, answerItems(g.key).slice(0, 8).map(it => h('span', { class: 'tag', text: it.label,
          title: `Used in ${fmtPct(it.value)} of these answers and ${fmtPct(it.ref)} of all others` }))));
    })));
    panel.append(insightHead('What the answers say'), map.el);
  }

  // Change and connections: the subcategories on the rise or in decline, and the subjects asked about together.
  const keys = state.cat ? CAT.get(state.cat).subs.map(sb => sb.id) : TOPICS.flatMap(c => c.subs.map(sb => sb.id));
  const shifts = shiftItems(state.cat ? QUESTIONS.filter(q => q.cat === state.cat) : QUESTIONS, q => q.sub, keys, subName).filter(it => it.n >= 6).sort((a, b) => b.value - a.value);
  const movers = shifts.filter(it => it.value > 0).slice(0, 6).concat(shifts.filter(it => it.value < 0).slice(-6));
  const { firstLabel, secondLabel } = halves(EPISODES);
  const up = shifts[0], down = shifts[shifts.length - 1];
  const moverCard = card({ title: 'Rising and falling subcategories', subtitle: `Change in share of questions, ${firstLabel} vs ${secondLabel} · click one for its questions`, span: 'span-6',
    legend: divergingLegend(firstLabel, secondLabel),
    takeaway: up && up.value > 0 ? [strong(up.label), ` grew the most (${fmtPct(up.a, 1)} → ${fmtPct(up.b, 1)} of questions)`,
      down && down.value < 0 ? ['; ', strong(down.label), ` shrank the most (${fmtPct(down.a, 1)} → ${fmtPct(down.b, 1)})`] : '', '.'] : null });
  divergingBars(moverCard.body, { items: movers, onSelect: key => browse(SUB.get(key).cat, key) });
  const pairs = pairItems(qs, state.cat), multi = qs.filter(q => q.alsoCats.length).length;
  const pairCard = card({ title: state.cat ? 'Often comes with' : 'Subjects asked about together', subtitle: 'Questions tagged with both categories', span: 'span-6',
    takeaway: pairs.length ? [strong(fmtPct(multi / qs.length)), ' of these questions also touch a second subject, most often ',
      strong(state.cat ? `${catName(state.cat)} with ${pairs[0].label}` : pairs[0].label.replace(' + ', ' with ')), '.'] : null });
  barList(pairCard.body, { items: pairs.slice(0, Math.max(6, movers.length)), format: fmtInt, valueLabel: 'questions' });
  panel.append(insightHead('Change and connections'), moverCard.el, pairCard.el);
}

/* ---------- Episodes ---------- */
function renderEpisodes(panel) {
  const qs = scopedQuestions(), counts = countBy(qs, q => q.ep), scope = scopeName();
  const color = state.cat ? colorOf(state.cat) : null;
  // The show at a glance: how much there is, and what a typical episode looks like.
  const busiest = EPISODES.reduce((a, b) => b.questions > a.questions ? b : a);
  const longest = EPISODES.reduce((a, b) => b.duration > a.duration ? b : a);
  // A figure about one episode opens that episode's profile.
  const opens = (el, n) => {
    Object.assign(el, { tabIndex: 0, title: `Open episode ${n}’s profile` });
    el.classList.add('clickable');
    el.addEventListener('click', () => openEpisode(n));
    el.addEventListener('keydown', ev => { if (ev.key === 'Enter') openEpisode(n); });
    return el;
  };
  const glance = h('div', { class: 'kpi-row span-12' },
    kpi('Episodes', fmtInt(EPISODES.length), `${fmtInt(QUESTIONS.length)} questions in all`),
    kpi('Hours of answers', fmtInt(sum(EPISODES.map(e => e.duration)) / 3600), `${fmtCompact(sum(EPISODES.map(e => e.words)))} words spoken`),
    opens(kpi('Typical episode', fmtDuration(median(EPISODES.map(e => e.duration))), `the longest, episode ${longest.n}, runs ${fmtDuration(longest.duration)}`), longest.n),
    opens(kpi('Questions per episode', fmt1(mean(EPISODES.map(e => e.questions))), `most in episode ${busiest.n}: ${fmtInt(busiest.questions)}`), busiest.n),
    kpi('Typical answer', fmtDuration(MEDIAN_LENGTH), 'from one question to the next'));
  panel.append(glance,
    episodeCard(EPISODES, { title: scope ? `${scope}: questions per episode` : 'Questions per episode', subtitle: 'Index entries per episode · click a column for that episode’s profile', label: 'Questions',
      value: e => counts.get(e.n) || 0, format: fmtInt, color, span: 'span-6',
      extra: e => (QS_BY_EP.get(e.n) || []).filter(inScope).slice(0, 3).map(q => ({ value: `Q${q.order}`, label: shorten(q.title, 60) })) }),
    episodeCard(EPISODES, { title: 'Time per question', subtitle: 'Average minutes from one question to the next', label: 'Minutes per question', value: e => e.perQuestion, format: fmtMinutes, span: 'span-6' }),
    episodeCard(EPISODES, { title: 'Intro before the first question', subtitle: 'Minutes until the first indexed question', label: 'Intro', value: e => e.intro, format: fmtMinutes, span: 'span-6' }),
    episodeCard(EPISODES, { title: 'Episode length', subtitle: 'Minutes per episode', label: 'Length', value: e => e.lengthMin, format: fmtMinutes, span: 'span-6' }));
  const table = card({ title: 'All episodes', subtitle: 'Sort by any column · subjects are the categories of each episode’s questions · Profile shows an episode’s questions and pace' });
  dataTable(table.body, {
    rows: EPISODES, sortKey: 'n', sortDir: 'desc', pageSize: 50, cls: 'episode-table',
    columns: [
      { key: 'n', label: 'Ep', num: true, width: '62px', sort: e => e.n, firstDir: 'desc', render: e => episodeLink(e.n, String(e.n)) },
      { key: 'len', label: 'Length', num: true, width: '92px', sort: e => e.duration, render: e => fmtClock(e.duration) },
      { key: 'q', label: scope ? 'Matching' : 'Questions', num: true, width: '112px', sort: e => scope ? counts.get(e.n) || 0 : e.questions, render: e => fmtInt(scope ? counts.get(e.n) || 0 : e.questions) },
      { key: 'subjects', label: 'Subjects', width: '30%', sort: null, render: e => h('div', { class: 'tag-list' }, [...countBy(e.qs, q => q.cat).entries()].sort((a, b) => b[1] - a[1]).slice(0, 4)
        .map(([c, n]) => h('span', { class: 'tag', style: catStyle(c) }, h('span', { class: 'dot' }), `${catName(c)}${n > 1 ? ` ×${n}` : ''}`))) },
      { key: 'pq', label: 'Min / question', num: true, width: '108px', sort: e => e.perQuestion, render: e => e.perQuestion == null ? '–' : fmt1(e.perQuestion) },
      { key: 'intro', label: 'Intro', num: true, width: '82px', sort: e => e.firstQuestion, render: e => e.firstQuestion == null ? '–' : fmtClock(e.firstQuestion) },
      { key: 'sig', label: 'Signature words', sort: null, render: e => h('span', { class: 'sig-words', text: e.signature.join(', ') }) },
      { key: 'open', label: 'Open', num: true, width: '170px', sort: null, render: e => h('span', { class: 'row-actions' },
        h('button', { class: 'small-button', type: 'button', text: 'Profile', on: { click: () => openEpisode(e.n) } }),
        youtubeLink(e.n, null, 'YouTube', 'watch-link')) },
    ],
  });
  panel.append(table.el);
}

/* ---------- Settings: the theme and the language of the openings, in a dialog from the sidebar ---------- */
const settingsDialog = h('dialog', { class: 'settings', 'aria-labelledby': 'settings-title' });
document.body.append(settingsDialog);
// A click on the backdrop closes it, like Escape.
settingsDialog.addEventListener('click', ev => { if (ev.target === settingsDialog) settingsDialog.close(); });
function settingRow(name, hint, control) {
  return h('div', { class: 'setting' },
    h('div', { class: 'setting-text' }, h('div', { class: 'setting-name', text: name }), hint ? h('div', { class: 'setting-hint', text: hint }) : null),
    control);
}
function openSettings() {
  const group = (title, ...rows) => h('section', { class: 'settings-group' }, h('h3', { text: title }), rows);
  settingsDialog.replaceChildren(h('div', { class: 'settings-body' },
    h('div', { class: 'settings-head' },
      h('h2', { id: 'settings-title', text: 'Settings' }),
      h('button', { class: 'icon-button', type: 'button', 'aria-label': 'Close settings', title: 'Close', text: '×', on: { click: () => settingsDialog.close() } })),
    group('Appearance',
      settingRow('Theme', 'Auto follows your device', segmented('Colour theme', THEMES.map(([v, l]) => [l, v]), currentTheme, applyTheme))),
    SCRIPTS.length > 1 ? group('Questions',
      settingRow('Openings', 'The first moments of each answer, usually the letter being read out: in Roman Urdu as spoken, or in the English translation',
        segmented('Language of the openings', SCRIPTS.map(sc => [SCRIPT_NAMES[sc], sc]), state.script, v => { setScript(v); render(); }))) : null,
    h('div', { class: 'settings-foot' },
      h('span', { class: 'muted', text: 'Kept in this browser' }),
      h('button', { class: 'primary-button', type: 'button', text: 'Done', on: { click: () => settingsDialog.close() } }))));
  settingsDialog.showModal();
}
document.getElementById('settings-button').addEventListener('click', openSettings);

/* ---------- About ---------- */
// A card whose body stays folded away until asked for: reference tables that would crowd the page.
function foldCard({ title, subtitle }, content) {
  const c = card({ title, subtitle });
  c.body.hidden = true;
  const button = h('button', { class: 'small-button', type: 'button', 'aria-expanded': 'false', text: 'Show' });
  button.addEventListener('click', () => {
    const open = button.getAttribute('aria-expanded') !== 'true';
    button.setAttribute('aria-expanded', String(open));
    button.textContent = open ? 'Hide' : 'Show';
    if (open && !c.body.childElementCount) c.body.append(content());
    c.body.hidden = !open;
  });
  c.actions.append(button);
  return c.el;
}
function renderAbout(panel) {
  const meta = DATA.meta, quality = DATA.quality;
  const english = SCRIPTS.includes('english');
  const sorted = QUESTIONS.filter(x => !x.sub.endsWith('.auto')).length;

  const intro = card({ title: 'What this is' });
  intro.body.append(
    h('p', { class: 'about-lead' }, 'What do viewers ask ', h('em', { text: 'Ask Ganji Swag' }), ', and how are they answered? This dashboard sorts every question from the show into subjects and measures them: what people ask, who asks, how long each answer runs and how that has changed.'),
    h('div', { class: 'kpi-row' },
      kpi('Questions', fmtInt(meta.questions)),
      kpi('Episodes', fmtInt(meta.episodes)),
      kpi('Hours of answers', fmtInt(meta.seconds / 3600)),
      kpi('Subjects', `${TOPICS.length} · ${SUBTOPIC_COUNT}`, 'categories · subcategories')),
    h('p', { class: 'about-credit' }, 'An unofficial fan project by ', strong('Reeyan-Afzal-Khan'), ', not affiliated with the show. Nothing plays here: every Watch link opens the original video on YouTube.'));

  const tiles = [
    ['overview', 'What viewers ask about, how it changed and the key findings.'],
    ['categories', 'Each subject in depth, and how subjects connect.'],
    ['questions', 'Search and filter every question, and open any one.'],
    ['insights', 'Where the answer time goes, who asks and where from.'],
    ['episodes', 'Length, pace and subjects of every episode.'],
  ];
  const guide = card({ title: 'Finding your way', subtitle: 'Pick a section to open it' });
  guide.body.append(
    h('div', { class: 'guide-grid' }, tiles.map(([tab, text]) => h('button', { class: 'guide-tile', type: 'button', on: { click: () => go(tab) } },
      h('span', { class: 'guide-icon' }, icon(SECTIONS[tab].icon)), h('span', { class: 'guide-name', text: SECTIONS[tab].label }), h('span', { class: 'guide-text', text })))),
    h('ul', { class: 'tips' },
      h('li', {}, 'Pick a ', strong('category'), ' in the sidebar and every page focuses on it.'),
      h('li', {}, strong('Click a chart'), ' to filter by what you clicked, or to open the question or episode behind it.'),
      h('li', {}, strong('Open a question'), ' for its figures, then ', strong('Watch'), ' to hear the rest on YouTube.'),
      h('li', {}, strong('Share a view'), ': the address keeps the page, the filter and your search.')));
  panel.append(intro.el, guide.el);

  const made = card({ title: 'Where the numbers come from', span: 'span-6' });
  made.body.append(h('ol', { class: 'steps' },
    h('li', {}, h('span', {}, strong('Questions'), ': titles and times from each video’s chapters.')),
    h('li', {}, h('span', {}, strong('Transcripts'), `: made by machine from the audio, in Roman Urdu${english ? ' and an English translation' : ''}. They are used for the figures; the site shows only the first lines of each answer.`)),
    h('li', {}, h('span', {}, strong('Subjects'), `: each question sorted into one of ${TOPICS.length} categories and ${SUBTOPIC_COUNT} subcategories, checked by hand.`))));
  const limits = card({ title: 'Keep in mind', span: 'span-6' });
  limits.body.append(h('ul', { class: 'notes' },
    h('li', { text: 'Transcripts and translations are machine-made, so names and rare words can be wrong.' }),
    h('li', { text: 'Ages and places count only when the asker states them.' }),
    h('li', { text: 'Subjects are a judgement call: many questions could sit in two places.' })));
  panel.append(made.el, limits.el);

  const terms = [
    ['Answer length', 'Time from one question to the next, including reading the question out.'],
    ['Typical', 'The median: half the values are above it and half below.'],
    ['Second subject', 'An extra tag when a question clearly covers two subjects.'],
    ['Rising and falling', 'A subject’s share of questions in the newer half of episodes minus its share in the older half.'],
    english ? ['Answer words', 'Words used far more in one subject’s answers than in all others, in the English translation.'] : null,
    ['Signature words', 'Words unusually common in one episode compared with the rest.'],
    ['YouTube comments', 'Segments where the host reads out viewers’ comments and Super Chats. They are not questions, so they form a group of their own.'],
  ].filter(Boolean);
  const measures = card({ title: 'Terms used' });
  measures.body.append(h('dl', { class: 'terms' }, terms.map(([term, text]) => h('div', {}, h('dt', { text: term }), h('dd', { text })))));
  panel.append(measures.el);

  // Reference tables, folded away until asked for.
  panel.append(foldCard({ title: 'All categories and subcategories', subtitle: 'What each one covers, and how many questions it holds' }, () => h('div', { class: 'table-wrap' }, h('table', {},
    h('thead', {}, h('tr', {}, ['Category', 'Subcategory', 'What it covers'].map(label => h('th', { scope: 'col', text: label })), h('th', { scope: 'col', class: 'num', text: 'Questions' }), h('th', { scope: 'col', class: 'num', text: 'Share of category' }))),
    h('tbody', {}, LIVE_CATS.flatMap(c => c.subs.map((sb, i) => h('tr', {},
      h('td', {}, i ? '' : h('span', { class: 'tax-cat', style: `--cat:${c.color}` }, h('span', { class: 'dot' }), c.name)),
      h('td', {}, h('a', { href: `#tab=questions&cat=${c.id}&sub=${sb.id}`, on: { click: ev => { ev.preventDefault(); go('questions', { cat: c.id, sub: sb.id }); } } }, sb.name)),
      h('td', { class: 'muted', text: sb.description }),
      h('td', { class: 'num', text: fmtInt(SUB_COUNTS.get(sb.id)) }),
      h('td', { class: 'num', text: fmtShare(SUB_COUNTS.get(sb.id) / CAT_COUNTS.get(c.id)) })))))))));

  const missingStart = QUESTIONS.filter(x => x.start == null);
  const replacement = EPISODES.filter(e => e.replacement);
  panel.append(foldCard({ title: 'Data checks', subtitle: 'For maintainers: checks on the inputs behind the figures' }, () => h('div', { class: 'table-wrap' }, simpleTable({ columns: [{ label: 'Check' }, { label: 'Result' }], rows: [
    ['Episodes with transcripts', fmtInt(EPISODES.length)],
    ['Questions with a subcategory', `${fmtInt(sorted)} of ${fmtInt(QUESTIONS.length)}`],
    ['Episodes placed by keywords (run bash ganji-model/run.sh label)', quality.unlabelled.length ? quality.unlabelled.join(', ') : 'None'],
    ['Episodes sorted by the Ganji model, not yet checked by hand', quality.unreviewed.length ? quality.unreviewed.join(', ') : 'None'],
    ['Index episodes without a transcript', quality.missingTranscripts.length ? quality.missingTranscripts.join(', ') : 'None'],
    ['Transcribed episodes missing from the index', quality.unindexed.length ? quality.unindexed.join(', ') : 'None'],
    ['Questions without a timestamp', missingStart.length ? missingStart.map(x => `Ep ${x.ep} Q${x.order}`).join(', ') : 'None'],
    ['Episodes with unreadable characters (�)', replacement.length ? `${replacement.length}: ${replacement.map(x => `${x.n} (${x.replacement})`).join(', ')}` : 'None'],
    ['Questions in “Other”', fmtInt(QUESTIONS.filter(x => x.cat === 'other').length)],
  ] }))));
}

/* ---------- Detail sheet: one question or one episode, over the page ----------
   Any question card, chart mark or episode link opens it. It shows the figures behind that one question or
   episode, and links to the original video on YouTube; nothing plays here. Back steps through what it showed. */
const TITLE_DF = countBy(QUESTIONS.flatMap(q => q.words), w => w);
const idf = w => Math.log((QUESTIONS.length + 1) / ((TITLE_DF.get(w) || 0) + 1));
// The questions most like this one: the uncommon words their titles share, weighted by rarity, and the same subject.
function similarTo(q, count = 5) {
  const mine = new Set(q.words);
  const scored = [];
  for (const x of QUESTIONS) {
    if (x === q) continue;
    let score = 0, shared = 0;
    for (const w of x.words) if (mine.has(w)) { score += idf(w); shared++; }
    if (x.sub === q.sub) score += 1.5;
    else if (x.cat === q.cat) score += 0.4;
    if ((shared && score >= 3) || x.sub === q.sub) scored.push({ x, score });
  }
  return scored.sort((a, b) => b.score - a.score || b.x.ep - a.x.ep).slice(0, count).map(it => it.x);
}
const shareBelow = (values, v) => values.filter(x => x < v).length / (values.length || 1);
// Where a value ranks among others, from whichever end is nearer: "longer than 93% of answers", "shorter than 80%".
function rankText(values, v, [more, less], of) {
  const below = shareBelow(values, v), above = values.filter(x => x > v).length / (values.length || 1);
  return below >= above ? `${more} than ${fmtPct(below)} of ${of}` : `${less} than ${fmtPct(above)} of ${of}`;
}
// An episode's questions as one bar: a block per question, as long as its answer, in its subject's colour.
function episodeStrip(e, current, onPick) {
  const timed = e.qs.filter(x => x.start != null).sort((a, b) => a.start - b.start);
  const box = h('div', { class: 'ep-strip', role: 'list', 'aria-label': `The questions of episode ${e.n}, in order` });
  if (!timed.length) return h('p', { class: 'muted', text: 'This episode’s questions have no timestamps.' });
  if (timed[0].start > 0) box.append(h('span', { class: 'ep-seg intro', role: 'listitem', style: `flex-grow:${timed[0].start}`, title: `Intro before the first question · ${fmtDuration(timed[0].start)}` }));
  for (const x of timed) {
    const len = x.length ?? Math.max(1, e.duration - x.start);
    box.append(h('button', { class: x === current ? 'ep-seg current' : 'ep-seg', type: 'button', role: 'listitem', style: `flex-grow:${Math.max(1, len)};--cat:${colorOf(x.cat)}`,
      title: `Q${x.order} · ${x.title}\n${x.catName} › ${x.subName} · ${fmtDuration(x.length)}`, 'aria-label': `Question ${x.order}: ${x.title}, ${fmtDuration(x.length)}`,
      'aria-current': x === current ? 'true' : null, on: { click: () => onPick(x) } }, h('span', { text: `Q${x.order}` })));
  }
  return h('div', { class: 'ep-strip-wrap' }, box,
    h('div', { class: 'ep-axis', 'aria-hidden': 'true' }, h('span', { text: '0:00' }), h('span', { text: fmtClock(e.duration) })));
}
// Words spoken in each minute of an episode, with a line where each question starts.
function paceSpark(e) {
  const values = e.minutes || [], n = values.length;
  if (n < 2) return h('p', { class: 'muted', text: 'No pace data for this episode.' });
  const W = 600, H = 72, max = Math.max(...values) || 1;
  const X = i => i / (n - 1) * W, Y = v => H - v / max * (H - 6);
  const points = values.map((v, i) => [X(i), Y(v)]);
  const marks = e.qs.filter(x => x.start != null).map(x => {
    const x1 = r2(Math.min(W, x.start / 60 / (n - 1) * W));
    return s('line', { class: 'pace-mark', x1, x2: x1, y1: 0, y2: H, style: `stroke:${colorOf(x.cat)}` }, s('title', {}, `Q${x.order} starts at ${fmtClock(x.start)}`));
  });
  const busiest = values.indexOf(max);
  return h('div', { class: 'pace-wrap' },
    s('svg', { class: 'pace-spark', viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': `Words per minute through episode ${e.n}` },
      marks, s('path', { class: 'pace-area', d: `M0,${H}L${points.map(([x, y]) => `${r2(x)},${r2(y)}`).join('L')}L${W},${H}Z` }), s('path', { class: 'pace-line', d: linePath(points) })),
    h('div', { class: 'ep-axis' }, h('span', { text: '0:00' }), h('span', { text: `busiest minute: ${fmtInt(max)} words, at ${fmtClock(busiest * 60)}` }), h('span', { text: fmtClock(e.duration) })));
}
// This answer's length among its subject's answers: a dot per answer, the subject's median as a tick, this one large.
function lengthScale(q, peers, peerMedian) {
  const top = Math.max(LENGTH_SCALE, q.length);
  const at = v => `${(Math.min(v, top) / top * 100).toFixed(2)}%`;
  return h('div', { class: 'len-scale', style: catStyle(q.cat) },
    h('div', { class: 'len-track' },
      peers.map(v => h('span', { class: 'len-dot', style: `left:${at(v)}` })),
      h('span', { class: 'len-median', style: `left:${at(peerMedian)}`, title: `Typical ${q.subName} answer: ${fmtDuration(peerMedian)}` }),
      h('span', { class: 'len-this', style: `left:${at(q.length)}`, title: `This answer: ${fmtDuration(q.length)}` })),
    h('div', { class: 'ep-axis', 'aria-hidden': 'true' }, h('span', { text: '0' }), h('span', { text: `${Math.round(top / 120)} min` }), h('span', { text: `${Math.round(top / 60)} min${q.length > LENGTH_SCALE ? '' : '+'}` })));
}
const sheet = (() => {
  const dialog = h('dialog', { class: 'sheet', 'aria-labelledby': 'sheet-title' });
  document.body.append(dialog);
  const stack = [];
  let current = null;
  dialog.addEventListener('click', ev => { if (ev.target === dialog) close(); });
  dialog.addEventListener('close', () => { stack.length = 0; current = null; dialog.replaceChildren(); });
  function close() { if (dialog.open) dialog.close(); }
  function show(view, push = true) {
    if (push && current && dialog.open) stack.push(current);
    current = view;
    hideTip();
    dialog.replaceChildren(view.kind === 'question' ? questionView(view.item) : episodeView(view.item));
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    const title = dialog.querySelector('#sheet-title');
    if (title) title.focus({ preventScroll: true });
  }
  const showQuestion = q => show({ kind: 'question', item: q });
  const showEpisode = e => show({ kind: 'episode', item: e });
  function back() { if (stack.length) show(stack.pop(), false); }
  const head = (kicker, ...extra) => h('div', { class: 'sheet-head' },
    stack.length ? h('button', { class: 'small-button', type: 'button', text: '← Back', on: { click: back } }) : null,
    h('span', { class: 'sheet-kicker', text: kicker }), extra,
    h('button', { class: 'icon-button sheet-close', type: 'button', 'aria-label': 'Close', title: 'Close (Esc)', text: '×', on: { click: close } }));
  const section = (title, subtitle, ...content) => h('section', { class: 'sheet-section' },
    h('h3', { text: title }), subtitle ? h('p', { class: 'subtitle', text: subtitle }) : null, content);
  const row = x => h('div', { class: 'sheet-row', style: catStyle(x.cat) },
    h('button', { class: 'sheet-row-main', type: 'button', on: { click: () => showQuestion(x) } },
      h('span', { class: 'sheet-row-title', text: displayTitle(x) }),
      h('span', { class: 'sheet-row-meta' }, h('span', { class: 'dot' }), `${x.subName} · Ep ${x.ep} · Q${x.order} · ${x.length == null ? 'untimed' : fmtDuration(x.length)}`)),
    watchLink(x, 'watch-link'));

  function questionView(q) {
    const e = BY_EP.get(q.ep);
    const peers = QUESTIONS.filter(x => x.sub === q.sub && x.length != null).map(x => x.length);
    const peerMedian = median(peers);
    const places = placeNames(q);
    const similar = similarTo(q, 5);
    // Only the first lines of the letter: the rest, and the answer, are the show's, on YouTube.
    const opening = h('div', { class: 'sheet-opening' });
    const setOpening = () => {
      const text = excerptOf(q);
      opening.replaceChildren(text ? h('p', { class: 'teaser', text })
        : h('p', { text: 'This question has no timestamp in the episode index, so there is no opening to show.' }));
    };
    setOpening();
    let ran = null;
    if (q.length != null && peerMedian != null) {
      const diff = q.length - peerMedian;
      ran = [`This answer ran ${fmtDuration(q.length)}: `,
        Math.abs(diff) < 45 ? `about as long as a typical ${q.subName} answer` : `${fmtDuration(Math.abs(diff))} ${diff > 0 ? 'longer' : 'shorter'} than a typical ${q.subName} answer (${fmtDuration(peerMedian)})`,
        `, and ${rankText(ALL_LENGTHS, q.length, ['longer', 'shorter'], `all ${fmtInt(ALL_LENGTHS.length)} answers`)}.`];
    }
    return h('div', { class: 'sheet-body', style: catStyle(q.cat) },
      head(`Episode ${q.ep} · Question ${q.order} of ${e.qs.length}`),
      h('h2', { id: 'sheet-title', class: 'sheet-title', tabindex: '-1', text: displayTitle(q) }),
      isComment(q) ? h('div', { class: 'comment-source' }, icon(YOUTUBE), h('span', { text: 'Not a viewer’s question: the host reads out viewers’ comments and Super Chats from the show’s YouTube videos.' })) : null,
      h('div', { class: 'q-meta' }, subTag(q), q.also.map(code => h('span', { class: 'tag', title: 'Also about', text: subName(code) }))),
      h('div', { class: 'sheet-actions' },
        youtubeLink(q.ep, q.start, q.start == null ? 'Watch the episode on YouTube' : `Watch on YouTube from ${fmtClock(q.start)}`, 'primary-button watch-button'),
        h('button', { class: 'ghost-button', type: 'button', text: `Episode ${q.ep} profile`, on: { click: () => showEpisode(e) } })),
      h('div', { class: 'sheet-kpis' },
        kpi('Answer length', q.length == null ? '–' : fmtDuration(q.length), q.length == null ? 'no timestamp' : rankText(ALL_LENGTHS, q.length, ['longer', 'shorter'], 'answers')),
        isComment(q) ? kpi('Taken from', 'YouTube', 'comments and Super Chats') : kpi('Asker’s age', q.age ? String(q.age) : '–', q.age ? 'as stated' : 'not stated'),
        isComment(q) ? null : kpi('Places named', places.length ? places.slice(0, 2).join(', ') : '–', places.length > 2 ? `and ${fmtInt(places.length - 2)} more` : places.length ? 'in the title or opening' : 'none named'),
        kpi('Starts at', q.start == null ? '–' : fmtClock(q.start), `of ${fmtClock(e.duration)}`)),
      section(`Where it sits in episode ${q.ep}`, 'A block per question, as long as its answer, in its subject’s colour · click one to open it', episodeStrip(e, q, showQuestion)),
      ran ? section('How long it ran', null, h('p', { class: 'sheet-text' }, ran), lengthScale(q, peers, peerMedian),
        h('div', { class: 'legend' }, h('span', {}, h('span', { class: 'swatch', style: 'opacity:.35' }), `Each ${q.subName} answer`), h('span', {}, h('span', { class: 'key-tick' }), 'Typical'), h('span', {}, h('span', { class: 'swatch' }), 'This one'))) : null,
      section('How it begins', isComment(q) ? 'The first comments read out' : 'The first lines of the letter, as read out on the show',
        SCRIPTS.length > 1 ? segmented('Language of the opening', SCRIPTS.map(sc => [SCRIPT_NAMES[sc], sc]), state.script, sc => { setScript(sc); setOpening(); }) : null, opening,
        q.start != null ? h('div', { class: 'teaser-cta' }, h('span', { text: isComment(q) ? 'Hear the rest of the comments on YouTube' : 'Hear the rest of the letter, and the answer, on YouTube' }),
          youtubeLink(q.ep, q.start, `Continue from ${fmtClock(q.start)}`, 'watch-link')) : null),
      similar.length ? section(isComment(q) ? 'Other comment segments' : 'Similar questions', isComment(q) ? 'Read out in other episodes' : 'Titles sharing uncommon words, or the same subject', h('div', { class: 'sheet-list' }, similar.map(row))) : null,
      h('div', { class: 'sheet-foot' },
        h('button', { class: 'small-button', type: 'button', text: `All ${subName(q.sub)} questions →`, on: { click: () => { close(); browse(q.cat, q.sub); } } })));
  }

  function episodeView(e) {
    const i = EPISODES.indexOf(e), prev = EPISODES[i - 1], next = EPISODES[i + 1];
    const subjects = [...countBy(e.qs, q => q.cat).entries()].sort((a, b) => b[1] - a[1]);
    const lengths = EPISODES.map(x => x.duration), paces = EPISODES.map(x => x.pace).filter(v => v != null);
    const step = (target, label) => h('button', { class: 'small-button', type: 'button', disabled: !target, title: target ? `Episode ${target.n}` : null, text: label, on: { click: () => target && show({ kind: 'episode', item: target }, false) } });
    return h('div', { class: 'sheet-body' },
      head(`Episode ${e.n} of ${EPISODES.length}`, h('span', { class: 'sheet-steps' }, step(prev, '‹ Older'), step(next, 'Newer ›'))),
      h('h2', { id: 'sheet-title', class: 'sheet-title', tabindex: '-1', text: `Episode ${e.n}` }),
      h('p', { class: 'sheet-text', text: `${plural(e.questions, 'question')} in ${fmtDuration(e.duration)}${subjects.length ? `, most of all about ${catName(subjects[0][0])}` : ''}.` }),
      h('div', { class: 'sheet-actions' }, youtubeLink(e.n, null, 'Watch the episode on YouTube', 'primary-button watch-button')),
      h('div', { class: 'sheet-kpis' },
        kpi('Length', fmtDuration(e.duration), rankText(lengths, e.duration, ['longer', 'shorter'], 'episodes')),
        kpi('Per question', fmtMinutes(e.perQuestion), 'from one question to the next'),
        kpi('Intro', fmtMinutes(e.intro), 'before the first question'),
        kpi('Pace', e.pace == null ? '–' : `${fmtInt(e.pace)} wpm`, e.pace == null ? '' : rankText(paces, e.pace, ['faster', 'slower'], 'episodes'))),
      section('Its questions, in order', 'A block per question, as long as its answer, in its subject’s colour · click one to open it', episodeStrip(e, null, showQuestion)),
      section('How the talk flowed', 'Words spoken in each minute, with a line where each question starts', paceSpark(e)),
      subjects.length ? section('Subjects', null, h('div', { class: 'chips' }, subjects.map(([c, n]) => h('span', { class: 'tag', style: catStyle(c) }, h('span', { class: 'dot' }), `${catName(c)}${n > 1 ? ` ×${n}` : ''}`)))) : null,
      e.signature.length ? section('Signature words', 'Unusually frequent in this episode compared with all the others', h('div', { class: 'chips' }, e.signature.map(w => h('span', { class: 'tag', text: w })))) : null,
      e.qs.length ? section(`All ${plural(e.qs.length, 'question')}`, null, h('div', { class: 'sheet-list' }, e.qs.map(row))) : null);
  }

  return { question: showQuestion, episode: n => { if (BY_EP.has(n)) showEpisode(BY_EP.get(n)); }, close, isOpen: () => dialog.open };
})();

/* ---------- Render loop ---------- */
const RENDERERS = { overview: renderOverview, categories: renderCategories, questions: renderQuestions, insights: renderInsights, episodes: renderEpisodes, about: renderAbout };
function render(push = false) {
  sheet.close();
  writeHash(push);
  updateChrome();
  hideTip();
  if (mapView.full && state.tab !== 'overview') setMapFull(false);
  activeCharts = [];
  hoverBus.clear();
  for (const panel of document.querySelectorAll('[data-panel]')) {
    const active = panel.dataset.panel === state.tab;
    panel.hidden = !active;
    if (!active) panel.replaceChildren();
  }
  const panel = document.querySelector(`[data-panel="${state.tab}"]`);
  panel.replaceChildren();
  RENDERERS[state.tab](panel);
  if (pendingEpisode) { const n = pendingEpisode; pendingEpisode = null; openEpisode(n); }
}
function onHistory() {
  if (location.hash === lastHash) return;
  readHash();
  render();
}
window.addEventListener('popstate', onHistory);
window.addEventListener('hashchange', onHistory);
readHash();
render();
})();
