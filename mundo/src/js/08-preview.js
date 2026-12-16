/* ============================================================
   08 · Vista previa, vista rápida (Espacio) y editor de texto
   ============================================================ */
const TEXT_LIMIT = 600 * 1024;
const KW = new Set(('if else for while do switch case break continue return function const let var class new this import from export default async await try catch finally throw typeof instanceof in of ' +
  'int char float double long short void struct static unsigned signed sizeof include define def elif lambda pass None True False and or not with as yield print self public private protected interface extends implements package null true false fn mut pub use impl match enum type').split(' '));
function highlight(code, ext) {
  const out = []; let i = 0; const n = code.length;
  const hashComment = ['py', 'sh', 'bash', 'yml', 'yaml', 'toml', 'rb', 'ini', 'conf', 'env', 'dockerfile', 'makefile', 'ps1'].includes(ext);
  const isMarkup = ['html', 'htm', 'xml', 'svg', 'vue'].includes(ext);
  while (i < n) {
    const c = code[i], r = code.slice(i, i + 2);
    let m;
    if (isMarkup && c === '<') { m = code.slice(i).match(/^<!--[\s\S]*?-->|^<\/?[\w:-]+|^<!\w+/); if (m) { out.push(`<span class="${m[0].startsWith('<!--') ? 'cm' : 'tk'}">${esc(m[0])}</span>`); i += m[0].length; continue; } }
    if (r === '//' && !isMarkup || (c === '#' && hashComment) || (c === ';' && ext === 'ini')) { const e = code.indexOf('\n', i); const j = e < 0 ? n : e; out.push(`<span class="cm">${esc(code.slice(i, j))}</span>`); i = j; continue; }
    if (r === '/*') { const e = code.indexOf('*/', i + 2); const j = e < 0 ? n : e + 2; out.push(`<span class="cm">${esc(code.slice(i, j))}</span>`); i = j; continue; }
    if (c === '"' || c === "'" || c === '`') { let j = i + 1; while (j < n && code[j] !== c && code[j] !== '\n') { if (code[j] === '\\') j++; j++; } j = Math.min(n, j + 1); out.push(`<span class="st">${esc(code.slice(i, j))}</span>`); i = j; continue; }
    if (/[0-9]/.test(c) && !/[\w]/.test(code[i - 1] || '')) { m = code.slice(i).match(/^(0x[\da-f]+|\d+(\.\d+)?)/i); out.push(`<span class="nu">${m[0]}</span>`); i += m[0].length; continue; }
    if (/[A-Za-z_$@]/.test(c)) {
      m = code.slice(i).match(/^[@$\w-]+/); let w = m[0]; if (!/^[\w$@]+$/.test(w)) w = w.match(/^[@$\w]+/)[0];
      if (KW.has(w)) out.push(`<span class="kw">${w}</span>`);
      else if (code[i + w.length] === '(') out.push(`<span class="fn">${esc(w)}</span>`);
      else if ((ext === 'json' || ext === 'yml' || ext === 'yaml') && /^\s*:/.test(code.slice(i + w.length))) out.push(`<span class="ky">${esc(w)}</span>`);
      else out.push(esc(w));
      i += w.length; continue;
    }
    if (c === '#' && ['c', 'h', 'cpp', 'hpp'].includes(ext)) { const e = code.indexOf('\n', i); const j = e < 0 ? n : e; out.push(`<span class="pp">${esc(code.slice(i, j))}</span>`); i = j; continue; }
    out.push(esc(c)); i++;
  }
  return out.join('');
}
function mdInline(s) {
  return esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\*([^*]+)\*/g, '<i>$1</i>')
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
}
function markdown(src) {
  const lines = src.split('\n'), out = []; let list = null, code = null;
  const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const l of lines) {
    if (code !== null) { if (/^```/.test(l)) { out.push(`<pre class="code">${esc(code)}</pre>`); code = null; } else code += l + '\n'; continue; }
    if (/^```/.test(l)) { close(); code = ''; continue; }
    let m;
    if ((m = l.match(/^(#{1,6})\s+(.*)/))) { close(); out.push(`<h${m[1].length}>${mdInline(m[2])}</h${m[1].length}>`); }
    else if ((m = l.match(/^\s*[-*+]\s+(.*)/))) { if (list !== 'ul') { close(); out.push('<ul>'); list = 'ul'; } out.push(`<li>${mdInline(m[1])}</li>`); }
    else if ((m = l.match(/^\s*\d+[.)]\s+(.*)/))) { if (list !== 'ol') { close(); out.push('<ol>'); list = 'ol'; } out.push(`<li>${mdInline(m[1])}</li>`); }
    else if ((m = l.match(/^>\s?(.*)/))) { close(); out.push(`<blockquote>${mdInline(m[1])}</blockquote>`); }
    else if (/^\s*(---|\*\*\*)\s*$/.test(l)) { close(); out.push('<hr>'); }
    else if (!l.trim()) close();
    else { close(); out.push(`<p>${mdInline(l)}</p>`); }
  }
  close(); if (code !== null) out.push(`<pre class="code">${esc(code)}</pre>`);
  return `<div class="md">${out.join('')}</div>`;
}
function csvTable(src, ext) {
  const first = src.split('\n')[0] || '';
  const sep = ext === 'tsv' ? '\t' : [';', ',', '\t', '|'].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows = src.split(/\r?\n/).filter(Boolean).slice(0, 300).map(r => r.split(sep));
  return `<div class="csv"><table>${rows.map((r, i) => `<tr>${r.map(c => i ? `<td>${esc(c)}</td>` : `<th>${esc(c)}</th>`).join('')}</tr>`).join('')}</table></div>`;
}
async function isTextFile(node, file) {
  if (['code', 'text'].includes(node.cat) || node.ext === 'svg') return true;
  if ((node.size ?? file.size) > TEXT_LIMIT * 4 && !['code', 'text'].includes(node.cat)) return false;
  const head = new Uint8Array(await file.slice(0, 2048).arrayBuffer());
  if (!head.length) return true;
  let bad = 0; for (const b of head) { if (b === 0) return false; if (b < 9 || (b > 13 && b < 32)) bad++; }
  return bad / head.length < .02;
}

/* Renderiza el contenido de un archivo en un contenedor */
async function renderContent(node, box, { big = false, token, urls } = {}) {
  const be = node.mount.backend, e = node.ext;
  // en la app de escritorio, imágenes, vídeo, audio y PDF se leen directamente del disco (sin cargarlos en memoria)
  const direct = be.url && (PREVIEW_IMG.has(e) || PREVIEW_VID.has(e) || PREVIEW_AUD.has(e) || e === 'pdf');
  const f = direct ? { size: node.size || 1, type: mimeOf(node.name) } : await be.file(node, be.url ? TEXT_LIMIT * 4 : 0);
  if (token && token.dead) return;
  const url = () => { if (direct) return be.url(node); const u = URL.createObjectURL(f.type ? f : new Blob([f], { type: mimeOf(node.name) })); urls.push(u); return u; };
  const fullSize = node.size ?? f.size;
  if (PREVIEW_IMG.has(e)) {
    const u = url();
    box.innerHTML = `<div class="pv-img${big ? ' big' : ''}"><img src="${u}" alt=""></div>`;
    const img = $('img', box); img.onload = () => { const d = $('[data-dim]', box.closest('.pv, .ql') || document); if (d) d.textContent = `${img.naturalWidth} × ${img.naturalHeight} px`; };
    return;
  }
  if (PREVIEW_VID.has(e) && f.size) { box.innerHTML = `<video class="pv-media" src="${url()}" controls ${big ? 'autoplay' : ''} playsinline></video>`; return; }
  if (PREVIEW_AUD.has(e) && f.size) { box.innerHTML = `<div class="pv-audio"><div class="wave">${'<i></i>'.repeat(28)}</div><audio src="${url()}" controls ${big ? 'autoplay' : ''}></audio></div>`; return; }
  if (e === 'pdf' && f.size) { box.innerHTML = `<iframe class="pv-pdf" src="${url()}#toolbar=0&view=FitH" title="PDF"></iframe>`; return; }
  if (await isTextFile(node, f)) {
    let text = await f.slice(0, TEXT_LIMIT).text();
    if (token && token.dead) return;
    const cut = fullSize > TEXT_LIMIT ? `<div class="pv-note">Mostrando los primeros ${fmtSize(TEXT_LIMIT)}</div>` : '';
    if (e === 'md' || e === 'markdown') { box.innerHTML = markdown(text) + cut; return; }
    if (e === 'csv' || e === 'tsv') { box.innerHTML = csvTable(text, e) + cut; return; }
    if (e === 'json') { try { text = JSON.stringify(JSON.parse(text), null, 2); } catch { } }
    const lines = text.split('\n').length;
    box.innerHTML = `<pre class="code${big ? ' big' : ''}"><code>${highlight(text, e || 'txt')}</code></pre>${cut}`;
    const pre = $('pre', box); pre.style.setProperty('--gut', String(lines).length + 'ch');
    return;
  }
  box.innerHTML = `<div class="pv-none">${fileIcon(node, 96)}<p>${f.size ? 'Sin vista previa para este tipo de archivo' : 'Archivo vacío o de demostración sin contenido'}</p></div>`;
}

function metaRows(node) {
  const rows = [
    ['Tipo', typeName(node)],
    node.kind === 'file' ? ['Tamaño', node.size != null ? `${fmtSize(node.size)} <span class="dim">(${fmtNum(node.size)} bytes)</span>` : '…'] : ['Tamaño', node.dsize != null ? fmtSize(node.dsize) : `<button class="link" data-pa="calc">Calcular</button>`],
    node.mtime ? ['Modificado', `<span title="${esc(fmtDate(node.mtime, true))}">${esc(fmtDate(node.mtime))}</span>`] : null,
    ['Ubicación', `<span class="mono sm">${esc(node.mount.kind === 'systrash' && node.handle ? node.handle.orig : node.mount.kind === 'native' ? (node.parent ? absPath(node.parent) : node.mount.base) : node.mount.name + (node.parent ? node.parent.pathStr : ''))}</span>`],
    ['', '<span data-dim></span>'],
  ].filter(Boolean);
  return rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
}
function tagPicker(node) {
  const cur = S.tags[node.key] || [];
  return `<div class="tagpick">${Object.entries(TAG_COLORS).map(([c, col]) => `<button class="tg${cur.includes(c) ? ' on' : ''}" data-tag="${c}" style="--c:${col}" title="${esc(S.config.tagNames[c])}"></button>`).join('')}</div>`;
}
function toggleTag(nodes, color) {
  const all = nodes.every(n => (S.tags[n.key] || []).includes(color));
  for (const n of nodes) {
    const cur = new Set(S.tags[n.key] || []);
    all ? cur.delete(color) : cur.add(color);
    if (cur.size) S.tags[n.key] = [...cur]; else delete S.tags[n.key];
  }
  iconCache.clear(); saveMisc(); S.panes.forEach(p => p.rebuild()); Preview.update(true); Sidebar.render();
}

const Preview = {
  el: null, token: null, urls: [], node: null,
  init() {
    this.el = $('#prev');
    this.el.addEventListener('click', e => {
      const t = e.target.closest('[data-tag]'); if (t && this.node) return toggleTag([this.node], t.dataset.tag);
      const a = e.target.closest('[data-pa]'); if (!a || !this.node) return;
      const n = this.node, p = S.panes[S.active];
      switch (a.dataset.pa) {
        case 'ql': QuickLook.open(p, n); break;
        case 'edit': QuickLook.open(p, n, true); break;
        case 'open': openInBrowser(n); break;
        case 'reveal': if (n.mount.kind === 'native') sysReveal(n); break;
        case 'dl': downloadNode(n); break;
        case 'calc': calcSize(n); break;
        case 'go': p.open(n); break;
        case 'close': runAction('togglePreview'); break;
      }
    });
  },
  refreshSoon: debounce(() => Preview.update(true), 250),
  update(force) {
    if (!this.el || !S.config.preview || document.body.classList.contains('narrow')) return;
    const p = S.panes[S.active]; if (!p || !p.tab) return;
    const t = p.tab;
    const n = p.focusNode() || (t.sel.size === 0 ? t.dir : null);
    const multi = t.sel.size > 1;
    const sig = multi ? 'multi' + t.sel.size : n ? n.key + n.size + n.mtime + n.dsize + (S.tags[n.key] || []).join() : '';
    if (!force && sig === this.sig) return;
    clearTimeout(this.tm);
    this.tm = setTimeout(() => this.show(multi ? p.selected() : n, sig), force ? 0 : 60);
  },
  clear() { if (this.token) this.token.dead = true; this.urls.forEach(u => URL.revokeObjectURL(u)); this.urls = []; },
  async show(n, sig) {
    const keepContent = !Array.isArray(n) && n && this.node === n && this.sig && this.sig.startsWith(n.key);
    this.sig = sig;
    const el = this.el;
    if (!n) { this.clear(); this.node = null; el.innerHTML = `<div class="pv-empty">${ic('eye')}<p>Selecciona algo para verlo aquí</p></div>`; return; }
    if (Array.isArray(n)) {
      this.clear(); this.node = null;
      const total = n.reduce((s, x) => s + (x.kind === 'file' ? x.size || 0 : x.dsize || 0), 0);
      const byCat = {}; n.forEach(x => byCat[x.cat] = (byCat[x.cat] || 0) + 1);
      el.innerHTML = `<div class="pv"><div class="pv-stack">${n.slice(0, 5).map((x, i) => `<span style="--i:${i}">${fileIcon(x, 64)}</span>`).join('')}</div>
        <h2>${plural(n.length, 'elemento', 'elementos')}</h2><p class="dim">${fmtSize(total)} en total</p>
        <div class="catbar">${Object.entries(byCat).map(([c, k]) => `<i style="flex:${k};background:${CAT_INFO[c].color}" title="${CAT_INFO[c].label}: ${k}"></i>`).join('')}</div>
        <ul class="catlist">${Object.entries(byCat).map(([c, k]) => `<li><i style="background:${CAT_INFO[c].color}"></i>${c === 'dir' ? 'Carpetas' : CAT_INFO[c].label}<b>${k}</b></li>`).join('')}</ul>
        ${tagPicker({ key: '__multi' }).replace('tagpick', 'tagpick multi')}</div>`;
      $$('.tagpick.multi [data-tag]', el).forEach(b => b.onclick = ev => { ev.stopPropagation(); toggleTag(n, b.dataset.tag); });
      return;
    }
    this.node = n;
    if (n.kind === 'file' && !n.metaOk) metaOf(n).then(() => this.update(true));
    const isText = ['code', 'text'].includes(n.cat);
    const head = `<div class="pv-head"><div class="pv-ico">${fileIcon(n, 48)}</div><div class="pv-title"><h2 title="${esc(n.name)}">${esc(n.parent ? n.name : n.mount.name)}</h2><p class="dim">${typeName(n)}</p></div></div>`;
    const acts = n.kind === 'file'
      ? `<div class="pv-acts"><button class="pill" data-pa="ql">${ic('eye')}Vista rápida</button>${isText && !n.mount.readonly ? `<button class="pill" data-pa="edit">${ic('rename')}Editar</button>` : ''}<button class="pill" data-pa="open" title="${NATIVE ? 'Abrir con su programa' : 'Abrir con el visor del navegador'}">${ic('open')}</button>${NATIVE ? `<button class="pill" data-pa="reveal" title="Mostrar en el Explorador de Windows">${ic('folder')}</button>` : `<button class="pill" data-pa="dl" title="Descargar una copia">${ic('download')}</button>`}</div>`
      : '';
    if (keepContent && $('.pv-body', el)) {
      $('.pv-headwrap', el).innerHTML = head; $('.pv-meta', el).innerHTML = metaRows(n); $('.pv-tags', el).innerHTML = tagPicker(n);
      return;
    }
    this.clear();
    const token = this.token = {};
    el.innerHTML = `<div class="pv"><div class="pv-headwrap">${head}</div>${acts}<div class="pv-body"></div><dl class="pv-meta">${metaRows(n)}</dl><div class="pv-tags">${tagPicker(n)}</div></div>`;
    const body = $('.pv-body', el);
    if (n.kind === 'dir') {
      try {
        const kids = await ensureChildren(n);
        if (token.dead) return;
        const vis = visibleSorted(n);
        const byCat = {}; vis.forEach(x => byCat[x.cat] = (byCat[x.cat] || 0) + 1);
        const imgs = vis.filter(k => PREVIEW_IMG.has(k.ext)).slice(0, 6);
        body.innerHTML = `<div class="pv-dir"><p><b>${fmtNum(vis.length)}</b> elementos${kids.length > vis.length ? ` <span class="dim">(+${kids.length - vis.length} ocultos)</span>` : ''}</p>
          ${vis.length ? `<div class="catbar">${Object.entries(byCat).map(([c, k]) => `<i style="flex:${k};background:${CAT_INFO[c].color}" title="${CAT_INFO[c].label}: ${k}"></i>`).join('')}</div>` : ''}
          ${imgs.length && S.config.thumbs ? `<div class="pv-mosaic">${imgs.map(k => `<span data-k="${esc(k.key)}">${fileIcon(k, 40)}</span>`).join('')}</div>` : ''}
          <ul class="pv-kids">${vis.slice(0, 8).map(k => `<li>${fileIcon(k, 16)}<span>${esc(k.name)}</span></li>`).join('')}${vis.length > 8 ? `<li class="dim">y ${fmtNum(vis.length - 8)} más…</li>` : ''}</ul></div>`;
        imgs.forEach(async k => { await Thumbs.make(k); const th = Thumbs.cache.get(Thumbs.k(k)); const s = $(`[data-k="${CSS.escape(k.key)}"]`, body); if (s && th && th.url && !token.dead) s.innerHTML = `<img src="${th.url}" alt="">`; });
      } catch (e) { body.innerHTML = `<p class="dim">${esc(e.message)}</p>`; }
      return;
    }
    body.innerHTML = '<div class="pv-loading"><div class="spin"></div></div>';
    try { await renderContent(n, body, { token, urls: this.urls }); } catch (e) { if (!token.dead) body.innerHTML = `<p class="dim">No se pudo leer: ${esc(e.message)}</p>`; }
  },
};

/* ---------- Vista rápida ---------- */
const QuickLook = {
  el: null, pane: null, node: null, urls: [], token: null, editing: false,
  open(pane, node, edit = false) {
    this.pane = pane; this.node = node; this.editing = edit;
    if (!this.el) {
      this.el = el(`<div class="ovl ql-ovl"><div class="ql"><div class="ql-bar"><div class="ql-t"></div><div class="ql-acts"></div><button class="btn" data-q="close" title="Cerrar (Esc)">${ic('close')}</button></div><div class="ql-body"></div><button class="ql-nav prev" data-q="prev" title="Anterior (←)">${ic('back')}</button><button class="ql-nav next" data-q="next" title="Siguiente (→)">${ic('fwd')}</button></div></div>`);
      this.el.addEventListener('mousedown', e => { if (e.target === this.el) this.close(); });
      this.el.addEventListener('click', e => {
        const b = e.target.closest('[data-q]'); if (!b) return;
        const a = b.dataset.q;
        if (a === 'close') this.close(); else if (a === 'prev') this.step(-1); else if (a === 'next') this.step(1);
        else if (a === 'edit') { this.editing = true; this.render(); } else if (a === 'save') this.save();
        else if (a === 'open') openInBrowser(this.node); else if (a === 'dl') downloadNode(this.node);
        else if (a === 'view') { this.editing = false; this.render(); }
      });
    }
    document.body.appendChild(this.el); Modal.push(this);
    this.render();
  },
  key(e) {
    if (this.editing) { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); this.save(); return true; } if (e.key === 'Escape') { this.editing = false; this.render(); return true; } return false; }
    if (e.key === 'Escape' || e.key === ' ') { this.close(); return true; }
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { this.step(1); return true; }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { this.step(-1); return true; }
    if (e.key.toLowerCase() === 'e' && ['code', 'text'].includes(this.node.cat)) { this.editing = true; this.render(); return true; }
    if (e.key === 'Enter' && this.node.kind === 'dir') { const n = this.node; this.close(); this.pane.open(n); return true; }
    return false;
  },
  step(d) {
    const t = this.pane.tab, i = t.idx.get(this.node.key); if (i == null) return;
    const ni = i + d; if (ni < 0 || ni >= t.items.length) return;
    this.pane.moveFocus(ni); this.node = t.items[ni]; this.editing = false; this.render();
  },
  async render() {
    if (this.token) this.token.dead = true; this.urls.forEach(u => URL.revokeObjectURL(u)); this.urls = [];
    const n = this.node, token = this.token = {};
    const t = this.pane.tab, i = t.idx.get(n.key);
    $('.ql-t', this.el).innerHTML = `${fileIcon(n, 20)}<b>${esc(n.name)}</b><span class="dim">${n.kind === 'file' ? fmtSize(n.size) : 'Carpeta'} · ${i != null ? `${i + 1} de ${fmtNum(t.items.length)}` : ''}</span><span class="dim" data-dim></span>`;
    const isText = ['code', 'text'].includes(n.cat) || n.ext === 'svg';
    $('.ql-acts', this.el).innerHTML = n.kind === 'file' ? (this.editing
      ? `<button class="pill" data-q="view">${ic('eye')}Ver</button><button class="pill acc" data-q="save">${ic('check')}Guardar <kbd>Ctrl+S</kbd></button>`
      : `${isText && !n.mount.readonly ? `<button class="pill" data-q="edit">${ic('rename')}Editar <kbd>E</kbd></button>` : ''}<button class="pill" data-q="open">${ic('open')}${NATIVE ? 'Abrir con su programa' : 'Abrir en el navegador'}</button>${NATIVE ? '' : `<button class="pill" data-q="dl">${ic('download')}</button>`}`) : '';
    const body = $('.ql-body', this.el);
    body.innerHTML = '<div class="pv-loading"><div class="spin"></div></div>';
    if (n.kind === 'dir') {
      const kids = await ensureChildren(n); if (token.dead) return;
      body.innerHTML = `<div class="ql-dir">${kids.filter(k => S.config.showHidden || !k.hidden).slice(0, 200).map(k => `<div class="qd">${fileIcon(k, 48)}<span>${esc(k.name)}</span></div>`).join('')}</div>`;
      return;
    }
    if (this.editing) {
      const f = await n.mount.backend.file(n); const text = await f.text(); if (token.dead) return;
      body.innerHTML = `<textarea class="editor" spellcheck="false"></textarea>`;
      const ta = $('textarea', body); ta.value = text; ta.focus();
      ta.addEventListener('keydown', e => { if (e.key === 'Tab') { e.preventDefault(); const s = ta.selectionStart; ta.setRangeText('  ', s, ta.selectionEnd, 'end'); } });
      return;
    }
    try { await renderContent(n, body, { big: true, token, urls: this.urls }); } catch (e) { body.innerHTML = `<p class="dim">${esc(e.message)}</p>`; }
  },
  async save() { const ta = $('.editor', this.el); if (!ta) return; await opSaveText(this.node, ta.value); },
  close() { if (this.token) this.token.dead = true; this.urls.forEach(u => URL.revokeObjectURL(u)); this.urls = []; this.el.remove(); Modal.pop(this); this.pane && this.pane.sc.focus({ preventScroll: true }); },
};

async function openFile(node, pane) {
  if (node.mount.kind === 'native') {
    if (node.ext === 'zip') return openZip(node, pane);
    if (S.config.nativeOpen !== 'quicklook') return sysOpen(node);
    return QuickLook.open(pane, node);
  }
  if (NATIVE) return QuickLook.open(pane, node);
  const mode = S.config.openFile;
  if (mode === 'browser') return openInBrowser(node);
  if (mode === 'download') return downloadNode(node);
  QuickLook.open(pane, node);
}
async function openInBrowser(node) {
  if (node.mount.kind === 'native') return sysOpen(node);
  if (NATIVE) return QuickLook.open(S.panes[S.active], node);
  const w = window.open('', '_blank');
  const f = await node.mount.backend.file(node);
  const u = URL.createObjectURL(f.type ? f : new Blob([f], { type: mimeOf(node.name) || 'text/plain' }));
  if (w) w.location = u; else location.assign(u);
  setTimeout(() => URL.revokeObjectURL(u), 60000);
}
async function downloadNode(node) {
  if (node.kind === 'dir') return toast('Para descargar carpetas, ábrelas y selecciona los archivos');
  const f = await node.mount.backend.file(node);
  const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = node.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function calcSize(n) {
  const token = {};
  toast(`Calculando el tamaño de «${n.title}»…`, { timeout: 1500 });
  const r = await dirSize(n, null, token);
  S.panes.forEach(p => p.draw()); Preview.update(true);
  toast(`«${n.title}»: ${fmtSize(r.total)} · ${plural(r.files, 'archivo', 'archivos')} · ${plural(r.dirs, 'carpeta', 'carpetas')}`);
}
