/* ============================================================
   03 · Sistema de archivos: nodos, motores (disco real / memoria)
   ============================================================ */
const TRASH = '.papelera-mundo';

class Node {
  constructor(mount, parent, name, kind, handle) {
    this.mount = mount; this.parent = parent; this.name = name; this.kind = kind; this.handle = handle;
    this.key = parent ? (parent.parent ? parent.key + '/' + name : mount.id + ':/' + name) : mount.id + ':';
    this.ext = kind === 'file' ? extOf(name) : '';
    this.cat = kind === 'dir' ? 'dir' : catOf(this.ext);
    this.size = null; this.mtime = null; this.children = null; this.loading = null;
    this.metaOk = false; this.dsize = null; this._ln = null;
  }
  get isDir() { return this.kind === 'dir'; }
  get ln() { return this._ln ??= norm(this.name); }
  /* clave de orden natural precalculada: «foto 2» < «foto 10» sin Intl (6x más rápido) */
  get sk() { return this._sk ??= this.ln.replace(/\d+/g, d => d.length > 15 ? d : d.padStart(15, '0')); }
  get path() { const p = []; let n = this; while (n.parent) { p.unshift(n.name); n = n.parent; } return p; }
  get pathStr() { return '/' + this.path.join('/'); }
  get hidden() { return this.hid || this.name[0] === '.'; }
  get isTrash() { return this.name === TRASH && this.parent && !this.parent.parent; }
  get title() { return this.parent ? this.name : this.mount.name; }
  inTrash() { if (this.mount.kind === 'systrash') return !!this.parent; let n = this; while (n.parent) { if (n.isTrash) return true; n = n.parent; } return false; }
}

/* ---------- Motor en memoria (demo e importadas) ---------- */
const vsize = v => v.blob ? v.blob.size : (v.size || 0);
const MemBackend = {
  kind: 'mem', needsMeta: false,
  async list(dir) {
    const v = dir.handle;
    if (v.lazy) { const f = v.lazy; v.lazy = null; f(v); }
    return v.children.map(c => ({ name: c.name, kind: c.kind, handle: c, size: c.kind === 'file' ? vsize(c) : null, mtime: c.mtime || null }));
  },
  async file(n) {
    const v = n.handle;
    if (!v.blob && v.gen) { v.blob = await v.gen(); v.gen = null; n.size = v.blob.size; }
    const b = v.blob || new Blob([]);
    return new File([b], v.name, { type: b.type || mimeOf(v.name), lastModified: v.mtime || Date.now() });
  },
  async mkdir(dir, name) {
    const v = { name, kind: 'dir', children: [], mtime: Date.now() };
    dir.handle.children.push(v); return v;
  },
  async write(dir, name, blob) {
    let v = dir.handle.children.find(c => c.name === name && c.kind === 'file');
    if (!v) { v = { name, kind: 'file' }; dir.handle.children.push(v); }
    v.blob = blob; v.size = blob.size; v.mtime = Date.now(); v.gen = null; return v;
  },
  async remove(node) {
    const p = node.parent.handle.children, i = p.indexOf(node.handle);
    if (i >= 0) p.splice(i, 1);
  },
  async move(node, destDir, newName) {
    const v = node.handle, p = node.parent.handle.children;
    p.splice(p.indexOf(v), 1); v.name = newName; v.mtime = v.mtime || Date.now();
    destDir.handle.children.push(v); return true;
  },
};

/* ---------- Motor de disco real (File System Access API) ---------- */
const DiskBackend = {
  kind: 'disk', needsMeta: true,
  async list(dir) {
    const out = [];
    for await (const [name, h] of dir.handle.entries()) out.push({ name, kind: h.kind === 'directory' ? 'dir' : 'file', handle: h });
    return out;
  },
  async file(n) { return n.handle.getFile(); },
  async mkdir(dir, name) { return dir.handle.getDirectoryHandle(name, { create: true }); },
  async write(dir, name, blob) {
    const fh = await dir.handle.getFileHandle(name, { create: true });
    const w = await fh.createWritable(); await w.write(blob); await w.close(); return fh;
  },
  async remove(node) { await node.parent.handle.removeEntry(node.name, { recursive: true }); },
  async move(node, destDir, newName) {
    if (typeof node.handle.move !== 'function') return false;
    try {
      if (destDir === node.parent) await node.handle.move(newName);
      else await node.handle.move(destDir.handle, newName);
      return true;
    } catch (e) {
      if (['NotSupportedError', 'TypeError', 'InvalidModificationError', 'NotAllowedError'].includes(e.name)) return false;
      throw e;
    }
  },
};

/* ---------- Montajes ---------- */
function addMount({ id, name, kind, handle, backend, granted = true, icon }) {
  const m = { id, name, kind, backend, granted, icon: icon || (kind === 'disk' ? 'drive' : kind === 'demo' ? 'globe' : 'upload') };
  m.root = new Node(m, null, name, 'dir', handle);
  S.mounts.set(id, m);
  return m;
}

/* IndexedDB para recordar las carpetas del disco entre sesiones */
const idb = {
  db: null,
  async open() {
    if (this.db) return this.db;
    this.db = await new Promise((res, rej) => {
      const r = indexedDB.open('mundo', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('mounts', { keyPath: 'id' });
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    return this.db;
  },
  async tx(mode, fn) {
    const db = await this.open();
    return new Promise((res, rej) => { const t = db.transaction('mounts', mode); const r = fn(t.objectStore('mounts')); t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error); });
  },
  all() { return this.tx('readonly', s => s.getAll()); },
  put(v) { return this.tx('readwrite', s => s.put(v)); },
  del(id) { return this.tx('readwrite', s => s.delete(id)); },
};

async function checkPerm(m, ask) {
  if (m.kind !== 'disk') return true;
  const h = m.root.handle, o = { mode: 'readwrite' };
  try {
    let p = await h.queryPermission(o);
    if (p !== 'granted' && ask) p = await h.requestPermission(o);
    m.granted = p === 'granted';
  } catch { m.granted = false; }
  return m.granted;
}

/* ---------- Listado con reutilización de nodos ---------- */
const dirtyDirs = new Set();
const flushDirty = throttleRAF(() => {
  const dirs = [...dirtyDirs]; dirtyDirs.clear();
  for (const p of S.panes) for (const t of p.tabs) if (t.dir && (dirs.includes(t.dir) || (t.search && dirs.length))) { t.stale = true; }
  for (const p of S.panes) if (p.tab.stale) { p.tab.stale = false; p.rebuild(); }
  Preview.refreshSoon();
});
function markDirty(dir) { dirtyDirs.add(dir); flushDirty(); }

/* Vuelca un listado en el árbol reutilizando los nodos que ya existían */
function applyEntries(dir, entries, force) {
  const old = new Map();
  if (dir.children) for (const c of dir.children) old.set(c.kind + '|' + c.name, c);
  const kids = new Array(entries.length), noMeta = !dir.mount.backend.needsMeta;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    let n = old.get(e.kind + '|' + e.name);
    if (n) { n.handle = e.handle; if (force) n.metaOk = false; }
    else n = new Node(dir.mount, dir, e.name, e.kind, e.handle);
    if (e.size != null) n.size = e.size;
    if (e.mtime != null) n.mtime = e.mtime;
    if (e.hid) n.hid = true;
    if (e.link) n.link = true;
    if (noMeta) n.metaOk = true;
    kids[i] = n;
  }
  dir.children = kids; dir.loading = null; dir.listedAt = Date.now();
  return kids;
}
async function ensureChildren(dir, force = false, meta = true) {
  if (dir.children && !force) return dir.children;
  if (dir.loading && !force) return dir.loading;
  const p = (async () => {
    const kids = applyEntries(dir, await dir.mount.backend.list(dir), force);
    if (meta && dir.mount.backend.needsMeta) loadMeta(dir.children, dir);
    return kids;
  })();
  dir.loading = p;
  try { return await p; } catch (e) { dir.loading = null; throw e; }
}
/* Precarga varias carpetas de golpe si el motor lo permite (nativo: en paralelo) */
async function preloadDirs(dirs) {
  const be = dirs.length && dirs[0].mount.backend;
  if (!be || !be.listMany) return;
  const need = dirs.filter(d => !d.children && !d.loading);
  if (!need.length) return;
  try { const r = await be.listMany(need); need.forEach((d, i) => { if (r[i] && !d.children) applyEntries(d, r[i]); }); } catch { }
}

/* Metadatos (tamaño/fecha) en segundo plano, por lotes: la interfaz nunca espera al disco */
async function loadMeta(nodes, dir) {
  const token = {}; if (dir) dir.metaToken = token;
  const todo = nodes.filter(n => n.kind === 'file' && !n.metaOk);
  for (let i = 0; i < todo.length; i += 96) {
    if (dir && dir.metaToken !== token) return;
    await Promise.all(todo.slice(i, i + 96).map(async n => {
      try { const f = await n.handle.getFile(); n.size = f.size; n.mtime = f.lastModified; } catch { }
      n.metaOk = true;
    }));
    metaDirty(dir);
  }
}
async function metaOf(n) {
  if (n.kind === 'file' && !n.metaOk) { try { const f = await n.mount.backend.file(n); n.size = f.size; n.mtime = f.lastModified; } catch { } n.metaOk = true; }
  return n;
}

async function resolve(m, path, lenient) {
  let n = m.root;
  for (const seg of path) {
    const kids = await ensureChildren(n);
    const c = kids.find(k => k.name === seg) || kids.find(k => k.name.toLowerCase() === seg.toLowerCase());
    if (!c) { if (lenient) return n; throw new Error(`No se encuentra «${seg}»`); }
    n = c;
  }
  return n;
}
const splitPath = s => s.split(/[\\/]+/).filter(Boolean);
function mountOf(id) { return S.mounts.get(id); }
function isAncestor(a, b) { let n = b; while (n) { if (n === a) return true; n = n.parent; } return false; }

/* Tamaño recursivo de carpetas (en anchura y por lotes: rápido también en discos enteros) */
async function dirSize(dir, onProgress, token = {}) {
  const order = [], queue = [dir], be = dir.mount.backend, batch = be.listMany ? 256 : 1;
  let files = 0, dirs = 0, last = performance.now();
  while (queue.length && !token.cancel) {
    const chunk = queue.splice(0, batch);
    await preloadDirs(chunk);
    for (const d of chunk) {
      let kids; try { kids = await ensureChildren(d, false, false); } catch { kids = []; }
      order.push(d);
      if (be.needsMeta) await Promise.all(kids.filter(k => k.kind === 'file').map(metaOf));
      for (const k of kids) { if (k.kind === 'dir') { dirs++; if (!k.link) queue.push(k); } else files++; }
    }
    if (onProgress && performance.now() - last > 100) { last = performance.now(); onProgress(files, dirs); }
  }
  for (let i = order.length - 1; i >= 0; i--) {
    const d = order[i]; let s = 0;
    for (const k of d.children || []) s += k.kind === 'dir' ? (k.dsize || 0) : (k.size || 0);
    d.dsize = s;
  }
  if (onProgress) onProgress(files, dirs);
  return { total: dir.dsize || 0, files, dirs };
}
