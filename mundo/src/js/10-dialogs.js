/* ============================================================
   10 · Menús contextuales, ajustes, renombrado masivo,
        mapa de espacio y propiedades
   ============================================================ */
function currentKey(action) { const k = { ...DEFAULT_KEYS, ...S.config.keys }; return k[action] || ''; }

function clipSet(mode, nodes) {
  nodes = nodes.filter(n => n.parent); if (!nodes.length) return;
  S.clip = { mode, items: nodes.map(n => ({ m: n.mount.id, path: n.path })), keys: new Set(nodes.map(n => n.key)) };
  S.panes.forEach(p => p.tab && p.paintSel());
  Status.render(); MobileBar.render();
  toast(`${plural(nodes.length, 'elemento', 'elementos')} ${mode === 'cut' ? 'para mover' : 'copiado' + (nodes.length > 1 ? 's' : '')} · pega con ${prettyKey(currentKey('paste'))}`, { timeout: 1800 });
}
async function pasteInto(dest) {
  if (!dest) return;
  if (S.clip) {
    const c = S.clip, nodes = [];
    for (const it of c.items) { const m = mountOf(it.m); if (!m) continue; try { nodes.push(await resolve(m, it.path)); } catch { } }
    if (!nodes.length) { S.clip = null; Status.render(); return toast('Los elementos copiados ya no existen', { type: 'error' }); }
    if (c.mode === 'cut') S.clip = null;
    await opTransfer(nodes, dest, c.mode === 'cut' ? 'move' : 'copy');
    S.panes.forEach(p => p.draw()); Status.render(); MobileBar.render();
    return;
  }
  // Portapapeles del sistema: imágenes y texto se convierten en archivos
  try {
    const items = await navigator.clipboard.read(); const list = [];
    const stamp = new Date().toISOString().slice(0, 19).replace('T', ' ').replace(/:/g, '.');
    for (const it of items) {
      const img = it.types.find(t => t.startsWith('image/'));
      if (img) { const b = await it.getType(img); list.push({ file: b, name: `Pegado ${stamp}.${img.split('/')[1].replace('jpeg', 'jpg')}` }); continue; }
      if (it.types.includes('text/plain')) { const b = await it.getType('text/plain'); list.push({ file: b, name: `Pegado ${stamp}.txt` }); }
    }
    if (list.length) return opImport(dest, list);
  } catch { }
  toast('No hay nada para pegar');
}
async function copyPaths(nodes) {
  const txt = nodes.map(n => n.mount.kind === 'native' ? absPath(n) : n.mount.name + n.pathStr).join('\n');
  try { await navigator.clipboard.writeText(txt); toast('Ruta copiada'); } catch { toast(txt); }
}
function destItems(p, nodes, mode) {
  const list = [], seen = new Set();
  const add = (m, path, label, icon) => {
    const k = m + ':' + path.join('/'); if (seen.has(k) || !mountOf(m)) return; seen.add(k);
    list.push({ label, icon, run: async () => { const d = await resolve(mountOf(m), path); opTransfer(nodes, d, mode); } });
  };
  const o = S.config.dual && S.panes[p.i ? 0 : 1].tab;
  if (o && o.dir) add(o.m, o.path, `Otro panel · ${tabTitle(o)}`, 'split');
  (S.favs || []).forEach(f => add(f.m, f.path, f.name || f.path.at(-1) || mountOf(f.m)?.name, 'star'));
  S.recent.slice(0, 8).forEach(r => add(r.m, r.path, r.path.at(-1) || mountOf(r.m)?.name, 'clock'));
  if (!list.length) list.push({ label: 'Añade favoritos para usarlos aquí', disabled: true });
  return list;
}

/* ---------- Menús ---------- */
function newItems(p) {
  const d = p.dir; if (!d) return [];
  const mk = (base, content = '', type = 'text/plain') => async () => { const name = await opNewFile(d, base, new Blob([content], { type })); if (name) setTimeout(() => { const n = (d.children || []).find(c => c.name === name); if (n) Rename.start(p, n); }, 30); };
  return [
    { label: 'Carpeta', icon: 'folder', kbd: currentKey('newFolder'), run: () => newFolderIn(p) },
    { sep: true },
    { label: 'Documento de texto', icon: 'filePlus', kbd: currentKey('newFile'), run: mk('Nuevo documento.txt') },
    { label: 'Nota Markdown', icon: 'filePlus', run: mk('Nota.md', '# Título\n\n') },
    { label: 'Página HTML', icon: 'filePlus', run: mk('index.html', '<!DOCTYPE html>\n<html lang="es">\n<head>\n  <meta charset="utf-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1">\n  <title>Nueva página</title>\n</head>\n<body>\n  \n</body>\n</html>\n', 'text/html') },
    { label: 'Programa en C', icon: 'filePlus', run: mk('main.c', '#include <stdio.h>\n\nint main(void)\n{\n    \n    return 0;\n}\n') },
    { label: 'JSON', icon: 'filePlus', run: mk('datos.json', '{\n  \n}\n', 'application/json') },
  ];
}
async function newFolderIn(p) {
  const d = p.dir; if (!d) return;
  const name = await opNewFolder(d); if (!name) return;
  setTimeout(() => { const n = (d.children || []).find(c => c.name === name && c.kind === 'dir'); if (n) Rename.start(p, n); }, 30);
}
function viewItems(p) {
  const t = p.tab, c = S.config;
  const tog = (label, key, after) => ({ label, checked: !!c[key], run: () => { c[key] = !c[key]; saveConfig(); iconCache.clear(); after ? after() : rerenderAll(); } });
  return [
    { head: 'Vista' },
    ...Object.entries(VIEWS).map(([k, [icn, l]], i) => ({ label: l, icon: t.view === k ? null : icn, checked: t.view === k, kbd: `Ctrl+${i + 1}`, run: () => p.setView(k) })),
    { sep: true },
    { label: 'Ordenar por', icon: 'sort', sub: sortItems(p) },
    { label: 'Agrupar por', icon: 'group', sub: Object.entries(GROUPS).filter(([k]) => k !== 'loc' || t.search).map(([k, g]) => ({ label: g.label, checked: t.group === k, run: () => { t.group = k; t.collapsed = new Set(); p.rebuild(); saveSession(); } })) },
    { sep: true },
    tog('Mostrar ocultos', 'showHidden', () => { S.mounts.forEach(m => { }); rerenderAll(true); }),
    tog('Mostrar extensiones', 'showExt'),
    tog('Miniaturas de imágenes', 'thumbs'),
    tog('Carpetas primero', 'foldersFirst', () => rerenderAll(true)),
    t.view === 'details' ? { label: 'Columnas', icon: 'columns', sub: colItems() } : null,
    t.view === 'grid' ? { label: 'Tamaño de iconos', icon: 'grid', sub: [['Pequeños', 64], ['Medianos', 96], ['Grandes', 160], ['Enormes', 240]].map(([l, v]) => ({ label: l, checked: c.gridSize === v, run: () => { c.gridSize = v; applyTheme(); saveConfig(); p.render(); } })) } : null,
  ].filter(Boolean);
}
function sortItems(p) {
  const t = p.tab;
  return [
    ...Object.entries(SORTS).filter(([k]) => k !== 'loc' || t.search).map(([k, l]) => ({ label: l, checked: t.sort[0].k === k, run: () => { t.sort = [{ k, d: k === 'mtime' || k === 'size' ? -1 : 1 }]; p.rebuild(); saveSession(); } })),
    { sep: true },
    { label: 'Ascendente', checked: t.sort[0].d > 0, run: () => { t.sort[0].d = 1; p.rebuild(); saveSession(); } },
    { label: 'Descendente', checked: t.sort[0].d < 0, run: () => { t.sort[0].d = -1; p.rebuild(); saveSession(); } },
  ];
}
function colItems() {
  const s = S.config.showCols;
  return [['mtime', 'Modificado'], ['type', 'Tipo'], ['size', 'Tamaño']].map(([k, l]) => ({ label: l, checked: s[k], run: () => { s[k] = !s[k]; saveConfig(); rerenderAll(); } }))
    .concat([{ sep: true }, { label: 'Restablecer anchos', run: () => { S.config.cols = { ...DEFAULT_CONFIG.cols }; saveConfig(); rerenderAll(); } }]);
}
function itemMenu(p, nodes, x, y) {
  if (!nodes.length) return;
  const one = nodes.length === 1 ? nodes[0] : null, dirs = nodes.filter(n => n.kind === 'dir'), inTrash = nodes.some(n => n.inTrash());
  const nat = nodes.every(n => n.mount.kind === 'native'), ro = nodes.some(n => n.mount.readonly) && !inTrash;
  const sameParent = nodes.every(n => n.parent === nodes[0].parent);
  Menu.show(x, y, [
    one && (one.kind === 'dir' ? { label: 'Abrir', icon: 'folder', kbd: 'Enter', run: () => p.open(one) } : { label: 'Vista rápida', icon: 'eye', kbd: currentKey('quicklook'), run: () => QuickLook.open(p, one) }),
    dirs.length ? { label: dirs.length > 1 ? `Abrir ${dirs.length} en pestañas` : 'Abrir en pestaña nueva', icon: 'tab', run: () => dirs.forEach(d => p.addTab(d.mount.id, d.path, false)) } : null,
    one ? { label: 'Abrir en el otro panel', icon: 'split', kbd: currentKey('openOther'), run: () => p.open(one, 'other') } : null,
    one && one.kind === 'file' && nat ? { label: 'Abrir con su programa', icon: 'open', run: () => sysOpen(one) } : null,
    one && one.kind === 'file' && nat && IS_WIN ? { label: 'Abrir con…', icon: 'open', run: () => sysOpenWith(one) } : null,
    one && one.kind === 'file' && !NATIVE ? { label: 'Abrir con el navegador', icon: 'open', run: () => openInBrowser(one) } : null,
    one && one.ext === 'zip' && nat ? { label: 'Explorar el ZIP', icon: 'zip', run: () => openZip(one, p) } : null,
    one && one.ext === 'zip' && nat ? { label: 'Extraer aquí', icon: 'extract', run: () => opExtract(one) } : null,
    one && nat ? { label: 'Mostrar en el Explorador de Windows', icon: 'folder', run: () => sysReveal(one) } : null,
    one && one.kind === 'dir' && nat ? { label: 'Abrir terminal aquí', icon: 'terminal', run: () => sysTerminal(one) } : null,
    one && (['code', 'text'].includes(one.cat) || one.ext === 'svg') ? { label: 'Editar', icon: 'rename', run: () => QuickLook.open(p, one, true) } : null,
    { sep: true },
    inTrash ? { label: 'Restaurar', icon: 'restore', run: () => opRestore(nodes) } : null,
    { label: 'Cortar', icon: 'cut', kbd: currentKey('cut'), run: () => clipSet('cut', nodes) },
    { label: 'Copiar', icon: 'copy', kbd: currentKey('copy'), run: () => clipSet('copy', nodes) },
    one && one.kind === 'dir' && S.clip ? { label: 'Pegar dentro', icon: 'paste', run: () => pasteInto(one) } : null,
    sameParent ? { label: 'Duplicar', icon: 'layers', kbd: currentKey('duplicate'), run: () => opTransfer(nodes, nodes[0].parent, 'copy') } : null,
    { label: 'Copiar a', icon: 'copy', sub: destItems(p, nodes, 'copy') },
    { label: 'Mover a', icon: 'paste', sub: destItems(p, nodes, 'move') },
    { sep: true },
    one ? { label: 'Renombrar', icon: 'rename', kbd: currentKey('rename'), run: () => Rename.start(p, one) } : { label: 'Renombrar en bloque…', icon: 'rename', kbd: currentKey('bulkRename'), run: () => BulkRename.open(p, nodes) },
    { swatches: Object.entries(TAG_COLORS).map(([id, color]) => ({ id, color, label: S.config.tagNames[id], on: nodes.every(n => (S.tags[n.key] || []).includes(id)) })), onSwatch: c => toggleTag(nodes, c) },
    nat && sameParent ? { label: 'Comprimir en ZIP', icon: 'zip', run: () => opCompress(nodes) } : null,
    { label: 'Añadir al estante', icon: 'shelf', kbd: currentKey('addShelf'), run: () => Shelf.add(nodes) },
    one && one.kind === 'dir' ? { label: 'Añadir a favoritos', icon: 'star', run: () => addFav(one) } : null,
    { label: 'Copiar ruta', icon: 'link', kbd: currentKey('copyPath'), run: () => copyPaths(nodes) },
    one && one.kind === 'file' && !NATIVE ? { label: 'Descargar una copia', icon: 'download', run: () => downloadNode(one) } : null,
    one && one.kind === 'dir' ? { label: 'Analizar espacio', icon: 'pie', run: () => Space.open(one, p) } : null,
    { sep: true },
    { label: 'Propiedades', icon: 'info', kbd: currentKey('properties'), run: () => Properties.open(nodes) },
    ro ? null : { label: inTrash ? 'Eliminar definitivamente' : 'Mover a la papelera', icon: 'trash', danger: true, kbd: inTrash ? currentKey('delPerm') : currentKey('del'), run: () => opDelete(nodes, inTrash) },
    !inTrash && !ro ? { label: 'Eliminar definitivamente', icon: 'trash', danger: true, kbd: currentKey('delPerm'), run: () => opDelete(nodes, true) } : null,
  ].filter(Boolean));
}
function bgMenu(p, x, y) {
  const t = p.tab, d = p.dir;
  Menu.show(x, y, [
    d ? { label: 'Nuevo', icon: 'plus', sub: newItems(p) } : null,
    d ? { label: 'Pegar', icon: 'paste', kbd: currentKey('paste'), run: () => pasteInto(d) } : null,
    { sep: true },
    { label: 'Vista', icon: 'grid', sub: Object.entries(VIEWS).map(([k, [, l]], i) => ({ label: l, checked: t.view === k, kbd: `Ctrl+${i + 1}`, run: () => p.setView(k) })) },
    { label: 'Ordenar por', icon: 'sort', sub: sortItems(p) },
    { label: 'Agrupar por', icon: 'group', sub: Object.entries(GROUPS).filter(([k]) => k !== 'loc' || t.search).map(([k, g]) => ({ label: g.label, checked: t.group === k, run: () => { t.group = k; t.collapsed = new Set(); p.rebuild(); saveSession(); } })) },
    { label: 'Actualizar', icon: 'refresh', kbd: currentKey('refresh'), run: () => p.refresh() },
    { sep: true },
    { label: 'Seleccionar todo', kbd: currentKey('selectAll'), run: () => runAction('selectAll', { pane: p }) },
    d && (d.isTrash || (d.mount.kind === 'systrash' && !d.parent)) ? { label: 'Vaciar papelera', icon: 'trash', danger: true, run: () => opEmptyTrash(d.mount) } : null,
    d && d.mount.kind === 'native' ? { label: 'Abrir terminal aquí', icon: 'terminal', run: () => sysTerminal(d) } : null,
    d && d.mount.kind === 'native' ? { label: 'Abrir en el Explorador de Windows', icon: 'open', run: () => sysOpen(d) } : null,
    d ? { label: 'Abrir en pestaña nueva', icon: 'tab', run: () => p.addTab(t.m, t.path) } : null,
    d ? { label: 'Abrir en el otro panel', icon: 'split', run: () => otherPane(p).navigate(t.m, t.path) } : null,
    d ? { label: 'Añadir a favoritos', icon: 'star', run: () => addFav(d) } : null,
    d ? { label: 'Analizar espacio', icon: 'pie', run: () => Space.open(d, p) } : null,
    d ? { label: 'Propiedades de la carpeta', icon: 'info', run: () => Properties.open([d]) } : null,
  ].filter(Boolean));
}
function tabMenu(p, i, x, y) {
  const t = p.tabs[i];
  Menu.show(x, y, [
    { label: 'Duplicar pestaña', icon: 'tab', run: () => { p.cur = i; p.addTab(t.m, t.path); } },
    { label: 'Mover al otro panel', icon: 'split', run: () => { const o = otherPane(p); p.tabs.splice(i, 1); if (!p.tabs.length) p.tabs.push(newTab(t.m, t.path)); p.cur = clamp(p.cur, 0, p.tabs.length - 1); o.tabs.push(t); o.cur = o.tabs.length - 1; p.switchTab(p.cur, true); o.switchTab(o.cur, true); } },
    { sep: true },
    { label: 'Cerrar', icon: 'close', kbd: currentKey('closeTab'), run: () => p.closeTab(i) },
    { label: 'Cerrar las demás', run: () => { p.tabs = [t]; p.cur = 0; p.switchTab(0, true); } },
    { label: 'Cerrar las de la derecha', run: () => { p.tabs = p.tabs.slice(0, i + 1); p.cur = Math.min(p.cur, i); p.switchTab(p.cur, true); } },
    S.closedTabs && S.closedTabs.length ? { label: 'Reabrir pestaña cerrada', icon: 'restore', run: () => runAction('reopenTab', { pane: p }) } : null,
  ].filter(Boolean));
}
async function crumbMenu(p, s, anchor) {
  const t = p.tab, m = mountOf(t.m); if (!m) return;
  const d = await resolve(m, t.path.slice(0, s));
  const kids = visibleSorted(d).filter(k => k.kind === 'dir');
  const next = t.path[s];
  showMenuAt(anchor, kids.length ? kids.slice(0, 60).map(k => ({ label: k.name === TRASH ? 'Papelera' : k.name, icon: k.name === next ? null : 'folder', checked: k.name === next, run: () => p.navigate(m.id, k.path) }))
    .concat(kids.length > 60 ? [{ label: `y ${kids.length - 60} más…`, disabled: true }] : []) : [{ label: 'Sin subcarpetas', disabled: true }]);
}
function headMenu(p, x, y) { Menu.show(x, y, [{ head: 'Columnas visibles' }, ...colItems()]); }

/* ---------- Ajustes ---------- */
const Settings = {
  open(section = 'look') {
    const body = el(`<div class="set"><nav>${[['look', 'palette', 'Apariencia'], ['view', 'grid', 'Vistas'], ['behav', 'bolt', 'Comportamiento'], ['tags', 'tag', 'Etiquetas'], ['keys', 'cmd', 'Atajos'], ['adv', 'settings', 'Avanzado']]
      .map(([k, i, l]) => `<button data-sec="${k}" class="${k === section ? 'on' : ''}">${ic(i)}<span>${l}</span></button>`).join('')}</nav><div class="set-b"></div></div>`);
    this.body = $('.set-b', body);
    body.querySelector('nav').addEventListener('click', e => { const b = e.target.closest('[data-sec]'); if (!b) return; $$('nav button', body).forEach(x => x.classList.toggle('on', x === b)); this.show(b.dataset.sec); });
    body.addEventListener('input', e => this.change(e)); body.addEventListener('change', e => this.change(e));
    body.addEventListener('click', e => this.click(e));
    dialog({ title: 'Ajustes', body, wide: true, cls: 'settings' });
    this.show(section);
  },
  sw(key, label, hint) { return `<label class="row"><span><b>${label}</b>${hint ? `<small>${hint}</small>` : ''}</span><input type="checkbox" class="tgl" data-cfg="${key}" ${S.config[key] ? 'checked' : ''}></label>`; },
  sel(key, label, opts, hint) { return `<label class="row"><span><b>${label}</b>${hint ? `<small>${hint}</small>` : ''}</span><select data-cfg="${key}">${opts.map(([v, l]) => `<option value="${v}" ${String(S.config[key]) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`; },
  rng(key, label, min, max, step = 1, unit = '') { return `<label class="row"><span><b>${label}</b></span><span class="rng"><input type="range" data-cfg="${key}" data-num min="${min}" max="${max}" step="${step}" value="${S.config[key]}"><output>${S.config[key]}${unit}</output></span></label>`; },
  seg(key, label, opts) { return `<div class="row"><span><b>${label}</b></span><div class="seg2">${opts.map(([v, l]) => `<button data-set="${key}" data-v="${v}" class="${S.config[key] === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>`; },
  show(sec) {
    const c = S.config, b = this.body; this.sec = sec;
    if (sec === 'look') {
      b.innerHTML = `<h4>Tema</h4><div class="themes">${Object.entries(THEMES).map(([k, t]) => `<button class="th${c.theme === k ? ' on' : ''}" data-theme="${k}" style="--a:${t.bg};--b:${t.bg2};--c:${t.accent};--d:${t.fg};--e:${t.folder}"><span class="thp"><i></i><i></i><i></i><i></i></span><span>${t.name}</span></button>`).join('')}</div>
        <h4>Color de acento</h4><div class="accents">${['', '#ff7a45', '#e5484d', '#f5c518', '#30a46c', '#14b8a6', '#3e8ef7', '#6366f1', '#8e4ec6', '#ec4899', '#d4ff3a'].map(a => `<button class="acc-sw${(c.accent || '') === a ? ' on' : ''}" data-accent="${a}" style="--c:${a || (THEMES[c.theme] || THEMES.grafito).accent}" title="${a || 'El del tema'}">${a ? '' : 'T'}</button>`).join('')}<label class="acc-custom" title="Elegir cualquier color"><input type="color" data-cfg="accent" value="${c.accent || (THEMES[c.theme] || THEMES.grafito).accent}">${ic('plus')}</label></div>
        <h4>Texto y forma</h4>
        ${this.sel('font', 'Tipografía', [['system', 'Sistema (Segoe UI)'], ['humanist', 'Humanista'], ['geometric', 'Geométrica'], ['mono', 'Monoespaciada'], ['serif', 'Con serifa']])}
        <label class="row"><span><b>Fuente propia</b><small>Cualquier fuente instalada en tu equipo</small></span><input class="inp sm" data-cfg="customFont" value="${esc(c.customFont)}" placeholder="p. ej. Inter"></label>
        ${this.rng('fontSize', 'Tamaño de letra', 11, 18, 1, ' px')}
        ${this.seg('density', 'Densidad', [['compact', 'Compacta'], ['normal', 'Normal'], ['comfy', 'Amplia']])}
        ${this.rng('radius', 'Redondeo de esquinas', 0, 16, 1, ' px')}
        <h4>Efectos</h4>
        ${this.sw('glass', 'Transparencias', 'Menús y paneles con desenfoque')}
        ${this.sw('animations', 'Animaciones')}
        ${this.sw('stripes', 'Filas alternas', 'Rayado suave en la vista de detalles')}
        ${this.sw('folderColors', 'Colorear carpetas con su etiqueta')}`;
    } else if (sec === 'view') {
      b.innerHTML = `<h4>Al abrir carpetas</h4>
        ${this.sel('defaultView', 'Vista por defecto', Object.entries(VIEWS).map(([k, [, l]]) => [k, l]))}
        ${this.rng('gridSize', 'Tamaño de iconos', 48, 320, 4, ' px')}
        ${this.sw('thumbs', 'Miniaturas de imágenes')}
        ${this.sw('showExt', 'Mostrar extensiones')}
        ${this.sw('showHidden', 'Mostrar archivos ocultos', 'Los que empiezan por punto')}
        ${this.sw('foldersFirst', 'Carpetas siempre arriba')}
        <h4>Formato</h4>
        ${this.sel('dateMode', 'Fechas', [['relative', 'Relativas (hace 2 horas)'], ['absolute', 'Absolutas (15/12/26 17:30)']])}
        ${this.sel('units', 'Unidades', [['iec', 'Binarias · 1 KB = 1024 B (como Windows)'], ['si', 'Decimales · 1 kB = 1000 B']])}
        <h4>Columnas de detalles</h4>
        ${['mtime', 'type', 'size'].map(k => `<label class="row"><span><b>${({ mtime: 'Modificado', type: 'Tipo', size: 'Tamaño' })[k]}</b></span><input type="checkbox" class="tgl" data-col="${k}" ${c.showCols[k] ? 'checked' : ''}></label>`).join('')}`;
    } else if (sec === 'behav') {
      b.innerHTML = `<h4>Ratón y teclado</h4>
        ${this.seg('openMode', 'Abrir elementos con', [['double', 'Doble clic'], ['single', 'Un clic']])}
        ${NATIVE ? this.sel('nativeOpen', 'Al abrir un archivo', [['system', 'Con su programa de Windows'], ['quicklook', 'Vista rápida dentro de Mundo']]) : this.sel('openFile', 'Al abrir un archivo', [['quicklook', 'Vista rápida dentro de Mundo'], ['browser', 'Visor del navegador'], ['download', 'Descargar una copia']])}
        ${this.sw('typeAhead', 'Saltar escribiendo', 'Teclea el nombre para ir a un archivo')}
        <h4>Seguridad</h4>
        ${this.sw('useTrash', 'Usar la papelera de Mundo', 'Supr mueve a «.papelera-mundo» y se puede deshacer')}
        ${this.sw('confirmDelete', 'Confirmar borrados grandes', 'Pregunta si borras más de 20 elementos')}
        <h4>Inicio</h4>
        ${this.sw('restoreSession', 'Restaurar pestañas al abrir')}
        <h4>Barra lateral</h4>
        ${[['places', 'Ubicaciones'], ['favs', 'Favoritos'], ['recent', 'Recientes'], ['tags', 'Etiquetas']].map(([k, l]) => `<label class="row"><span><b>${l}</b></span><input type="checkbox" class="tgl" data-secv="${k}" ${c.sections[k] ? 'checked' : ''}></label>`).join('')}`;
    } else if (sec === 'tags') {
      b.innerHTML = `<h4>Nombres de las etiquetas</h4><p class="dim sm">Úsalas desde el menú contextual, la vista previa o el filtro <code>tag:nombre</code>.</p>
        ${Object.entries(TAG_COLORS).map(([k, col]) => `<label class="row"><span class="tagl"><i class="dot" style="background:${col}"></i></span><input class="inp sm" data-tagname="${k}" value="${esc(c.tagNames[k])}"></label>`).join('')}`;
    } else if (sec === 'keys') {
      const all = { ...DEFAULT_KEYS };
      b.innerHTML = `<h4>Atajos de teclado</h4><p class="dim sm">Pulsa un atajo para cambiarlo. Algunos (Ctrl+T, Ctrl+W, Ctrl+N) los reserva el navegador: por eso hay alternativas con Alt.</p>
        <div class="keys">${Object.keys(all).map(a => { const act = ACTIONS[a.replace(/2$/, '')]; if (!act) return ''; const lbl = (typeof act.label === 'function' ? act.label() : act.label) + (a.endsWith('2') ? ' (alternativo)' : ''); const cur = currentKey(a); return `<div class="krow"><span>${esc(lbl)}</span><button class="kbtn${S.config.keys[a] != null ? ' custom' : ''}" data-key="${a}">${cur ? esc(prettyKey(cur)) : '—'}</button></div>`; }).join('')}</div>
        <button class="pill" data-resetkeys>Restablecer todos</button>`;
    } else if (sec === 'adv') {
      b.innerHTML = `<h4>CSS propio</h4><p class="dim sm">Personaliza cualquier cosa. Variables: <code>--bg --bg2 --bg3 --fg --fg2 --line --accent --radius --row --font</code></p>
        <textarea class="inp code-in" data-cfg="customCSS" spellcheck="false" placeholder=".pane .it.sel { outline: 1px solid var(--accent); }">${esc(c.customCSS)}</textarea>
        <h4>Copia de seguridad</h4>
        <div class="btns"><button class="pill" data-export>${ic('download')}Exportar ajustes</button><label class="pill">${ic('upload')}Importar ajustes<input type="file" accept=".json,application/json" data-import hidden></label><button class="pill danger" data-reset>Restablecer todo</button></div>
        <h4>Sobre Mundo</h4>
        <p class="dim sm">Acceso a disco: <b>${HAS_FSA ? 'disponible' : 'no disponible en este navegador'}</b> · Táctil: ${TOUCH ? 'sí' : 'no'}<br>Para trabajar con tus archivos reales usa Chrome o Edge en Windows, macOS, Linux o ChromeOS. En el móvil puedes importar carpetas (copia en memoria).<br>Instálalo como app: menú del navegador → «Instalar Mundo / Aplicaciones → Instalar este sitio como aplicación».</p>`;
    }
  },
  change(e) {
    const t = e.target, c = S.config;
    if (t.dataset.cfg) {
      const k = t.dataset.cfg;
      c[k] = t.type === 'checkbox' ? t.checked : t.dataset.num != null ? +t.value : t.value;
      if (t.type === 'range') { const o = t.parentNode.querySelector('output'); if (o) o.textContent = t.value + (o.textContent.match(/\D+$/) || [''])[0]; }
      if (k === 'accent') $$('.acc-sw', this.body).forEach(x => x.classList.remove('on'));
    } else if (t.dataset.col) c.showCols[t.dataset.col] = t.checked;
    else if (t.dataset.secv) c.sections[t.dataset.secv] = t.checked;
    else if (t.dataset.tagname) c.tagNames[t.dataset.tagname] = t.value;
    else if (t.dataset.import != null && e.type === 'change') return this.importFile(t.files[0]);
    else return;
    saveConfig(); applyTheme(); iconCache.clear();
    if (e.type === 'change' || t.type === 'range' || t.dataset.cfg === 'customCSS') rerenderAll(['showHidden', 'foldersFirst'].includes(t.dataset.cfg));
  },
  click(e) {
    const c = S.config, t = e.target;
    const th = t.closest('[data-theme]'); if (th) { c.theme = th.dataset.theme; c.accent = ''; saveConfig(); applyTheme(); iconCache.clear(); rerenderAll(); this.show('look'); return; }
    const ac = t.closest('[data-accent]'); if (ac) { c.accent = ac.dataset.accent; saveConfig(); applyTheme(); rerenderAll(); this.show('look'); return; }
    const sg = t.closest('[data-set]'); if (sg) { c[sg.dataset.set] = sg.dataset.v; saveConfig(); applyTheme(); rerenderAll(); this.show(this.sec); return; }
    const kb = t.closest('[data-key]'); if (kb) return this.capture(kb);
    if (t.closest('[data-resetkeys]')) { c.keys = {}; saveConfig(); this.show('keys'); return; }
    if (t.closest('[data-export]')) {
      const data = { app: 'mundo', v: 1, config: c, favs: S.favs, tags: S.tags };
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })); a.download = 'mundo-ajustes.json'; a.click(); return;
    }
    if (t.closest('[data-reset]')) { confirmDlg('Restablecer Mundo', 'Se borrarán ajustes, favoritos, etiquetas y sesión. Tus archivos no se tocan.', 'Restablecer', true).then(ok => { if (ok) { Object.keys(localStorage).filter(k => k.startsWith('mundo.')).forEach(k => localStorage.removeItem(k)); location.reload(); } }); }
  },
  capture(btn) {
    btn.textContent = 'Pulsa una combinación…'; btn.classList.add('rec');
    const cap = {
      key: e => {
        e.preventDefault();
        if (e.key === 'Escape') { Modal.pop(cap); this.show('keys'); return true; }
        if (e.key === 'Backspace' && !e.ctrlKey && !e.altKey) { S.config.keys[btn.dataset.key] = ''; }
        else { const combo = comboOf(e); if (!combo) return true; S.config.keys[btn.dataset.key] = combo; const clash = Object.entries({ ...DEFAULT_KEYS, ...S.config.keys }).find(([a, k]) => k === combo && a !== btn.dataset.key); if (clash) toast(`Aviso: ${prettyKey(combo)} también lo usa «${ACTIONS[clash[0].replace(/2$/, '')]?.label || clash[0]}»`, { type: 'error' }); }
        saveConfig(); Modal.pop(cap); this.show('keys'); return true;
      },
    };
    Modal.push(cap);
  },
  importFile(f) {
    if (!f) return;
    f.text().then(txt => {
      const d = JSON.parse(txt); if (d.app !== 'mundo') throw new Error('No es un archivo de Mundo');
      S.config = deepMerge(DEFAULT_CONFIG, d.config || {}); if (d.favs) S.favs = d.favs; if (d.tags) S.tags = d.tags;
      saveConfig(); saveMisc(); applyTheme(); iconCache.clear(); rerenderAll(true); Sidebar.render(); this.show('adv'); toast('Ajustes importados');
    }).catch(e => toast('No se pudo importar: ' + e.message, { type: 'error' }));
  },
};

/* ---------- Renombrado masivo ---------- */
const BulkRename = {
  open(p, nodes) {
    if (nodes.length < 1) return;
    const body = el(`<div class="bulk">
      <div class="bulk-f">
        <label><span>Buscar</span><input class="inp sm" data-b="find" placeholder="texto o /regex/"></label>
        <label><span>Reemplazar por</span><input class="inp sm" data-b="repl"></label>
        <label><span>Plantilla</span><input class="inp sm" data-b="tpl" value="{nombre}" title="{nombre} {ext} {n} {n:3} {fecha} {carpeta}"></label>
        <label><span>Mayúsculas</span><select data-b="case"><option value="">Sin cambios</option><option value="lower">minúsculas</option><option value="upper">MAYÚSCULAS</option><option value="title">Tipo Título</option><option value="slug">sin-espacios-ni-acentos</option></select></label>
        <label><span>Empezar en</span><input class="inp sm" type="number" data-b="start" value="1"></label>
        <label><span>Paso</span><input class="inp sm" type="number" data-b="step" value="1"></label>
        <label class="chk"><input type="checkbox" data-b="incExt"> Incluir la extensión al buscar</label>
      </div>
      <p class="dim sm">Fichas: <code>{nombre}</code> <code>{ext}</code> <code>{n}</code> <code>{n:3}</code> → 001 · <code>{fecha}</code> → fecha de modificación · <code>{carpeta}</code></p>
      <div class="bulk-prev"></div></div>`);
    const prevBox = $('.bulk-prev', body);
    const compute = () => {
      const v = {}; $$('[data-b]', body).forEach(i => v[i.dataset.b] = i.type === 'checkbox' ? i.checked : i.value);
      let re = null;
      if (v.find) { const m = v.find.match(/^\/(.+)\/([a-z]*)$/); try { re = m ? new RegExp(m[1], m[2].includes('g') ? m[2] : m[2] + 'g') : new RegExp(v.find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'); } catch { re = null; } }
      const start = +v.start || 0, step = +v.step || 1;
      const res = nodes.map((n, k) => {
        const hasExt = n.kind === 'file' && n.ext;
        let base = hasExt && !v.incExt ? baseOf(n.name) : n.name;
        if (re) base = base.replace(re, v.repl);
        const num = start + k * step;
        let out = (v.tpl || '{nombre}').replace(/\{nombre\}/g, base).replace(/\{ext\}/g, n.ext).replace(/\{n(?::(\d+))?\}/g, (_, w) => String(num).padStart(+w || 0, '0'))
          .replace(/\{fecha\}/g, n.mtime ? new Date(n.mtime).toISOString().slice(0, 10) : '').replace(/\{carpeta\}/g, n.parent ? n.parent.title : '');
        if (v.case === 'lower') out = out.toLowerCase(); else if (v.case === 'upper') out = out.toUpperCase();
        else if (v.case === 'title') out = out.toLowerCase().replace(/(^|[\s\-_])(\p{L})/gu, (a, b, c) => b + c.toUpperCase());
        else if (v.case === 'slug') out = norm(out).replace(/[^a-z0-9.]+/g, '-').replace(/^-|-$/g, '');
        if (hasExt && !v.incExt && !/\{ext\}/.test(v.tpl)) out += '.' + n.ext;
        return { node: n, newName: out.trim() };
      });
      const names = new Map(); res.forEach(r => names.set(r.newName.toLowerCase(), (names.get(r.newName.toLowerCase()) || 0) + 1));
      const others = new Set((nodes[0].parent?.children || []).filter(c => !nodes.includes(c)).map(c => c.name.toLowerCase()));
      let bad = 0;
      res.forEach(r => { r.err = validName(r.newName) || (names.get(r.newName.toLowerCase()) > 1 ? 'Nombre repetido' : others.has(r.newName.toLowerCase()) ? 'Ya existe' : null); if (r.err) bad++; });
      this.res = res; this.bad = bad;
      prevBox.innerHTML = `<table><tr><th>Ahora</th><th></th><th>Después</th></tr>${res.slice(0, 300).map(r => `<tr class="${r.err ? 'err' : r.newName !== r.node.name ? 'chg' : ''}"><td>${esc(r.node.name)}</td><td>→</td><td>${esc(r.newName)}${r.err ? `<em>${r.err}</em>` : ''}</td></tr>`).join('')}</table>`;
    };
    body.addEventListener('input', compute);
    dialog({ title: `Renombrar ${plural(nodes.length, 'elemento', 'elementos')}`, body, wide: true, buttons: [{ label: 'Cancelar', value: null }, { label: 'Renombrar', primary: true, value: 'ok' }] }).then(r => {
      if (r !== 'ok') return;
      if (this.bad) return toast(`Hay ${this.bad} nombres con problemas: revísalos`, { type: 'error' });
      opBulkRename(this.res.filter(x => x.newName !== x.node.name));
    });
    compute();
  },
};

/* ---------- Mapa de espacio (treemap) ---------- */
function squarify(items, x, y, w, h) {
  const out = []; const total = items.reduce((s, i) => s + i.v, 0); if (!total) return out;
  const scale = w * h / total; let rest = items.map(i => ({ ...i, a: i.v * scale }));
  const worst = (row, side) => { const s = row.reduce((a, b) => a + b.a, 0); let mx = 0, mn = Infinity; for (const r of row) { mx = Math.max(mx, r.a); mn = Math.min(mn, r.a); } return Math.max(side * side * mx / (s * s), s * s / (side * side * mn)); };
  while (rest.length) {
    const side = Math.min(w, h); let row = [rest[0]], i = 1;
    while (i < rest.length && worst([...row, rest[i]], side) <= worst(row, side)) { row.push(rest[i]); i++; }
    rest = rest.slice(i);
    const s = row.reduce((a, b) => a + b.a, 0);
    if (w >= h) { const cw = s / h; let cy = y; for (const r of row) { const rh = r.a / cw; out.push({ ...r, x, y: cy, w: cw, h: rh }); cy += rh; } x += cw; w -= cw; }
    else { const ch = s / w; let cx = x; for (const r of row) { const rw = r.a / ch; out.push({ ...r, x: cx, y, w: rw, h: ch }); cx += rw; } y += ch; h -= ch; }
  }
  return out;
}
const Space = {
  async open(dir, pane = S.panes[S.active]) {
    if (!dir) return;
    this.pane = pane; this.root = dir;
    const body = el(`<div class="space"><div class="sp-top"><div class="sp-crumbs"></div><span class="sp-total dim"></span></div><div class="sp-main"><div class="sp-map"><div class="sp-wait"><div class="spin"></div><p>Midiendo «${esc(dir.title)}»…</p><p class="dim sp-count"></p></div></div><aside class="sp-side"><h4>Archivos más grandes</h4><ol class="sp-big"></ol></aside></div></div>`);
    this.body = body;
    const tk = this.token = {};
    dialog({ title: 'Analizar espacio', body, wide: true, cls: 'space-dlg' }).then(() => { tk.cancel = true; });
    body.addEventListener('click', e => {
      const c = e.target.closest('[data-sp]'); if (c) { const n = this.cells[+c.dataset.sp]; if (n && n.kind === 'dir') this.draw(n); else if (n) { dialog.last && dialog.last.close(); this.pane.navigate(n.mount.id, n.parent.path, { select: n.key }); } return; }
      const b = e.target.closest('[data-spc]'); if (b) { this.draw(this.chain[+b.dataset.spc]); return; }
      const g = e.target.closest('[data-big]'); if (g) { const n = this.big[+g.dataset.big]; dialog.last && dialog.last.close(); this.pane.navigate(n.mount.id, n.parent.path, { select: n.key }); }
    });
    body.addEventListener('dblclick', e => { const c = e.target.closest('[data-sp]'); if (c) { const n = this.cells[+c.dataset.sp]; dialog.last && dialog.last.close(); this.pane.navigate(n.mount.id, n.kind === 'dir' ? n.path : n.parent.path, n.kind === 'dir' ? {} : { select: n.key }); } });
    const cnt = $('.sp-count', body);
    const r = await dirSize(dir, (f, d) => { cnt.textContent = `${fmtNum(f)} archivos · ${fmtNum(d)} carpetas`; }, tk);
    if (tk.cancel) return;
    // los más grandes
    const big = [];
    const walk = d => { for (const k of d.children || []) { if (k.kind === 'file') { if (big.length < 25 || k.size > big[big.length - 1].size) { big.push(k); big.sort((a, b) => b.size - a.size); if (big.length > 25) big.pop(); } } else walk(k); } };
    walk(dir); this.big = big;
    $('.sp-big', body).innerHTML = big.map((n, i) => `<li data-big="${i}">${fileIcon(n, 18)}<span>${esc(n.name)}</span><b class="mono">${fmtSize(n.size)}</b></li>`).join('');
    $('.sp-total', body).textContent = `${fmtSize(r.total)} · ${plural(r.files, 'archivo', 'archivos')} · ${plural(r.dirs, 'carpeta', 'carpetas')}`;
    S.panes.forEach(p => p.draw());
    this.draw(dir);
    new ResizeObserver(debounce(() => this.cur && this.draw(this.cur), 60)).observe($('.sp-map', body));
  },
  draw(d) {
    this.cur = d;
    const map = $('.sp-map', this.body); const W = map.clientWidth, H = map.clientHeight;
    this.chain = []; for (let n = d; n && n !== this.root.parent; n = n.parent) this.chain.unshift(n);
    $('.sp-crumbs', this.body).innerHTML = this.chain.map((n, i) => `<button data-spc="${i}">${esc(n.title)}</button>`).join(`<span>${ic('fwd')}</span>`);
    const items = (d.children || []).map(n => ({ n, v: n.kind === 'dir' ? n.dsize || 0 : n.size || 0 })).filter(x => x.v > 0).sort((a, b) => b.v - a.v);
    const total = items.reduce((s, i) => s + i.v, 0);
    const shown = items.slice(0, 120), restV = items.slice(120).reduce((s, i) => s + i.v, 0);
    if (restV) shown.push({ n: null, v: restV, rest: items.length - 120 });
    const rects = squarify(shown, 0, 0, W, H);
    this.cells = rects.map(r => r.n);
    map.innerHTML = rects.length ? rects.map((r, i) => {
      const n = r.n, col = n ? (n.kind === 'dir' ? 'var(--folder)' : CAT_INFO[n.cat].color) : 'var(--bg3)';
      const pct = (r.v / total * 100).toFixed(1).replace('.', ',');
      const lab = r.w > 70 && r.h > 34 ? `<b>${esc(n ? n.name : `${r.rest} más`)}</b><span>${fmtSize(r.v)} · ${pct}%</span>` : '';
      return `<div class="cell${n && n.kind === 'dir' ? ' dir' : ''}" ${n ? `data-sp="${i}"` : ''} style="left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px;--c:${col}" title="${esc(n ? n.name : 'Resto')} · ${fmtSize(r.v)} (${pct}%)">${lab}</div>`;
    }).join('') : `<div class="sp-wait"><p>Esta carpeta está vacía o sus archivos ocupan 0 bytes.</p></div>`;
  },
};

/* ---------- Propiedades ---------- */
const Properties = {
  async open(nodes) {
    if (!nodes.length) return;
    if (nodes.length > 1) {
      const files = nodes.filter(n => n.kind === 'file'), dirs = nodes.filter(n => n.kind === 'dir');
      await Promise.all(files.map(metaOf));
      const body = `<dl class="props"><dt>Elementos</dt><dd>${plural(files.length, 'archivo', 'archivos')}, ${plural(dirs.length, 'carpeta', 'carpetas')}</dd><dt>Tamaño de archivos</dt><dd>${fmtSize(files.reduce((s, n) => s + (n.size || 0), 0))}</dd></dl>`;
      return dialog({ title: 'Propiedades', body });
    }
    const n = nodes[0]; await metaOf(n);
    const body = el(`<div><div class="props-h">${fileIcon(n, 64)}<div><h3>${esc(n.title)}</h3><p class="dim">${typeName(n)}</p></div></div><dl class="props">
      <dt>Ubicación</dt><dd class="mono sm">${esc(n.mount.name + (n.parent ? n.parent.pathStr : ''))}</dd>
      <dt>Origen</dt><dd>${({ demo: 'Mundo de demostración (memoria)', disk: 'Disco del equipo', import: 'Copia importada en memoria' })[n.mount.kind]}</dd>
      ${n.kind === 'file' ? `<dt>Tamaño</dt><dd>${fmtSize(n.size)} (${fmtNum(n.size || 0)} bytes)</dd><dt>Modificado</dt><dd>${n.mtime ? fmtDate(n.mtime, true) : '—'}</dd><dt>Tipo MIME</dt><dd class="mono sm">${mimeOf(n.name) || 'desconocido'}</dd>`
        : `<dt>Contenido</dt><dd class="pr-calc"><span class="spin xs"></span> Calculando…</dd>`}
      <dt>Etiquetas</dt><dd>${tagPicker(n)}</dd></dl></div>`);
    body.addEventListener('click', e => { const t = e.target.closest('[data-tag]'); if (t) { toggleTag([n], t.dataset.tag); t.classList.toggle('on'); } });
    dialog({ title: 'Propiedades', body });
    if (n.kind === 'dir') { const r = await dirSize(n); const c = $('.pr-calc', body); if (c) c.innerHTML = `${fmtSize(r.total)} · ${plural(r.files, 'archivo', 'archivos')} · ${plural(r.dirs, 'carpeta', 'carpetas')}`; S.panes.forEach(p => p.draw()); }
  },
};
