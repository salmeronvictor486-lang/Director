# Mundo · explorador de archivos

Explorador de archivos en **un solo archivo HTML** (`index.html`): rápido, visual y personalizable.

## Cómo usarlo

1. Abre `index.html` en **Chrome o Edge** (escritorio). Arranca en un *mundo de demostración* en memoria.
2. Pulsa **Abrir carpeta del equipo** para trabajar con archivos reales (API File System Access). El navegador pide permiso por carpeta; la conexión se recuerda y en cada sesión basta con un clic para reautorizar.
3. Opcional: menú del navegador → *Instalar Mundo* / *Instalar como app* para tenerlo en ventana propia.

En Firefox, Safari o móvil funciona la demo y se pueden **importar carpetas** en solo lectura.

## Atajos principales

| Atajo | Acción |
|---|---|
| Ctrl+K | Paleta de comandos (`>` acciones, `/` rutas, `@` etiquetas) |
| Espacio | Vista rápida (E para editar texto, Ctrl+S guarda) |
| F3 / Tab | Panel doble / saltar de panel |
| Ctrl+T, Ctrl+W | Abrir / cerrar pestaña |
| Ctrl+1…4 | Detalles · Lista · Iconos · Columnas |
| F2 · Ctrl+Shift+R | Renombrar · Renombrado masivo |
| Ctrl+Shift+F | Buscar en subcarpetas |
| Ctrl+Z / Ctrl+Y | Deshacer / rehacer |
| Ctrl+, | Ajustes (temas, atajos, CSS propio…) |

Filtro: `ext:pdf`, `tipo:imagen`, `tam:>5mb`, `mod:<7d`, `tag:rojo`, `*.txt`, `-palabra`, `/regex/`.

## Limitaciones (es una web, no un programa nativo)

- Acceso real al disco solo en navegadores Chromium.
- No usa la Papelera de Windows: lo borrado va a `.papelera-mundo` dentro de la carpeta abierta.
- No abre archivos con sus programas nativos ni ejecuta `.exe`; no lista unidades, recursos de red ni ZIP.

## Desarrollo

El código está en `src/` (CSS + módulos JS). `node build.mjs` genera `index.html`.
