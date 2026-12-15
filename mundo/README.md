# Mundo · guía técnica

El README principal del repositorio presenta la app. Aquí está lo necesario para trabajar con el código.

## Dos formas de usarla

| | Web (`index.html`) | Escritorio (Tauri) |
|---|---|---|
| Cómo se abre | Doble clic en `index.html` (Chrome o Edge) | Instalador `.exe` / `.msi` |
| Acceso al disco | API File System Access, carpeta a carpeta | Todas las unidades, desde Rust |
| Papelera | Propia (`.papelera-mundo`) | Papelera de reciclaje de Windows |
| Abrir archivos | Vista rápida o visor del navegador | Con su programa de Windows |
| ZIP, terminal, «Mostrar en el Explorador» | — | ✅ |
| Cambios hechos por otros programas | Al pulsar F5 | Se ven solos (vigilancia de carpetas) |

La interfaz es la misma: `src/js/03b-native.js` detecta si corre dentro de Tauri y cambia de motor.

## Estructura

```
mundo/
├─ build.mjs           une src/ en index.html y dist/index.html
├─ src/
│  ├─ shell.html       esqueleto HTML
│  ├─ styles.css       todo el diseño (temas con variables CSS)
│  └─ js/              módulos en orden: utilidades, configuración, sistema de archivos,
│                      motor nativo, demo, operaciones, vistas, paneles, vista previa,
│                      interfaz, diálogos, acciones y arranque
├─ src-tauri/          app de escritorio
│  ├─ src/lib.rs       comandos nativos (listar, copiar, mover, Papelera, ZIP, vigilancia…)
│  ├─ tauri.conf.json  ventana sin bordes, protocolo asset, instaladores NSIS y MSI
│  └─ icons/           iconos generados desde brand/icon-1024.png
└─ brand/              logo (icon.svg), banner y capturas del README
```

## Comandos

```bash
node build.mjs
```

```bash
npm install
```

```bash
npm run dev
```

```bash
npm run app
```

- `node build.mjs` regenera `index.html` (web) y `dist/index.html` (escritorio).
- `npm run dev` abre la app de escritorio en modo desarrollo.
- `npm run app` crea los instaladores en `src-tauri/target/release/bundle/`.

Para regenerar los iconos tras cambiar el logo:

```bash
npx tauri icon brand/icon-1024.png -o src-tauri/icons
```

## Requisitos para compilar en Windows

- Node.js 18 o superior.
- Rust estable (`rustup`).
- Visual Studio Build Tools con «Desarrollo para el escritorio con C++».
- WebView2 (ya viene con Windows 10 y 11).

## Limitaciones conocidas

- Arrastrar archivos desde Mundo hacia otros programas todavía no funciona (sí al revés).
- El menú contextual de Windows con extensiones de otros programas no está integrado.
- El instalador no está firmado: SmartScreen avisa la primera vez.
