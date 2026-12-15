/* ============================================================
   04 · Mundo de demostración (todo en memoria, generado al vuelo)
   ============================================================ */
function rng(seed) { let s = seed >>> 0 || 1; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; }

/* Paisajes generados con canvas: así la demo tiene miniaturas reales */
function paintLandscape(seed, w = 1200, h = 800, type = 'image/jpeg') {
  const r = rng(seed * 9973 + 7);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  const pal = [
    ['#0f2027', '#203a43', '#f3a35c', '#ffd28a'], ['#1d1442', '#6a3d9a', '#ff8a5b', '#ffe29a'],
    ['#87b6d8', '#cfe3ef', '#f6e7c1', '#fffaf0'], ['#0b1d2b', '#174a5e', '#7fd1c7', '#e8fff8'],
    ['#2b1a12', '#7a3b1d', '#f08a3c', '#ffd8a8'], ['#12261b', '#2e5b3d', '#c8d98a', '#fff6c9'],
  ][Math.floor(r() * 6)];
  const sky = g.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, pal[0]); sky.addColorStop(.55, pal[1]); sky.addColorStop(.85, pal[2]); sky.addColorStop(1, pal[3]);
  g.fillStyle = sky; g.fillRect(0, 0, w, h);
  const sx = w * (.2 + r() * .6), sy = h * (.35 + r() * .2), sr = h * (.07 + r() * .06);
  const glow = g.createRadialGradient(sx, sy, 0, sx, sy, sr * 5);
  glow.addColorStop(0, 'rgba(255,240,200,.75)'); glow.addColorStop(1, 'rgba(255,240,200,0)');
  g.fillStyle = glow; g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(255,248,225,.95)'; g.beginPath(); g.arc(sx, sy, sr, 0, 7); g.fill();
  for (let l = 0; l < 5; l++) {
    const base = h * (.5 + l * .11), amp = h * (.14 - l * .02);
    g.beginPath(); g.moveTo(0, h);
    let y = base - r() * amp;
    for (let x = 0; x <= w; x += w / 60) { y += (r() - .5) * amp * .35; y = Math.min(base + amp * .3, Math.max(base - amp, y)); g.lineTo(x, y); }
    g.lineTo(w, h); g.closePath();
    const t = l / 5;
    g.fillStyle = `rgba(${Math.round(20 + 40 * (1 - t))},${Math.round(25 + 30 * (1 - t))},${Math.round(40 + 40 * (1 - t))},${.35 + t * .6})`;
    g.fill();
  }
  return new Promise(res => c.toBlob(res, type, .86));
}

/* Audio sintetizado (WAV) para que la vista previa de audio funcione */
function makeWav(seed, secs = 4) {
  const sr = 22050, n = sr * secs, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
  const scale = [0, 2, 4, 7, 9, 12, 14, 16], r = rng(seed), base = 196 * Math.pow(2, Math.floor(r() * 5) / 12);
  const notes = Array.from({ length: secs * 4 }, () => base * Math.pow(2, scale[Math.floor(r() * scale.length)] / 12));
  for (let i = 0; i < n; i++) {
    const t = i / sr, k = Math.floor(t * 4), lt = t * 4 - k, f = notes[k];
    const env = Math.exp(-lt * 5) * .5 + .02;
    const s = Math.sin(2 * Math.PI * f * t) * env + Math.sin(2 * Math.PI * f * 2 * t) * env * .25 + Math.sin(2 * Math.PI * base / 2 * t) * .08;
    v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s * .6)) * 32767, true);
  }
  return new Blob([buf], { type: 'audio/wav' });
}

/* PDF mínimo válido, escrito a mano */
function makePDF(title, lines) {
  const pe = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, '').replace(/([()\\])/g, '\\$1');
  const content = [`BT /F2 24 Tf 64 740 Td (${pe(title)}) Tj ET`, '0.9 0.45 0.2 rg 64 724 120 3 re f 0 0 0 rg',
    ...lines.map((l, i) => `BT /F1 12 Tf 64 ${690 - i * 20} Td (${pe(l)}) Tj ET`)].join('\n');
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>'];
  let out = '%PDF-1.4\n'; const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`;
  return new Blob([out], { type: 'application/pdf' });
}

const LEEME = `# Bienvenido a Mundo

**Mundo** es un explorador de archivos rápido, visual y personalizable hasta el último píxel.

Estás en el *mundo de demostración*: todo vive en memoria, así que puedes romper lo que quieras.
Para trabajar con tus archivos de verdad pulsa **Abrir carpeta del equipo** en la barra lateral.

## Lo esencial

- **Ctrl+K** abre la paleta de comandos: todo se puede hacer desde ahí.
- **Espacio** muestra la vista rápida del archivo seleccionado.
- **F3** activa el panel doble; **Tab** salta entre paneles.
- **Alt+T** / **Ctrl+T** pestaña nueva · **Alt+W** cerrarla.
- **F2** renombrar · **Ctrl+Shift+R** renombrado masivo.
- **Supr** manda a la papelera de Mundo · **Ctrl+Z** lo deshace todo.
- **Ctrl+Shift+S** analiza qué ocupa espacio (mapa de bloques).
- **Ctrl+E** abre el *estante*: deja archivos ahí y suéltalos en otra carpeta.
- Escribe en la lista para saltar a un archivo por su nombre.

## Filtros potentes

En el cuadro de filtro puedes combinar:

- \`ext:jpg,png\` · \`tipo:imagen\` · \`tam:>5mb\` · \`mod:<7d\` · \`tag:rojo\`
- \`/regex/\` para expresiones regulares
- **Ctrl+Shift+F** busca en todas las subcarpetas.

## Personalización

Ajustes (**Ctrl+,**): 8 temas, color de acento, tipografía, densidad, radios, columnas,
atajos de teclado editables, CSS propio y exportar/importar tu configuración.
`;

const CODE_C = `#include <stdio.h>

/* Práctica 3 · Suma de los elementos de un array */
int main(void)
{
    int numeros[5];
    int suma = 0;

    for (int i = 0; i < 5; i++) {
        printf("Introduce el número %d: ", i + 1);
        scanf_s("%d", &numeros[i]);
        suma += numeros[i];
    }

    printf("La suma es %d\\n", suma);
    return 0;
}
`;
const CODE_JS = `// Pequeño contador con persistencia
const KEY = 'contador';
let n = Number(localStorage.getItem(KEY) || 0);

document.querySelector('#mas').addEventListener('click', () => {
  n += 1;
  localStorage.setItem(KEY, n);
  render();
});

function render() {
  document.querySelector('#valor').textContent = n;
}
render();
`;
const CODE_PY = `"""Renombra fotos según su fecha."""
from pathlib import Path
from datetime import datetime

def renombrar(carpeta: str) -> int:
    total = 0
    for f in sorted(Path(carpeta).glob("*.jpg")):
        fecha = datetime.fromtimestamp(f.stat().st_mtime)
        f.rename(f.with_name(fecha.strftime("%Y-%m-%d_%H%M%S") + f.suffix))
        total += 1
    return total

if __name__ == "__main__":
    print(renombrar("."), "fotos renombradas")
`;
const CODE_HTML = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <title>Contador</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <main>
    <h1 id="valor">0</h1>
    <button id="mas">+1</button>
  </main>
  <script src="script.js"></script>
</body>
</html>
`;
const CODE_CSS = `:root { --acento: #ff7a45; }
body { font-family: system-ui; display: grid; place-items: center; min-height: 100vh; margin: 0; }
h1 { font-size: 6rem; margin: 0; }
button { background: var(--acento); color: #fff; border: 0; padding: .8rem 1.6rem; border-radius: 999px; }
`;
const YAML = `services:
  web:
    image: nginx:alpine
    ports:
      - "8080:80"
    volumes:
      - ./sitio:/usr/share/nginx/html:ro
    restart: unless-stopped
`;
const JSONTXT = JSON.stringify({ nombre: 'flujo-facturas', activo: true, pasos: [{ tipo: 'disparador', cada: '1h' }, { tipo: 'leer-correo', filtro: 'factura' }, { tipo: 'guardar', destino: 'Documentos/Facturas' }] }, null, 2);
const CSV = `Concepto;Enero;Febrero;Marzo;Total
Hosting;12,00;12,00;12,00;36,00
Dominio;0,00;9,99;0,00;9,99
Software;20,00;20,00;20,00;60,00
Publicidad;35,00;50,00;40,00;125,00
Material;14,50;0,00;22,30;36,80
`;
const NOTAS = `# Notas de clase

## Bucles
- \`for\` cuando sé **cuántas veces** repito.
- \`while\` cuando repito **mientras** se cumpla algo.

## Arrays
1. Se declaran con tamaño fijo: \`int v[10];\`
2. El primer índice es **0** y el último **9**.
3. Se recorren con un \`for\`.

> Truco: antes de programar, escribe los pasos en castellano.
`;

function buildDemo() {
  const now = Date.now(), D = 864e5, R = rng(42);
  const ago = (d) => now - d * D - Math.floor(R() * D);
  const dir = (name, children = [], d = R() * 60) => ({ name, kind: 'dir', children, mtime: ago(d) });
  const txt = (name, text, d = R() * 30) => { const blob = new Blob([text], { type: mimeOf(name) || 'text/plain' }); return { name, kind: 'file', blob, size: blob.size, mtime: ago(d) }; };
  const gen = (name, size, fn, d = R() * 90) => ({ name, kind: 'file', size, gen: fn, mtime: ago(d) });
  const fake = (name, size, d = R() * 200) => ({ name, kind: 'file', size, mtime: ago(d) });
  let seed = 1;
  const img = (name, d, type) => { const s = seed++; return gen(name, 140000 + Math.floor(R() * 300000), () => paintLandscape(s, 1200, 800, type || (name.endsWith('.png') ? 'image/png' : 'image/jpeg')), d); };
  const pdf = (name, title, lines, d) => gen(name, 1400, async () => makePDF(title, lines), d);

  const facturas = Array.from({ length: 12 }, (_, i) => pdf(`factura-2026-${String(i + 1).padStart(3, '0')}.pdf`, `Factura 2026-${String(i + 1).padStart(3, '0')}`,
    ['Cliente: Comercio de ejemplo S.L.', `Fecha: ${String(i + 1).padStart(2, '0')}/2026`, 'Concepto: Servicio mensual de mantenimiento', `Base imponible: ${(120 + i * 15)},00 EUR`, `IVA (21%): ${((120 + i * 15) * .21).toFixed(2)} EUR`, `Total: ${((120 + i * 15) * 1.21).toFixed(2)} EUR`], 330 - i * 28));
  const viajes = ['amanecer-pirineo', 'costa-brava', 'montserrat', 'picos-de-europa', 'sierra-nevada', 'delta-ebro', 'teide', 'ordesa', 'cabo-de-gata'].map((n, i) => img(`${n}.jpg`, 20 + i * 9));
  const capturas = Array.from({ length: 6 }, (_, i) => img(`captura-${i + 1}.png`, i * 3 + 1));

  const big = dir('Rendimiento · 100.000 archivos', [], 2);
  big.lazy = v => {
    const exts = ['log', 'json', 'csv', 'txt', 'jpg', 'pdf', 'c', 'mp3', 'zip'];
    const arr = new Array(100000);
    for (let i = 0; i < 100000; i++) arr[i] = { name: `registro_${String(i).padStart(6, '0')}.${exts[i % exts.length]}`, kind: 'file', size: (i * 7919) % 5e6 + 12, mtime: now - ((i * 7717) % (400 * D)) };
    v.children = arr;
  };

  return dir('Mundo demo', [
    txt('LEEME.md', LEEME, 0),
    dir('Documentos', [
      dir('Prácticas DAM', [
        pdf('enunciado-practica-3.pdf', 'Practica 3 - Arrays en C', ['Objetivo: leer 5 numeros y mostrar su suma.', 'Usa un bucle for para recorrer el array.', 'Entrega: main.c antes del viernes.', 'Criterios: compila sin avisos, codigo comentado.'], 6),
        txt('main.c', CODE_C, 1), txt('notas-de-clase.md', NOTAS, 3), fake('entrega-final.zip', 48211, 4),
      ], 1),
      dir('Facturas 2026', facturas, 5),
      txt('presupuesto.csv', CSV, 9), txt('carta-presentacion.txt', 'Estimado equipo:\n\nOs escribo para presentar mi candidatura...\n\nUn saludo.', 40),
      fake('CV-2026.docx', 84213, 12), fake('contabilidad.xlsx', 41230, 8), fake('presentacion-proyecto.pptx', 2412000, 20),
    ], 1),
    dir('Imágenes', [dir('Viajes', viajes, 20), dir('Capturas', capturas, 2),
      txt('logo.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" rx="28" fill="#141518"/><circle cx="60" cy="60" r="34" fill="none" stroke="#ff7a45" stroke-width="6"/><ellipse cx="60" cy="60" rx="14" ry="34" fill="none" stroke="#ff7a45" stroke-width="4"/><path d="M28 48h64M28 72h64" stroke="#ff7a45" stroke-width="4"/></svg>', 15),
      img('fondo-escritorio.jpg', 30)], 2),
    dir('Música', [...['Ritmo de mañana', 'Paseo nocturno', 'Lluvia en Terrassa', 'Ola lenta', 'Bucle infinito'].map((n, i) => gen(`${String(i + 1).padStart(2, '0')} ${n}.wav`, 176444, async () => makeWav(i + 3), 50 + i)),
      fake('directo-2025.mp3', 9_412_331, 300), fake('podcast-episodio-12.mp3', 48_120_004, 120)], 50),
    dir('Vídeos', [fake('viaje-2026.mp4', 734_221_000, 40), fake('tutorial-bucles.mkv', 1_204_330_112, 80), fake('clip-corto.webm', 12_440_120, 7)], 40),
    dir('Código', [
      dir('web-contador', [txt('index.html', CODE_HTML, 2), txt('style.css', CODE_CSS, 2), txt('script.js', CODE_JS, 1), txt('README.md', '# Contador\n\nUn contador **minimalista** que recuerda su valor.\n', 2)], 1),
      dir('automatizaciones', [txt('docker-compose.yml', YAML, 3), txt('flujo-facturas.json', JSONTXT, 2), txt('renombrar_fotos.py', CODE_PY, 4), txt('.env.ejemplo', 'API_KEY=pon-aqui-tu-clave\nZONA=Europe/Madrid\n', 4)], 2),
    ], 1),
    dir('Descargas', [fake('instalador-editor.exe', 98_311_244, 3), fake('fuentes-pack.zip', 15_220_441, 9), fake('Inter-Variable.ttf', 803_112, 9), fake('ubuntu-24.04.iso', 6_114_222_080, 100), fake('manual-impresora.pdf', 3_412_090, 60)], 0),
    big,
    dir('.config', [txt('preferencias.ini', '[general]\ntema=grafito\n', 30)], 30),
  ], 0);
}

function mountDemo() {
  const v = buildDemo();
  return addMount({ id: 'demo', name: 'Mundo demo', kind: 'demo', handle: v, backend: MemBackend });
}

/* Carpeta importada (móvil / navegadores sin acceso a disco): se copia en memoria */
function mountFromFileList(files) {
  if (!files.length) return null;
  const first = files[0].webkitRelativePath || files[0].name;
  const rootName = first.includes('/') ? first.split('/')[0] : 'Archivos importados';
  const root = { name: rootName, kind: 'dir', children: [], mtime: Date.now() };
  for (const f of files) {
    const parts = (f.webkitRelativePath || f.name).split('/');
    if (parts.length > 1) parts.shift();
    let d = root;
    for (const p of parts.slice(0, -1)) {
      let c = d.children.find(x => x.name === p && x.kind === 'dir');
      if (!c) { c = { name: p, kind: 'dir', children: [], mtime: f.lastModified }; d.children.push(c); }
      d = c;
    }
    d.children.push({ name: parts[parts.length - 1], kind: 'file', blob: f, size: f.size, mtime: f.lastModified });
  }
  return addMount({ id: 'imp-' + uid(), name: rootName, kind: 'import', handle: root, backend: MemBackend });
}
