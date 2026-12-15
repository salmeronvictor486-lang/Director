/* ============================================================
   05 · Operaciones de archivo, papelera y deshacer/rehacer
   ============================================================ */
let opChain = Promise.resolve();
function runOp(label, fn) {
  const p = opChain.then(async () => {
    S.progress = { label, done: 0, total: 0 }; Status.render();
    try { return await fn(); }
    catch (e) { console.error(e); toast(`${label}: ${e.message || e}`, { type: 'error' }); }
    finally { S.progress = null; Status.render(); }
  });
  opChain = p.catch(() => { });
  return p;
}
function tick(n = 1) { if (S.progress) { S.progress.done += n; Status.renderSoon(); } }

async function uniqueName(dir, name, kind) {
  const kids = await ensureChildren(dir, false, false);
  const taken = new Set(kids.map(c => c.name.toLowerCase()));
  if (!taken.has(name.toLowerCase())) return name;
  const hasExt = kind === 'file' && extOf(name);
  const b = hasExt ? baseOf(name) : name, e = hasExt ? '.' + extOf(name) : '';
  const m = b.match(/^(.*) \((\d+)\)$/);
  const stem = m ? m[1] : b;
  for (let i = m ? +m[2] + 1 : 2; ; i++) { const n = `${stem} (${i})${e}`; if (!taken.has(n.toLowerCase())) return n; }
}
function validName(name) {
  if (!name || !name.trim()) return 'El nombre no puede estar vacío';
  if (/[\\/:*?"<>|]/.test(name)) return 'No se permiten los caracteres \\ / : * ? " < > |';
  if (/^\.+$/.test(name)) return 'Nombre no válido';
  if (name.length > 255) return 'Nombre demasiado largo';
  return null;
}

async function copyInto(src, destDir, name) {
  const be = destDir.mount.backend;
  if (src.kind === 'file') {
    const f = await src.mount.backend.file(src);
    await be.write(destDir, name, f); tick();
    return;
  }
  if (isAncestor(src, destDir)) throw new Error('No se puede copiar una carpeta dentro de sí misma');
  const h = await be.mkdir(destDir, name);
  const nd = new Node(destDir.mount, destDir, name, 'dir', h); nd.children = [];
  const kids = await ensureChildren(src, false, false);
  for (const k of [...kids]) await copyInto(k, nd, k.name);
  nd.children = null; tick();
}
async function countItems(n) {
  if (n.kind === 'file') return 1;
  let c = 1; for (const k of await ensureChildren(n, false, false)) c += await countItems(k);
  return c;
}

/* Mueve un nodo (renombrar = mover dentro de la misma carpeta) */
async function moveNode(src, destDir, name) {
  if (src.kind === 'dir' && isAncestor(src, destDir)) throw new Error('No se puede mover una carpeta dentro de sí misma');
  const oldKey = src.key, srcParent = src.parent;
  let ok = false;
  if (src.mount === destDir.mount) ok = await src.mount.backend.move(src, destDir, name);
  if (!ok) {
    if (src.mount === destDir.mount && src.parent === destDir && src.name.toLowerCase() === name.toLowerCase() && src.mount.kind === 'disk') {
      // Cambiar solo mayúsculas en disco sin move(): paso intermedio
      const tmp = name + '.~mundo' + uid();
      await copyInto(src, destDir, tmp); await src.mount.backend.remove(src);
      const t = (await ensureChildren(destDir, true, false)).find(c => c.name === tmp);
      await copyInto(t, destDir, name); await t.mount.backend.remove(t);
    } else {
      await copyInto(src, destDir, name);
      await src.mount.backend.remove(src);
    }
  } else tick();
  const newKey = destDir.mount.id === src.mount.id ? (destDir.parent ? destDir.key + '/' + name : destDir.mount.id + ':/' + name) : null;
  if (newKey) remapKeys(oldKey, newKey);
  await refreshDir(srcParent);
  if (destDir !== srcParent) await refreshDir(destDir);
}
async function movePath(m, from, to) {
  const src = await resolve(m, from);
  const dest = await resolve(m, to.slice(0, -1));
  await moveNode(src, dest, to[to.length - 1]);
}

async function refreshDir(dir) {
  if (!dir) return;
  dir.dsize = null;
  for (let p = dir.parent; p; p = p.parent) p.dsize = null;
  if (dir.children || dir.loading) await ensureChildren(dir, true);
  markDirty(dir);
}

/* Etiquetas, favoritos y estante siguen a los archivos al moverlos */
function remapKeys(oldKey, newKey) {
  let touched = false;
  for (const k of Object.keys(S.tags)) {
    if (k === oldKey || k.startsWith(oldKey + '/')) { S.tags[newKey + k.slice(oldKey.length)] = S.tags[k]; delete S.tags[k]; touched = true; }
  }
  const [om, op] = splitKey(oldKey), [nm, np] = splitKey(newKey);
  for (const f of [...(S.favs || []), ...S.shelf]) {
    if (f.m === om && (f.path.join('/') === op.join('/') || f.path.join('/').startsWith(op.join('/') + '/'))) {
      f.path = [...np, ...f.path.slice(op.length)]; f.m = nm; touched = true;
      if (f.name && f.path.length) f.name = f.path[f.path.length - 1];
    }
  }
  if (touched) { saveMisc(); Sidebar.render(); Shelf.render(); }
}
function splitKey(k) { const i = k.indexOf(':'); return [k.slice(0, i), splitPath(k.slice(i + 1))]; }

/* ---------- Papelera propia (deshacer siempre posible) ---------- */
const trashIdx = id => store.get('trash.' + id, {});
function setTrashIdx(id, v) { store.set('trash.' + id, v); }
async function trashDir(m) {
  const kids = await ensureChildren(m.root, false, false);
  let t = kids.find(k => k.name === TRASH && k.kind === 'dir');
  if (!t) { await m.backend.mkdir(m.root, TRASH); await ensureChildren(m.root, true); t = m.root.children.find(k => k.name === TRASH); }
  return t;
}
async function trashNode(n) {
  const m = n.mount, t = await trashDir(m);
  const tname = await uniqueName(t, n.name, n.kind);
  const orig = n.path;
  await moveNode(n, t, tname);
  const idx = trashIdx(m.id); idx[tname] = { from: orig, at: Date.now() }; setTrashIdx(m.id, idx);
  return [TRASH, tname];
}

/* ---------- Historial ---------- */
function record(label, parts) { S.undo.push({ label, parts }); S.redo = []; if (S.undo.length > 200) S.undo.shift(); Status.render(); }
async function applyPart(p, dir) {
  if (p.t === 'move') {
    const list = dir > 0 ? p.items : [...p.items].reverse();
    for (const it of list) {
      const m = mountOf(it.m), [a, b] = dir > 0 ? [it.from, it.to] : [it.to, it.from];
      await movePath(m, a, b);
      if (a[0] === TRASH || b[0] === TRASH) {
        const idx = trashIdx(m.id);
        if (a[0] === TRASH) delete idx[a[1]]; else idx[b[1]] = { from: a, at: Date.now() };
        setTrashIdx(m.id, idx);
      }
    }
  } else if (p.t === 'create') {
    if (dir < 0) {
      p.trashed = [];
      for (const it of [...p.items].reverse()) {
        const m = mountOf(it.m); const n = await resolve(m, it.path);
        p.trashed.push({ m: it.m, from: it.path, to: await trashNode(n) });
      }
    } else {
      for (const t of [...(p.trashed || [])].reverse()) {
        const m = mountOf(t.m); await movePath(m, t.to, t.from);
        const idx = trashIdx(m.id); delete idx[t.to[1]]; setTrashIdx(m.id, idx);
      }
    }
  }
}
function undo() {
  const e = S.undo.pop(); if (!e) return toast('Nada que deshacer');
  return runOp('Deshacer', async () => {
    for (const p of [...e.parts].reverse()) await applyPart(p, -1);
    S.redo.push(e); toast(`Deshecho: ${e.label}`, { action: { label: 'Rehacer', run: redo } });
  });
}
function redo() {
  const e = S.redo.pop(); if (!e) return toast('Nada que rehacer');
  return runOp('Rehacer', async () => {
    for (const p of e.parts) await applyPart(p, 1);
    S.undo.push(e); toast(`Rehecho: ${e.label}`);
  });
}

/* ---------- Operaciones de alto nivel ---------- */
const plural = (n, a, b) => `${fmtNum(n)} ${n === 1 ? a : b}`;

async function opRename(node, newName) {
  newName = newName.trim();
  if (newName === node.name) return;
  const err = validName(newName); if (err) return toast(err, { type: 'error' });
  const kids = await ensureChildren(node.parent, false, false);
  if (kids.some(k => k !== node && k.name.toLowerCase() === newName.toLowerCase())) return toast(`Ya existe «${newName}» en esta carpeta`, { type: 'error' });
  return runOp('Renombrar', async () => {
    const from = node.path, to = [...from.slice(0, -1), newName], m = node.mount;
    await moveNode(node, node.parent, newName);
    record(`Renombrar «${from.at(-1)}»`, [{ t: 'move', items: [{ m: m.id, from, to }] }]);
    selectAfter(m, to);
  });
}
async function opBulkRename(pairs) { // [{node,newName}]
  return runOp('Renombrado masivo', async () => {
    S.progress.total = pairs.length;
    const items = [];
    // primero a nombres temporales para evitar choques (a→b, b→a)
    const tmp = [];
    for (const { node, newName } of pairs) {
      if (node.name === newName) continue;
      const t = node.name + '.~' + uid(); const from = node.path;
      await moveNode(node, node.parent, t); tmp.push({ m: node.mount, dir: from.slice(0, -1), t, from, newName });
    }
    for (const x of tmp) {
      const to = [...x.dir, x.newName];
      await movePath(x.m, [...x.dir, x.t], to);
      items.push({ m: x.m.id, from: x.from, to });
    }
    if (items.length) record(`Renombrar ${plural(items.length, 'elemento', 'elementos')}`, [{ t: 'move', items }]);
    toast(`${plural(items.length, 'elemento renombrado', 'elementos renombrados')}`);
  });
}
async function opNewFolder(dir, base = 'Nueva carpeta') {
  return runOp('Nueva carpeta', async () => {
    const name = await uniqueName(dir, base, 'dir');
    await dir.mount.backend.mkdir(dir, name); await refreshDir(dir);
    record('Nueva carpeta', [{ t: 'create', items: [{ m: dir.mount.id, path: [...dir.path, name] }] }]);
    return name;
  });
}
async function opNewFile(dir, base = 'Nuevo documento.txt', blob = new Blob([''], { type: 'text/plain' })) {
  return runOp('Nuevo archivo', async () => {
    const name = await uniqueName(dir, base, 'file');
    await dir.mount.backend.write(dir, name, blob); await refreshDir(dir);
    record(`Crear «${name}»`, [{ t: 'create', items: [{ m: dir.mount.id, path: [...dir.path, name] }] }]);
    return name;
  });
}
async function opDelete(nodes, permanent) {
  nodes = nodes.filter(n => n.parent);
  if (!nodes.length) return;
  const inTrash = nodes.some(n => n.inTrash());
  permanent = permanent || !S.config.useTrash || inTrash;
  const what = nodes.length === 1 ? `«${nodes[0].name}»` : plural(nodes.length, 'elemento', 'elementos');
  if (permanent) {
    const ok = await confirmDlg('Eliminar definitivamente', `${what} se borrará${nodes.length > 1 ? 'n' : ''} del ${nodes[0].mount.kind === 'disk' ? 'disco' : 'mundo'} y no se podrá deshacer.`, 'Eliminar', true);
    if (!ok) return;
  } else if (S.config.confirmDelete && nodes.length > 20) {
    if (!await confirmDlg('Mover a la papelera', `¿Mover ${what} a la papelera de Mundo?`, 'Mover')) return;
  }
  return runOp(permanent ? 'Eliminando' : 'Moviendo a la papelera', async () => {
    S.progress.total = nodes.length;
    if (permanent) {
      const parents = new Set();
      for (const n of nodes) {
        await n.mount.backend.remove(n); parents.add(n.parent); tick();
        if (n.inTrash()) { const idx = trashIdx(n.mount.id); delete idx[n.path[1]]; setTrashIdx(n.mount.id, idx); }
      }
      for (const p of parents) await refreshDir(p);
      toast(`${what} eliminado${nodes.length > 1 ? 's' : ''} definitivamente`);
      return;
    }
    const items = [];
    for (const n of nodes) { const from = n.path, m = n.mount.id; const to = await trashNode(n); items.push({ m, from, to }); }
    record(`Eliminar ${what}`, [{ t: 'move', items }]);
    toast(`${what} a la papelera`, { action: { label: 'Deshacer', run: undo } });
  });
}
async function opRestore(nodes) {
  return runOp('Restaurar', async () => {
    const items = [];
    for (const n of nodes) {
      if (!n.inTrash() || n.path.length !== 2) continue;
      const m = n.mount, info = trashIdx(m.id)[n.name];
      const from = info ? info.from : [n.name];
      const dest = await resolve(m, from.slice(0, -1), true);
      const name = await uniqueName(dest, from[from.length - 1], n.kind);
      const to = [...dest.path, name], src = n.path;
      await moveNode(n, dest, name);
      const idx = trashIdx(m.id); delete idx[src[1]]; setTrashIdx(m.id, idx);
      items.push({ m: m.id, from: src, to });
    }
    if (items.length) { record('Restaurar', [{ t: 'move', items }]); toast(`${plural(items.length, 'elemento restaurado', 'elementos restaurados')}`); }
  });
}
async function opEmptyTrash(m) {
  const t = (await ensureChildren(m.root)).find(k => k.name === TRASH);
  if (!t) return toast('La papelera ya está vacía');
  const kids = await ensureChildren(t);
  if (!kids.length) return toast('La papelera ya está vacía');
  if (!await confirmDlg('Vaciar papelera', `Se borrarán definitivamente ${plural(kids.length, 'elemento', 'elementos')}.`, 'Vaciar', true)) return;
  return runOp('Vaciando papelera', async () => {
    for (const k of [...kids]) await m.backend.remove(k);
    setTrashIdx(m.id, {}); await refreshDir(t); toast('Papelera vaciada');
  });
}

/* Copiar / mover varios nodos a una carpeta (pegar, arrastrar, estante) */
async function opTransfer(nodes, destDir, mode) {
  nodes = nodes.filter(n => n.parent && !(n.kind === 'dir' && isAncestor(n, destDir)));
  if (!nodes.length) return toast('No se puede soltar una carpeta dentro de sí misma', { type: 'error' });
  const label = mode === 'move' ? 'Moviendo' : 'Copiando';
  return runOp(label, async () => {
    let total = 0; for (const n of nodes) total += await countItems(n);
    S.progress.total = total;
    const moves = [], creates = [], extraTrash = [];
    for (const n of nodes) {
      if (mode === 'move' && n.parent === destDir) continue;
      const name = await uniqueName(destDir, n.name, n.kind);
      if (mode === 'move' && n.mount === destDir.mount) {
        const from = n.path; await moveNode(n, destDir, name);
        moves.push({ m: destDir.mount.id, from, to: [...destDir.path, name] });
      } else {
        await copyInto(n, destDir, name);
        creates.push({ m: destDir.mount.id, path: [...destDir.path, name] });
        if (mode === 'move') { const from = n.path, m = n.mount.id; extraTrash.push({ m, from, to: await trashNode(n) }); }
      }
    }
    await refreshDir(destDir);
    const parts = [];
    if (creates.length) parts.push({ t: 'create', items: creates });
    if (moves.length) parts.push({ t: 'move', items: moves });
    if (extraTrash.length) parts.push({ t: 'move', items: extraTrash });
    const n = moves.length + creates.length;
    if (n) {
      record(`${mode === 'move' ? 'Mover' : 'Copiar'} ${plural(n, 'elemento', 'elementos')}`, parts);
      toast(`${plural(n, 'elemento', 'elementos')} ${mode === 'move' ? 'movido' : 'copiado'}${n > 1 ? 's' : ''} a «${destDir.title}»`, { action: { label: 'Deshacer', run: undo } });
    }
  });
}

/* Importar desde el sistema (arrastrar desde Windows, pegar imágenes) */
async function opImport(destDir, list) { // list: [{handle}|{file}]
  return runOp('Importando', async () => {
    const creates = [];
    const tmpM = { id: 'tmp', name: 'tmp', kind: 'disk', backend: DiskBackend };
    for (const it of list) {
      if (it.handle) {
        const kind = it.handle.kind === 'directory' ? 'dir' : 'file';
        const src = new Node(tmpM, null, it.handle.name, kind, it.handle);
        const name = await uniqueName(destDir, it.handle.name, kind);
        if (kind === 'file') await destDir.mount.backend.write(destDir, name, await it.handle.getFile());
        else {
          const h = await destDir.mount.backend.mkdir(destDir, name);
          const nd = new Node(destDir.mount, destDir, name, 'dir', h); nd.children = [];
          for (const k of await ensureChildren(src, false, false)) await copyInto(k, nd, k.name);
        }
        creates.push({ m: destDir.mount.id, path: [...destDir.path, name] });
      } else if (it.file) {
        const name = await uniqueName(destDir, it.name || it.file.name, 'file');
        await destDir.mount.backend.write(destDir, name, it.file);
        creates.push({ m: destDir.mount.id, path: [...destDir.path, name] });
      }
      tick();
    }
    await refreshDir(destDir);
    if (creates.length) {
      record(`Importar ${plural(creates.length, 'elemento', 'elementos')}`, [{ t: 'create', items: creates }]);
      toast(`${plural(creates.length, 'elemento importado', 'elementos importados')}`);
    }
  });
}

async function opSaveText(node, text) {
  return runOp('Guardar', async () => {
    await node.mount.backend.write(node.parent, node.name, new Blob([text], { type: mimeOf(node.name) || 'text/plain' }));
    await refreshDir(node.parent); toast(`«${node.name}» guardado`);
  });
}

/* Tras renombrar o crear: seleccionar el elemento en el panel activo */
function selectAfter(m, path) {
  const p = S.panes[S.active], t = p.tab;
  if (t.m !== m.id) return;
  const key = path.length ? m.id + ':/' + path.join('/') : m.id + ':';
  t.sel = new Set([key]); t.focus = key; t.anchor = key; t.revealKey = key;
  p.rebuild();
}
