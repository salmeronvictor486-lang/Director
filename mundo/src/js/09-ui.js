/* ============================================================
   09 · Interfaz: modales, avisos, menús, paleta, barra lateral,
        estante, barra de estado y diseño adaptable
   ============================================================ */
const Modal = {
  stack: [],
  push(o) { this.stack = this.stack.filter(x => x !== o); this.stack.push(o); },
  pop(o) { this.stack = this.stack.filter(x => x !== o); },
  get top() { return this.stack[this.stack.length - 1]; },
};

/* ---------- Avisos ---------- */
function toast(msg, { type = '', action, timeout = 4200 } = {}) {
  const box = $('#toasts');
  const t = el(`<div class="toast ${type}"><span>${esc(msg)}</span>${action ? `<button>${esc(action.label)}</button>` : ''}</div>`);
  if (action) $('button', t).onclick = () => { action.run(); t.remove(); };
  box.appendChild(t);
  while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, type === 'error' ? timeout + 2500 : timeout);
}

/* ---------- Diálogos ---------- */
function dialog({ title, body, buttons = [], wide = false, cls = '' }) {
  return new Promise(res => {
    const o = el(`<div class="ovl"><div class="dlg ${wide ? 'wide' : ''} ${cls}" role="dialog"><div class="dlg-h"><h3>${esc(title)}</h3><button class="btn" data-r="__x">${ic('close')}</button></div><div class="dlg-b"></div><div class="dlg-f">${buttons.map((b, i) => `<button class="pill ${b.primary ? 'acc' : ''} ${b.danger ? 'danger' : ''}" data-r="${i}">${esc(b.label)}</button>`).join('')}</div></div></div>`);
    const b = $('.dlg-b', o); if (typeof body === 'string') b.innerHTML = body; else if (body) b.appendChild(body);
    if (!buttons.length) $('.dlg-f', o).remove();
    const api = {
      el: o,
      close(v) { o.remove(); Modal.pop(api); res(v); },
      key(e) {
        if (e.key === 'Escape') { api.close(null); return true; }
        if (e.key === 'Enter' && !e.target.matches('textarea')) { const p = buttons.findIndex(x => x.primary); if (p >= 0) { e.preventDefault(); api.close(buttons[p].value ?? p); return true; } }
        return false;
      },
    };
    o.addEventListener('mousedown', e => { if (e.target === o) api.close(null); });
    o.addEventListener('click', e => { const r = e.target.closest('[data-r]'); if (!r) return; const v = r.dataset.r; api.close(v === '__x' ? null : (buttons[+v].value ?? +v)); });
    document.body.appendChild(o); Modal.push(api);
    const f = $('input,textarea,select', b) || $('.pill.acc', o); if (f) setTimeout(() => f.focus(), 30);
    dialog.last = api;
  });
}
async function confirmDlg(title, msg, okLabel = 'Aceptar', danger = false) {
  const r = await dialog({ title, body: `<p>${esc(msg)}</p>`, buttons: [{ label: 'Cancelar', value: false }, { label: okLabel, primary: true, danger, value: true }] });
  return r === true;
}
async function promptDlg(title, value = '', hint = '') {
  const body = el(`<div><input class="inp" value="${esc(value)}" spellcheck="false">${hint ? `<p class="dim sm">${esc(hint)}</p>` : ''}</div>`);
  const p = dialog({ title, body, buttons: [{ label: 'Cancelar', value: null }, { label: 'Aceptar', primary: true, value: '__ok' }] });
  const r = await p; return r === '__ok' ? $('input', body).value : null;
}

/* ---------- Menús contextuales ---------- */
const Menu = {
  el: null, items: null, idx: -1,
  html(items, path = '') {
    return items.map((it, i) => {
      if (!it) return '';
      if (it.sep) return '<div class="msep"></div>';
      if (it.head) return `<div class="mhead">${esc(it.head)}</div>`;
      if (it.swatches) return `<div class="mswatch">${it.swatches.map(s => `<button class="tg${s.on ? ' on' : ''}" data-sw="${path}${i}:${s.id}" style="--c:${s.color}" title="${esc(s.label)}"></button>`).join('')}</div>`;
      const id = path + i;
      return `<div class="mi${it.disabled ? ' dis' : ''}${it.danger ? ' danger' : ''}${it.sub ? ' has' : ''}" data-mi="${id}">
        <span class="mic">${it.checked ? ic('check') : it.icon ? ic(it.icon) : ''}</span><span class="ml">${esc(it.label)}</span>
        ${it.kbd ? `<kbd>${esc(prettyKey(it.kbd))}</kbd>` : ''}${it.sub ? `<span class="marr">${ic('fwd')}</span><div class="menu sub">${this.html(it.sub, id + '.')}</div>` : ''}</div>`;
    }).join('');
  },
  get(id) { const parts = id.split('.').map(Number); let list = this.items, it; for (const p of parts) { it = list[p]; list = it && it.sub; } return it; },
  show(x, y, items) {
    this.close();
    items = items.filter((it, i, a) => it && !(it.sep && (i === 0 || !a[i - 1] || a[i - 1].sep || i === a.length - 1)));
    this.items = items;
    const m = this.el = el(`<div class="menu root" role="menu">${this.html(items)}</div>`);
    document.body.appendChild(m);
    const r = m.getBoundingClientRect();
    m.style.left = Math.max(4, Math.min(x, innerWidth - r.width - 6)) + 'px';
    m.style.top = Math.max(4, Math.min(y, innerHeight - r.height - 6)) + 'px';
    m.addEventListener('click', e => {
      const sw = e.target.closest('[data-sw]');
      if (sw) { const [id, val] = sw.dataset.sw.split(':'); const it = this.get(id); this.close(); it.onSwatch(val); return; }
      const mi = e.target.closest('[data-mi]'); if (!mi || mi.classList.contains('dis')) return;
      const it = this.get(mi.dataset.mi); if (it.sub) return;
      this.close(); it.run && it.run();
    });
    m.addEventListener('mouseover', e => {
      const mi = e.target.closest('.mi.has'); if (!mi) return;
      const sub = $(':scope > .menu.sub', mi); if (!sub) return;
      sub.classList.remove('left', 'up');
      const rr = sub.getBoundingClientRect();
      if (rr.right > innerWidth - 4) sub.classList.add('left');
      if (rr.bottom > innerHeight - 4) sub.classList.add('up');
    });
    setTimeout(() => {
      this.outside = e => { if (this.el && !this.el.contains(e.target)) this.close(); };
      addEventListener('mousedown', this.outside, true); addEventListener('blur', this.closeB = () => this.close());
    });
    Modal.push(this); this.idx = -1;
  },
  close() {
    if (!this.el) return;
    this.el.remove(); this.el = null; Modal.pop(this);
    removeEventListener('mousedown', this.outside, true); removeEventListener('blur', this.closeB);
  },
  key(e) {
    const list = $$(':scope > .mi:not(.dis)', this.el);
    if (e.key === 'Escape') { this.close(); return true; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { this.idx = (this.idx + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length; list.forEach((x, i) => x.classList.toggle('kb', i === this.idx)); return true; }
    if (e.key === 'Enter' && list[this.idx]) { list[this.idx].click(); return true; }
    this.close(); return false;
  },
};
function showMenuAt(anchor, items) { const r = anchor.getBoundingClientRect(); Menu.show(r.left, r.bottom + 4, items); }

/* ---------- Paleta de comandos ---------- */
const Palette = {
  el: null, res: [], idx: 0,
  open(prefix = '') {
    if (!this.el) {
      this.el = el(`<div class="ovl pal-ovl"><div class="pal"><div class="pal-in">${ic('cmd')}<input spellcheck="false" autocomplete="off" placeholder="Busca acciones, carpetas y archivos…  ( > acciones · / rutas · @ esta carpeta )"><kbd>Esc</kbd></div><div class="pal-list"></div><div class="pal-foot"><span><kbd>↑↓</kbd> moverse</span><span><kbd>↵</kbd> ejecutar</span><span><kbd>Ctrl+↵</kbd> en pestaña nueva</span></div></div></div>`);
      this.inp = $('input', this.el); this.list = $('.pal-list', this.el);
      this.inp.addEventListener('input', () => this.search());
      this.el.addEventListener('mousedown', e => { if (e.target === this.el) this.close(); });
      this.list.addEventListener('click', e => { const r = e.target.closest('[data-r]'); if (r) this.run(+r.dataset.r, e.ctrlKey); });
      this.list.addEventListener('mousemove', e => { const r = e.target.closest('[data-r]'); if (r && +r.dataset.r !== this.idx) { this.idx = +r.dataset.r; this.mark(); } });
    }
    document.body.appendChild(this.el); Modal.push(this);
    this.inp.value = prefix; this.inp.focus(); this.search();
  },
  close() { if (this.el) this.el.remove(); Modal.pop(this); const p = S.panes[S.active]; p && p.sc.focus({ preventScroll: true }); },
  key(e) {
    if (e.key === 'Escape') { this.close(); return true; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); this.idx = clamp(this.idx + (e.key === 'ArrowDown' ? 1 : -1), 0, this.res.length - 1); this.mark(true); return true; }
    if (e.key === 'Enter') { e.preventDefault(); this.run(this.idx, e.ctrlKey || e.metaKey); return true; }
    if (e.key === 'Tab' && this.res[this.idx] && this.res[this.idx].complete) { e.preventDefault(); this.inp.value = this.res[this.idx].complete; this.search(); return true; }
    return false;
  },
  async search() {
    const raw = this.inp.value, p = S.panes[S.active], t = p.tab, token = this.token = {};
    let q = raw.trim(), mode = 'all';
    if (q.startsWith('>')) { mode = 'act'; q = q.slice(1).trim(); }
    else if (q.startsWith('@')) { mode = 'here'; q = q.slice(1).trim(); }
    else if (q.startsWith('/') || q.startsWith('\\')) mode = 'path';
    const out = [];
    const add = (o, score) => { if (score > 0) out.push({ ...o, score }); };
    if (mode === 'path') {
      const m = mountOf(t.m), parts = splitPath(q), endsSlash = /[\\/]$/.test(q);
      const parentParts = endsSlash ? parts : parts.slice(0, -1), last = endsSlash ? '' : (parts[parts.length - 1] || '');
      try {
        const d = await resolve(m, parentParts); const kids = await ensureChildren(d);
        if (token !== this.token) return;
        for (const k of kids) { if (!S.config.showHidden && k.hidden) continue; const s = fuzzy(last, k.name); add({ kind: 'node', node: k, label: k.name, sub: k.parent.pathStr, complete: '/' + [...parentParts, k.name].join('/') + (k.kind === 'dir' ? '/' : '') }, s + (k.kind === 'dir' ? 5 : 0)); }
      } catch { }
    } else {
      if (mode !== 'here') {
        for (const [id, a] of Object.entries(ACTIONS)) {
          if (a.hidden || (a.when && !a.when())) continue;
          const lbl = typeof a.label === 'function' ? a.label() : a.label;
          add({ kind: 'act', id, label: lbl, icon: a.icon, kbd: currentKey(id), sub: a.group || '' }, q ? fuzzy(q, lbl + ' ' + (a.alias || '')) : (a.top ? 50 : 1));
        }
        for (const [k, th] of Object.entries(THEMES)) add({ kind: 'fn', label: `Tema: ${th.name}`, icon: 'palette', sub: 'Apariencia', run: () => { S.config.theme = k; S.config.accent = ''; applyTheme(); saveConfig(); rerenderAll(); } }, q ? fuzzy(q, 'tema ' + th.name) * .9 : 0);
      }
      if (mode !== 'act') {
        const seen = new Set();
        const place = (m, path, label, icon, boost) => { const k = m + ':' + path.join('/'); if (seen.has(k) || !mountOf(m)) return; seen.add(k); add({ kind: 'place', m, path, label, icon, sub: mountOf(m).name + ' /' + path.join('/') }, q ? fuzzy(q, label) + boost : boost); };
        if (mode === 'all') {
          (S.favs || []).forEach(f => place(f.m, f.path, f.name || f.path.at(-1) || mountOf(f.m)?.name, 'star', 3));
          S.recent.forEach(r => place(r.m, r.path, r.path.at(-1) || mountOf(r.m)?.name, 'clock', 2));
          for (const m of S.mounts.values()) place(m.id, [], m.name, m.icon, 2);
        }
        const items = t.items.length > 30000 && q.length < 2 ? [] : t.items;
        let c = 0;
        for (const n of items) { const s = q ? fuzzy(q, n.name) : 0.5; if (s > 0) { add({ kind: 'node', node: n, label: n.name, sub: 'En esta carpeta' }, s + (mode === 'here' ? 100 : 0)); if (++c > 400) break; } }
      }
    }
    out.sort((a, b) => b.score - a.score);
    this.res = out.slice(0, 80); this.idx = 0;
    this.list.innerHTML = this.res.length ? this.res.map((r, i) => {
      const icon = r.kind === 'node' ? fileIcon(r.node, 20) : `<span class="pi">${ic(r.icon || 'bolt')}</span>`;
      return `<div class="pr" data-r="${i}">${icon}<span class="pl">${esc(r.label)}</span><span class="ps">${esc(r.sub || '')}</span>${r.kbd ? `<kbd>${esc(prettyKey(r.kbd))}</kbd>` : ''}</div>`;
    }).join('') : `<div class="pal-empty">Nada por aquí. Prueba con <code>/</code> para navegar por rutas o <code>&gt;</code> para acciones.</div>`;
    this.mark();
  },
  mark(scroll) { $$('.pr', this.list).forEach((r, i) => r.classList.toggle('on', i === this.idx)); if (scroll) { const r = $('.pr.on', this.list); r && r.scrollIntoView({ block: 'nearest' }); } },
  run(i, newTab) {
    const r = this.res[i]; if (!r) return;
    const p = S.panes[S.active];
    this.close();
    if (r.kind === 'act') runAction(r.id, { pane: p });
    else if (r.kind === 'fn') r.run();
    else if (r.kind === 'place') newTab ? p.addTab(r.m, r.path) : p.navigate(r.m, r.path);
    else if (r.kind === 'node') {
      const n = r.node;
      if (n.kind === 'dir') newTab ? p.addTab(n.mount.id, n.path) : p.navigate(n.mount.id, n.path);
      else if (p.dir === n.parent) { p.setSel([n.key], n.key); p.ensureVisible(p.tab.idx.get(n.key)); }
      else p.navigate(n.mount.id, n.parent.path, { select: n.key });
    }
  },
};

/* ---------- Barra lateral ---------- */
const Sidebar = {
  el: null, entries: [],
  init() {
    this.el = $('#side');
    this.el.addEventListener('click', e => {
      const a = e.target.closest('[data-a]'); if (a) return runAction(a.dataset.a, { el: a, ev: e });
      const s = e.target.closest('[data-e]'); if (!s) return;
      const en = this.entries[+s.dataset.e]; const p = S.panes[S.active];
      if (en.mount && en.mount.kind === 'disk' && !en.mount.granted) return grantMount(en.mount);
      if (en.tag) return tagSearch(en.tag);
      if (e.ctrlKey || e.button === 1) p.addTab(en.m, en.path); else p.navigate(en.m, en.path);
      if (document.body.classList.contains('narrow')) Layout.toggleDrawer(false);
    });
    this.el.addEventListener('auxclick', e => { const s = e.target.closest('[data-e]'); if (s && e.button === 1) { const en = this.entries[+s.dataset.e]; if (en.m) S.panes[S.active].addTab(en.m, en.path); } });
    this.el.addEventListener('contextmenu', e => {
      const s = e.target.closest('[data-e]'); if (!s) return; e.preventDefault();
      const en = this.entries[+s.dataset.e], p = S.panes[S.active];
      const items = [];
      if (en.m) items.push({ label: 'Abrir', icon: 'folder', run: () => p.navigate(en.m, en.path) }, { label: 'Abrir en pestaña nueva', icon: 'tab', run: () => p.addTab(en.m, en.path) }, { label: 'Abrir en el otro panel', icon: 'split', run: () => otherPane(p).navigate(en.m, en.path) });
      if (en.fav != null) items.push({ sep: true }, { label: 'Subir', icon: 'up', disabled: en.fav === 0, run: () => { const f = S.favs; [f[en.fav - 1], f[en.fav]] = [f[en.fav], f[en.fav - 1]]; saveMisc(); this.render(); } }, { label: 'Renombrar favorito', icon: 'rename', run: async () => { const v = await promptDlg('Nombre del favorito', S.favs[en.fav].name); if (v) { S.favs[en.fav].name = v; saveMisc(); this.render(); } } }, { label: 'Quitar de favoritos', icon: 'close', danger: true, run: () => { S.favs.splice(en.fav, 1); saveMisc(); this.render(); } });
      if (en.mount && en.mount.kind === 'native' && !en.path.length) items.push({ sep: true }, { label: 'Abrir en el Explorador de Windows', icon: 'open', run: () => nv('open_path', { path: en.mount.base }) }, { label: 'Abrir terminal aquí', icon: 'terminal', run: () => sysTerminal(en.mount.root) });
      if (en.mount && en.mount.kind === 'systrash') items.push({ sep: true }, { label: 'Vaciar papelera', icon: 'trash', danger: true, run: () => sysEmptyTrash() });
      if (en.mount && !['demo', 'native', 'systrash'].includes(en.mount.kind)) items.push({ sep: true }, { label: en.mount.kind === 'zip' ? 'Cerrar ZIP' : 'Quitar de Mundo', icon: 'close', danger: true, run: () => removeMount(en.mount) });
      if (en.trash) items.push({ sep: true }, { label: 'Vaciar papelera', icon: 'trash', danger: true, run: () => opEmptyTrash(mountOf(en.m)) });
      if (en.recent) items.push({ sep: true }, { label: 'Borrar recientes', icon: 'close', run: () => { S.recent = []; saveMisc(); this.render(); } });
      if (en.tag) items.push({ label: 'Renombrar etiqueta', icon: 'rename', run: async () => { const v = await promptDlg('Nombre de la etiqueta', S.config.tagNames[en.tag]); if (v) { S.config.tagNames[en.tag] = v; saveConfig(); this.render(); } } });
      Menu.show(e.clientX, e.clientY, items);
    });
    // soltar carpetas en favoritos / ubicaciones
    this.el.addEventListener('dragover', e => {
      const s = e.target.closest('[data-e]'), sec = e.target.closest('.sec');
      if (!DRAG && !e.dataTransfer.types.includes('Files')) return;
      e.preventDefault(); $$('.drop', this.el).forEach(x => x.classList.remove('drop'));
      if (s && this.entries[+s.dataset.e].m && !this.entries[+s.dataset.e].recent) s.classList.add('drop');
      else if (sec) sec.classList.add('drop');
    });
    this.el.addEventListener('dragleave', e => { if (!this.el.contains(e.relatedTarget)) $$('.drop', this.el).forEach(x => x.classList.remove('drop')); });
    this.el.addEventListener('drop', async e => {
      e.preventDefault(); $$('.drop', this.el).forEach(x => x.classList.remove('drop'));
      const s = e.target.closest('[data-e]'), sec = e.target.closest('.sec');
      const en = s && this.entries[+s.dataset.e];
      if (en && en.m && !en.recent) { if (en.mount && en.mount.kind === 'disk' && !en.mount.granted) return; return dropInto(e, () => resolve(mountOf(en.m), en.path)); }
      if (DRAG && sec && sec.dataset.sec === 'favs') { DRAG.nodes.filter(n => n.kind === 'dir').forEach(addFav); endDrag(); return; }
      if (!DRAG && sec && sec.dataset.sec === 'places' && e.dataTransfer.items) {
        for (const it of e.dataTransfer.items) if (it.kind === 'file' && it.getAsFileSystemHandle) { const h = await it.getAsFileSystemHandle(); if (h && h.kind === 'directory') await addDiskMount(h); }
      }
      endDrag();
    });
  },
  render() {
    if (!this.el) return;
    const c = S.config.sections, E = this.entries = [], p = S.panes[S.active], cur = p && p.tab ? p.tab.m + ':' + p.tab.path.join('/') : '';
    const row = (en, icon, label, extra = '') => { E.push(en); const k = en.m != null ? en.m + ':' + (en.path || []).join('/') : ''; return `<div class="si${k === cur && !en.recent ? ' on' : ''}" data-e="${E.length - 1}" title="${esc(label)}">${icon}<span>${esc(label)}</span>${extra}</div>`; };
    let h = '';
    if (c.places) {
      h += `<div class="sec" data-sec="places"><h4>Ubicaciones</h4>`;
      for (const m of S.mounts.values()) {
        const lock = m.kind === 'disk' && !m.granted ? `<em class="lock" title="Pulsa para dar permiso">${ic('key')}</em>` : m.kind === 'import' ? '<em class="badge">memoria</em>' : m.kind === 'demo' ? '<em class="badge">demo</em>' : '';
        const use = m.total ? `<i class="usage${m.free / m.total < .1 ? ' low' : ''}" title="${esc(fmtSize(m.free))} libres de ${esc(fmtSize(m.total))}"><b style="width:${(100 - m.free / m.total * 100).toFixed(1)}%"></b></i>` : '';
        h += row({ m: m.id, path: [], mount: m }, ic(m.icon), m.name, lock + use);
      }
      h += NATIVE ? `<button class="si add" data-a="goPath">${ic('link')}<span>Ir a una ruta…</span></button></div>` : `<button class="si add" data-a="openFolder">${ic('plus')}<span>${HAS_FSA ? 'Abrir carpeta del equipo' : 'Importar carpeta'}</span></button></div>`;
    }
    if (c.favs) {
      h += `<div class="sec" data-sec="favs"><h4>Favoritos <button class="btn xs" data-a="addFav" title="Añadir la carpeta actual (Ctrl+Shift+D)">${ic('plus')}</button></h4>`;
      (S.favs || []).forEach((f, i) => { if (mountOf(f.m)) h += row({ m: f.m, path: f.path, fav: i }, f.icon ? ic(f.icon) : ic('star', 'fav'), f.name || f.path.at(-1) || mountOf(f.m).name); });
      if (!(S.favs || []).length) h += `<p class="hint">Arrastra carpetas aquí</p>`;
      h += `</div>`;
    }
    if (c.recent && S.recent.length) {
      h += `<div class="sec" data-sec="recent"><h4>Recientes</h4>`;
      S.recent.slice(0, 6).forEach(r => { if (mountOf(r.m)) h += row({ m: r.m, path: r.path, recent: true }, ic('clock'), r.path.at(-1) === TRASH ? 'Papelera' : r.path.at(-1) || mountOf(r.m).name); });
      h += `</div>`;
    }
    if (c.tags) {
      h += `<div class="sec" data-sec="tags"><h4>Etiquetas</h4><div class="tagrow">`;
      const counts = {}; for (const v of Object.values(S.tags)) for (const t of v) counts[t] = (counts[t] || 0) + 1;
      for (const [t, col] of Object.entries(TAG_COLORS)) { E.push({ tag: t }); h += `<div class="si tagi" data-e="${E.length - 1}" title="${esc(S.config.tagNames[t])}"><i class="dot" style="background:${col}"></i><span>${esc(S.config.tagNames[t])}</span>${counts[t] ? `<em>${counts[t]}</em>` : ''}</div>`; }
      h += `</div></div>`;
    }
    if (p && p.tab && mountOf(p.tab.m) && !['native', 'systrash', 'zip'].includes(mountOf(p.tab.m).kind)) h += `<div class="sec"><h4>Esta ubicación</h4>${row({ m: p.tab.m, path: [TRASH], trash: true }, ic('trash'), 'Papelera')}</div>`;
    h += `<div class="side-foot"><button class="si" data-a="space">${ic('pie')}<span>Analizar espacio</span></button><button class="si" data-a="settings">${ic('settings')}<span>Ajustes</span></button></div>`;
    this.el.innerHTML = h;
  },
  renderRecent() { this.render(); },
  renderActive() { this.render(); },
};
function addFav(node) {
  if (!node || node.kind !== 'dir') return;
  S.favs = S.favs || [];
  if (S.favs.some(f => f.m === node.mount.id && f.path.join('/') === node.path.join('/'))) return toast('Ya está en favoritos');
  S.favs.push({ m: node.mount.id, path: node.path, name: node.title }); saveMisc(); Sidebar.render();
  toast(`«${node.title}» añadido a favoritos`);
}
function tagSearch(color) {
  const p = S.panes[S.active], t = p.tab, m = mountOf(t.m); if (!m) return;
  const name = S.config.tagNames[color];
  p.navigate(m.id, []).then(() => p.deepSearch(`tag:${norm(name).replace(/\s+/g, '')}`));
}

/* ---------- Estante (zona de paso para mover archivos) ---------- */
const Shelf = {
  el: null, nodes: [],
  init() {
    this.el = $('#shelf');
    this.el.addEventListener('click', e => {
      const a = e.target.closest('[data-s]'); if (!a) return;
      const p = S.panes[S.active], act = a.dataset.s;
      if (act === 'copy' || act === 'move') { if (!p.dir) return; const ns = this.nodes.filter(Boolean); if (!ns.length) return; opTransfer(ns, p.dir, act).then(() => { if (act === 'move') { S.shelf = []; saveMisc(); this.render(); } }); }
      else if (act === 'clear') { S.shelf = []; saveMisc(); this.render(); }
      else if (act === 'close') runAction('toggleShelf');
      else if (act === 'rm') { S.shelf.splice(+a.dataset.i, 1); saveMisc(); this.render(); }
      else if (act === 'go') { const n = this.nodes[+a.dataset.i]; if (n) p.navigate(n.mount.id, n.parent ? n.parent.path : [], { select: n.key }); }
    });
    this.el.addEventListener('dragover', e => { if (DRAG) { e.preventDefault(); this.el.classList.add('drop'); e.dataTransfer.dropEffect = 'link'; } });
    this.el.addEventListener('dragleave', e => { if (!this.el.contains(e.relatedTarget)) this.el.classList.remove('drop'); });
    this.el.addEventListener('drop', e => { e.preventDefault(); this.el.classList.remove('drop'); if (DRAG) this.add(DRAG.nodes); endDrag(); });
    this.el.addEventListener('dragstart', e => { const it = e.target.closest('[data-i]'); if (!it) return; const n = this.nodes[+it.dataset.i]; if (n) startDrag(e, [n]); });
    this.el.addEventListener('dragend', endDrag);
  },
  add(nodes) {
    let c = 0;
    for (const n of nodes) { if (!n.parent) continue; if (S.shelf.some(s => s.m === n.mount.id && s.path.join('/') === n.path.join('/'))) continue; S.shelf.push({ m: n.mount.id, path: n.path, name: n.name, kind: n.kind }); c++; }
    saveMisc(); this.render();
    if (!S.config.shelf) { S.config.shelf = true; Layout.apply(); }
    if (c) toast(`${plural(c, 'elemento', 'elementos')} en el estante`);
  },
  async render() {
    if (!this.el) return;
    const items = S.shelf;
    this.nodes = await Promise.all(items.map(async s => { const m = mountOf(s.m); if (!m || (m.kind === 'disk' && !m.granted)) return null; try { return await resolve(m, s.path); } catch { return null; } }));
    this.el.innerHTML = `<div class="sh-h"><b>${ic('shelf')} Estante</b><span class="dim">${items.length || ''}</span><button class="btn sm" data-s="close">${ic('close')}</button></div>
      <div class="sh-list">${items.length ? items.map((s, i) => { const n = this.nodes[i]; return `<div class="sh-it${n ? '' : ' gone'}" data-i="${i}" draggable="${!!n}">${n ? fileIcon(n, 28) : fileIcon({ kind: s.kind, ext: extOf(s.name), cat: catOf(extOf(s.name)), key: '' }, 28)}<div><b data-s="go" data-i="${i}">${esc(s.name)}</b><span class="dim">${esc(mountOf(s.m)?.name || '')} /${esc(s.path.slice(0, -1).join('/'))}</span></div><button class="btn xs" data-s="rm" data-i="${i}">${ic('close')}</button></div>`; }).join('') : `<div class="sh-empty">${ic('shelf')}<p>Arrastra aquí archivos de cualquier carpeta. Luego ve al destino y suéltalos todos de golpe.</p></div>`}</div>
      <div class="sh-f"><button class="pill" data-s="copy" ${items.length ? '' : 'disabled'}>${ic('copy')}Copiar aquí</button><button class="pill acc" data-s="move" ${items.length ? '' : 'disabled'}>${ic('paste')}Mover aquí</button><button class="btn" data-s="clear" title="Vaciar estante" ${items.length ? '' : 'disabled'}>${ic('trash')}</button></div>`;
  },
};

/* ---------- Barra de estado ---------- */
const Status = {
  el: null, hintTxt: '',
  init() {
    this.el = $('#status');
    this.el.addEventListener('click', e => { const a = e.target.closest('[data-a]'); if (a) runAction(a.dataset.a, { el: a, ev: e }); });
    this.el.addEventListener('input', e => { if (e.target.matches('.zoom')) { S.config.gridSize = +e.target.value; applyTheme(); saveConfig(); S.panes.forEach(p => p.tab && p.tab.view === 'grid' && p.render()); } });
  },
  renderSoon: throttleRAF(() => Status.render()),
  hint(t) { this.hintTxt = t; this.render(); },
  render() {
    if (!this.el) return;
    const p = S.panes[S.active]; if (!p || !p.tab) return;
    const t = p.tab, n = t.items.length;
    let left = `<span>${plural(n, 'elemento', 'elementos')}</span>`;
    if (t.sel.size) {
      const sel = p.selected(); const sz = sel.reduce((s, x) => s + (x.kind === 'file' ? x.size || 0 : x.dsize || 0), 0);
      left += `<span class="acc">${plural(t.sel.size, 'seleccionado', 'seleccionados')}${sz ? ' · ' + fmtSize(sz) : ''}</span>`;
    }
    if (t.search) left += `<span>${t.search.running ? '<span class="spin xs"></span> buscando · ' : ''}${fmtNum(t.search.scanned)} revisados</span>`;
    let mid = '';
    if (S.progress) { const pr = S.progress; mid = `<span class="prog"><span class="spin xs"></span>${esc(pr.label)}${pr.total ? ` ${fmtNum(pr.done)}/${fmtNum(pr.total)}` : pr.done ? ` · ${fmtNum(pr.done)}` : ''}${pr.total ? `<i style="--p:${Math.min(100, pr.done / pr.total * 100)}%"></i>` : ''}</span>`; }
    else if (this.hintTxt) mid = `<span class="hint">${esc(this.hintTxt)}</span>`;
    else if (S.clip) mid = `<span class="hint">${S.clip.mode === 'cut' ? 'Cortados' : 'Copiados'}: ${S.clip.items.length} · Ctrl+V para pegar</span>`;
    const m = mountOf(t.m);
    const kind = m ? ({ demo: 'Demo en memoria', disk: 'Disco del equipo', import: 'Copia en memoria', native: 'Disco', systrash: 'Papelera del sistema', zip: 'ZIP · solo lectura' })[m.kind] : '';
    const right = `${t.view === 'grid' ? `<input type="range" class="zoom" min="48" max="320" step="4" value="${S.config.gridSize}" title="Tamaño de iconos (Ctrl+rueda)">` : ''}
      <button class="sbtn" data-a="undo" ${S.undo.length ? '' : 'disabled'} title="Deshacer${S.undo.length ? ': ' + esc(S.undo.at(-1).label) : ''} (Ctrl+Z)">${ic('undo')}</button>
      <button class="sbtn" data-a="redo" ${S.redo.length ? '' : 'disabled'} title="Rehacer (Ctrl+Y)">${ic('redo')}</button>
      <span class="kind ${m ? m.kind : ''}">${esc(kind)}</span>
      <button class="sbtn" data-a="cycleTheme" title="Cambiar tema">${ic('palette')}</button>
      <button class="sbtn wide" data-a="palette" title="Paleta de comandos">${ic('cmd')}<kbd>${prettyKey('Ctrl+K')}</kbd></button>`;
    this.el.innerHTML = `<div class="st-l">${left}</div><div class="st-m">${mid}</div><div class="st-r">${right}</div>`;
  },
};

/* ---------- Diseño: paneles, divisores, móvil ---------- */
const Layout = {
  apply() {
    const c = S.config, b = document.body.classList;
    b.toggle('no-side', !c.sidebar); b.toggle('no-prev', !c.preview); b.toggle('dual', !!c.dual); b.toggle('shelf-on', !!c.shelf);
    $('#panes').style.setProperty('--split', (c.split || 50) + '%');
    $$('[data-a=toggleSide]').forEach(x => x.classList.toggle('on', c.sidebar));
    $$('[data-a=togglePreview]').forEach(x => x.classList.toggle('on', c.preview));
    $$('[data-a=toggleDual]').forEach(x => x.classList.toggle('on', c.dual));
    $$('[data-a=toggleShelf]').forEach(x => x.classList.toggle('on', !!c.shelf));
    if (!c.dual && S.active === 1) setActivePane(S.panes[0]);
    S.panes.forEach(p => p.tab && p.tab.view !== 'columns' && requestAnimationFrame(() => p.render()));
    if (c.preview) Preview.update(true);
    if (c.shelf) Shelf.render();
  },
  narrow() {
    const n = innerWidth < 760;
    document.body.classList.toggle('narrow', n);
    if (!n) this.toggleDrawer(false);
  },
  toggleDrawer(v) { document.body.classList.toggle('drawer', v ?? !document.body.classList.contains('drawer')); },
  gutters() {
    const drag = (g, fn, done) => g.addEventListener('mousedown', e => {
      e.preventDefault(); document.body.classList.add('resizing');
      const mv = ev => fn(ev); const up = () => { removeEventListener('mousemove', mv); removeEventListener('mouseup', up); document.body.classList.remove('resizing'); saveConfig(); done && done(); };
      addEventListener('mousemove', mv); addEventListener('mouseup', up);
    });
    drag($('#g-side'), e => { S.config.sideW = clamp(e.clientX, 160, 420); document.documentElement.style.setProperty('--sw', S.config.sideW + 'px'); }, () => S.panes.forEach(p => p.render()));
    drag($('#g-prev'), e => { S.config.prevW = clamp(innerWidth - e.clientX - (S.config.shelf ? 270 : 0), 220, 720); document.documentElement.style.setProperty('--pw', S.config.prevW + 'px'); }, () => S.panes.forEach(p => p.render()));
    drag($('#g-panes'), e => { const r = $('#panes').getBoundingClientRect(); S.config.split = clamp((e.clientX - r.left) / r.width * 100, 20, 80); $('#panes').style.setProperty('--split', S.config.split + '%'); }, () => S.panes.forEach(p => p.render()));
    $('#g-panes').addEventListener('dblclick', () => { S.config.split = 50; $('#panes').style.setProperty('--split', '50%'); saveConfig(); });
  },
};

/* ---------- Barra inferior en móvil ---------- */
const MobileBar = {
  el: null,
  init() { this.el = $('#mbar'); this.el.addEventListener('click', e => { const a = e.target.closest('[data-a]'); if (a) runAction(a.dataset.a, { el: a, ev: e }); }); },
  render() {
    if (!this.el) return;
    const p = S.panes[S.active]; if (!p || !p.tab) return;
    const n = p.tab.sel.size;
    this.el.classList.toggle('sel', n > 0);
    this.el.innerHTML = n ? `<span class="mb-n">${n}</span><button data-a="copy">${ic('copy')}<span>Copiar</span></button><button data-a="cut">${ic('cut')}<span>Cortar</span></button><button data-a="rename" ${n > 1 ? 'disabled' : ''}>${ic('rename')}<span>Nombre</span></button><button data-a="del">${ic('trash')}<span>Borrar</span></button><button data-a="itemMenu">${ic('more')}<span>Más</span></button>`
      : `<button data-a="toggleSide">${ic('menu')}<span>Lugares</span></button><button data-a="palette">${ic('search')}<span>Buscar</span></button><button data-a="paste" ${S.clip ? '' : 'disabled'}>${ic('paste')}<span>Pegar</span></button><button data-a="newMenu">${ic('plus')}<span>Nuevo</span></button><button data-a="viewMenu">${ic('sort')}<span>Vista</span></button>`;
  },
};
