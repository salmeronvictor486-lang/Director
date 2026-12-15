// Une los fuentes de src/ en un único index.html autocontenido.
// Uso: node build.mjs
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const src = join(root, 'src');
const css = readFileSync(join(src, 'styles.css'), 'utf8');
const js = readdirSync(join(src, 'js')).filter(f => f.endsWith('.js')).sort()
  .map(f => `// ---- ${f} ----\n` + readFileSync(join(src, 'js', f), 'utf8')).join('\n')
  // que el HTML no cierre el <script> antes de tiempo
  .replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
const shell = readFileSync(join(src, 'shell.html'), 'utf8');
const out = shell.replace('/*CSS*/', () => css).replace('/*JS*/', () => js);
writeFileSync(join(root, 'index.html'), out);
// copia para la app de escritorio (Tauri lee dist/)
mkdirSync(join(root, 'dist'), { recursive: true });
writeFileSync(join(root, 'dist', 'index.html'), out);
console.log(`index.html · ${(out.length / 1024).toFixed(0)} KB`);
