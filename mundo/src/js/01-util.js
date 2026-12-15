'use strict';
/* ============================================================
   MUNDO — explorador de archivos
   01 · Utilidades
   ============================================================ */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 10);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const collator = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });
const norm = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const HAS_FSA = typeof window.showDirectoryPicker === 'function';
const TOUCH = matchMedia('(pointer:coarse)').matches;

function el(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }
function extOf(name) { const i = name.lastIndexOf('.'); return i > 0 ? name.slice(i + 1).toLowerCase() : ''; }
function baseOf(name) { const i = name.lastIndexOf('.'); return i > 0 ? name.slice(0, i) : name; }
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
function throttleRAF(fn) { let q = false; return () => { if (q) return; q = true; requestAnimationFrame(() => { q = false; fn(); }); }; }

/* ---------- Tipos de archivo ---------- */
const CATS = {
  image: 'png jpg jpeg gif webp bmp svg avif ico heic tif tiff',
  video: 'mp4 webm mkv mov avi m4v wmv',
  audio: 'mp3 wav ogg flac m4a aac opus wma',
  code: 'c h cpp hpp cs java js mjs cjs ts tsx jsx py rb go rs php html htm css scss sass less sh bash bat cmd ps1 sql kt swift lua vue svelte yml yaml toml xml json ini cfg conf env gradle dockerfile makefile',
  text: 'txt md markdown log csv tsv rtf nfo',
  pdf: 'pdf',
  doc: 'doc docx odt pages',
  sheet: 'xls xlsx ods numbers',
  slide: 'ppt pptx odp key',
  archive: 'zip rar 7z tar gz bz2 xz iso tgz cab',
  exe: 'exe msi dll app apk deb appimage lnk sys',
  font: 'ttf otf woff woff2',
};
const EXT2CAT = {};
for (const [c, l] of Object.entries(CATS)) for (const e of l.split(' ')) EXT2CAT[e] = c;
const catOf = ext => EXT2CAT[ext] || 'file';
const CAT_INFO = {
  dir: { label: 'Carpeta', color: '#e9b44c' },
  image: { label: 'Imagen', color: '#2fa4a0' },
  video: { label: 'Vídeo', color: '#d0464f' },
  audio: { label: 'Audio', color: '#a259d9' },
  code: { label: 'Código', color: '#3a7bd5' },
  text: { label: 'Texto', color: '#7d8590' },
  pdf: { label: 'Documento', color: '#e0412f' },
  doc: { label: 'Documento', color: '#2b6fd6' },
  sheet: { label: 'Hoja de cálculo', color: '#1f9d55' },
  slide: { label: 'Presentación', color: '#e07a1f' },
  archive: { label: 'Archivo comprimido', color: '#9a7b4f' },
  exe: { label: 'Aplicación', color: '#56606e' },
  font: { label: 'Fuente', color: '#c2417a' },
  file: { label: 'Archivo', color: '#6b7280' },
};
const MIME = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', m4v: 'video/mp4', mkv: 'video/x-matroska',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', flac: 'audio/flac', m4a: 'audio/mp4', aac: 'audio/aac', opus: 'audio/ogg',
  pdf: 'application/pdf', json: 'application/json', html: 'text/html', htm: 'text/html', css: 'text/css', js: 'text/javascript', md: 'text/markdown', csv: 'text/csv', txt: 'text/plain',
};
const mimeOf = name => MIME[extOf(name)] || '';
const PREVIEW_IMG = new Set('png jpg jpeg gif webp svg avif bmp ico'.split(' '));
const PREVIEW_VID = new Set('mp4 webm m4v mov'.split(' '));
const PREVIEW_AUD = new Set('mp3 wav ogg flac m4a aac opus'.split(' '));

/* ---------- Formato ---------- */
function fmtSize(b, exact) {
  if (b == null) return '';
  if (exact) return b.toLocaleString('es') + ' bytes';
  const si = S.config.units === 'si', k = si ? 1000 : 1024;
  const u = si ? ['B', 'kB', 'MB', 'GB', 'TB'] : ['B', 'KB', 'MB', 'GB', 'TB'];
  if (b < k) return b + ' ' + u[0];
  let i = 0, v = b;
  while (v >= k && i < u.length - 1) { v /= k; i++; }
  return (v < 10 ? v.toFixed(1) : Math.round(v)).toString().replace('.', ',') + ' ' + u[i];
}
const dtf = new Intl.DateTimeFormat('es', { dateStyle: 'short', timeStyle: 'short' });
const dtfLong = new Intl.DateTimeFormat('es', { dateStyle: 'full', timeStyle: 'medium' });
const rtf = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });
function fmtDate(ms, long) {
  if (!ms) return '';
  if (long) return dtfLong.format(ms);
  if (S.config.dateMode === 'absolute') return dtf.format(ms);
  const d = (Date.now() - ms) / 1000;
  if (d < 45) return 'ahora mismo';
  if (d < 3600) return rtf.format(-Math.round(d / 60), 'minute');
  if (d < 86400) return rtf.format(-Math.round(d / 3600), 'hour');
  if (d < 86400 * 7) return rtf.format(-Math.round(d / 86400), 'day');
  return dtf.format(ms);
}
const fmtNum = n => n.toLocaleString('es');

/* ---------- Búsqueda difusa ---------- */
function fuzzy(q, s) {
  if (!q) return 1;
  const t = norm(s); q = norm(q);
  const direct = t.indexOf(q);
  if (direct >= 0) return 1000 - direct * 2 - (t.length - q.length) * 0.1 + (direct === 0 || /[\s\-_./]/.test(t[direct - 1]) ? 200 : 0);
  let score = 0, ti = 0, run = 0;
  for (const ch of q) {
    if (ch === ' ') continue;
    const f = t.indexOf(ch, ti);
    if (f < 0) return 0;
    run = f === ti ? run + 1 : 0;
    score += 10 + run * 6 + (f === 0 || /[\s\-_./]/.test(t[f - 1]) ? 18 : 0) - (f - ti) * 0.5;
    ti = f + 1;
  }
  return score;
}

/* ---------- Iconos de interfaz ---------- */
const IC = {
  back: '<path d="M15 18l-6-6 6-6"/>',
  fwd: '<path d="M9 18l6-6-6-6"/>',
  up: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  details: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6h1M4 12h1M4 18h1"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  columns: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M15 4v16"/>',
  split: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/>',
  sidebar: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
  preview: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>',
  shelf: '<path d="M4 8h16l-1.5 11a2 2 0 0 1-2 1.8h-9a2 2 0 0 1-2-1.8z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
  settings: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  folderPlus: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 10v6M9 13h6"/>',
  filePlus: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M12 11v6M9 14h6"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  cut: '<circle cx="6" cy="18" r="3"/><circle cx="18" cy="18" r="3"/><path d="M8 16L19 4M16 16L5 4"/>',
  paste: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 10h6M9 14h4"/>',
  rename: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13 7l4 4"/>',
  tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.5"/>',
  star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
  redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  chevd: '<path d="M6 9l6 6 6-6"/>',
  more: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
  cmd: '<path d="M9 6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3z"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeoff: '<path d="M3 3l18 18M10.6 6.1A10 10 0 0 1 12 6c6 0 10 6 10 6a17 17 0 0 1-3.2 3.7M6.6 6.6C3.8 8.4 2 12 2 12s4 6 10 6a9.6 9.6 0 0 0 4.4-1"/>',
  pie: '<path d="M12 3v9h9A9 9 0 1 1 12 3z"/><path d="M15 3.5A9 9 0 0 1 20.5 9H15z"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  drive: '<rect x="3" y="13" width="18" height="7" rx="2"/><path d="M5 13l2-8h10l2 8M17 16.5h.01"/>',
  open: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  monitor: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  doc: '<path d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
  photo: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-8 8"/>',
  music: '<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
  film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/>',
  terminal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9l3 3-3 3M13 15h4"/>',
  zip: '<path d="M6 3h9l4 4v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M11 3v2h2v2h-2v2h2v2h-2v3"/><rect x="10" y="14" width="4" height="4" rx="1"/>',
  extract: '<path d="M4 7l2-3h12l2 3M4 7h16v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/><path d="M12 10v6M9 13l3 3 3-3"/>',
  usb: '<path d="M8 10V4h8v6"/><rect x="6" y="10" width="12" height="11" rx="2"/><path d="M10 6.5h.01M14 6.5h.01"/>',
  net: '<rect x="3" y="4" width="18" height="11" rx="2"/><path d="M12 15v3M6 21h12M12 18v3"/>',
  winMin: '<path d="M5 12h14"/>',
  winMax: '<rect x="5" y="5" width="14" height="14" rx="1.5"/>',
  winRest: '<rect x="5" y="8" width="11" height="11" rx="1.5"/><path d="M8 8V6.5A1.5 1.5 0 0 1 9.5 5h8A1.5 1.5 0 0 1 19 6.5v8a1.5 1.5 0 0 1-1.5 1.5H16"/>',
  winClose: '<path d="M6 6l12 12M18 6L6 18"/>',
  home: '<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>',
  tab: '<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M3 10h18M9 6v4"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  check: '<path d="M5 12l5 5 9-10"/>',
  sort: '<path d="M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1.1.9-2 2-2h2.3A4.7 4.7 0 0 0 21 9.8C21 6 17 3 12 3z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="15" cy="7" r="1"/>',
  bolt: '<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  restore: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  group: '<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M6 12h12M6 16h12M6 20h8"/>',
  globe: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3.5 9h17M3.5 15h17"/>',
  pin: '<path d="M9 4h6l-1 6 3 3H7l3-3zM12 13v8"/>',
  upload: '<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M14 9l2 2"/>',
};
const ic = (n, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${IC[n] || ''}</svg>`;
