/* ============================================================
   11 · Acciones (comandos con nombre: atajos, paleta, botones)
   ============================================================ */
const P = c => (c && c.pane) || S.panes[S.active];
const sel = c => P(c).targets();
const ACTIONS = {
  palette: { label: 'Paleta de comandos', icon: 'cmd', group: 'General', run: () => Palette.open() },
  settings: { label: 'Ajustes', icon: 'settings', group: 'General', top: true, alias: 'preferencias opciones configuracion', run: () => Settings.open() },
  openFolder: { label: HAS_FSA ? 'Abrir carpeta del equipo…' : 'Importar carpeta…', icon: 'drive', group: 'General', top: true, alias: 'disco montar conectar', run: () => openFolder() },
  cycleTheme: { label: 'Siguiente tema', icon: 'palette', group: 'Apariencia', run: () => { const k = Object.keys(THEMES); S.config.theme = k[(k.indexOf(S.config.theme) + 1) % k.length]; S.config.accent = ''; applyTheme(); iconCache.clear(); saveConfig(); rerenderAll(); toast(`Tema: ${THEMES[S.config.theme].name}`, { timeout: 1200 }); } },

  newTab: { label: 'Pestaña nueva', icon: 'tab', group: 'Pestañas', run: c => { const p = P(c); p.addTab(p.tab.m, p.tab.path); } },
  closeTab: { label: 'Cerrar pestaña', icon: 'close', group: 'Pestañas', run: c => P(c).closeTab() },
  nextTab: { label: 'Pestaña siguiente', group: 'Pestañas', run: c => { const p = P(c); p.switchTab((p.cur + 1) % p.tabs.length); } },
  prevTab: { label: 'Pestaña anterior', group: 'Pestañas', run: c => { const p = P(c); p.switchTab((p.cur - 1 + p.tabs.length) % p.tabs.length); } },
  reopenTab: { label: 'Reabrir pestaña cerrada', icon: 'restore', group: 'Pestañas', when: () => S.closedTabs && S.closedTabs.length, run: c => { const t = S.closedTabs.pop(); if (t) P(c).addTab(t.m, t.path, true, t.view); } },

  back: { label: 'Atrás', icon: 'back', group: 'Navegar', run: c => P(c).back() },
  forward: { label: 'Adelante', icon: 'fwd', group: 'Navegar', run: c => P(c).forward() },
  up: { label: 'Subir un nivel', icon: 'up', group: 'Navegar', run: c => P(c).up() },
  refresh: { label: 'Actualizar', icon: 'refresh', group: 'Navegar', run: c => P(c).refresh() },
  editPath: { label: 'Escribir ruta', icon: 'link', group: 'Navegar', run: c => P(c).editPath() },
  home: { label: 'Ir al inicio de la ubicación', icon: 'folder', group: 'Navegar', run: c => { const p = P(c); const m = mountOf(p.tab.m) ? p.tab.m : 'demo'; p.navigate(m, []); } },
  grant: { label: 'Dar permiso a la carpeta', hidden: true, run: c => { const m = mountOf(P(c).tab.m); if (m) grantMount(m); } },
  mirror: { label: 'Abrir esta carpeta en el otro panel', icon: 'split', group: 'Paneles', run: c => { const p = P(c); otherPane(p).navigate(p.tab.m, p.tab.path); } },
  switchPane: { label: 'Cambiar de panel', icon: 'split', group: 'Paneles', run: () => { if (!S.config.dual) return; const o = S.panes[S.active ? 0 : 1]; setActivePane(o); o.sc.focus({ preventScroll: true }); } },
  openOther: { label: 'Abrir en el otro panel', icon: 'split', group: 'Archivo', run: c => { const n = P(c).focusNode(); if (n) P(c).open(n, 'other'); } },

  copy: { label: 'Copiar', icon: 'copy', group: 'Editar', run: c => clipSet('copy', sel(c)) },
  cut: { label: 'Cortar', icon: 'cut', group: 'Editar', run: c => clipSet('cut', sel(c)) },
  paste: { label: 'Pegar', icon: 'paste', group: 'Editar', run: c => pasteInto(P(c).dir) },
  duplicate: { label: 'Duplicar', icon: 'layers', group: 'Editar', run: c => { const s = sel(c); if (s.length) opTransfer(s, s[0].parent, 'copy'); } },
  rename: { label: 'Renombrar', icon: 'rename', group: 'Editar', run: c => { const p = P(c), s = p.targets(); if (s.length === 1) Rename.start(p, s[0]); else if (s.length > 1) BulkRename.open(p, s); } },
  bulkRename: { label: 'Renombrado masivo…', icon: 'rename', group: 'Editar', alias: 'renombrar varios lote', run: c => { const p = P(c); const s = p.targets(); BulkRename.open(p, s.length > 1 ? s : p.tab.items.filter(n => n.kind === 'file')); } },
  del: { label: 'Mover a la papelera', icon: 'trash', group: 'Editar', alias: 'borrar eliminar suprimir', run: c => opDelete(sel(c), false) },
  delPerm: { label: 'Eliminar definitivamente', icon: 'trash', group: 'Editar', run: c => opDelete(sel(c), true) },
  restore: { label: 'Restaurar de la papelera', icon: 'restore', group: 'Editar', when: () => { const d = P().dir; return d && d.inTrash(); }, run: c => opRestore(sel(c)) },
  emptyTrash: { label: 'Vaciar papelera', icon: 'trash', group: 'Editar', run: c => { const m = mountOf(P(c).tab.m); if (m) opEmptyTrash(m); } },
  openTrash: { label: 'Abrir papelera', icon: 'trash', group: 'Navegar', run: c => { const p = P(c), m = mountOf(p.tab.m); if (NATIVE && (!m || ['native', 'systrash', 'zip'].includes(m.kind))) p.navigate('papelera', []); else p.navigate(p.tab.m, [TRASH]); } },
  goPath: { label: 'Ir a una ruta…', icon: 'link', group: 'Navegar', when: () => NATIVE, run: async c => { const v = await promptDlg('Ir a una ruta', KNOWN.home || '', 'Admite C:\\…, rutas de red \\\\servidor\\recurso y ~ para tu carpeta personal'); if (v) goToPath(v, P(c)).catch(e => toast(e.message || String(e), { type: 'error' })); } },
  openExternal: { label: 'Abrir con su programa', icon: 'open', group: 'Archivo', when: () => NATIVE, run: c => sel(c).filter(n => n.mount.kind === 'native').slice(0, 20).forEach(sysOpen) },
  reveal: { label: 'Mostrar en el Explorador de Windows', icon: 'folder', group: 'Archivo', when: () => NATIVE, run: c => { const n = sel(c)[0] || P(c).dir; if (n && n.mount.kind === 'native') sysReveal(n); } },
  terminal: { label: 'Abrir terminal aquí', icon: 'terminal', group: 'Archivo', when: () => NATIVE, run: c => { const d = P(c).dir; if (d && d.mount.kind === 'native') sysTerminal(d); } },
  compress: { label: 'Comprimir en ZIP', icon: 'zip', group: 'Archivo', when: () => NATIVE, run: c => opCompress(sel(c)) },
  extract: { label: 'Extraer ZIP aquí', icon: 'extract', group: 'Archivo', when: () => NATIVE, run: c => sel(c).filter(n => n.ext === 'zip' && n.mount.kind === 'native').forEach(opExtract) },
  undo: { label: 'Deshacer', icon: 'undo', group: 'Editar', run: () => undo() },
  redo: { label: 'Rehacer', icon: 'redo', group: 'Editar', run: () => redo() },
  newFolder: { label: 'Nueva carpeta', icon: 'folderPlus', group: 'Crear', top: true, run: c => newFolderIn(P(c)) },
  newFile: { label: 'Nuevo documento de texto', icon: 'filePlus', group: 'Crear', run: c => newItems(P(c))[2]?.run() },
  newMenu: { label: 'Nuevo…', icon: 'plus', group: 'Crear', run: c => { const its = newItems(P(c)); if (c && c.el) showMenuAt(c.el, its); else Menu.show(innerWidth / 2 - 100, 120, its); } },

  selectAll: { label: 'Seleccionar todo', group: 'Selección', run: c => { const p = P(c); p.setSel(p.tab.items.map(n => n.key)); } },
  selectNone: { label: 'Quitar selección', group: 'Selección', run: c => P(c).setSel([]) },
  invertSel: { label: 'Invertir selección', group: 'Selección', run: c => { const p = P(c), t = p.tab; p.setSel(t.items.filter(n => !t.sel.has(n.key)).map(n => n.key)); } },
  selectPattern: { label: 'Seleccionar por patrón…', group: 'Selección', alias: 'filtro coincidencia', run: async c => { const p = P(c); const q = await promptDlg('Seleccionar por patrón', '', 'Ejemplos: ext:jpg · tam:>1mb · mod:<7d · *.pdf · /^foto/'); const f = q && parseFilter(q); if (f) p.setSel(p.tab.items.filter(f).map(n => n.key)); } },

  quicklook: { label: 'Vista rápida', icon: 'eye', group: 'Archivo', run: c => { const p = P(c), n = p.focusNode() || p.targets()[0]; if (n) QuickLook.open(p, n); } },
  properties: { label: 'Propiedades', icon: 'info', group: 'Archivo', run: c => { const p = P(c), s = p.targets(); Properties.open(s.length ? s : p.dir ? [p.dir] : []); } },
  copyPath: { label: 'Copiar ruta', icon: 'link', group: 'Archivo', run: c => { const p = P(c), s = p.targets(); copyPaths(s.length ? s : p.dir ? [p.dir] : []); } },
  addFav: { label: 'Añadir carpeta a favoritos', icon: 'star', group: 'Archivo', run: c => { const p = P(c), f = p.focusNode(); addFav(f && f.kind === 'dir' && p.tab.sel.size ? f : p.dir); } },
  addShelf: { label: 'Añadir al estante', icon: 'shelf', group: 'Archivo', run: c => Shelf.add(sel(c)) },
  space: { label: 'Analizar espacio', icon: 'pie', group: 'Herramientas', top: true, alias: 'tamaño ocupa disco treemap', run: c => { const p = P(c), f = p.focusNode(); Space.open(f && f.kind === 'dir' && p.tab.sel.size === 1 ? f : p.dir, p); } },
  find: { label: 'Filtrar esta carpeta', icon: 'search', group: 'Buscar', run: c => { const p = P(c); p.fin.focus(); p.fin.select(); } },
  deepFind: { label: 'Buscar en subcarpetas', icon: 'layers', group: 'Buscar', alias: 'recursivo profundo', run: c => { const p = P(c); if (p.fin.value.trim()) p.deepSearch(p.fin.value); else { p.fin.focus(); toast('Escribe qué buscar y pulsa Ctrl+Enter', { timeout: 2000 }); } } },
  exitSearch: { label: 'Salir de la búsqueda', hidden: true, run: c => P(c).exitSearch() },

  viewDetails: { label: 'Vista: Detalles', icon: 'details', group: 'Vista', run: c => P(c).setView('details') },
  viewList: { label: 'Vista: Lista', icon: 'list', group: 'Vista', run: c => P(c).setView('list') },
  viewGrid: { label: 'Vista: Iconos', icon: 'grid', group: 'Vista', run: c => P(c).setView('grid') },
  viewColumns: { label: 'Vista: Columnas', icon: 'columns', group: 'Vista', run: c => P(c).setView('columns') },
  viewMenu: { label: 'Opciones de vista…', icon: 'sort', group: 'Vista', run: c => { const its = viewItems(P(c)); if (c && c.el) showMenuAt(c.el, its); else Menu.show(innerWidth - 280, 100, its); } },
  itemMenu: { label: 'Menú del elemento', hidden: true, run: c => { const p = P(c); const r = c && c.el ? c.el.getBoundingClientRect() : { left: innerWidth / 2, top: innerHeight / 2 }; itemMenu(p, p.targets(), r.left, r.top - 300); } },
  zoomIn: { label: 'Iconos más grandes', icon: 'plus', group: 'Vista', run: () => zoomGrid(16) },
  zoomOut: { label: 'Iconos más pequeños', group: 'Vista', run: () => zoomGrid(-16) },
  toggleHidden: { label: () => S.config.showHidden ? 'Ocultar archivos ocultos' : 'Mostrar archivos ocultos', icon: 'eyeoff', group: 'Vista', run: () => { S.config.showHidden = !S.config.showHidden; saveConfig(); rerenderAll(true); toast(S.config.showHidden ? 'Mostrando ocultos' : 'Ocultos escondidos', { timeout: 1200 }); } },
  toggleExt: { label: () => S.config.showExt ? 'Ocultar extensiones' : 'Mostrar extensiones', group: 'Vista', run: () => { S.config.showExt = !S.config.showExt; saveConfig(); rerenderAll(); } },
  toggleSide: { label: 'Mostrar/ocultar barra lateral', icon: 'sidebar', group: 'Paneles', run: () => { if (document.body.classList.contains('narrow')) return Layout.toggleDrawer(); S.config.sidebar = !S.config.sidebar; saveConfig(); Layout.apply(); } },
  closeDrawer: { label: 'Cerrar menú', hidden: true, run: () => Layout.toggleDrawer(false) },
  togglePreview: { label: 'Mostrar/ocultar vista previa', icon: 'preview', group: 'Paneles', run: () => { S.config.preview = !S.config.preview; saveConfig(); Layout.apply(); } },
  toggleDual: { label: 'Panel doble', icon: 'split', group: 'Paneles', top: true, alias: 'dividir dos paneles comandante', run: () => { S.config.dual = !S.config.dual; saveConfig(); Layout.apply(); const o = S.panes[1]; if (S.config.dual && !o.tab.dir) o.load(); } },
  toggleShelf: { label: 'Mostrar/ocultar estante', icon: 'shelf', group: 'Paneles', run: () => { S.config.shelf = !S.config.shelf; saveConfig(); Layout.apply(); } },
  sortName: { label: 'Ordenar por nombre', icon: 'sort', group: 'Vista', run: c => setSortAct(c, 'name', 1) },
  sortDate: { label: 'Ordenar por fecha (recientes primero)', icon: 'sort', group: 'Vista', run: c => setSortAct(c, 'mtime', -1) },
  sortSize: { label: 'Ordenar por tamaño (grandes primero)', icon: 'sort', group: 'Vista', run: c => setSortAct(c, 'size', -1) },
  sortType: { label: 'Ordenar por tipo', icon: 'sort', group: 'Vista', run: c => setSortAct(c, 'type', 1) },
  groupNone: { label: 'Agrupar: ninguno', icon: 'group', group: 'Vista', run: c => setGroupAct(c, 'none') },
  groupType: { label: 'Agrupar por tipo', icon: 'group', group: 'Vista', run: c => setGroupAct(c, 'type') },
  groupDate: { label: 'Agrupar por fecha', icon: 'group', group: 'Vista', run: c => setGroupAct(c, 'mtime') },
  groupSize: { label: 'Agrupar por tamaño', icon: 'group', group: 'Vista', run: c => setGroupAct(c, 'size') },
  help: { label: 'Ayuda y atajos', icon: 'info', group: 'General', alias: 'leeme guia', run: () => Settings.open('keys') },
};
function setSortAct(c, k, d) { const p = P(c); p.tab.sort = [{ k, d }]; p.rebuild(); saveSession(); }
function setGroupAct(c, g) { const p = P(c); p.tab.group = g; p.tab.collapsed = new Set(); p.rebuild(); saveSession(); }
function runAction(id, ctx = {}) {
  const a = ACTIONS[id]; if (!a) return;
  if (a.when && !a.when()) return;
  Menu.close();
  try { const r = a.run(ctx); if (r && r.catch) r.catch(e => toast(e.message || String(e), { type: 'error' })); }
  catch (e) { console.error(e); toast(e.message || String(e), { type: 'error' }); }
}

function rerenderAll(structural) {
  for (const p of S.panes) {
    if (structural) for (const t of p.tabs) { if (t.dir) { t.dir._sig = null; t.dir._colSig = null; } }
    if (p.tab && (p.tab.dir || p.tab.search)) { p.sc.dataset.mode = ''; p.rebuild(); }
    p.renderTabs();
  }
  Sidebar.render(); Status.render(); Preview.update(true); MobileBar.render(); Shelf.render();
}

/* ---------- Ubicaciones ---------- */
async function openFolder() {
  if (HAS_FSA) {
    try { const h = await showDirectoryPicker({ mode: 'readwrite', id: 'mundo' }); await addDiskMount(h); }
    catch (e) { if (e.name !== 'AbortError') toast(e.message || String(e), { type: 'error' }); }
    return;
  }
  const inp = document.createElement('input'); inp.type = 'file'; inp.webkitdirectory = true; inp.multiple = true;
  inp.onchange = () => {
    const m = mountFromFileList([...inp.files]); if (!m) return;
    Sidebar.render(); S.panes[S.active].navigate(m.id, []);
    toast(`«${m.name}» importada en memoria: los cambios no se guardan en el disco`, { timeout: 6000 });
  };
  inp.click();
}
async function addDiskMount(h) {
  for (const m of S.mounts.values()) {
    if (m.kind === 'disk') { try { if (await m.root.handle.isSameEntry(h)) { await checkPerm(m, true); Sidebar.render(); S.panes[S.active].navigate(m.id, []); return m; } } catch { } }
  }
  const id = 'd' + uid(), name = h.name || 'Carpeta del equipo';
  const m = addMount({ id, name, kind: 'disk', handle: h, backend: DiskBackend, granted: true });
  try { await idb.put({ id, name, handle: h }); } catch { }
  Sidebar.render(); S.panes[S.active].navigate(id, []);
  toast(`«${name}» conectada. Mundo la recordará la próxima vez.`);
  return m;
}
async function grantMount(m) {
  if (await checkPerm(m, true)) {
    Sidebar.render();
    for (const p of S.panes) if (p.tab && p.tab.m === m.id) p.load();
    else if (p.tab) { /* nada */ }
    if (!S.panes.some(p => p.tab && p.tab.m === m.id)) S.panes[S.active].navigate(m.id, []);
  } else toast('Permiso denegado', { type: 'error' });
}
async function removeMount(m) {
  if (m.kind !== 'zip' && !await confirmDlg('Quitar de Mundo', `«${m.name}» dejará de aparecer en Mundo. No se borra nada del disco.`, 'Quitar')) return;
  const back = m.kind === 'zip' && m.src && locate(m.src);
  S.mounts.delete(m.id);
  try { await idb.del(m.id); } catch { }
  for (const p of S.panes) {
    p.tabs = p.tabs.filter(t => t.m !== m.id);
    if (!p.tabs.length) p.tabs.push(back ? newTab(back.m.id, back.path.slice(0, -1)) : newTab(S.mounts.has('demo') ? 'demo' : S.mounts.keys().next().value, []));
    p.cur = clamp(p.cur, 0, p.tabs.length - 1); p.switchTab(p.cur, true);
  }
  S.favs = (S.favs || []).filter(f => f.m !== m.id); S.recent = S.recent.filter(r => r.m !== m.id); saveMisc();
  Sidebar.render();
}
