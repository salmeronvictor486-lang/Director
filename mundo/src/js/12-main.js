/* ============================================================
   12 · Arranque y teclado global
   ============================================================ */
const LOGO = `<svg viewBox="0 0 32 32" class="logo-svg" aria-hidden="true"><circle cx="16" cy="16" r="14" fill="var(--accent)"/><g fill="none" stroke="var(--accent-fg)" stroke-width="1.8" stroke-linecap="round"><ellipse cx="16" cy="16" rx="6" ry="14"/><path d="M3 11.5h26M3 20.5h26M16 2v28"/></g></svg>`;

function renderTop() {
  $('#top').innerHTML = `
    <button class="btn only-narrow" data-a="toggleSide" title="Lugares">${ic('menu')}</button>
    <div class="logo">${LOGO}<span>Mundo</span></div>
    <button class="omni" data-a="palette"><span class="oi">${ic('search')}</span><span class="ot">Buscar acciones, carpetas y archivos…</span><kbd>${prettyKey('Ctrl+K')}</kbd></button>
    <div class="tools">
      <button class="btn hide-sm" data-a="newMenu" title="Nuevo">${ic('plus')}</button>
      <button class="btn hide-sm" data-a="undo" title="Deshacer (Ctrl+Z)">${ic('undo')}</button>
      <span class="vsep hide-sm"></span>
      <button class="btn hide-sm" data-a="toggleSide" title="Barra lateral (Ctrl+B)">${ic('sidebar')}</button>
      <button class="btn hide-sm" data-a="toggleDual" title="Panel doble (F3)">${ic('split')}</button>
      <button class="btn hide-sm" data-a="togglePreview" title="Vista previa (Ctrl+Shift+P)">${ic('preview')}</button>
      <button class="btn hide-sm" data-a="toggleShelf" title="Estante (Ctrl+E)">${ic('shelf')}</button>
      <span class="vsep hide-sm"></span>
      <button class="btn" data-a="settings" title="Ajustes (Ctrl+,)">${ic('settings')}</button>
    </div>`;
  $('#top').addEventListener('click', e => { const a = e.target.closest('[data-a]'); if (a) runAction(a.dataset.a, { el: a, ev: e }); });
}

const GLOBAL_IN_INPUT = new Set(['palette', 'settings', 'toggleDual', 'toggleSide', 'togglePreview', 'toggleShelf', 'newTab', 'closeTab', 'nextTab', 'prevTab', 'deepFind']);
function onKey(e) {
  const top = Modal.top;
  if (top) { if (top.key && top.key(e)) { e.preventDefault(); e.stopPropagation(); } return; }
  if (e.isComposing) return;
  const combo = comboOf(e); if (!combo) return;
  const act = keysMap().get(combo);
  const p = S.panes[S.active];
  const inInput = e.target.matches('input, textarea, select, [contenteditable]');
  if (inInput) { if (act && GLOBAL_IN_INPUT.has(act)) { e.preventDefault(); runAction(act, { pane: p, ev: e }); } return; }
  if (act === 'quicklook' && p.ta) { e.preventDefault(); p.typeAhead(' '); return; }
  if (act === 'switchPane' && !S.config.dual) return;
  if (act) { e.preventDefault(); runAction(act, { pane: p, ev: e }); return; }
  if (p && p.tab && p.key(e)) e.preventDefault();
}

async function init() {
  document.body.innerHTML = `<div id="app"><header id="top"></header><main><aside id="side"></aside><div class="gut" id="g-side"></div><section id="panes"></section><div class="gut" id="g-prev"></div><aside id="prev"></aside><aside id="shelf"></aside></main><footer id="status"></footer><nav id="mbar"></nav></div><div id="toasts"></div><div id="scrim"></div><style id="customcss"></style>`;
  applyTheme();
  renderTop();
  Layout.narrow();
  addEventListener('resize', debounce(() => { Layout.narrow(); }, 80));
  $('#scrim').addEventListener('click', () => Layout.toggleDrawer(false));

  mountDemo();
  setTrashIdx('demo', {});
  if (S.favs === null) S.favs = ['Documentos', 'Imágenes', 'Descargas', 'Código'].map(n => ({ m: 'demo', path: [n], name: n }));
  try {
    for (const r of await idb.all()) {
      const m = addMount({ id: r.id, name: r.name, kind: 'disk', handle: r.handle, backend: DiskBackend, granted: false });
      await checkPerm(m, false);
    }
  } catch { }

  const host = $('#panes');
  S.panes = [new Pane(0), new Pane(1)];
  host.append(S.panes[0].el, el('<div class="gut" id="g-panes" title="Arrastra para ajustar · doble clic para centrar"></div>'), S.panes[1].el);
  const ses = S.config.restoreSession ? store.get('session', null) : null;
  S.panes.forEach((p, i) => {
    const sp = ses && ses.panes && ses.panes[i];
    if (sp && sp.tabs) p.tabs = sp.tabs.filter(t => S.mounts.has(t.m)).map(t => Object.assign(newTab(t.m, t.path || [], t.view), { sort: t.sort && t.sort.length ? t.sort : [{ k: 'name', d: 1 }], group: t.group || 'none' }));
    if (!p.tabs.length) p.tabs = [newTab('demo', i === 0 ? [] : ['Imágenes', 'Viajes'], i === 0 ? undefined : 'grid')];
    p.cur = clamp(sp ? sp.cur || 0 : 0, 0, p.tabs.length - 1);
  });
  S.active = ses && S.config.dual ? clamp(ses.active || 0, 0, 1) : 0;
  S.panes.forEach((p, i) => p.el.classList.toggle('act', i === S.active));

  Sidebar.init(); Status.init(); Shelf.init(); Preview.init(); MobileBar.init(); Layout.gutters();
  Layout.apply(); Sidebar.render();
  document.addEventListener('keydown', onKey);
  // que soltar archivos fuera de un panel no abra el archivo en el navegador
  addEventListener('dragover', e => e.preventDefault());
  addEventListener('drop', e => { e.preventDefault(); endDrag(); });
  addEventListener('beforeunload', () => { saveSession.flush?.(); });

  await S.panes[S.active].load();
  if (S.config.dual) S.panes[S.active ? 0 : 1].load();
  else S.panes[S.active ? 0 : 1].load();

  if (!store.get('seen', false)) {
    store.set('seen', true);
    const p = S.panes[0];
    if (p.tab.m === 'demo' && !p.tab.path.length && !TOUCH) { const k = 'demo:/LEEME.md'; p.setSel([k], k); }
    setTimeout(() => toast(TOUCH ? 'Bienvenido a Mundo · mantén pulsado un archivo para ver sus opciones' : `Bienvenido a Mundo · pulsa ${prettyKey('Ctrl+K')} para hacerlo todo desde el teclado`, { timeout: 6500 }), 400);
  }
  S.panes[S.active].sc.focus({ preventScroll: true });
  document.body.classList.add('ready');
}
init().catch(e => { console.error(e); document.body.innerHTML = `<pre style="padding:2rem;color:#f66">Mundo no pudo arrancar:\n${esc(e.stack || e)}</pre>`; });
