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

const roGuard = m => { if (m && m.readonly) { toast(`«${m.name}» es de solo lectura`, { type: 'error' }); return true; } return false; };

async function copyInto(src, destDir, name) {
  const be = destDir.mount.backend;
  if (be.copy && src.mount.backend === be) { await be.copy(src, destDir, name); tick(); return; }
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
  if (src.mount === destDir.mount || (src.mount.backend === destDir.mount.backend && src.mount.backend.crossMove)) ok = await src.mount.backend.move(src, destDir, name);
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
  const newKey = destDir.parent ? destDir.key + '/' + name : destDir.mount.id + ':/' + name;
  if (newKey) remapKeys(oldKey, newKey);
  await refreshDir(srcParent);
  if (destDir !== srcParent) await refreshDir(destDir);
}
async function movePath(m, from, to, m2 = m) {
  const src = await resolve(m, from);
  const dest = await resolve(m2, to.slice(0, -1));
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
/* Devuelve { m, from, to }; to = null si fue a la Papelera del sistema */
async function trashNode(n) {
  const m = n.mount;
  if (m.backend.sysTrash) { const from = n.path, p = n.parent; await m.backend.trash([n]); await refreshDir(p); return { m: m.id, from, to: null }; }
  const t = await trashDir(m);
  const tname = await uniqueName(t, n.name, n.kind);
  const orig = n.path;
  await moveNode(n, t, tname);
  const idx = trashIdx(m.id); idx[tname] = { from: orig, at: Date.now() }; setTrashIdx(m.id, idx);
  return { m: m.id, from: orig, to: [TRASH, tname] };
}
function trashParts(items) {
  const mv = items.filter(i => i.to), sys = items.filter(i => !i.to), parts = [];
  if (mv.length) parts.push({ t: 'move', items: mv });
  if (sys.length) parts.push({ t: 'systrash', items: sys });
  return parts;
}
async function sysUntrash(items) {
  const byM = new Map();
  for (const it of items) { const m = mountOf(it.m); if (m) (byM.get(m) || byM.set(m, []).get(m)).push(it.from); }
  for (const [m, paths] of byM) {
    const n = await nv('untrash_paths', { paths: paths.map(p => absOf(m, p)) });
    if (n < paths.length) toast('Algún elemento ya no estaba en la Papelera de reciclaje', { type: 'error' });
    for (const p of paths) { const d = await resolve(m, p.slice(0, -1), true); await refreshDir(d); }
  }
}

/* ---------- Historial ---------- */
function record(label, parts) { S.undo.push({ label, parts }); S.redo = []; if (S.undo.length > 200) S.undo.shift(); Status.render(); }
async function applyPart(p, dir) {
  if (p.t === 'move') {
    const list = dir > 0 ? p.items : [...p.items].reverse();
    for (const it of list) {
      const m = mountOf(it.m), [a, b] = dir > 0 ? [it.from, it.to] : [it.to, it.from];
      const [ma, mb] = it.m2 ? (dir > 0 ? [m, mountOf(it.m2)] : [mountOf(it.m2), m]) : [m, m];
      await movePath(ma, a, b, mb);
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
        p.trashed.push(await trashNode(n));
      }
    } else {
      const sys = (p.trashed || []).filter(t => !t.to);
      if (sys.length) await sysUntrash(sys);
      for (const t of [...(p.trashed || [])].reverse()) {
        if (!t.to) continue;
        const m = mountOf(t.m); await movePath(m, t.to, t.from);
        const idx = trashIdx(m.id); delete idx[t.to[1]]; setTrashIdx(m.id, idx);
      }
    }
  } else if (p.t === 'systrash') {
    if (dir < 0) await sysUntrash(p.items);
    else for (const it of p.items) { const n = await resolve(mountOf(it.m), it.from); await trashNode(n); }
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
  if (roGuard(node.mount)) return;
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
  if (pairs.length && roGuard(pairs[0].node.mount)) return;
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
  if (roGuard(dir.mount)) return;
  return runOp('Nueva carpeta', async () => {
    const name = await uniqueName(dir, base, 'dir');
    await dir.mount.backend.mkdir(dir, name); await refreshDir(dir);
    record('Nueva carpeta', [{ t: 'create', items: [{ m: dir.mount.id, path: [...dir.path, name] }] }]);
    return name;
  });
}
async function opNewFile(dir, base = 'Nuevo documento.txt', blob = new Blob([''], { type: 'text/plain' })) {
  if (roGuard(dir.mount)) return;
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
  if (nodes[0].mount.kind !== 'systrash' && roGuard(nodes[0].mount)) return;
  const inTrash = nodes.some(n => n.inTrash());
  permanent = permanent || !S.config.useTrash || inTrash;
  const what = nodes.length === 1 ? `«${nodes[0].name}»` : plural(nodes.length, 'elemento', 'elementos');
  if (permanent) {
    const ok = await confirmDlg('Eliminar definitivamente', `${what} se borrará${nodes.length > 1 ? 'n' : ''} del ${['disk', 'native', 'systrash'].includes(nodes[0].mount.kind) ? 'disco' : 'mundo'} y no se podrá deshacer.`, 'Eliminar', true);
    if (!ok) return;
  } else if (S.config.confirmDelete && nodes.length > 20) {
    if (!await confirmDlg('Mover a la papelera', `¿Mover ${what} a la ${nodes[0].mount.backend.sysTrash ? 'Papelera de reciclaje' : 'papelera de Mundo'}?`, 'Mover')) return;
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
    const items = [], sys = nodes.filter(n => n.mount.backend.sysTrash);
    if (sys.length) {
      // de una vez: la Papelera de Windows agrupa la operación
      const parents = new Set(sys.map(n => n.parent));
      for (const m of new Set(sys.map(n => n.mount))) await m.backend.trash(sys.filter(n => n.mount === m));
      for (const n of sys) items.push({ m: n.mount.id, from: n.path, to: null });
      for (const p of parents) await refreshDir(p);
    }
    for (const n of nodes) if (!n.mount.backend.sysTrash) items.push(await trashNode(n));
    record(`Eliminar ${what}`, trashParts(items));
    toast(`${what} a la papelera`, { action: { label: 'Deshacer', run: undo } });
  });
}
async function opRestore(nodes) {
  if (nodes.length && nodes[0].mount.kind === 'systrash') return sysRestore(nodes);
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
  if (m && (m.kind === 'native' || m.kind === 'systrash')) return sysEmptyTrash();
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
  if (roGuard(destDir.mount)) return;
  if (mode === 'move' && nodes.some(n => n.mount.readonly)) mode = 'copy';
  const label = mode === 'move' ? 'Moviendo' : 'Copiando';
  return runOp(label, async () => {
    const fast = destDir.mount.backend.copy && nodes.every(n => n.mount.backend === destDir.mount.backend);
    let total = 0; if (fast) total = nodes.length; else for (const n of nodes) total += await countItems(n);
    S.progress.total = total;
    const moves = [], creates = [], extraTrash = [];
    for (const n of nodes) {
      if (mode === 'move' && n.parent === destDir) continue;
      const name = await uniqueName(destDir, n.name, n.kind);
      const sameBe = n.mount === destDir.mount || (n.mount.backend === destDir.mount.backend && n.mount.backend.crossMove);
      if (mode === 'move' && sameBe) {
        const from = n.path; await moveNode(n, destDir, name);
        const it = { m: n.mount.id, from, to: [...destDir.path, name] };
        if (n.mount !== destDir.mount) it.m2 = destDir.mount.id;
        moves.push(it);
      } else {
        await copyInto(n, destDir, name);
        creates.push({ m: destDir.mount.id, path: [...destDir.path, name] });
        if (mode === 'move') extraTrash.push(await trashNode(n));
      }
    }
    await refreshDir(destDir);
    const parts = [];
    if (creates.length) parts.push({ t: 'create', items: creates });
    if (moves.length) parts.push({ t: 'move', items: moves });
    if (extraTrash.length) parts.push(...trashParts(extraTrash));
    const n = moves.length + creates.length;
    if (n) {
      record(`${mode === 'move' ? 'Mover' : 'Copiar'} ${plural(n, 'elemento', 'elementos')}`, parts);
      toast(`${plural(n, 'elemento', 'elementos')} ${mode === 'move' ? 'movido' : 'copiado'}${n > 1 ? 's' : ''} a «${destDir.title}»`, { action: { label: 'Deshacer', run: undo } });
    }
  });
}

/* Importar desde el sistema (arrastrar desde Windows, pegar imágenes) */
async function opImport(destDir, list) { // list: [{handle}|{file}]
  if (roGuard(destDir.mount)) return;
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
  if (roGuard(node.mount)) return;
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
