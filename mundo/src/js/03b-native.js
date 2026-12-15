/* ============================================================
   03b · App de escritorio (Tauri): motor nativo, unidades,
   Papelera del sistema, ZIP, vigilancia de carpetas y ventana
   ============================================================ */
const TAURI = window.__TAURI__;
const NATIVE = !!(TAURI && TAURI.core && TAURI.core.invoke);
const IS_WIN = /Windows/i.test(navigator.userAgent);
const NSEP = IS_WIN ? '\\' : '/';
const nv = (cmd, args, opts) => TAURI.core.invoke(cmd, args, opts);
const trimSep = s => s.length > 1 ? s.replace(/[\\/]+$/, '') : s;
const pfold = s => { const t = s.replace(/[\\/]+/g, '/').replace(/\/$/, ''); return IS_WIN ? t.toLowerCase() : t; };
let KNOWN = {};

/* Ruta absoluta de un nodo de disco nativo */
function absOf(m, path) { return path.length ? trimSep(m.base).replace(/[\\/]$/, '') + NSEP + path.join(NSEP) : m.base; }
const absPath = n => absOf(n.mount, n.path);
const joinAbs = (dir, name) => absOf(dir.mount, [...dir.path, name]);

/* (nombre, banderas, tamaño, fecha) → entradas para ensureChildren */
function mapEntries(r) {
  const out = new Array(r.length);
  for (let i = 0; i < r.length; i++) {
    const [name, f, size, mtime] = r[i], dir = f & 1;
    out[i] = { name, kind: dir ? 'dir' : 'file', handle: null, size: dir ? null : size, mtime: mtime || null, hid: !!(f & 2), link: !!(f & 4) };
  }
  return out;
}

const NativeBackend = {
  kind: 'native', needsMeta: false, sysTrash: true, crossMove: true,
  async list(dir) { return mapEntries(await nv('list_dir', { path: absPath(dir) })); },
  async listMany(dirs) { const r = await nv('list_many', { paths: dirs.map(absPath) }); return r.map(x => x && mapEntries(x)); },
  url: n => TAURI.core.convertFileSrc(absPath(n)),
  async file(n, max) {
    const lim = max && (n.size == null || n.size > max) ? max : Number.MAX_SAFE_INTEGER;
    const buf = n.size === 0 ? new ArrayBuffer(0) : await nv('read_head', { path: absPath(n), max: lim });
    return new File([buf], n.name, { type: mimeOf(n.name) || '', lastModified: n.mtime || Date.now() });
  },
  async mkdir(dir, name) { await nv('make_dir', { path: joinAbs(dir, name) }); return null; },
  async write(dir, name, blob) {
    const data = new Uint8Array(await blob.arrayBuffer());
    await nv('write_file', data, { headers: { 'x-path': encodeURIComponent(joinAbs(dir, name)) } });
    return null;
  },
  async remove(n) { await nv('remove_path', { path: absPath(n) }); },
  async move(n, destDir, name) { await nv('move_path', { from: absPath(n), to: joinAbs(destDir, name) }); return true; },
  async copy(n, destDir, name) { return nv('copy_path', { from: absPath(n), to: joinAbs(destDir, name) }); },
  async trash(nodes) { await nv('trash_paths', { paths: nodes.map(absPath) }); },
};

/* Papelera de reciclaje del sistema como ubicación navegable */
const SysTrashBackend = {
  kind: 'systrash', needsMeta: false,
  async list(dir) {
    if (dir.parent) return [];
    const seen = new Map();
    return (await nv('trash_list')).sort((a, b) => b[4] - a[4]).map(([id, name, orig, size, time]) => {
      const k = name.toLowerCase(), c = (seen.get(k) || 0) + 1; seen.set(k, c);
      const shown = c > 1 ? name.replace(/(\.[^.]*)?$/, ` (${c})$1`) : name;
      return { name: shown, kind: size < 0 ? 'dir' : 'file', handle: { id, orig }, size: size < 0 ? null : size, mtime: time || null };
    });
  },
  async file(n) { return new File([], n.name); },
  async mkdir() { throw new Error('La papelera es de solo lectura'); },
  async write() { throw new Error('La papelera es de solo lectura'); },
  async remove(n) { await nv('trash_purge', { ids: [n.handle.id] }); },
  async move() { throw new Error('La papelera es de solo lectura'); },
};

/* ---------- Unidades y carpetas del sistema ---------- */
async function mountNative() {
  const roots = await nv('roots');
  for (const r of roots) {
    const id = IS_WIN ? r.path[0].toUpperCase() : r.path === '/' ? 'raiz' : 'r' + uid();
    const m = addMount({ id, name: r.label, kind: 'native', handle: null, backend: NativeBackend, icon: r.kind === 'usb' ? 'usb' : r.kind === 'net' ? 'net' : 'drive' });
    Object.assign(m, { base: r.path, total: r.total, free: r.free });
  }
  const t = addMount({ id: 'papelera', name: 'Papelera de reciclaje', kind: 'systrash', handle: null, backend: SysTrashBackend, icon: 'trash' });
  t.readonly = true;
  try { KNOWN = Object.fromEntries(await nv('known_dirs')); } catch { KNOWN = {}; }
}
const KNOWN_LABELS = [['home', 'Carpeta personal', 'home'], ['desktop', 'Escritorio', 'monitor'], ['documents', 'Documentos', 'doc'], ['downloads', 'Descargas', 'download'], ['pictures', 'Imágenes', 'photo'], ['music', 'Música', 'music'], ['videos', 'Vídeos', 'film']];
function nativeFavs() {
  return KNOWN_LABELS.map(([k, name, icon]) => { const l = KNOWN[k] && locate(KNOWN[k]); return l && { m: l.m.id, path: l.path, name, icon }; }).filter(Boolean);
}

/* Ruta absoluta → { m, path } dentro de una unidad montada */
function locate(abs) {
  const f = pfold(abs), raw = abs.replace(/[\\/]+/g, '/').replace(/\/$/, '');
  let best = null, bl = -1;
  for (const m of S.mounts.values()) {
    if (m.kind !== 'native') continue;
    const b = pfold(m.base);
    if ((f === b || f.startsWith(b + '/') || b === '') && b.length > bl) { best = m; bl = b.length; }
  }
  return best ? { m: best, path: raw.slice(bl).split('/').filter(Boolean) } : null;
}
const isAbsPath = s => IS_WIN ? /^([a-z]:([\\/]|$)|\\\\|\/\/)/i.test(s) : s.startsWith('/');
/* Rutas de red (\\servidor\recurso) o unidades nuevas: se montan al vuelo */
async function ensureMountFor(abs) {
  let l = locate(abs); if (l) return l;
  let base = null;
  const unc = abs.match(/^[\\/]{2}([^\\/]+)[\\/]+([^\\/]+)/), drv = abs.match(/^([a-z]):/i);
  if (IS_WIN && unc) base = `\\\\${unc[1]}\\${unc[2]}\\`;
  else if (IS_WIN && drv) base = drv[1].toUpperCase() + ':\\';
  if (!base) return null;
  await nv('list_dir', { path: base });
  await nv('allow_root', { path: base }).catch(() => { });
  const id = unc ? 'red-' + norm(unc[1] + '-' + unc[2]).replace(/[^a-z0-9]+/g, '-') : drv[1].toUpperCase();
  const m = addMount({ id, name: unc ? `${unc[2]} (\\\\${unc[1]})` : `Unidad (${drv[1].toUpperCase()}:)`, kind: 'native', handle: null, backend: NativeBackend, icon: 'net' });
  m.base = base; Sidebar.render();
  return locate(abs);
}
async function goToPath(input, pane = S.panes[S.active]) {
  let v = input.trim().replace(/^"|"$/g, '');
  if (v === '~' || v.startsWith('~/') || v.startsWith('~\\')) v = (KNOWN.home || '') + v.slice(1);
  v = v.replace(/%([a-z]+)%/gi, (all, k) => ({ userprofile: KNOWN.home, homepath: KNOWN.home })[k.toLowerCase()] || all);
  const l = await ensureMountFor(v);
  if (!l) throw new Error('No se encuentra esa ruta');
  const n = await resolve(l.m, l.path);
  if (n.kind === 'dir') pane.navigate(l.m.id, n.path); else pane.navigate(l.m.id, n.parent.path, { select: n.key });
}

/* ---------- Integración con Windows ---------- */
const sysOpen = n => nv('open_path', { path: absPath(n) }).catch(e => toast(String(e), { type: 'error' }));
const sysOpenWith = n => nv('open_with', { path: absPath(n) }).catch(e => toast(String(e), { type: 'error' }));
const sysReveal = n => nv('reveal_path', { path: absPath(n) }).catch(e => toast(String(e), { type: 'error' }));
const sysTerminal = d => nv('open_terminal', { path: absPath(d) }).catch(e => toast(String(e), { type: 'error' }));

/* ---------- ZIP: explorar como carpeta, extraer y comprimir ---------- */
async function openZip(node, pane = S.panes[S.active]) {
  const path = absPath(node);
  const ex = [...S.mounts.values()].find(m => m.kind === 'zip' && m.src === path);
  if (ex) return pane.navigate(ex.id, []);
  return runOp('Abriendo ZIP', async () => {
    const list = await nv('zip_list', { path });
    const root = { name: node.name, kind: 'dir', children: [], mtime: node.mtime };
    const dirs = new Map([['', root]]);
    const dirOf = p => {
      if (dirs.has(p)) return dirs.get(p);
      const i = p.lastIndexOf('/'), parent = dirOf(i < 0 ? '' : p.slice(0, i));
      const d = { name: p.slice(i + 1), kind: 'dir', children: [], mtime: null };
      parent.children.push(d); dirs.set(p, d); return d;
    };
    for (const [name, isDir, size, mtime] of list) {
      if (isDir) { dirOf(name).mtime = mtime; continue; }
      const i = name.lastIndexOf('/'), parent = dirOf(i < 0 ? '' : name.slice(0, i));
      parent.children.push({ name: name.slice(i + 1), kind: 'file', size, mtime, gen: async () => new Blob([await nv('zip_read', { path, entry: name })], { type: mimeOf(name) }) });
    }
    const m = addMount({ id: 'zip-' + uid(), name: node.name, kind: 'zip', handle: root, backend: MemBackend, icon: 'zip' });
    Object.assign(m, { readonly: true, src: path });
    Sidebar.render(); pane.navigate(m.id, []);
  });
}
async function opExtract(node) {
  const dir = node.parent;
  return runOp('Extrayendo', async () => {
    const name = await uniqueName(dir, baseOf(node.name), 'dir');
    await nv('zip_extract', { path: absPath(node), dest: joinAbs(dir, name) });
    await refreshDir(dir);
    record(`Extraer «${node.name}»`, [{ t: 'create', items: [{ m: dir.mount.id, path: [...dir.path, name] }] }]);
    toast(`Extraído en «${name}»`, { action: { label: 'Abrir', run: () => S.panes[S.active].navigate(dir.mount.id, [...dir.path, name]) } });
  });
}
async function opCompress(nodes) {
  nodes = nodes.filter(n => n.parent && n.mount.kind === 'native');
  if (!nodes.length) return;
  const dir = nodes[0].parent;
  return runOp('Comprimiendo', async () => {
    const base = nodes.length === 1 ? (nodes[0].kind === 'dir' ? nodes[0].name : baseOf(nodes[0].name)) : dir.title;
    const name = await uniqueName(dir, base + '.zip', 'file');
    const n = await nv('zip_create', { paths: nodes.map(absPath), dest: joinAbs(dir, name) });
    await refreshDir(dir);
    record(`Comprimir en «${name}»`, [{ t: 'create', items: [{ m: dir.mount.id, path: [...dir.path, name] }] }]);
    selectAfter(dir.mount, [...dir.path, name]);
    toast(`${plural(n, 'elemento comprimido', 'elementos comprimidos')} en «${name}»`);
  });
}

/* ---------- Papelera del sistema ---------- */
async function sysRestore(nodes) {
  return runOp('Restaurar', async () => {
    const n = await nv('trash_restore', { ids: nodes.map(x => x.handle.id) });
    await refreshDir(nodes[0].mount.root);
    for (const x of nodes) { const l = locate(x.handle.orig); if (l) refreshLoaded(l.m, l.path); }
    toast(`${plural(n, 'elemento restaurado', 'elementos restaurados')}`);
  });
}
async function sysEmptyTrash() {
  if (!await confirmDlg('Vaciar la Papelera de reciclaje', 'Todo lo que hay en la Papelera se borrará definitivamente.', 'Vaciar', true)) return;
  return runOp('Vaciando papelera', async () => {
    await nv('trash_purge', { ids: null });
    const t = mountOf('papelera'); if (t) await refreshDir(t.root);
    toast('Papelera vaciada');
  });
}
/* Refresca una carpeta solo si ya estaba cargada (sin leer nada nuevo) */
function refreshLoaded(m, path) {
  let n = m.root;
  for (const seg of path) { if (!n.children) return; n = n.children.find(k => k.name === seg) || n.children.find(k => k.name.toLowerCase() === seg.toLowerCase()); if (!n) return; }
  if (n.children) refreshDir(n);
}

/* ---------- Vigilancia: la vista se actualiza sola si algo cambia fuera ---------- */
const Watch = {
  pending: new Set(), last: '',
  init() {
    if (!NATIVE) return;
    TAURI.event.listen('fs-change', e => { for (const d of e.payload || []) this.pending.add(pfold(d)); this.flush(); });
  },
  sync: debounce(() => {
    if (!NATIVE) return;
    const paths = new Set();
    for (const p of S.panes) for (const t of p.tabs) if (t.dir && t.dir.mount.kind === 'native' && !t.search) paths.add(absPath(t.dir));
    const sig = [...paths].sort().join('|'); if (sig === Watch.last) return; Watch.last = sig;
    nv('watch_dirs', { paths: [...paths] }).catch(() => { });
  }, 250),
  flush: debounce(() => {
    const want = Watch.pending; Watch.pending = new Set();
    const done = new Set();
    for (const p of S.panes) for (const t of p.tabs) {
      const d = t.dir; if (!d || d.mount.kind !== 'native' || done.has(d)) continue;
      if (want.has(pfold(absPath(d)))) { done.add(d); refreshDir(d); }
    }
  }, 220),
};

/* ---------- Ventana sin bordes: botones propios ---------- */
const WinCtl = {
  html() {
    if (!NATIVE) return '';
    return `<div class="winctl"><button data-w="min" title="Minimizar">${ic('winMin')}</button><button data-w="max" title="Maximizar">${ic('winMax')}</button><button data-w="close" class="wx" title="Cerrar">${ic('winClose')}</button></div>`;
  },
  init() {
    if (!NATIVE || !TAURI.window) return;
    const w = TAURI.window.getCurrentWindow(), top = $('#top');
    document.body.classList.add('native');
    top.setAttribute('data-tauri-drag-region', '');
    $$('.logo, .logo span', top).forEach(x => x.setAttribute('data-tauri-drag-region', ''));
    top.addEventListener('click', e => {
      const b = e.target.closest('[data-w]'); if (!b) return;
      if (b.dataset.w === 'min') w.minimize(); else if (b.dataset.w === 'max') w.toggleMaximize(); else { saveSession.flush?.(); w.close(); }
    });
    const upd = async () => { const max = await w.isMaximized().catch(() => false); const b = $('[data-w="max"]', top); if (b) { b.innerHTML = ic(max ? 'winRest' : 'winMax'); b.title = max ? 'Restaurar' : 'Maximizar'; } document.body.classList.toggle('maxed', max); };
    addEventListener('resize', debounce(upd, 60)); upd();
    // atajos del navegador que en una app de escritorio sobran
    addEventListener('keydown', e => {
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && ['r', 'p', 'f', 'g', 'j', 'u', 's', 'o', 'n'].includes(k) && !e.defaultPrevented && !Modal.top) e.preventDefault();
      if (k === 'f5' || (k === 'f7' && !e.ctrlKey)) e.preventDefault();
    }, true);
    addEventListener('contextmenu', e => { if (!e.target.matches('input, textarea')) e.preventDefault(); });
  },
};
