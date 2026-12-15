/* ============================================================
   06 · Filtros, orden, agrupación y miniaturas
   ============================================================ */
const TYPE_ALIAS = {
  imagen: 'image', imagenes: 'image', img: 'image', foto: 'image', fotos: 'image', image: 'image',
  video: 'video', videos: 'video', audio: 'audio', musica: 'audio', cancion: 'audio',
  codigo: 'code', code: 'code', texto: 'text', text: 'text', pdf: 'pdf', doc: 'doc', documento: 'doc', word: 'doc',
  hoja: 'sheet', excel: 'sheet', presentacion: 'slide', zip: 'archive', comprimido: 'archive', app: 'exe', programa: 'exe',
  fuente: 'font', carpeta: 'dir', carpetas: 'dir', dir: 'dir', folder: 'dir', archivo: 'file', archivos: 'file',
};
function parseFilter(q) {
  q = (q || '').trim(); if (!q) return null;
  const rx = q.match(/^\/(.+)\/([a-z]*)$/);
  if (rx) { try { const re = new RegExp(rx[1], rx[2] || 'i'); return n => re.test(n.name); } catch { } }
  const tests = [], words = [];
  for (const tok of q.match(/(?:[^\s"]+|"[^"]*")+/g) || []) {
    const m = tok.match(/^(ext|tipo|type|kind|tam|size|mod|tag):(.+)$/i);
    if (!m) {
      const w = tok.replace(/"/g, '');
      if (/^\*\.[\w]+$/.test(w)) { const e = w.slice(2).toLowerCase(); tests.push(n => n.ext === e); }
      else if (w.startsWith('-') && w.length > 1) { const nw = norm(w.slice(1)); tests.push(n => !n.ln.includes(nw)); }
      else words.push(norm(w));
      continue;
    }
    const k = m[1].toLowerCase(), v = norm(m[2]);
    if (k === 'ext') { const s = new Set(v.split(',').map(x => x.replace(/^\./, ''))); tests.push(n => s.has(n.ext)); }
    else if (k === 'tipo' || k === 'type' || k === 'kind') {
      const c = TYPE_ALIAS[v] || v;
      tests.push(c === 'file' ? n => n.kind === 'file' : n => n.cat === c);
    } else if (k === 'tam' || k === 'size') {
      const mm = v.match(/^([<>]=?|=)?\s*([\d.,]+)\s*(b|kb|k|mb|m|gb|g|tb)?$/);
      if (mm) {
        const mult = { b: 1, k: 1024, kb: 1024, m: 1048576, mb: 1048576, g: 1073741824, gb: 1073741824, tb: 1099511627776 }[mm[3] || 'b'];
        const val = parseFloat(mm[2].replace(',', '.')) * mult, op = mm[1] || '>';
        tests.push(n => { const s = n.kind === 'dir' ? n.dsize : n.size; if (s == null) return false; return op === '>' ? s > val : op === '>=' ? s >= val : op === '<' ? s < val : op === '<=' ? s <= val : Math.abs(s - val) < mult; });
      }
    } else if (k === 'mod') {
      const mm = v.match(/^([<>])?\s*(\d+)\s*(h|d|s|m|a|y)?$/);
      if (mm) {
        const age = +mm[2] * { h: 36e5, d: 864e5, s: 6048e5, m: 2592e6, a: 31536e6, y: 31536e6 }[mm[3] || 'd'], op = mm[1] || '<';
        tests.push(n => n.mtime ? (op === '<' ? Date.now() - n.mtime < age : Date.now() - n.mtime > age) : false);
      }
    } else if (k === 'tag') {
      const col = (Object.entries(S.config.tagNames).find(([c, name]) => norm(name) === v || c === v) || [v])[0];
      tests.push(n => (S.tags[n.key] || []).includes(col));
    }
  }
  return n => { for (const w of words) if (!n.ln.includes(w)) return false; for (const t of tests) if (!t(n)) return false; return true; };
}
const filterNeedsMeta = q => /\b(tam|size|mod):/i.test(q || '');

const SORTS = { name: 'Nombre', mtime: 'Fecha de modificación', type: 'Tipo', size: 'Tamaño', ext: 'Extensión', loc: 'Ubicación' };
function makeCmp(sort) {
  const ff = S.config.foldersFirst;
  return (a, b) => {
    if (ff && a.kind !== b.kind) return a.kind === 'dir' ? -1 : 1;
    for (const { k, d } of sort) {
      let r = 0;
      switch (k) {
        case 'name': r = a.sk < b.sk ? -1 : a.sk > b.sk ? 1 : 0; break;
        case 'size': r = (a.kind === 'dir' ? (a.dsize ?? -1) : (a.size ?? -1)) - (b.kind === 'dir' ? (b.dsize ?? -1) : (b.size ?? -1)); break;
        case 'mtime': r = (a.mtime || 0) - (b.mtime || 0); break;
        case 'type': r = a.cat === b.cat ? (a.ext < b.ext ? -1 : a.ext > b.ext ? 1 : 0) : (a.cat < b.cat ? -1 : 1); break;
        case 'ext': r = a.ext < b.ext ? -1 : a.ext > b.ext ? 1 : 0; break;
        case 'loc': { const x = a.parent ? a.parent.key : '', y = b.parent ? b.parent.key : ''; r = x < y ? -1 : x > y ? 1 : 0; break; }
      }
      if (r) return r * d;
    }
    return a.sk < b.sk ? -1 : a.sk > b.sk ? 1 : 0;
  };
}
const sortNeedsMeta = sort => sort.some(s => s.k === 'size' || s.k === 'mtime');

function dayStart() { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); }
const GROUPS = {
  none: { label: 'Sin agrupar' },
  type: { label: 'Tipo', key: n => n.cat, order: Object.keys(CAT_INFO), name: k => k === 'dir' ? 'Carpetas' : CAT_INFO[k].label },
  mtime: {
    label: 'Fecha', meta: true,
    key: n => { if (!n.mtime) return 'x'; const t = dayStart(), a = n.mtime; if (a >= t) return 'a'; if (a >= t - 864e5) return 'b'; if (a >= t - 6 * 864e5) return 'c'; if (a >= t - 30 * 864e5) return 'd'; if (new Date(a).getFullYear() === new Date().getFullYear()) return 'e'; return 'f'; },
    order: ['a', 'b', 'c', 'd', 'e', 'f', 'x'], name: k => ({ a: 'Hoy', b: 'Ayer', c: 'Esta semana', d: 'Este mes', e: 'Este año', f: 'Hace tiempo', x: 'Sin fecha' })[k],
  },
  size: {
    label: 'Tamaño', meta: true,
    key: n => { if (n.kind === 'dir') return 'dir'; const s = n.size; if (s == null) return 'x'; if (s === 0) return 'a'; if (s < 16384) return 'b'; if (s < 1048576) return 'c'; if (s < 134217728) return 'd'; if (s < 1073741824) return 'e'; return 'f'; },
    order: ['dir', 'f', 'e', 'd', 'c', 'b', 'a', 'x'], name: k => ({ dir: 'Carpetas', a: 'Vacíos', b: 'Diminutos · menos de 16 KB', c: 'Pequeños · menos de 1 MB', d: 'Medianos · menos de 128 MB', e: 'Grandes · menos de 1 GB', f: 'Enormes · más de 1 GB', x: 'Calculando…' })[k],
  },
  name: { label: 'Inicial', key: n => { const c = n.ln[0] || '#'; return /[a-z]/.test(c) ? c.toUpperCase() : '#'; }, order: null, name: k => k },
  tag: { label: 'Etiqueta', key: n => (S.tags[n.key] || [])[0] || 'zz', order: [...Object.keys(TAG_COLORS), 'zz'], name: k => k === 'zz' ? 'Sin etiqueta' : S.config.tagNames[k] },
  loc: { label: 'Carpeta', key: n => n.parent ? n.parent.pathStr : '/', order: null, name: k => k },
};

/* ---------- Miniaturas (reducidas y cacheadas) ---------- */
const Thumbs = {
  cache: new Map(), queue: [], busy: 0, pending: new Set(),
  k: n => n.key + '|' + (n.mtime || 0),
  get(n) {
    const k = this.k(n), c = this.cache.get(k);
    if (c) return c;
    if (!this.pending.has(k)) {
      this.pending.add(k); this.queue.push(n);
      if (this.queue.length > 160) { const d = this.queue.shift(); this.pending.delete(this.k(d)); }
      this.pump();
    }
    return null;
  },
  pump() {
    while (this.busy < 4 && this.queue.length) {
      const n = this.queue.pop(); this.busy++;
      this.make(n).finally(() => { this.busy--; this.pending.delete(this.k(n)); this.pump(); });
    }
  },
  async make(n) {
    const k = this.k(n);
    try {
      const f = await n.mount.backend.file(n);
      let blob = f, w = 0, h = 0;
      if (n.ext !== 'svg' && 'createImageBitmap' in window) {
        const bm = await createImageBitmap(f); w = bm.width; h = bm.height;
        if (f.size > 120000 || Math.max(w, h) > 512) {
          const s = Math.min(1, 400 / Math.max(w, h)), c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s));
          c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height);
          blob = await new Promise(r => c.toBlob(r, 'image/jpeg', .84));
        }
        bm.close && bm.close();
      }
      this.cache.set(k, { url: URL.createObjectURL(blob), w, h });
      if (this.cache.size > 800) { const [ok, ov] = this.cache.entries().next().value; if (ov.url) URL.revokeObjectURL(ov.url); this.cache.delete(ok); }
    } catch { this.cache.set(k, { url: '' }); }
    drawAllSoon();
  },
};
const drawAllSoon = throttleRAF(() => S.panes.forEach(p => p.draw()));

/* ---------- Metadatos que llegan del disco ---------- */
const metaDirtyDirs = new Set(); let metaTimer = null;
function metaDirty(dir) {
  metaDirtyDirs.add(dir);
  if (metaTimer) return;
  metaTimer = setTimeout(() => {
    metaTimer = null;
    const ds = [...metaDirtyDirs]; metaDirtyDirs.clear();
    for (const p of S.panes) {
      const t = p.tab; if (!t) continue;
      if ((t.dir && ds.includes(t.dir)) || t.search) { if (p.metaAffectsOrder()) p.rebuild(); else p.draw(); }
    }
    Status.render(); Preview.refreshSoon();
  }, 180);
}

const tagDots = n => { const t = S.tags[n.key]; return t && t.length ? `<span class="tags">${t.map(c => `<i style="--c:${TAG_COLORS[c]}"></i>`).join('')}</span>` : ''; };
