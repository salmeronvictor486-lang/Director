<p align="center">
  <img src="mundo/brand/banner.png" alt="Mundo: el explorador de archivos rápido, visual y personalizable" width="100%">
</p>

<p align="center">
  <a href="../../releases/latest"><img alt="Descargar para Windows" src="https://img.shields.io/badge/Descargar-Windows%2010%20%7C%2011-ff7a45?style=for-the-badge&logo=windows11&logoColor=white"></a>
  &nbsp;
  <a href="mundo/index.html"><img alt="Versión web" src="https://img.shields.io/badge/Versi%C3%B3n%20web-un%20solo%20HTML-2a2b33?style=for-the-badge&logo=html5&logoColor=white"></a>
</p>

<p align="center">
  <img alt="100 % Rust" src="https://img.shields.io/badge/100%20%25-Rust-b7410e?style=flat-square&logo=rust&logoColor=white">
  <img alt="egui" src="https://img.shields.io/badge/UI-egui%20(GPU)-5a8dee?style=flat-square">
  <img alt="Instalador o portable" src="https://img.shields.io/badge/instalador-o%20portable-3fb37f?style=flat-square">
  <img alt="Idioma" src="https://img.shields.io/badge/idioma-espa%C3%B1ol-ff7a45?style=flat-square">
  <a href="../../actions"><img alt="Compilación" src="https://img.shields.io/badge/CI-GitHub%20Actions-2088FF?style=flat-square&logo=githubactions&logoColor=white"></a>
</p>

<p align="center">
  <b>Pestañas</b> · <b>Panel doble</b> · <b>Vista rápida</b> · <b>Paleta de comandos</b> · <b>Deshacer de verdad</b> · <b>Modo cristal</b> · <b>ZIP</b> · <b>Papelera de Windows</b> · <b>8 temas</b>
</p>

<br>

<p align="center">
  <img src="mundo/brand/screens/hero.png" alt="Mundo con panel doble, cuadrícula de fotos y vista previa" width="92%">
</p>

## ✦ Por qué Mundo

El Explorador de Windows apenas ha cambiado en veinte años. Mundo recoge lo que mejor funciona en los gestores de archivos modernos y lo junta en una app nativa, **escrita entera en Rust**, que arranca al instante:

- **Rápida de verdad.** Interfaz dibujada por la GPU con [egui](https://github.com/emilk/egui), listas virtualizadas y lectura del disco en paralelo. Sin navegador embebido, sin JavaScript, sin esperas.
- **Todo con el teclado.** <kbd>Ctrl</kbd> + <kbd>K</kbd> abre una paleta que busca carpetas, acciones y temas con búsqueda difusa.
- **Nada se pierde.** Deshacer y rehacer (<kbd>Ctrl</kbd> + <kbd>Z</kbd> / <kbd>Ctrl</kbd> + <kbd>Y</kbd>) para renombrar, mover, copiar, crear y enviar a la papelera.
- **Tuya.** 8 temas, cualquier color de acento, densidad, tamaño de letra, esquinas y tamaño de la cuadrícula. Los cambios se ven en directo.
- **De cristal, si quieres.** Ventana translúcida con el desenfoque Acrílico o Mica de Windows 11 detrás y la opacidad que elijas.
- **Se instala en segundos.** Instalador sin permisos de administrador, con acceso en el menú Inicio y «Abrir en Mundo» en el clic derecho. También hay versión portable.

## ✦ Funciones

<table>
<tr>
<td width="33%" valign="top">

#### 🗂️ Organización
Pestañas por panel, **panel doble** (<kbd>F3</kbd>) con copiar y mover entre paneles, y **3 vistas**: detalles con columnas ordenables, mosaico y cuadrícula con miniaturas.

</td>
<td width="33%" valign="top">

#### ⚡ Velocidad
Listado en hilos de fondo, miniaturas con un grupo de *workers* y caché en GPU, orden natural (`foto2` antes que `foto10`) y búsqueda recursiva en paralelo con [rayon](https://github.com/rayon-rs/rayon).

</td>
<td width="33%" valign="top">

#### 👁️ Vista previa y vista rápida
Panel lateral con imagen, metadatos y las primeras líneas de texto o código con números de línea. <kbd>Espacio</kbd> abre la vista rápida a pantalla grande y las flechas pasan de archivo.

</td>
</tr>
<tr>
<td valign="top">

#### 🔎 Filtrar y buscar
<kbd>Ctrl</kbd> + <kbd>F</kbd> filtra al escribir (también `*.pdf`). Con <kbd>Intro</kbd> o <kbd>Ctrl</kbd> + <kbd>Mayús</kbd> + <kbd>F</kbd> busca en todas las subcarpetas. Escribe sobre la lista para saltar a un archivo.

</td>
<td valign="top">

#### 🖱️ Arrastrar y soltar
Arrastra entre paneles, a la ruta, a favoritos o a la papelera. Suelta archivos desde otros programas para copiarlos. Botones laterales del ratón para atrás y adelante.

</td>
<td valign="top">

#### 🗜️ ZIP integrado
Entra en un `.zip` con doble clic como si fuera una carpeta, previsualiza lo que hay dentro, extrae o comprime lo seleccionado.

</td>
</tr>
<tr>
<td valign="top">

#### 🪟 Integrada en Windows
Unidades con barra de espacio libre, carpetas del sistema, **Papelera de reciclaje** con restaurar y vaciar, portapapeles compatible con el Explorador, «Abrir con…», «Mostrar en el Explorador» y «Abrir terminal aquí».

</td>
<td valign="top">

#### 👀 Siempre al día
Vigila las carpetas abiertas: si otro programa crea, borra o renombra algo, lo ves al momento sin pulsar <kbd>F5</kbd>.

</td>
<td valign="top">

#### 💾 Recuerda dónde estabas
Pestañas, paneles, tamaño de la ventana, favoritos y carpetas recientes se guardan solos y vuelven al abrir.

</td>
</tr>
</table>

## ✦ Capturas

<table>
<tr>
<td width="50%"><img src="mundo/brand/screens/palette.png" alt="Paleta de comandos"><p align="center"><sub><b>Paleta de comandos</b>: todo a un <kbd>Ctrl</kbd> + <kbd>K</kbd></sub></p></td>
<td width="50%"><img src="mundo/brand/screens/quicklook.png" alt="Vista rápida de una imagen"><p align="center"><sub><b>Vista rápida</b> con <kbd>Espacio</kbd></sub></p></td>
</tr>
<tr>
<td><img src="mundo/brand/screens/settings.png" alt="Ajustes con el tema Medianoche"><p align="center"><sub><b>Ajustes</b> en directo, aquí con el tema Medianoche</sub></p></td>
<td><img src="mundo/brand/screens/light.png" alt="Tema Papel con vista previa de código"><p align="center"><sub>Tema <b>Papel</b> con vista previa de código</sub></p></td>
</tr>
<tr>
<td><img src="mundo/brand/screens/home.png" alt="Pantalla de inicio"><p align="center"><sub><b>Inicio</b>: carpetas, unidades, favoritos y recientes</sub></p></td>
<td><img src="mundo/brand/screens/search.png" alt="Búsqueda en subcarpetas"><p align="center"><sub><b>Búsqueda</b> en todas las subcarpetas</sub></p></td>
</tr>
</table>

## ✦ Modo cristal

Ajustes → **Efecto cristal**. La ventana se vuelve translúcida y Windows desenfoca lo que hay detrás, como un panel de vidrio esmerilado. Funciona con los 8 temas y la opacidad se ajusta del 10 % al 95 %.

<table>
<tr>
<td width="50%"><img src="mundo/brand/screens/glass.jpg" alt="Modo cristal con el tema Grafito"></td>
<td width="50%"><img src="mundo/brand/screens/glass-light.jpg" alt="Modo cristal con el tema Nieve"></td>
</tr>
</table>

| Modo | Qué hace | Dónde |
|---|---|---|
| **Cristal** | Desenfoca lo que hay detrás (Acrílico) | Windows 11 y Windows 10 |
| **Mica** | Toma el tono del fondo de escritorio | Windows 11 |
| **Transparente** | Solo transparencia, sin desenfoque | Windows, y Linux con compositor |

<sub>Capturas compuestas sobre un fondo de ejemplo para mostrar el efecto; en tu equipo el desenfoque lo dibuja Windows.</sub>

> [!NOTE]
> La primera vez que lo activas, Mundo pide reiniciarse (la ventana transparente se crea al arrancar). Después, cambiar de modo o de opacidad es al instante. No es el *Liquid Glass* de Apple: Windows no deja refractar ni deformar el fondo, solo desenfocarlo.

## ✦ Mundo frente al Explorador de Windows

| | Mundo | Explorador de Windows |
|---|:---:|:---:|
| Pestañas | ✅ | ✅ |
| Panel doble con copiar y mover entre paneles | ✅ | — |
| Paleta de comandos | ✅ | — |
| Vista rápida con <kbd>Espacio</kbd> | ✅ | — |
| Deshacer y rehacer de mover, copiar, crear, renombrar y borrar | ✅ | Parcial |
| Entrar en ZIP, extraer y comprimir | ✅ | ✅ |
| Temas, color de acento y densidad | ✅ | — |
| Ventana de cristal translúcida con opacidad ajustable | ✅ | — |
| «Abrir en Mundo» en el clic derecho de carpetas y unidades | ✅ | — |
| Versión portable, sin instalar | ✅ | — |
| Menú contextual de otros programas (extensiones del shell) | — | ✅ |
| Arrastrar archivos desde la app a otros programas | — | ✅ |
| Estado de OneDrive y equipos de la red local | — | ✅ |

> [!NOTE]
> Mundo no sustituye a todo lo que hace Windows por debajo. Para lo que falta, tienes «Mostrar en el Explorador» en el menú contextual.

## ✦ Rendimiento

| Prueba | Resultado |
|---|---:|
| Primera imagen en pantalla desde que arranca el proceso | ≈ 90 ms |
| Abrir una carpeta con **100 000 archivos** (listar, leer metadatos y ordenar) | ≈ 280 ms |
| Desplazarse por esos 100 000 archivos | sin tirones (solo se dibuja lo visible) |

<sub>Compilación <code>--release</code> en Linux con renderizado por software. En Windows con GPU el dibujado es aún más ligero; los tiempos de disco dependen de tu unidad.</sub>

## ✦ Instalación

1. Ve a **[Releases](../../releases/latest)** y descarga **`Mundo-Setup.exe`**.
2. Ábrelo y sigue el asistente. Se instala solo para tu usuario, sin permisos de administrador, y al acabar puedes borrar el instalador.
3. Busca **Mundo** en el menú Inicio. Si lo marcaste, también tienes acceso en el escritorio y «Abrir en Mundo» al hacer clic derecho en una carpeta o unidad.

Windows SmartScreen puede avisar porque el instalador aún no está firmado: pulsa **Más información → Ejecutar de todas formas**. Para desinstalarlo, ve a **Configuración → Aplicaciones → Aplicaciones instaladas → Mundo**.

¿Sin instalar? Descarga `Mundo-portable.zip`, descomprímelo y abre `Mundo.exe`. Los ajustes se guardan en `%APPDATA%\Mundo` en los dos casos.

> [!TIP]
> ¿Prefieres no descargar nada? Abre [`mundo/index.html`](mundo/index.html) en Chrome o Edge: es la versión web en un solo archivo, con algunos extras como etiquetas de color, estante, renombrado masivo y análisis de espacio.

## ✦ Atajos

<details>
<summary><b>Ver todos</b></summary>

| Atajo | Acción |
|---|---|
| <kbd>Ctrl</kbd> + <kbd>K</kbd> | Paleta de comandos |
| <kbd>Espacio</kbd> | Vista rápida |
| <kbd>F3</kbd> · <kbd>Tab</kbd> | Panel doble · cambiar de panel |
| <kbd>F6</kbd> · <kbd>F7</kbd> | Copiar · mover al otro panel |
| <kbd>Ctrl</kbd> + <kbd>T</kbd> · <kbd>Ctrl</kbd> + <kbd>W</kbd> | Nueva pestaña · cerrar pestaña |
| <kbd>Ctrl</kbd> + <kbd>Tab</kbd> · <kbd>Ctrl</kbd> + <kbd>Mayús</kbd> + <kbd>Tab</kbd> | Pestaña siguiente · anterior |
| <kbd>Alt</kbd> + <kbd>←</kbd> · <kbd>Alt</kbd> + <kbd>→</kbd> · <kbd>Alt</kbd> + <kbd>↑</kbd> | Atrás · adelante · subir |
| <kbd>Retroceso</kbd> | Subir a la carpeta superior |
| <kbd>Ctrl</kbd> + <kbd>1</kbd> · <kbd>2</kbd> · <kbd>3</kbd> | Detalles · mosaico · cuadrícula |
| <kbd>Ctrl</kbd> + rueda | Tamaño de la cuadrícula |
| <kbd>F2</kbd> | Renombrar |
| <kbd>Ctrl</kbd> + <kbd>Mayús</kbd> + <kbd>N</kbd> · <kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>N</kbd> | Nueva carpeta · nuevo archivo |
| <kbd>Ctrl</kbd> + <kbd>C</kbd> · <kbd>X</kbd> · <kbd>V</kbd> | Copiar · cortar · pegar |
| <kbd>Ctrl</kbd> + <kbd>Mayús</kbd> + <kbd>C</kbd> | Copiar la ruta |
| <kbd>Supr</kbd> · <kbd>Mayús</kbd> + <kbd>Supr</kbd> | A la papelera · borrar definitivamente |
| <kbd>Ctrl</kbd> + <kbd>Z</kbd> · <kbd>Ctrl</kbd> + <kbd>Y</kbd> | Deshacer · rehacer |
| <kbd>Ctrl</kbd> + <kbd>A</kbd> · <kbd>Ctrl</kbd> + <kbd>I</kbd> · <kbd>Esc</kbd> | Seleccionar todo · invertir · nada |
| <kbd>Ctrl</kbd> + <kbd>F</kbd> · <kbd>Ctrl</kbd> + <kbd>Mayús</kbd> + <kbd>F</kbd> | Filtrar · buscar en subcarpetas |
| <kbd>Ctrl</kbd> + <kbd>L</kbd> | Escribir una ruta (`C:\…`, `~`, `%APPDATA%`, `papelera`) |
| <kbd>Ctrl</kbd> + <kbd>H</kbd> | Mostrar u ocultar archivos ocultos |
| <kbd>Ctrl</kbd> + <kbd>B</kbd> · <kbd>Alt</kbd> + <kbd>P</kbd> | Barra lateral · panel de vista previa |
| <kbd>Ctrl</kbd> + <kbd>`</kbd> | Abrir terminal aquí |
| <kbd>Ctrl</kbd> + <kbd>,</kbd> | Ajustes |

</details>

## ✦ Compilar desde el código

Necesitas [Rust](https://rustup.rs) estable (1.88 o superior). En Windows, además, las *Build Tools* de Visual Studio con «Desarrollo para el escritorio con C++».

```bash
cd mundo/nativo
```

```bash
cargo run --release
```

El ejecutable queda en `mundo/nativo/target/release/Mundo.exe`. Cada push a `mundo/nativo/` lo compila y lo prueba GitHub Actions en Windows, y una etiqueta `v*` publica una release con el instalador `Mundo-Setup.exe` y `Mundo-portable.zip`.

## ✦ Cómo está hecho

```mermaid
flowchart LR
  UI["Interfaz<br/>egui + eframe<br/>dibujada por la GPU"] -- "acciones" --> APP["Estado de la app<br/>pestañas · deshacer · portapapeles"]
  APP -- "hilos de fondo" --> FS["fsops<br/>listar · copiar · mover · buscar"]
  FS --> D[("Disco")]
  FS --> RB["Papelera de<br/>reciclaje"]
  FS --> Z["ZIP"]
  APP --> TH["Miniaturas<br/>workers + caché"]
  W["notify<br/>vigilancia de carpetas"] -. "cambios" .-> APP
  FS -. "mensajes" .-> APP
```

| Carpeta | Contenido |
|---|---|
| `mundo/nativo/src/` | App nativa en Rust: `app.rs` (estado y comandos), `ui.rs` y `ui2.rs` (interfaz), `fsops.rs` (disco, Papelera, ZIP), `thumbs.rs`, `theme.rs`, `config.rs` |
| `mundo/nativo/assets/` | Icono y tipografía Inter |
| `mundo/src/` · `mundo/build.mjs` | Versión web, que se une en un único `mundo/index.html` |
| `mundo/brand/` | Logo, banner y capturas |

Más detalles en la [guía técnica](mundo/README.md).

## ✦ Hoja de ruta

- [x] Pestañas, panel doble, 3 vistas, vista previa, vista rápida y paleta de comandos
- [x] App nativa 100 % Rust con Papelera, ZIP, vigilancia de carpetas y deshacer
- [ ] Arrastrar archivos desde Mundo a otros programas
- [ ] Miniaturas de vídeo y PDF
- [ ] Etiquetas de color, estante y renombrado masivo (ya están en la versión web)
- [ ] Índice de nombres para buscar en todo el disco al instante
- [ ] Explorar 7z, RAR y TAR
- [x] Instalador con menú Inicio, desinstalador y «Abrir en Mundo»
- [ ] Ejecutable firmado y actualizaciones automáticas

<br>

<p align="center">
  <img src="mundo/brand/icon.svg" width="56" alt="">
  <br>
  <sub>Hecho con cariño, Rust y demasiados atajos de teclado.</sub>
</p>
