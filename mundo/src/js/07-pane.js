/* ============================================================
   07 · Paneles, pestañas y vistas virtualizadas
   ============================================================ */
let DRAG = null; // arrastre interno: {nodes}
function newTab(m, path = [], view) {
  return {
    id: uid(), m, path, hist: [], fwd: [], view: view || S.config.defaultView,
    sort: [{ k: 'name', d: 1 }], group: 'none', filter: '', sel: new Set(), focus: null, anchor: null,
    collapsed: new Set(), dir: null, items: [], idx: new Map(), groups: null, search: null, error: null, needPerm: false, scrollTop: 0,
  };
}
const tabTitle = t => t.search ? `«${t.search.q}»` : t.path.length ? (t.path[t.path.length - 1] === TRASH ? 'Papelera' : t.path[t.path.length - 1]) : (mountOf(t.m)?.name || '—');
const VIEWS = { details: ['details', 'Detalles'], list: ['list', 'Lista'], grid: ['grid', 'Iconos'], columns: ['columns', 'Columnas'] };
let ROWPX = 30;

class Pane {
  constructor(i) {
    this.i = i; this.tabs = []; this.cur = 0; this.layout = null; this.dropKey = null;
    this.el = el(`<section class="pane" data-p="${i}">
      <div class="tabs"><div class="strip"></div><button class="btn sm newtab" title="Pestaña nueva (Alt+T)">${ic('plus')}</button></div>
      <div class="bar">
        <div class="nav">
          <button class="btn" data-a="back" title="Atrás (Alt+←)">${ic('back')}</button>
          <button class="btn" data-a="forward" title="Adelante (Alt+→)">${ic('fwd')}</button>
          <button class="btn" data-a="up" title="Subir (Alt+↑)">${ic('up')}</button>
          <button class="btn hide-sm" data-a="refresh" title="Actualizar (F5)">${ic('refresh')}</button>
        </div>
        <div class="crumbs" title="Clic en un hueco para escribir la ruta (Ctrl+L)"></div>
        <label class="filter">${ic('search')}<input placeholder="Filtrar…" spellcheck="false" autocomplete="off"><span class="fx"></span>
          <button class="btn sm deep" data-a="deepFind" title="Buscar en subcarpetas (Ctrl+Shift+F)">${ic('layers')}</button></label>
        <div class="seg views hide-sm">${Object.entries(VIEWS).map(([k, [icn, l]]) => `<button class="btn" data-view="${k}" title="${l}">${ic(icn)}</button>`).join('')}</div>
        <button class="btn" data-a="viewMenu" title="Ordenar, agrupar y ver">${ic('sort')}</button>
      </div>
      <div class="content"><div class="scroller" tabindex="-1"></div></div>
    </section>`);
    this.strip = $('.strip', this.el); this.crumbs = $('.crumbs', this.el); this.sc = $('.scroller', this.el);
    this.content = $('.content', this.el); this.fin = $('.filter input', this.el); this.fx = $('.filter .fx', this.el);
    this.bind();
  }
  get tab() { return this.tabs[this.cur]; }
  get dir() { return this.tab && this.tab.dir; }
  get isActive() { return S.panes[S.active] === this; }

  /* ---------- Pestañas ---------- */
  addTab(m, path, activate = true, view) {
    const base = this.tab;
    const t = newTab(m, path, view || (base && base.view));
    if (base) { t.sort = base.sort.map(s => ({ ...s })); t.group = base.group; }
    this.tabs.splice(this.cur + 1, 0, t);
    if (activate) { this.cur = this.cur + (this.tabs.length > 1 ? 1 : 0); this.cur = this.tabs.indexOf(t); this.load(); }
    else { this.renderTabs(); saveSession(); }
    return t;
  }
  closeTab(i = this.cur) {
    if (this.tabs.length === 1) { const t = this.tab; if (t.path.length || t.search) this.navigate(t.m, []); return; }
    const [t] = this.tabs.splice(i, 1);
    if (t.search) t.search.token.cancel = true;
    S.closedTabs = S.closedTabs || []; S.closedTabs.push({ m: t.m, path: t.path, view: t.view });
    if (this.cur >= this.tabs.length) this.cur = this.tabs.length - 1;
    else if (i < this.cur) this.cur--;
    this.switchTab(this.cur, true);
  }
  switchTab(i, force) {
    if (!force && i === this.cur) return;
    if (this.tab) this.tab.scrollTop = this.sc.scrollTop;
    this.cur = clamp(i, 0, this.tabs.length - 1);
    const t = this.tab;
    if (!t.dir && !t.search) this.load(); else { this.fin.value = t.search ? t.search.q : t.filter; this.rebuild(true); this.sc.scrollTop = t.scrollTop || 0; this.renderChrome(); }
    saveSession();
  }
  renderTabs() {
    this.strip.innerHTML = this.tabs.map((t, i) => {
      const m = mountOf(t.m);
      const icon = t.search ? ic('search') : t.path[t.path.length - 1] === TRASH ? ic('trash') : !t.path.length ? ic(m ? m.icon : 'folder') : ic('folder');
      return `<div class="tab${i === this.cur ? ' on' : ''}" data-t="${i}" draggable="true" title="${esc(tabTitle(t))}">${icon}<span class="tn">${esc(tabTitle(t))}</span><button class="x" data-x="${i}" title="Cerrar (Alt+W)">${ic('close')}</button></div>`;
    }).join('');
    const on = $('.tab.on', this.strip); if (on) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  /* ---------- Navegación ---------- */
  async navigate(m, path, { push = true, select = null } = {}) {
    const t = this.tab;
    if (t.search) { t.search.token.cancel = true; }
    const same = t.m === m && t.path.join('/') === path.join('/') && !t.search;
    if (push && !same && (t.dir || t.search)) { t.hist.push({ m: t.m, path: t.path, focus: t.focus }); t.fwd = []; if (t.hist.length > 100) t.hist.shift(); }
    t.m = m; t.path = path; t.search = null; t.filter = ''; this.fin.value = '';
    t.sel = new Set(); t.focus = null; t.anchor = null; t.revealKey = select; t.scrollTop = 0;
    if (!same) t.collapsed = new Set();
    await this.load();
  }
  back() { const t = this.tab; const h = t.hist.pop(); if (!h) return; t.fwd.push({ m: t.m, path: t.path, focus: t.focus }); this.navigate(h.m, h.path, { push: false, select: h.focus }); }
  forward() { const t = this.tab; const h = t.fwd.pop(); if (!h) return; t.hist.push({ m: t.m, path: t.path, focus: t.focus }); this.navigate(h.m, h.path, { push: false, select: h.focus }); }
  up() { const t = this.tab; if (t.search) return this.exitSearch(); if (!t.path.length) return; const from = t.dir ? t.dir.key : null; this.navigate(t.m, t.path.slice(0, -1), { select: from }); }
  async load() {
    const t = this.tab, token = t.loadToken = {}, m = mountOf(t.m);
    t.error = null; t.needPerm = false;
    this.renderTabs(); this.renderChrome();
    if (!m) { t.error = 'Esta ubicación ya no está disponible.'; t.dir = null; return this.rebuild(); }
    if (m.kind === 'disk' && !m.granted) { await checkPerm(m, false); if (!m.granted) { t.needPerm = true; t.dir = null; return this.rebuild(); } }
    const slow = setTimeout(() => { if (t.loadToken === token) this.sc.innerHTML = `<div class="empty"><div class="spin"></div><p>Leyendo carpeta…</p></div>`; }, 120);
    try {
      const dir = await resolve(m, t.path, true);
      if (t.loadToken !== token) return;
      t.dir = dir; t.path = dir.path;
      await ensureChildren(dir);
    } catch (e) { t.error = e.message || String(e); t.dir = null; }
    clearTimeout(slow);
    if (t.loadToken !== token) return;
    if (t.dir) addRecent(m.id, t.path);
    this.rebuild(true);
    this.sc.scrollTop = t.scrollTop || 0;
    saveSession(); Watch.sync();
  }
  async refresh() {
    const t = this.tab;
    if (t.search) return this.deepSearch(t.search.q);
    if (t.dir) { await refreshDir(t.dir); toast('Carpeta actualizada', { timeout: 1200 }); } else this.load();
  }

  /* ---------- Búsqueda en profundidad ---------- */
  async deepSearch(q) {
    const t = this.tab; q = (q ?? this.fin.value).trim();
    if (!q) { this.fin.focus(); return toast('Escribe qué buscar en el filtro y pulsa Ctrl+Shift+F'); }
    const root = t.search ? t.search.root : t.dir; if (!root) return;
    if (t.search) t.search.token.cancel = true;
    const pred = parseFilter(q);
    const s = t.search = { q, root, results: [], scanned: 0, running: true, token: {} };
    t.filter = ''; t.sel = new Set(); t.focus = null; this.fin.value = q; t.prevSort = t.prevSort || t.sort;
    this.renderTabs(); this.rebuild();
    const needsMeta = filterNeedsMeta(q), queue = [root];
    let last = performance.now();
    while (queue.length && !s.token.cancel) {
      if (!queue[0].children && queue[0].mount.backend.listMany) await preloadDirs(queue.slice(0, 256));
      const d = queue.shift(); let kids;
      try { kids = await ensureChildren(d, false, false); } catch { continue; }
      if (needsMeta && d.mount.backend.needsMeta) await Promise.all(kids.filter(k => k.kind === 'file').map(metaOf));
      for (const k of kids) {
        if (k.isTrash || (!S.config.showHidden && k.hidden)) continue;
        s.scanned++;
        if (pred(k)) { s.results.push(k); if (s.results.length >= 50000) { queue.length = 0; break; } }
        if (k.kind === 'dir' && !k.link) queue.push(k);
      }
      if (performance.now() - last > 150) { last = performance.now(); if (t.search === s) this.rebuild(); await sleep(0); }
    }
    s.running = false;
    if (t.search === s) { loadMeta(s.results.filter(n => !n.metaOk)); this.rebuild(); Status.render(); }
  }
  exitSearch() {
    const t = this.tab; if (!t.search) return;
    t.search.token.cancel = true; t.search = null; this.fin.value = ''; t.filter = '';
    this.renderTabs(); this.rebuild(); this.renderChrome();
  }

  /* ---------- Construir lista de elementos ---------- */
  metaAffectsOrder() { const t = this.tab; return sortNeedsMeta(t.sort) || (GROUPS[t.group] || {}).meta || filterNeedsMeta(t.filter) || (t.search && filterNeedsMeta(t.search.q)); }
  rebuild(keepScroll) {
    const t = this.tab; if (!t) return;
    let arr;
    if (t.search) arr = t.search.results.slice();
    else if (t.dir && t.dir.children) {
      const d = t.dir, sig = d.listedAt + JSON.stringify(t.sort) + S.config.foldersFirst + (sortNeedsMeta(t.sort) ? performance.now() : '');
      if (!d._sorted || d._sig !== sig) { d._sorted = d.children.slice().sort(makeCmp(t.sort)); d._sig = sig; }
      arr = d._sorted;
    } else arr = [];
    const inTrash = t.dir && t.dir.inTrash();
    if (!S.config.showHidden && !inTrash) arr = arr.filter(n => !n.hidden);
    const pred = !t.search && parseFilter(t.filter);
    if (pred) arr = arr.filter(pred);
    if (t.search) arr.sort(makeCmp(t.sort));
    else if (arr === t.dir?._sorted) arr = arr.slice();
    const G = GROUPS[t.group];
    t.groups = null;
    if (G && G.key) {
      const gk = new Map();
      for (const n of arr) { const k = G.key(n); if (!gk.has(k)) gk.set(k, []); gk.get(k).push(n); }
      let keys = [...gk.keys()];
      if (G.order) keys.sort((a, b) => G.order.indexOf(a) - G.order.indexOf(b)); else keys.sort();
      arr = []; t.groups = [];
      for (const k of keys) { const list = gk.get(k); t.groups.push({ key: k, label: G.name(k), start: arr.length, end: arr.length + list.length }); for (const n of list) arr.push(n); }
    }
    t.items = arr;
    const idx = new Map(); for (let i = 0; i < arr.length; i++) idx.set(arr[i].key, i); t.idx = idx;
    if (t.sel.size) for (const k of [...t.sel]) if (!idx.has(k)) t.sel.delete(k);
    if (t.revealKey && idx.has(t.revealKey)) { t.focus = t.revealKey; t.anchor = t.revealKey; if (!t.sel.size) t.sel.add(t.revealKey); }
    this.render();
    if (t.revealKey && idx.has(t.revealKey)) { this.ensureVisible(idx.get(t.revealKey)); t.revealKey = null; }
    if (this.isActive) { Status.render(); Preview.update(); MobileBar.render(); }
  }

  /* ---------- Render ---------- */
  renderChrome() {
    const t = this.tab; if (!t) return;
    $('[data-a=back]', this.el).disabled = !t.hist.length;
    $('[data-a=forward]', this.el).disabled = !t.fwd.length;
    $('[data-a=up]', this.el).disabled = !t.path.length && !t.search;
    $$('[data-view]', this.el).forEach(b => b.classList.toggle('on', b.dataset.view === t.view));
    this.el.classList.toggle('searching', !!t.search);
    if (!this.editingPath) this.renderCrumbs();
    this.fx.innerHTML = t.search ? `<span class="chip">${t.search.running ? '<span class="spin xs"></span>' : ''}en subcarpetas · ${fmtNum(t.search.results.length)}<button class="x" data-a="exitSearch" title="Salir de la búsqueda (Esc)">${ic('close')}</button></span>` : '';
  }
  renderCrumbs() {
    const t = this.tab, m = mountOf(t.m);
    let h = `<button class="crumb root" data-d="0">${ic(m ? m.icon : 'folder')}<span>${esc(m ? m.name : '—')}</span></button>`;
    t.path.forEach((seg, i) => { h += `<button class="sep" data-s="${i}" title="Subcarpetas">${ic('fwd')}</button><button class="crumb" data-d="${i + 1}">${esc(seg === TRASH ? 'Papelera' : seg)}</button>`; });
    h += `<button class="sep last" data-s="${t.path.length}" title="Subcarpetas">${ic('chevd')}</button>`;
    this.crumbs.innerHTML = h;
    this.crumbs.scrollLeft = 1e6;
  }
  render() {
    const t = this.tab; if (!t) return;
    this.renderChrome();
    this.el.dataset.vw = t.view;
    const sc = this.sc;
    if (t.needPerm) {
      sc.innerHTML = `<div class="empty"><div class="big">${ic('key')}</div><h3>Mundo necesita permiso</h3><p>El navegador pide confirmar el acceso a «${esc(mountOf(t.m).name)}» cada vez que abres la app.</p><button class="cta" data-a="grant">Dar permiso</button></div>`;
      this.layout = null; return;
    }
    if (t.error) {
      sc.innerHTML = `<div class="empty"><div class="big">${ic('info')}</div><h3>No se puede abrir</h3><p>${esc(t.error)}</p><button class="cta" data-a="home">Ir al inicio</button></div>`;
      this.layout = null; return;
    }
    if (!t.dir && !t.search) { this.layout = null; return; }
    if (t.view === 'columns') return this.renderColumns();
    this.renderVirtual();
  }
  colsTemplate() {
    const c = S.config.cols, s = S.config.showCols, t = this.tab, parts = [`${c.name}px`];
    if (t.search) parts.push(`${c.loc}px`);
    if (s.mtime) parts.push(`${c.mtime}px`); if (s.type) parts.push(`${c.type}px`); if (s.size) parts.push(`${c.size}px`);
    parts.push('minmax(0,1fr)');
    return parts.join(' ');
  }
  renderVirtual() {
    const t = this.tab, sc = this.sc, v = t.view;
    if (!$('.vbody', sc) || sc.dataset.mode !== v) {
      sc.innerHTML = `${v === 'details' ? '<div class="vhead"></div>' : ''}<div class="vbody"><div class="vrows"></div></div>`;
      sc.dataset.mode = v;
    }
    this.vbody = $('.vbody', sc); this.vrows = $('.vrows', sc);
    if (v === 'details') { this.el.style.setProperty('--cols', this.colsTemplate()); this.renderHead(); }
    ROWPX = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--row')) || 30;
    const W = sc.clientWidth || 600, n = t.items.length;
    let cols = 1, cellW = W, cellH = ROWPX, padX = 0;
    if (v === 'list') { cellW = 250; cols = Math.max(1, Math.floor((W - 12) / cellW)); cellW = (W - 12) / cols; padX = 6; }
    else if (v === 'grid') { const g = S.config.gridSize; cellW = g + 34; cellH = g + 54; cols = Math.max(1, Math.floor((W - 12) / cellW)); cellW = (W - 12) / cols; padX = 6; }
    const rows = [], rowOf = new Int32Array(n).fill(-1);
    const groups = t.groups || [{ key: '', start: 0, end: n }];
    for (const g of groups) {
      if (t.groups) rows.push({ type: 'g', g, h: 36 });
      if (t.collapsed.has(g.key) && t.groups) continue;
      for (let i = g.start; i < g.end; i += cols) { const r = { type: 'i', start: i, end: Math.min(i + cols, g.end), h: cellH }; for (let j = r.start; j < r.end; j++) rowOf[j] = rows.length; rows.push(r); }
    }
    const offs = new Float64Array(rows.length + 1);
    for (let i = 0; i < rows.length; i++) offs[i + 1] = offs[i] + rows[i].h;
    const pad = v === 'details' ? 0 : 6;
    this.layout = { cols, cellW, cellH, padX, pad, rows, offs, rowOf, total: offs[rows.length] };
    this.vbody.style.height = (offs[rows.length] + pad * 2 + 24) + 'px';
    if (!n) {
      const msg = t.search ? (t.search.running ? 'Buscando…' : 'Sin resultados') : t.filter ? 'Nada coincide con el filtro' : t.dir && t.dir.isTrash ? 'La papelera está vacía' : 'Carpeta vacía';
      this.vrows.innerHTML = `<div class="empty in"><div class="big">${ic(t.filter || t.search ? 'search' : 'folder')}</div><h3>${msg}</h3><p>${t.filter || t.search ? 'Prueba con otras palabras o filtros como <code>ext:pdf</code>, <code>tam:&gt;1mb</code>.' : 'Arrastra archivos aquí o crea algo nuevo.'}</p></div>`;
      return;
    }
    this.draw(true);
  }
  renderHead() {
    const t = this.tab, s = S.config.showCols, h = $('.vhead', this.sc); if (!h) return;
    const col = (k, l, cls = '') => { const si = t.sort.findIndex(x => x.k === k); const arrow = si >= 0 ? `<i class="arr">${t.sort[si].d > 0 ? '↑' : '↓'}${t.sort.length > 1 ? si + 1 : ''}</i>` : ''; return `<span class="h ${cls}${si === 0 ? ' on' : ''}" data-k="${k}">${l}${arrow}<i class="rz" data-rz="${k}"></i></span>`; };
    h.innerHTML = col('name', 'Nombre') + (t.search ? col('loc', 'Ubicación') : '') + (s.mtime ? col('mtime', 'Modificado') : '') + (s.type ? col('type', 'Tipo') : '') + (s.size ? col('size', 'Tamaño', 'num') : '') + '<span></span>';
  }
  draw(force) {
    const t = this.tab, L = this.layout; if (!L || !t || t.view === 'columns' || !this.vrows || !this.vrows.isConnected) return;
    if (!t.items.length) return;
    const sc = this.sc, head = t.view === 'details' ? 30 : 0;
    const top = sc.scrollTop - head - 400, bot = sc.scrollTop - head + sc.clientHeight + 400;
    let lo = 0, hi = L.rows.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (L.offs[mid + 1] < top) lo = mid + 1; else hi = mid; }
    const v = t.view, out = [];
    const showThumbs = S.config.thumbs;
    for (let r = lo; r < L.rows.length && L.offs[r] < bot; r++) {
      const row = L.rows[r], y = L.offs[r] + L.pad;
      if (row.type === 'g') {
        const col = t.collapsed.has(row.g.key);
        out.push(['g:' + row.g.key, `<div class="gh${col ? ' col' : ''}" data-g="${esc(row.g.key)}" style="top:${y}px">${ic('chevd')}<span>${esc(row.g.label)}</span><em>${fmtNum(row.g.end - row.g.start)}</em><hr></div>`]);
        continue;
      }
      for (let i = row.start; i < row.end; i++) {
        const n = t.items[i];
        const c = n.hidden ? 'it hid' : 'it';
        if (v === 'details') {
          const s = S.config.showCols;
          out.push([n.key, `<div class="${c} r" data-i="${i}" draggable="true" style="top:${y}px"><span class="c c-name"><span class="ico">${fileIcon(n, 20)}</span><span class="nm">${esc(displayName(n))}</span>${tagDots(n)}</span>${t.search ? `<span class="c c-loc">${esc(n.parent ? (n.parent.parent ? n.parent.pathStr : n.mount.name) : '')}</span>` : ''}${s.mtime ? `<span class="c mono">${n.mtime ? fmtDate(n.mtime) : ''}</span>` : ''}${s.type ? `<span class="c dim">${typeName(n)}</span>` : ''}${s.size ? `<span class="c mono num">${n.kind === 'dir' ? (n.dsize != null ? fmtSize(n.dsize) : '') : n.metaOk ? fmtSize(n.size) : '<i class="ld"></i>'}</span>` : ''}</div>`]);
        } else {
          const x = L.padX + (i - row.start) * L.cellW;
          let icon;
          const big = v === 'grid';
          if (big && showThumbs && PREVIEW_IMG.has(n.ext)) {
            const th = Thumbs.get(n);
            icon = th && th.url ? `<img src="${th.url}" alt="" draggable="false">` : fileIcon(n, 48);
          } else icon = fileIcon(n, big ? 48 : 20);
          out.push([n.key, `<div class="${c} ${big ? 'g' : 'l'}" data-i="${i}" draggable="true" style="top:${y}px;left:${x}px;width:${L.cellW - 4}px;height:${L.cellH - 4}px"><span class="ico">${icon}</span><span class="nm">${esc(displayName(n))}</span>${tagDots(n)}</div>`]);
        }
      }
    }
    /* Reutiliza los nodos que no han cambiado: scroll más fluido y los clics no se pierden */
    const old = new Map();
    for (const e of this.vrows.children) if (e._k) old.set(e._k, e);
    const list = [], fresh = [];
    for (const [k, h] of out) {
      const e = old.get(k);
      if (e && e._h === h) { old.delete(k); list.push(e); } else { list.push(null); fresh.push([list.length - 1, k, h]); }
    }
    if (fresh.length) {
      const tpl = document.createElement('template'); tpl.innerHTML = fresh.map(f => f[2]).join('');
      const kids = [...tpl.content.children];
      fresh.forEach((f, j) => { const e = kids[j]; e._k = f[1]; e._h = f[2]; list[f[0]] = e; });
    }
    this.vrows.replaceChildren(...list);
    this.paintSel();
    Rename.place(this);
  }

  /* Vista de columnas (estilo Miller) */
  renderColumns() {
    const t = this.tab, sc = this.sc; sc.dataset.mode = 'columns'; this.layout = null;
    const chain = []; if (t.search) chain.push(null); else for (let n = t.dir; n; n = n.parent) chain.unshift(n);
    const cutKeys = S.clip && S.clip.mode === 'cut' ? S.clip.keys : null;
    this.colData = chain.map((d, ci) => ci === chain.length - 1 ? t.items : visibleSorted(d));
    const html = chain.map((d, ci) => {
      const last = ci === chain.length - 1, items = this.colData[ci], hi = last ? null : chain[ci + 1].key;
      const lim = Math.min(items.length, 4000);
      let s = '';
      for (let i = 0; i < lim; i++) {
        const n = items[i]; let c = 'it mc';
        if (last) { if (t.sel.has(n.key)) c += ' sel'; if (t.focus === n.key) c += ' foc'; if (cutKeys && cutKeys.has(n.key)) c += ' cut'; }
        if (n.key === hi) c += ' path';
        if (n.hidden) c += ' hid';
        s += `<div class="${c}" data-c="${ci}" data-i="${i}" draggable="true"><span class="ico">${fileIcon(n, 20)}</span><span class="nm">${esc(displayName(n))}</span>${tagDots(n)}${n.kind === 'dir' ? `<span class="chev">${ic('fwd')}</span>` : ''}</div>`;
      }
      if (items.length > lim) s += `<div class="more">+${fmtNum(items.length - lim)} más · usa Detalles para verlos todos</div>`;
      if (!items.length) s += `<div class="more">Vacía</div>`;
      return `<div class="mcol${last ? ' last' : ''}" data-c="${ci}">${s}</div>`;
    }).join('');
    sc.innerHTML = `<div class="mcols">${html}</div>`;
    sc.scrollLeft = 1e6;
    $$('.mcol', sc).forEach(c => { const p = $('.path, .foc', c); if (p) p.scrollIntoView({ block: 'nearest' }); });
    Rename.place(this);
  }

  /* ---------- Selección ---------- */
  nodeFromEl(e) {
    const it = e.closest && e.closest('.it'); if (!it) return null;
    const i = +it.dataset.i;
    if (it.dataset.c != null && this.colData) { const c = +it.dataset.c; const last = c === this.colData.length - 1; return { node: this.colData[c][i], i: last ? i : -1, col: c, last }; }
    return { node: this.tab.items[i], i, last: true };
  }
  selected() { const t = this.tab; return t.items.filter(n => t.sel.has(n.key)); }
  targets() { const s = this.selected(); if (s.length) return s; const t = this.tab; const f = t.focus && t.items[t.idx.get(t.focus)]; return f ? [f] : []; }
  focusNode() { const t = this.tab; return t.focus != null && t.idx.has(t.focus) ? t.items[t.idx.get(t.focus)] : null; }
  setSel(keys, focus) { const t = this.tab; t.sel = new Set(keys); if (focus !== undefined) t.focus = focus; this.afterSel(); }
  /* Solo cambia clases: no rehace el DOM (si no, el clic y el doble clic se pierden) */
  paintSel() {
    const t = this.tab, box = t.view === 'columns' ? $('.mcol.last', this.sc) : this.vrows; if (!box) return;
    const cut = S.clip && S.clip.mode === 'cut' ? S.clip.keys : null;
    for (const e of box.children) {
      const i = e.dataset.i; if (i == null) continue;
      const n = t.items[+i]; if (!n) continue;
      e.classList.toggle('sel', t.sel.has(n.key)); e.classList.toggle('foc', t.focus === n.key); e.classList.toggle('cut', !!(cut && cut.has(n.key))); e.classList.toggle('drop', this.dropKey === n.key);
    }
  }
  afterSel() { this.paintSel(); if (this.isActive) { Status.render(); Preview.update(); MobileBar.render(); } }
  moveFocus(ni, shift, ctrl) {
    const t = this.tab, n = t.items.length; if (!n) return;
    ni = clamp(ni, 0, n - 1);
    const key = t.items[ni].key;
    if (shift) {
      const a = t.anchor != null && t.idx.has(t.anchor) ? t.idx.get(t.anchor) : ni;
      const [lo, hi] = a < ni ? [a, ni] : [ni, a];
      t.sel = new Set(); for (let i = lo; i <= hi; i++) t.sel.add(t.items[i].key);
    } else if (!ctrl) { t.sel = new Set([key]); t.anchor = key; }
    t.focus = key;
    this.ensureVisible(ni); this.afterSel();
  }
  ensureVisible(i) {
    const t = this.tab;
    if (t.view === 'columns') { requestAnimationFrame(() => { const e = $(`.mcol.last [data-i="${i}"]`, this.sc); if (e) e.scrollIntoView({ block: 'nearest' }); }); return; }
    const L = this.layout; if (!L) return;
    const r = L.rowOf[i]; if (r < 0) return;
    const head = t.view === 'details' ? 30 : 0, y = L.offs[r] + L.pad, h = L.rows[r].h, sc = this.sc;
    if (y < sc.scrollTop) sc.scrollTop = y;
    else if (y + h > sc.scrollTop + sc.clientHeight - head) sc.scrollTop = y + h - sc.clientHeight + head + 4;
  }
  stepRow(i, dir) {
    const L = this.layout, t = this.tab;
    if (!L || t.view === 'details' || t.view === 'columns') return i + dir;
    const r = L.rowOf[i]; if (r < 0) return i;
    const c = i - L.rows[r].start;
    for (let k = r + dir; k >= 0 && k < L.rows.length; k += dir) { const row = L.rows[k]; if (row.type === 'i') return row.start + Math.min(c, row.end - row.start - 1); }
    return i;
  }
  key(e) {
    const t = this.tab, n = t.items.length;
    let i = t.focus != null && t.idx.has(t.focus) ? t.idx.get(t.focus) : -1;
    const v = t.view, ctrl = e.ctrlKey || e.metaKey;
    const pageItems = this.layout ? Math.max(1, Math.floor(this.sc.clientHeight / this.layout.cellH)) * this.layout.cols : 10;
    switch (e.key) {
      case 'ArrowDown': this.moveFocus(i < 0 ? 0 : this.stepRow(i, 1), e.shiftKey, ctrl); break;
      case 'ArrowUp': this.moveFocus(i < 0 ? 0 : this.stepRow(i, -1), e.shiftKey, ctrl); break;
      case 'ArrowRight':
        if (v === 'grid' || v === 'list') this.moveFocus(i + 1, e.shiftKey, ctrl);
        else if (v === 'columns') { const f = this.focusNode(); if (f && f.kind === 'dir') this.open(f); }
        else return false;
        break;
      case 'ArrowLeft':
        if (v === 'grid' || v === 'list') this.moveFocus(i - 1, e.shiftKey, ctrl);
        else if (v === 'columns') this.up();
        else return false;
        break;
      case 'Home': this.moveFocus(0, e.shiftKey); break;
      case 'End': this.moveFocus(n - 1, e.shiftKey); break;
      case 'PageDown': this.moveFocus(i + pageItems, e.shiftKey); break;
      case 'PageUp': this.moveFocus(i - pageItems, e.shiftKey); break;
      case 'Enter': {
        if (ctrl) { this.targets().filter(x => x.kind === 'dir').forEach(x => this.addTab(x.mount.id, x.path, false)); break; }
        const sel = this.targets(); if (sel.length === 1) this.open(sel[0]); else if (sel.length) { const d = sel.filter(x => x.kind === 'dir'); d.forEach(x => this.addTab(x.mount.id, x.path, false)); if (!d.length) this.open(sel[0]); }
        break;
      }
      case 'Escape':
        if (t.search) this.exitSearch();
        else if (t.filter) { t.filter = ''; this.fin.value = ''; this.rebuild(); }
        else if (t.sel.size) this.setSel([]);
        else return false;
        break;
      case ' ':
        if (ctrl && i >= 0) { const k = t.items[i].key; t.sel.has(k) ? t.sel.delete(k) : t.sel.add(k); this.afterSel(); break; }
        return false;
      default:
        if (e.key.length === 1 && !ctrl && !e.altKey && S.config.typeAhead && n) { this.typeAhead(e.key); break; }
        return false;
    }
    return true;
  }
  typeAhead(ch) {
    const t = this.tab;
    clearTimeout(this.taTimer); this.taTimer = setTimeout(() => { this.ta = ''; Status.hint(''); }, 900);
    this.ta = (this.ta || '') + ch.toLowerCase();
    const q = norm(this.ta), n = t.items.length;
    const start = t.focus != null && t.idx.has(t.focus) ? t.idx.get(t.focus) : 0;
    const from = this.ta.length === 1 ? start + 1 : start;
    for (let k = 0; k < n; k++) { const i = (from + k) % n; if (t.items[i].ln.startsWith(q)) { this.moveFocus(i); break; } }
    Status.hint('Saltar a: ' + this.ta);
  }

  /* ---------- Abrir ---------- */
  open(node, how) {
    if (!node) return;
    if (node.kind === 'dir') {
      if (how === 'tab') this.addTab(node.mount.id, node.path, false);
      else if (how === 'other') { const o = otherPane(this); o.navigate(node.mount.id, node.path); }
      else this.navigate(node.mount.id, node.path);
      return;
    }
    if (how === 'other') { const o = otherPane(this); o.navigate(node.mount.id, node.parent.path, { select: node.key }); return; }
    openFile(node, this);
  }

  /* ---------- Eventos ---------- */
  bind() {
    const sc = this.sc;
    this.el.addEventListener('mousedown', () => setActivePane(this), true);
    this.el.addEventListener('touchstart', () => setActivePane(this), { capture: true, passive: true });
    sc.addEventListener('scroll', () => { this.draw(); Rename.place(this); }, { passive: true });
    new ResizeObserver(debounce(() => { if (this.tab && this.tab.view !== 'columns') this.render(); }, 40)).observe(sc);

    this.el.addEventListener('click', e => {
      const b = e.target.closest('[data-a]');
      if (b && this.el.contains(b) && !b.closest('.scroller .it')) { e.preventDefault(); setActivePane(this); runAction(b.dataset.a, { pane: this, ev: e, el: b }); return; }
      const vb = e.target.closest('[data-view]'); if (vb) { this.setView(vb.dataset.view); return; }
    });
    // pestañas
    this.strip.addEventListener('click', e => {
      const x = e.target.closest('[data-x]'); if (x) { e.stopPropagation(); this.closeTab(+x.dataset.x); return; }
      const t = e.target.closest('.tab'); if (t) this.switchTab(+t.dataset.t);
    });
    this.strip.addEventListener('auxclick', e => { const t = e.target.closest('.tab'); if (t && e.button === 1) { e.preventDefault(); this.closeTab(+t.dataset.t); } });
    this.strip.addEventListener('dblclick', e => { if (!e.target.closest('.tab')) this.addTab(this.tab.m, this.tab.path); });
    $('.tabs', this.el).addEventListener('dblclick', e => { if (e.target.classList.contains('tabs')) this.addTab(this.tab.m, this.tab.path); });
    $('.newtab', this.el).addEventListener('click', () => this.addTab(this.tab.m, this.tab.path));
    this.strip.addEventListener('contextmenu', e => { const t = e.target.closest('.tab'); if (!t) return; e.preventDefault(); tabMenu(this, +t.dataset.t, e.clientX, e.clientY); });
    this.strip.addEventListener('dragstart', e => { const t = e.target.closest('.tab'); if (!t) return; e.dataTransfer.setData('application/x-mundo-tab', JSON.stringify({ p: this.i, t: +t.dataset.t })); e.dataTransfer.effectAllowed = 'move'; });
    this.strip.addEventListener('dragover', e => {
      const t = e.target.closest('.tab');
      if (e.dataTransfer.types.includes('application/x-mundo-tab')) { e.preventDefault(); return; }
      if (t && (DRAG || e.dataTransfer.types.includes('Files'))) {
        e.preventDefault(); t.classList.add('drop');
        clearTimeout(this.tabHover); this.tabHover = setTimeout(() => this.switchTab(+t.dataset.t), 650);
      }
    });
    this.strip.addEventListener('dragleave', e => { const t = e.target.closest('.tab'); if (t) t.classList.remove('drop'); clearTimeout(this.tabHover); });
    this.strip.addEventListener('drop', e => {
      clearTimeout(this.tabHover);
      const raw = e.dataTransfer.getData('application/x-mundo-tab');
      const target = e.target.closest('.tab');
      if (raw) {
        e.preventDefault();
        const { p, t } = JSON.parse(raw), src = S.panes[p], [tab] = src.tabs.splice(t, 1);
        let at = target ? +target.dataset.t : this.tabs.length;
        if (src === this && t < at) at--;
        this.tabs.splice(at, 0, tab); this.cur = this.tabs.indexOf(tab);
        if (!src.tabs.length) src.tabs.push(newTab(tab.m, tab.path)), src.cur = 0;
        src.cur = clamp(src.cur, 0, src.tabs.length - 1);
        if (src !== this) src.switchTab(src.cur, true);
        this.switchTab(this.cur, true); return;
      }
      if (target) {
        target.classList.remove('drop');
        const tab = this.tabs[+target.dataset.t];
        e.preventDefault();
        dropInto(e, async () => { const m = mountOf(tab.m); return m ? resolve(m, tab.path) : null; });
      }
    });
    // ruta
    this.crumbs.addEventListener('click', e => {
      const c = e.target.closest('.crumb'), s = e.target.closest('.sep');
      const t = this.tab;
      if (c) { const d = +c.dataset.d; if (t.search) this.exitSearch(); this.navigate(t.m, t.path.slice(0, d), { select: d < t.path.length ? `${t.m}:/${t.path.slice(0, d + 1).join('/')}` : null }); return; }
      if (s) { crumbMenu(this, +s.dataset.s, s); return; }
      this.editPath();
    });
    this.crumbs.addEventListener('dragover', e => { const c = e.target.closest('.crumb'); if (c && (DRAG || e.dataTransfer.types.includes('Files'))) { e.preventDefault(); c.classList.add('drop'); } });
    this.crumbs.addEventListener('dragleave', e => { const c = e.target.closest('.crumb'); if (c) c.classList.remove('drop'); });
    this.crumbs.addEventListener('drop', e => {
      const c = e.target.closest('.crumb'); if (!c) return; c.classList.remove('drop'); e.preventDefault();
      const t = this.tab, path = t.path.slice(0, +c.dataset.d);
      dropInto(e, () => resolve(mountOf(t.m), path));
    });
    // filtro
    const applyFilter = debounce(() => { const t = this.tab; if (t.search) return; t.filter = this.fin.value; this.rebuild(); this.sc.scrollTop = 0; }, 50);
    this.fin.addEventListener('input', applyFilter);
    this.fin.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); if (e.ctrlKey || e.shiftKey) this.deepSearch(); else { this.sc.focus(); if (this.tab.items.length) this.moveFocus(0); } }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (this.tab.search) this.exitSearch(); this.fin.value = ''; this.tab.filter = ''; this.rebuild(); this.sc.focus(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); this.sc.focus(); this.moveFocus(0); }
    });

    // lista: ratón
    sc.addEventListener('mousedown', e => this.onDown(e));
    sc.addEventListener('click', e => this.onClick(e));
    sc.addEventListener('dblclick', e => {
      const hit = this.nodeFromEl(e.target); if (!hit || !hit.node) return;
      if (e.target.closest('.vhead')) return;
      this.open(hit.node, e.ctrlKey ? 'tab' : e.shiftKey ? 'other' : undefined);
    });
    sc.addEventListener('auxclick', e => { if (e.button !== 1) return; const hit = this.nodeFromEl(e.target); if (hit && hit.node && hit.node.kind === 'dir') { e.preventDefault(); this.open(hit.node, 'tab'); } });
    sc.addEventListener('contextmenu', e => {
      e.preventDefault();
      if (e.target.closest('.vhead')) return headMenu(this, e.clientX, e.clientY);
      const hit = this.nodeFromEl(e.target), t = this.tab;
      if (hit && hit.node) {
        if (!hit.last) { this.open(hit.node.kind === 'dir' ? hit.node : hit.node.parent); return; }
        if (!t.sel.has(hit.node.key)) { t.sel = new Set([hit.node.key]); t.anchor = hit.node.key; }
        t.focus = hit.node.key; this.afterSel();
        itemMenu(this, this.selected(), e.clientX, e.clientY);
      } else { if (t.sel.size) this.setSel([]); bgMenu(this, e.clientX, e.clientY); }
    });
    sc.addEventListener('wheel', e => {
      if (!(e.ctrlKey || e.metaKey) || this.tab.view !== 'grid') return;
      e.preventDefault(); zoomGrid(e.deltaY < 0 ? 12 : -12);
    }, { passive: false });
    // cabecera de detalles
    sc.addEventListener('click', e => {
      const h = e.target.closest('.vhead .h'); if (!h || e.target.classList.contains('rz')) return;
      const k = h.dataset.k, t = this.tab, cur = t.sort.find(s => s.k === k);
      if (e.shiftKey) { if (cur) cur.d *= -1; else t.sort.push({ k, d: 1 }); }
      else t.sort = [{ k, d: cur && t.sort[0].k === k ? -cur.d : (k === 'mtime' || k === 'size' ? -1 : 1) }];
      this.rebuild(); saveSession();
    });
    sc.addEventListener('mousedown', e => {
      const rz = e.target.closest('.rz'); if (!rz) return;
      e.preventDefault(); e.stopPropagation();
      const k = rz.dataset.rz, x0 = e.clientX, w0 = S.config.cols[k];
      const mv = ev => { S.config.cols[k] = clamp(w0 + ev.clientX - x0, 60, 900); S.panes.forEach(p => { p.el.style.setProperty('--cols', p.colsTemplate()); }); };
      const up = () => { removeEventListener('mousemove', mv); removeEventListener('mouseup', up); saveConfig(); };
      addEventListener('mousemove', mv); addEventListener('mouseup', up);
    }, true);
    // grupos plegables
    sc.addEventListener('click', e => {
      const g = e.target.closest('.gh'); if (!g) return;
      const t = this.tab, k = g.dataset.g; t.collapsed.has(k) ? t.collapsed.delete(k) : t.collapsed.add(k); this.render();
    });
    // arrastrar
    sc.addEventListener('dragstart', e => {
      const hit = this.nodeFromEl(e.target); if (!hit || !hit.node) return;
      const t = this.tab;
      let nodes;
      if (hit.last && t.sel.has(hit.node.key)) nodes = this.selected(); else nodes = [hit.node];
      startDrag(e, nodes);
    });
    sc.addEventListener('dragend', endDrag);
    sc.addEventListener('dragover', e => {
      if (!DRAG && !e.dataTransfer.types.includes('Files')) return;
      e.preventDefault();
      const hit = this.nodeFromEl(e.target);
      const target = hit && hit.node && hit.node.kind === 'dir' && !(DRAG && DRAG.nodes.includes(hit.node)) ? hit.node : null;
      const key = target ? target.key : null;
      if (key !== this.dropKey) { this.dropKey = key; $$('.it.drop', sc).forEach(x => x.classList.remove('drop')); if (target) { const it = e.target.closest('.it'); it && it.classList.add('drop'); } }
      this.content.classList.toggle('dropping', !target);
      e.dataTransfer.dropEffect = dropEffect(e, target || this.dir);
    });
    sc.addEventListener('dragleave', e => { if (!sc.contains(e.relatedTarget)) { this.dropKey = null; this.content.classList.remove('dropping'); $$('.it.drop', sc).forEach(x => x.classList.remove('drop')); } });
    sc.addEventListener('drop', e => {
      e.preventDefault(); this.content.classList.remove('dropping');
      const hit = this.nodeFromEl(e.target);
      const target = hit && hit.node && hit.node.kind === 'dir' && !(DRAG && DRAG.nodes.includes(hit.node)) ? hit.node : (this.tab.search ? null : this.dir);
      this.dropKey = null; $$('.it.drop', sc).forEach(x => x.classList.remove('drop'));
      if (target) dropInto(e, async () => target);
    });
    // táctil: pulsación larga = menú
    let lp = null;
    sc.addEventListener('touchstart', e => {
      const hit = this.nodeFromEl(e.target); const t0 = e.touches[0];
      lp = setTimeout(() => {
        lp = null; navigator.vibrate && navigator.vibrate(12);
        if (hit && hit.node && hit.last) { const t = this.tab; t.sel.add(hit.node.key); t.focus = hit.node.key; this.selMode = true; this.afterSel(); itemMenu(this, this.selected(), t0.clientX, t0.clientY); }
        else bgMenu(this, t0.clientX, t0.clientY);
        this.suppressClick = true;
      }, 480);
    }, { passive: true });
    const cancelLP = () => { if (lp) { clearTimeout(lp); lp = null; } };
    sc.addEventListener('touchmove', cancelLP, { passive: true }); sc.addEventListener('touchend', cancelLP);
  }

  onDown(e) {
    if (e.button !== 0 || e.target.closest('.vhead') || e.target.closest('.gh') || e.target.closest('.ren')) return;
    const t = this.tab, hit = this.nodeFromEl(e.target), ctrl = e.ctrlKey || e.metaKey;
    this.pendingSingle = null; this.sc.focus({ preventScroll: true });
    if (hit && hit.node) {
      if (!hit.last) return; // columnas anteriores: se gestiona en click
      const k = hit.node.key;
      if (ctrl) { t.sel.has(k) ? t.sel.delete(k) : t.sel.add(k); t.anchor = k; }
      else if (e.shiftKey) { t.focus = t.focus || k; this.moveFocus(hit.i, true); return; }
      else if (!t.sel.has(k)) { t.sel = new Set([k]); t.anchor = k; }
      else this.pendingSingle = k;
      t.focus = k; this.afterSel();
      return;
    }
    if (t.view === 'columns' || !this.layout) { if (!ctrl && t.sel.size) this.setSel([]); return; }
    this.marquee(e, ctrl);
  }
  onClick(e) {
    if (this.suppressClick) { this.suppressClick = false; return; }
    const hit = this.nodeFromEl(e.target); if (!hit || !hit.node) return;
    if (e.target.closest('.vhead')) return;
    const t = this.tab, ctrl = e.ctrlKey || e.metaKey;
    if (!hit.last) {
      const n = hit.node;
      if (n.kind === 'dir') this.navigate(n.mount.id, n.path);
      else this.navigate(n.mount.id, n.parent.path, { select: n.key });
      return;
    }
    if (this.selMode && TOUCH) { const k = hit.node.key; t.sel.has(k) ? t.sel.delete(k) : t.sel.add(k); if (!t.sel.size) this.selMode = false; this.afterSel(); return; }
    if (this.pendingSingle === hit.node.key && !ctrl && !e.shiftKey) { t.sel = new Set([hit.node.key]); this.afterSel(); }
    this.pendingSingle = null;
    if (S.config.openMode === 'single' && !ctrl && !e.shiftKey) this.open(hit.node);
  }
  marquee(e, additive) {
    const t = this.tab, L = this.layout, sc = this.sc, vb = this.vbody;
    const base = additive ? new Set(t.sel) : new Set();
    if (!additive && t.sel.size) { t.sel = new Set(); this.afterSel(); }
    const r0 = vb.getBoundingClientRect();
    const sx = e.clientX - r0.left, sy = e.clientY - r0.top;
    let box = null, mx = e.clientX, my = e.clientY, raf = null, moved = false;
    const update = () => {
      const r = vb.getBoundingClientRect();
      const x = mx - r.left, y = my - r.top;
      const x0 = Math.min(sx, x), x1 = Math.max(sx, x), y0 = Math.min(sy, y), y1 = Math.max(sy, y);
      if (!box) { box = el('<div class="marq"></div>'); vb.appendChild(box); }
      Object.assign(box.style, { left: x0 + 'px', top: y0 + 'px', width: (x1 - x0) + 'px', height: (y1 - y0) + 'px' });
      const sel = new Set(base);
      for (let ri = 0; ri < L.rows.length; ri++) {
        const row = L.rows[ri], ry0 = L.offs[ri] + L.pad, ry1 = ry0 + row.h;
        if (ry1 < y0) continue; if (ry0 > y1) break; if (row.type !== 'i') continue;
        for (let i = row.start; i < row.end; i++) {
          if (t.view !== 'details') { const cx0 = L.padX + (i - row.start) * L.cellW, cx1 = cx0 + L.cellW - 4; if (cx1 < x0 || cx0 > x1) continue; }
          else if (x0 > S.config.cols.name + 8) continue;
          sel.add(t.items[i].key);
        }
      }
      t.sel = sel; this.paintSel();
      Status.render();
    };
    const auto = () => {
      const r = sc.getBoundingClientRect(); let dy = 0;
      if (my < r.top + 30) dy = -Math.min(40, (r.top + 30 - my)); else if (my > r.bottom - 20) dy = Math.min(40, my - r.bottom + 20);
      if (dy) { sc.scrollTop += dy; update(); }
      raf = requestAnimationFrame(auto);
    };
    const mv = ev => { mx = ev.clientX; my = ev.clientY; if (!moved && Math.hypot(mx - e.clientX, my - e.clientY) < 4) return; moved = true; update(); };
    const up = () => {
      removeEventListener('mousemove', mv); removeEventListener('mouseup', up); cancelAnimationFrame(raf);
      if (box) box.remove();
      if (moved) { const keys = [...t.sel]; if (keys.length) t.focus = keys[keys.length - 1]; this.afterSel(); }
    };
    addEventListener('mousemove', mv); addEventListener('mouseup', up); raf = requestAnimationFrame(auto);
  }

  setView(v) {
    const t = this.tab; if (!VIEWS[v]) return;
    t.view = v; this.sc.dataset.mode = ''; this.render();
    const f = this.focusNode(); if (f) this.ensureVisible(t.idx.get(f.key));
    saveSession();
  }
  editPath() {
    const t = this.tab; if (this.editingPath) return;
    this.editingPath = true;
    const m = mountOf(t.m), nat = m && m.kind === 'native';
    this.crumbs.innerHTML = `<input class="pathin" spellcheck="false" value="${esc(nat ? absOf(m, t.path) : '/' + t.path.join('/'))}" title="${nat ? 'Escribe cualquier ruta: C:\\…, \\\\servidor\\recurso, ~' : `Ruta dentro de «${esc(m ? m.name : '')}»`}">`;
    const inp = $('input', this.crumbs); inp.focus(); inp.select();
    const done = async go => {
      if (!this.editingPath) return; this.editingPath = false;
      if (go) {
        const parts = splitPath(inp.value);
        if (NATIVE && (isAbsPath(inp.value.trim()) || inp.value.trim().startsWith('~') || /%[a-z]+%/i.test(inp.value))) { try { await goToPath(inp.value, this); } catch (err) { toast(err.message || String(err), { type: 'error' }); } this.renderCrumbs(); return; }
        try { const n = await resolve(m, parts); if (n.kind === 'dir') this.navigate(m.id, n.path); else this.navigate(m.id, n.parent.path, { select: n.key }); }
        catch (err) { toast(err.message, { type: 'error' }); }
      }
      this.renderCrumbs();
    };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') done(true); else if (e.key === 'Escape') { e.stopPropagation(); done(false); } });
    inp.addEventListener('blur', () => done(false));
  }
}

function visibleSorted(d) {
  if (!d || !d.children) return [];
  const sig = d.listedAt + '|n' + S.config.showHidden + S.config.foldersFirst;
  if (d._colSig !== sig) { d._col = d.children.filter(n => S.config.showHidden || !n.hidden).sort(makeCmp([{ k: 'name', d: 1 }])); d._colSig = sig; }
  return d._col;
}

/* ---------- Arrastrar y soltar ---------- */
function startDrag(e, nodes) {
  DRAG = { nodes };
  e.dataTransfer.effectAllowed = 'copyMove';
  e.dataTransfer.setData('application/x-mundo', JSON.stringify(nodes.map(n => ({ m: n.mount.id, path: n.path }))));
  e.dataTransfer.setData('text/plain', nodes.map(n => n.name).join('\n'));
  const g = el(`<div class="dragghost">${fileIcon(nodes[0], 20)}<span>${esc(nodes.length > 1 ? plural(nodes.length, 'elemento', 'elementos') : nodes[0].name)}</span></div>`);
  document.body.appendChild(g); e.dataTransfer.setDragImage(g, 14, 14); setTimeout(() => g.remove());
  document.body.classList.add('dragging');
}
function endDrag() { DRAG = null; document.body.classList.remove('dragging'); $$('.drop').forEach(x => x.classList.remove('drop')); $$('.dropping').forEach(x => x.classList.remove('dropping')); }
function dropEffect(e, dest) {
  if (!DRAG) return 'copy';
  if (e.ctrlKey || e.altKey) return 'copy';
  if (e.shiftKey) return 'move';
  return dest && DRAG.nodes[0] && DRAG.nodes[0].mount === dest.mount ? 'move' : 'copy';
}
async function dropInto(e, getDir) {
  const internal = DRAG ? DRAG.nodes : null;
  const ctrl = e.ctrlKey || e.altKey, shift = e.shiftKey;
  let ext = null;
  if (!internal && e.dataTransfer) {
    ext = [];
    for (const item of e.dataTransfer.items || []) {
      if (item.kind !== 'file') continue;
      if (item.getAsFileSystemHandle) ext.push(item.getAsFileSystemHandle().then(h => h ? { handle: h } : { file: item.getAsFile() }));
      else { const f = item.getAsFile(); if (f) ext.push(Promise.resolve({ file: f })); }
    }
  }
  endDrag();
  const dest = await getDir(); if (!dest) return;
  if (internal) {
    const mode = ctrl ? 'copy' : shift ? 'move' : internal[0].mount === dest.mount ? 'move' : 'copy';
    if (internal.some(n => n === dest || n.parent === dest) && mode === 'move') return;
    return opTransfer(internal, dest, mode);
  }
  if (ext && ext.length) { const list = (await Promise.all(ext)).filter(x => x.handle || x.file); return opImport(dest, list); }
}

/* ---------- Renombrar en línea ---------- */
const Rename = {
  pane: null, node: null, input: null,
  start(pane, node) {
    this.cancel();
    const t = pane.tab, i = t.idx.get(node.key); if (i == null) return;
    pane.ensureVisible(i); pane.setSel([node.key], node.key);
    this.pane = pane; this.node = node;
    const inp = this.input = el(`<textarea class="ren" spellcheck="false" rows="1"></textarea>`);
    inp.value = node.name;
    pane.content.appendChild(inp);
    this.place(pane); inp.focus();
    const dot = node.kind === 'file' ? node.name.lastIndexOf('.') : -1;
    inp.setSelectionRange(0, dot > 0 ? dot : node.name.length);
    requestAnimationFrame(() => this.place(pane));
    inp.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); this.commit(); }
      else if (e.key === 'Escape') { e.preventDefault(); this.cancel(); }
      else if (e.key === 'Tab') { e.preventDefault(); const p = this.pane, idx = p.tab.idx.get(this.node.key) + (e.shiftKey ? -1 : 1); this.commit().then(() => { const n = p.tab.items[idx]; if (n) this.start(p, n); }); }
    });
    inp.addEventListener('input', () => { const err = validName(inp.value); inp.classList.toggle('bad', !!err); inp.title = err || ''; });
    inp.addEventListener('blur', () => setTimeout(() => { if (this.input === inp) this.commit(); }, 0));
  },
  place(pane) {
    if (this.pane !== pane || !this.input) return;
    const t = pane.tab, i = t.idx.get(this.node.key);
    const box = t.view === 'columns' ? $('.mcol.last', pane.sc) : pane.sc;
    const it = i != null && box && $(`.it[data-i="${i}"]`, box);
    const nm = it && $('.nm', it);
    if (!nm) { this.input.style.display = 'none'; return; }
    const r = nm.getBoundingClientRect(), c = pane.content.getBoundingClientRect();
    const grid = t.view === 'grid';
    Object.assign(this.input.style, {
      display: 'block', left: (grid ? it.getBoundingClientRect().left - c.left + 2 : r.left - c.left - 4) + 'px', top: (r.top - c.top - 3) + 'px',
      width: (grid ? it.getBoundingClientRect().width - 4 : Math.max(220, r.width + 40)) + 'px',
    });
    this.input.classList.toggle('center', grid);
  },
  async commit() {
    const inp = this.input, node = this.node; if (!inp) return;
    const v = inp.value.replace(/\n/g, '').trim();
    this.input = null; inp.remove(); const pane = this.pane; this.pane = null;
    if (v && v !== node.name) await opRename(node, v);
    pane && pane.sc.focus({ preventScroll: true });
  },
  cancel() { if (this.input) { const p = this.pane; this.input.remove(); this.input = null; this.pane = null; p && p.sc.focus({ preventScroll: true }); } },
};

function otherPane(p) {
  if (!S.config.dual) { S.config.dual = true; saveConfig(); Layout.apply(); }
  return S.panes[p.i === 0 ? 1 : 0];
}
function setActivePane(p) {
  if (S.panes[S.active] === p) return;
  S.active = S.panes.indexOf(p);
  S.panes.forEach(x => x.el.classList.toggle('act', x === p));
  Status.render(); Preview.update(); Sidebar.renderActive(); MobileBar.render();
}
function zoomGrid(d) {
  S.config.gridSize = clamp(S.config.gridSize + d, 48, 320); applyTheme(); saveConfig();
  S.panes.forEach(p => { if (p.tab && p.tab.view === 'grid') p.render(); }); Status.render();
}

/* ---------- Sesión ---------- */
const saveSession = debounce(() => {
  if (!S.panes.length) return;
  Watch.sync();
  store.set('session', {
    active: S.active,
    panes: S.panes.map(p => ({ cur: p.cur, tabs: p.tabs.map(t => ({ m: t.m, path: t.path, view: t.view, sort: t.sort, group: t.group })) })),
  });
}, 300);
function addRecent(m, path) {
  const k = m + ':' + path.join('/');
  S.recent = [{ m, path }, ...S.recent.filter(r => r.m + ':' + r.path.join('/') !== k)].slice(0, 12);
  saveMisc(); Sidebar.renderRecent();
}
