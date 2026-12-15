/* ============================================================
   02 · Configuración, temas, persistencia e iconos de archivo
   ============================================================ */
const THEMES = {
  grafito:    { name: 'Grafito',    dark: true,  bg: '#141518', bg2: '#1b1c20', bg3: '#26272d', fg: '#ecebe7', fg2: '#9a9893', line: '#2b2c32', accent: '#ff7a45', folder: '#e9b44c' },
  papel:      { name: 'Papel',      dark: false, bg: '#f6f3ec', bg2: '#ece7dc', bg3: '#e2dccf', fg: '#26231e', fg2: '#7a7468', line: '#dcd4c4', accent: '#c2410c', folder: '#d99a2b' },
  medianoche: { name: 'Medianoche', dark: true,  bg: '#0c1120', bg2: '#11182b', bg3: '#1b2540', fg: '#e4e9f5', fg2: '#8592b0', line: '#1f2a44', accent: '#6aa8ff', folder: '#7fb0ff' },
  bosque:     { name: 'Bosque',     dark: true,  bg: '#0f1512', bg2: '#141c18', bg3: '#1d2822', fg: '#e3ece5', fg2: '#87998d', line: '#22302a', accent: '#5fd39a', folder: '#c9b458' },
  terracota:  { name: 'Terracota',  dark: false, bg: '#f3e9df', bg2: '#e9dbcd', bg3: '#dfccbb', fg: '#2b1d16', fg2: '#86695a', line: '#dbc5b2', accent: '#b5452b', folder: '#c4733a' },
  neon:       { name: 'Neón',       dark: true,  bg: '#09090b', bg2: '#111114', bg3: '#1b1b21', fg: '#f2f2f5', fg2: '#8a8a99', line: '#232329', accent: '#d4ff3a', folder: '#b08cff' },
  nieve:      { name: 'Nieve',      dark: false, bg: '#ffffff', bg2: '#f3f4f6', bg3: '#e7e9ee', fg: '#111827', fg2: '#6b7280', line: '#e5e7eb', accent: '#2563eb', folder: '#f2b33d' },
  contraste:  { name: 'Alto contraste', dark: true, bg: '#000000', bg2: '#000000', bg3: '#1f1f1f', fg: '#ffffff', fg2: '#e0e0e0', line: '#ffffff', accent: '#ffd400', folder: '#ffd400' },
};
const FONTS = {
  system: '"Segoe UI Variable Text","Segoe UI",system-ui,-apple-system,"Helvetica Neue",Roboto,sans-serif',
  humanist: '"Seravek","Gill Sans Nova","Ubuntu","Calibri","Source Sans Pro",sans-serif',
  geometric: '"Avenir Next","Avenir","Montserrat","Century Gothic","Segoe UI",sans-serif',
  mono: 'ui-monospace,"Cascadia Code","JetBrains Mono","SF Mono",Consolas,monospace',
  serif: '"Iowan Old Style","Palatino Linotype","Book Antiqua",Georgia,serif',
};
const TAG_COLORS = { red: '#e5484d', orange: '#f76b15', yellow: '#f5c518', green: '#30a46c', blue: '#3e8ef7', purple: '#8e4ec6', gray: '#8b8d98' };

const DEFAULT_CONFIG = {
  theme: 'grafito', accent: '', density: 'normal', fontSize: 13, radius: 8, font: 'system', customFont: '',
  showHidden: false, showExt: true, foldersFirst: true, dateMode: 'relative', units: 'iec',
  openMode: TOUCH ? 'single' : 'double', openFile: 'quicklook', nativeOpen: 'system', defaultView: 'details', gridSize: 96, thumbs: true,
  confirmDelete: true, useTrash: true, animations: true, glass: true, stripes: false, folderColors: true,
  sidebar: !TOUCH, preview: !TOUCH && innerWidth > 1100, dual: false, sideW: 232, prevW: 340,
  cols: { name: 320, mtime: 150, type: 150, size: 96, loc: 280 },
  showCols: { mtime: true, type: true, size: true },
  sections: { places: true, favs: true, recent: true, tags: true },
  typeAhead: true, restoreSession: true, customCSS: '', keys: {},
  tagNames: { red: 'Rojo', orange: 'Naranja', yellow: 'Amarillo', green: 'Verde', blue: 'Azul', purple: 'Morado', gray: 'Gris' },
};

const store = {
  get(k, d) { try { const v = localStorage.getItem('mundo.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('mundo.' + k, JSON.stringify(v)); } catch { } },
};

function deepMerge(base, over) {
  const out = Array.isArray(base) ? [...base] : { ...base };
  if (!over || typeof over !== 'object') return out;
  for (const k of Object.keys(over)) {
    if (base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) out[k] = deepMerge(base[k], over[k]);
    else out[k] = over[k];
  }
  return out;
}

/* Estado global */
const S = {
  config: deepMerge(DEFAULT_CONFIG, store.get('config', {})),
  mounts: new Map(),
  panes: [],
  active: 0,
  clip: null,              // {mode:'copy'|'cut', items:[{m,path}]}
  shelf: store.get('shelf', []),
  undo: [], redo: [],
  tags: store.get('tags', {}),           // key -> [color]
  favs: store.get('favs', null),         // [{m,path,name}]
  recent: store.get('recent', []),
  progress: null,
};
const saveConfig = debounce(() => store.set('config', S.config), 200);
const saveMisc = debounce(() => { store.set('tags', S.tags); store.set('favs', S.favs); store.set('recent', S.recent); store.set('shelf', S.shelf); }, 300);

/* ---------- Aplicar tema ---------- */
function hexToRgb(h) { h = h.replace('#', ''); if (h.length === 3) h = h.split('').map(c => c + c).join(''); const n = parseInt(h, 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
function lum(h) { const [r, g, b] = hexToRgb(h).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; }
function applyTheme() {
  const c = S.config, t = THEMES[c.theme] || THEMES.grafito, r = document.documentElement.style;
  const accent = c.accent || t.accent;
  r.setProperty('--bg', t.bg); r.setProperty('--bg2', t.bg2); r.setProperty('--bg3', t.bg3);
  r.setProperty('--fg', t.fg); r.setProperty('--fg2', t.fg2); r.setProperty('--line', t.line);
  r.setProperty('--accent', accent); r.setProperty('--accent-fg', lum(accent) > .45 ? '#111' : '#fff');
  r.setProperty('--folder', t.folder);
  r.setProperty('--file', t.dark ? '#2c2d33' : '#ffffff'); r.setProperty('--file-line', t.dark ? '#4a4b53' : '#c9c3b6');
  r.setProperty('--shadow', t.dark ? 'rgba(0,0,0,.5)' : 'rgba(60,50,30,.18)');
  r.setProperty('--fs', c.fontSize + 'px');
  r.setProperty('--radius', c.radius + 'px');
  r.setProperty('--row', ({ compact: 24, normal: 30, comfy: 38 })[c.density] + (TOUCH ? 8 : 0) + 'px');
  r.setProperty('--font', c.customFont ? `"${c.customFont}",${FONTS.system}` : (FONTS[c.font] || FONTS.system));
  r.setProperty('--sw', c.sideW + 'px'); r.setProperty('--pw', c.prevW + 'px');
  r.setProperty('--gs', c.gridSize + 'px');
  document.documentElement.style.colorScheme = t.dark ? 'dark' : 'light';
  const b = document.body.classList;
  b.toggle('no-anim', !c.animations); b.toggle('glass', c.glass); b.toggle('stripes', c.stripes);
  b.toggle('hc', c.theme === 'contraste');
  let st = $('#customcss'); st.textContent = c.customCSS || '';
  const meta = $('meta[name=theme-color]'); if (meta) meta.content = t.bg2;
}

/* ---------- Iconos de archivo (SVG propio) ---------- */
const iconCache = new Map();
function fileIcon(node, size = 20) {
  const big = size >= 40;
  if (node.kind === 'dir') {
    const tag = S.config.folderColors && (S.tags[node.key] || [])[0];
    const key = 'd' + big + (tag || '') + (node.isTrash ? 't' : '');
    if (iconCache.has(key)) return iconCache.get(key);
    const col = tag ? TAG_COLORS[tag] : 'var(--folder)';
    const svg = node.isTrash
      ? `<svg class="fi" viewBox="0 0 48 48"><path d="M10 14h28l-2.4 26a3 3 0 0 1-3 2.7H15.4a3 3 0 0 1-3-2.7z" fill="var(--file)" stroke="var(--file-line)" stroke-width="1.5"/><rect x="7" y="9" width="34" height="6" rx="2" fill="${col}"/><path d="M19 21v14M24 21v14M29 21v14" stroke="var(--file-line)" stroke-width="2" stroke-linecap="round"/></svg>`
      : `<svg class="fi" viewBox="0 0 48 48"><path d="M4 11a4 4 0 0 1 4-4h11l4 4h17a4 4 0 0 1 4 4v22a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z" fill="${col}" opacity=".55"/><path d="M4 17.5A3.5 3.5 0 0 1 7.5 14h33a3.5 3.5 0 0 1 3.5 3.5V37a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z" fill="${col}"/>${big ? '<path d="M8 19h32" stroke="#fff" stroke-opacity=".25" stroke-width="1.5"/>' : ''}</svg>`;
    iconCache.set(key, svg); return svg;
  }
  const ext = node.ext, cat = node.cat;
  const key = 'f' + big + cat + ext;
  if (iconCache.has(key)) return iconCache.get(key);
  const col = CAT_INFO[cat].color;
  const label = (ext || '?').slice(0, 4).toUpperCase();
  const fs = label.length > 3 ? 6.6 : 8;
  const svg = `<svg class="fi" viewBox="0 0 48 48"><path d="M12 3.5h15.5L38 14v29a2 2 0 0 1-2 2H12a2 2 0 0 1-2-2V5.5a2 2 0 0 1 2-2z" fill="var(--file)" stroke="var(--file-line)" stroke-width="1.5"/><path d="M27.5 3.5V12a2 2 0 0 0 2 2H38" fill="none" stroke="var(--file-line)" stroke-width="1.5"/>${big
    ? `<rect x="5" y="25" width="30" height="13" rx="3" fill="${col}"/><text x="20" y="34.2" text-anchor="middle" font-size="${fs}" font-weight="700" fill="#fff" font-family="ui-monospace,Consolas,monospace" letter-spacing=".3">${esc(label)}</text>`
    : `<rect x="10" y="27" width="28" height="11" rx="2" fill="${col}"/>`}</svg>`;
  iconCache.set(key, svg); return svg;
}
function typeName(n) {
  if (n.kind === 'dir') return 'Carpeta';
  const lab = CAT_INFO[n.cat].label;
  return n.ext ? `${lab} ${n.ext.toUpperCase()}` : lab;
}
function displayName(n) {
  if (S.config.showExt || n.kind === 'dir' || !n.ext) return n.name;
  return baseOf(n.name);
}

/* ---------- Atajos de teclado (personalizables) ---------- */
const DEFAULT_KEYS = {
  palette: 'Ctrl+K', palette2: 'Ctrl+P', newTab: 'Ctrl+T', closeTab: 'Ctrl+W', nextTab: 'Ctrl+Tab', prevTab: 'Ctrl+Shift+Tab',
  back: 'Alt+ArrowLeft', forward: 'Alt+ArrowRight', up: 'Alt+ArrowUp', back2: 'Backspace',
  refresh: 'F5', rename: 'F2', del: 'Delete', delPerm: 'Shift+Delete', copy: 'Ctrl+C', cut: 'Ctrl+X', paste: 'Ctrl+V',
  selectAll: 'Ctrl+A', invertSel: 'Ctrl+I', newFolder: 'Ctrl+Shift+N', newFile: 'Ctrl+Alt+N', duplicate: 'Ctrl+D',
  quicklook: 'Space', find: 'Ctrl+F', deepFind: 'Ctrl+Shift+F', toggleDual: 'F3', switchPane: 'Tab', toggleSide: 'Ctrl+B',
  togglePreview: 'Ctrl+Shift+P', toggleShelf: 'Ctrl+E', toggleHidden: 'Ctrl+H', viewDetails: 'Ctrl+1', viewList: 'Ctrl+2',
  viewGrid: 'Ctrl+3', viewColumns: 'Ctrl+4', undo: 'Ctrl+Z', redo: 'Ctrl+Y', redo2: 'Ctrl+Shift+Z', settings: 'Ctrl+,',
  editPath: 'Ctrl+L', addFav: 'Ctrl+Shift+D', bulkRename: 'Ctrl+Shift+R', space: 'Ctrl+Shift+S', properties: 'Alt+Enter',
  addShelf: 'Ctrl+Shift+E', zoomIn: 'Ctrl+=', zoomOut: 'Ctrl+-', openOther: 'Shift+Enter', copyPath: 'Ctrl+Shift+C',
  openFolder: 'Ctrl+O', mirror: 'Ctrl+M',
  // Alternativas: el navegador se reserva Ctrl+T/W/Tab y Ctrl+Shift+N
  newTab2: 'Alt+T', closeTab2: 'Alt+W', nextTab2: 'Ctrl+PageDown', prevTab2: 'Ctrl+PageUp', newFolder2: 'F7',
};
function keysMap() {
  const k = { ...DEFAULT_KEYS, ...S.config.keys }, m = new Map();
  for (const [a, combo] of Object.entries(k)) if (combo) m.set(combo, a.replace(/2$/, ''));
  return m;
}
function comboOf(e) {
  const k = e.key === ' ' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key;
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(k)) return null;
  const p = [];
  if (e.ctrlKey || e.metaKey) p.push('Ctrl');
  if (e.altKey) p.push('Alt');
  if (e.shiftKey && !(k.length === 1 && /[^A-Z0-9]/.test(k) && k !== ',')) p.push('Shift');
  p.push(k === '+' ? '=' : k);
  return p.join('+');
}
const prettyKey = c => !c ? '' : c.replace('Ctrl', IS_MAC ? '⌘' : 'Ctrl').replace('ArrowLeft', '←').replace('ArrowRight', '→').replace('ArrowUp', '↑').replace('ArrowDown', '↓').replace('Delete', 'Supr').replace('Backspace', '⌫').replace('Space', 'Espacio').replace('Enter', '↵');
