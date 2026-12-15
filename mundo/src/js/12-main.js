/* ============================================================
   12 · Arranque y teclado global
   ============================================================ */
const LOGO = `<svg viewBox="0 0 1024 1024" class="logo-svg" aria-hidden="true"> <defs> <linearGradient id="lg-bg" x1="0" y1="0" x2="0" y2="1"> <stop offset="0" stop-color="#2a2b33"/><stop offset="1" stop-color="#101114"/> </linearGradient> <radialGradient id="lg-glow" cx="50%" cy="36%" r="58%"> <stop offset="0" stop-color="#ff7a45" stop-opacity=".42"/><stop offset=".6" stop-color="#ff7a45" stop-opacity=".08"/><stop offset="1" stop-color="#ff7a45" stop-opacity="0"/> </radialGradient> <linearGradient id="lg-planet" x1=".25" y1="0" x2=".75" y2="1"> <stop offset="0" stop-color="#fff1cf"/><stop offset=".45" stop-color="#ffc27a"/><stop offset="1" stop-color="#ff8a4c"/> </linearGradient> <radialGradient id="lg-shine" cx="38%" cy="28%" r="45%"> <stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/> </radialGradient> <linearGradient id="lg-back" x1="0" y1="0" x2="0" y2="1"> <stop offset="0" stop-color="#e2582c"/><stop offset="1" stop-color="#9c3516"/> </linearGradient> <linearGradient id="lg-front" x1="0" y1="0" x2="0" y2="1"> <stop offset="0" stop-color="#ff9a5e"/><stop offset=".5" stop-color="#ff7443"/><stop offset="1" stop-color="#e44c27"/> </linearGradient> <linearGradient id="lg-shade" x1="0" y1="0" x2="0" y2="1"> <stop offset="0" stop-color="#7a2a10" stop-opacity="0"/><stop offset="1" stop-color="#7a2a10" stop-opacity=".45"/> </linearGradient> <linearGradient id="lg-ring" x1="0" y1="0" x2="1" y2="0"> <stop offset="0" stop-color="#ffe1b5"/><stop offset=".5" stop-color="#fff4e0"/><stop offset="1" stop-color="#ffd09a"/> </linearGradient> <clipPath id="lg-pc"><circle cx="512" cy="468" r="212"/></clipPath> </defs> <rect x="32" y="32" width="960" height="960" rx="236" fill="url(#lg-bg)"/> <rect x="32" y="32" width="960" height="960" rx="236" fill="url(#lg-glow)"/> <rect x="34" y="34" width="956" height="956" rx="234" fill="none" stroke="#fff" stroke-opacity=".08" stroke-width="4"/> <g transform="translate(0 -14)"> <!-- trasera de la carpeta --> <path d="M190 412c0-35 28-63 63-63h141c19 0 37 8 49 23l27 32h301c35 0 63 28 63 63v318H190z" fill="url(#lg-back)"/> <!-- anillo (mitad trasera) --> <g transform="rotate(-16 512 468)"> <path d="M222 468a290 64 0 0 1 580 0" fill="none" stroke="#ffcf96" stroke-opacity=".55" stroke-width="16" stroke-linecap="round"/> </g> <!-- planeta --> <circle cx="512" cy="468" r="212" fill="url(#lg-planet)"/> <g clip-path="url(#lg-pc)" fill="none" stroke="#d2552b" stroke-opacity=".4" stroke-width="10" stroke-linecap="round"> <ellipse cx="512" cy="468" rx="96" ry="212"/> <path d="M512 250v440"/> <ellipse cx="512" cy="468" rx="212" ry="56"/> <ellipse cx="512" cy="356" rx="170" ry="34"/> </g> <circle cx="512" cy="468" r="212" fill="url(#lg-shine)"/> <rect x="190" y="470" width="644" height="70" fill="url(#lg-shade)" clip-path="url(#lg-pc)"/> <!-- anillo (mitad delantera) --> <g transform="rotate(-16 512 468)"> <path d="M222 468a290 64 0 0 0 580 0" fill="none" stroke="url(#lg-ring)" stroke-width="16" stroke-linecap="round"/> </g> <circle cx="802" cy="214" r="10" fill="#ffe2b8"/> <path d="M770 150l9 26 26 9-26 9-9 26-9-26-26-9 26-9z" fill="#ffe9c9"/> <!-- frente de la carpeta --> <path d="M168 570c0-32 26-58 58-58h572c32 0 58 26 58 58l-20 222c-3 38-35 67-73 67H261c-38 0-70-29-73-67z" fill="url(#lg-front)"/> <path d="M226 516h572c27 0 50 19 56 45" fill="none" stroke="#fff" stroke-opacity=".45" stroke-width="6" stroke-linecap="round"/> </g> </svg>`;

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
    </div>${WinCtl.html()}`;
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

  let home = null;
  if (NATIVE) {
    // App de escritorio: unidades reales del equipo, sin demo
    await mountNative();
    if (S.favs === null || !S.favs.some(f => mountOf(f.m))) S.favs = nativeFavs();
    home = (KNOWN.home && locate(KNOWN.home)) || { m: S.mounts.values().next().value, path: [] };
    const dl = (KNOWN.downloads && locate(KNOWN.downloads)) || home;
    home = { a: home, b: dl };
    Watch.init();
  } else {
  mountDemo();
  setTrashIdx('demo', {});
  if (S.favs === null) S.favs = ['Documentos', 'Imágenes', 'Descargas', 'Código'].map(n => ({ m: 'demo', path: [n], name: n }));
  }
  if (!NATIVE) try {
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
    if (!p.tabs.length) p.tabs = home ? [newTab((i ? home.b : home.a).m.id, (i ? home.b : home.a).path)] : [newTab('demo', i === 0 ? [] : ['Imágenes', 'Viajes'], i === 0 ? undefined : 'grid')];
    p.cur = clamp(sp ? sp.cur || 0 : 0, 0, p.tabs.length - 1);
  });
  S.active = ses && S.config.dual ? clamp(ses.active || 0, 0, 1) : 0;
  S.panes.forEach((p, i) => p.el.classList.toggle('act', i === S.active));

  Sidebar.init(); Status.init(); Shelf.init(); Preview.init(); MobileBar.init(); Layout.gutters();
  Layout.apply(); Sidebar.render(); WinCtl.init();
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
    if (NATIVE) setTimeout(() => toast(`Bienvenido a Mundo · ${prettyKey('Ctrl+K')} para todo, Espacio para vista rápida, F3 para panel doble`, { timeout: 7000 }), 400);
    else setTimeout(() => toast(TOUCH ? 'Bienvenido a Mundo · mantén pulsado un archivo para ver sus opciones' : `Bienvenido a Mundo · pulsa ${prettyKey('Ctrl+K')} para hacerlo todo desde el teclado`, { timeout: 6500 }), 400);
  }
  S.panes[S.active].sc.focus({ preventScroll: true });
  document.body.classList.add('ready');
}
init().catch(e => { console.error(e); document.body.innerHTML = `<pre style="padding:2rem;color:#f66">Mundo no pudo arrancar:\n${esc(e.stack || e)}</pre>`; });
