# Mundo · guía técnica

El README principal del repositorio presenta la app. Aquí está lo necesario para trabajar con el código.

## Dos versiones

| | Nativa (`nativo/`) | Web (`index.html`) |
|---|---|---|
| Lenguaje | Rust (egui + eframe) | HTML, CSS y JavaScript sin dependencias |
| Cómo se abre | Instalador `Mundo-Setup.exe` o `Mundo.exe` portable | Doble clic en `index.html` (Chrome o Edge) |
| Acceso al disco | Todas las unidades | API File System Access, carpeta a carpeta |
| Papelera | Papelera de reciclaje de Windows | Propia (`.papelera-mundo`) |
| ZIP, terminal, «Mostrar en el Explorador» | ✅ | — |
| Cambios hechos por otros programas | Se ven solos | Al pulsar F5 |
| Etiquetas, estante, renombrado masivo, análisis de espacio | Pendiente | ✅ |

La versión nativa es la principal. La web se mantiene como demo sin instalar nada.

## Estructura

```
mundo/
├─ nativo/                 app de escritorio, 100 % Rust
│  ├─ Cargo.toml
│  ├─ installer/         instalador de Windows (Inno Setup): menú Inicio,
│  │                     desinstalador y «Abrir en Mundo» en el clic derecho
│  ├─ build.rs             incrusta el icono en el .exe (solo Windows)
│  ├─ assets/              icono y tipografía Inter (sin glifos de uso privado,
│  │                       para no tapar los iconos de Phosphor)
│  └─ src/
│     ├─ main.rs           arranque, opciones de ventana y modo captura
│     ├─ app.rs            estado: pestañas, paneles, comandos, deshacer,
│     │                    portapapeles, mensajes de los hilos de fondo
│     ├─ ui.rs             barra de título, barra lateral, pestañas, ruta,
│     │                    vistas de detalles, mosaico y cuadrícula, atajos
│     ├─ ui2.rs            inicio, vista previa, vista rápida, paleta,
│     │                    ajustes, confirmaciones y avisos
│     ├─ glass.rs          modo cristal: ventana transparente y Acrílico o Mica
│     ├─ fsops.rs          operaciones de disco: listar, buscar, copiar,
│     │                    mover, Papelera, ZIP, unidades (con pruebas)
│     ├─ thumbs.rs         miniaturas en hilos con caché de texturas
│     ├─ theme.rs          temas, colores, tipografía e iconos por tipo
│     ├─ config.rs         ajustes guardados en JSON
│     └─ util.rs           formato de tamaños y fechas, orden natural,
│                          búsqueda difusa (con pruebas)
├─ src/ · build.mjs        versión web: módulos que se unen en index.html
└─ brand/                  logo (icon.svg), banner y capturas del README
```

## Comandos

Desde `mundo/nativo`:

```bash
cargo run
```

```bash
cargo test
```

```bash
cargo build --release
```

Para comprobar que compila para Windows desde Linux o macOS:

```bash
rustup target add x86_64-pc-windows-msvc
```

```bash
cargo check --target x86_64-pc-windows-msvc
```

Para regenerar la versión web, desde `mundo`:

```bash
node build.mjs
```

## Variables de entorno

| Variable | Para qué sirve |
|---|---|
| `MUNDO_CONFIG_DIR` | Carpeta de ajustes. Por defecto `%APPDATA%\Mundo` (Windows) o `~/.config/Mundo`. |
| `MUNDO_RENDERER=glow` | Fuerza OpenGL. Por defecto usa wgpu y, si falla, cae a OpenGL solo. Con el modo cristal activo siempre usa OpenGL, porque en Windows es el que permite ventanas transparentes. |
| `MUNDO_SIZE=1440x900` | Tamaño inicial de la ventana. |
| `MUNDO_ZOOM=2` | Escala de la interfaz (útil para capturas nítidas). |
| `MUNDO_DEBUG=1` | Muestra en la consola el tiempo hasta la primera imagen y el de cada listado. |
| `MUNDO_SHOT=salida.png` | Modo captura: prepara una escena, guarda una foto de la ventana y cierra. |
| `MUNDO_SHOT_DO="paso;paso"` | Pasos de la escena: `dir=ruta`, `dir2=ruta`, `pane=0`, `view=grid\|tiles\|details`, `select=a,b`, `filter=texto`, `search=texto`, `theme=id`, `palette=texto`, `settings`, `quicklook`, `home`, `trash`, `preview`, `nopreview`, `nosidebar`, `rename`, `toast=texto`, `grid=tamaño`. |

Las capturas de `brand/screens/` se hacen así, con una carpeta de ejemplo y `MUNDO_ZOOM=2` en una ventana de 2880 × 1800.

## Integración continua

`.github/workflows/mundo-windows.yml` compila en `windows-latest` cada push que toque `mundo/nativo/`:

1. `cargo test`.
2. `cargo build --release`.
3. Sube `Mundo.exe` como artefacto de la ejecución.
4. Crea el instalador `Mundo-Setup.exe` con [Inno Setup](https://jrsoftware.org/isinfo.php) a partir de `installer/mundo.iss`.
5. Si el push es una etiqueta `v*`, crea una release con `Mundo-Setup.exe` y `Mundo-portable.zip`.

Para publicar una versión:

```bash
git tag v1.0.0
```

```bash
git push origin v1.0.0
```

## Limitaciones conocidas

- Arrastrar archivos desde Mundo hacia otros programas todavía no funciona (sí al revés).
- El menú contextual de Windows con extensiones de otros programas no está integrado.
- Al cortar con <kbd>Ctrl</kbd> + <kbd>X</kbd> y pegar en el Explorador de Windows, el Explorador copia en vez de mover.
- No hay miniaturas de vídeo ni de PDF.
- Modo cristal: activarlo por primera vez requiere reiniciar Mundo. En Windows 10 el Acrílico puede ir a tirones al arrastrar la ventana (es un fallo conocido de la API de Windows). En Linux el desenfoque depende del compositor.
- El ejecutable no está firmado: SmartScreen avisa la primera vez.
