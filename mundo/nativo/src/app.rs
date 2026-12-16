//! Estado de la aplicación y toda la lógica que no dibuja: navegación, operaciones, deshacer.

use crate::config::{Config, SortKey, View};
use crate::fsops::{self, Drive, Res, TrashItem, ZipEntry};
use crate::theme::{self, kind_of, Kind, Pal};
use crate::thumbs::Thumbs;
use crate::util;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::Arc;
use std::time::{Duration, Instant};

/* ---------- ubicaciones y elementos ---------- */

#[derive(Clone, Debug, PartialEq)]
pub enum Loc {
    Home,
    Dir(PathBuf),
    Zip { archive: PathBuf, inner: String },
    Trash,
    Search { root: PathBuf, query: String },
}

impl Loc {
    pub fn title(&self) -> String {
        match self {
            Loc::Home => "Inicio".into(),
            Loc::Dir(p) => {
                let n = fsops::file_name(p);
                if n.is_empty() { p.display().to_string() } else { n }
            }
            Loc::Zip { archive, inner } => {
                if inner.is_empty() {
                    fsops::file_name(archive)
                } else {
                    inner.rsplit('/').next().unwrap_or(inner).to_string()
                }
            }
            Loc::Trash => "Papelera".into(),
            Loc::Search { query, .. } => format!("«{query}»"),
        }
    }
    /// Carpeta real donde se puede escribir.
    pub fn dir(&self) -> Option<&Path> {
        match self {
            Loc::Dir(p) => Some(p),
            _ => None,
        }
    }
    pub fn parent(&self) -> Option<Loc> {
        match self {
            Loc::Dir(p) => p.parent().map(|x| Loc::Dir(x.to_path_buf())),
            Loc::Zip { archive, inner } => {
                if inner.is_empty() {
                    archive.parent().map(|x| Loc::Dir(x.to_path_buf()))
                } else {
                    let up = inner.rsplit_once('/').map(|(a, _)| a.to_string()).unwrap_or_default();
                    Some(Loc::Zip { archive: archive.clone(), inner: up })
                }
            }
            Loc::Search { root, .. } => Some(Loc::Dir(root.clone())),
            _ => None,
        }
    }
}

#[derive(Clone, Debug)]
pub struct Item {
    pub key: String,
    pub name: String,
    pub low: String,
    pub ext: String,
    /// Ruta real (carpetas y búsquedas), del zip (dentro de un zip) o la original (papelera).
    pub path: PathBuf,
    pub inner: Option<String>,
    pub trash_id: Option<String>,
    pub is_dir: bool,
    pub hidden: bool,
    pub link: bool,
    pub size: Option<u64>,
    pub mtime: i64,
    pub kind: Kind,
    pub note: Option<String>,
}

impl Item {
    fn from_entry(e: fsops::Entry, key_by_path: bool, note: Option<String>) -> Self {
        let ext = if e.is_dir { String::new() } else { fsops::ext_of(&e.name) };
        let kind = if e.is_dir { Kind::Folder } else { kind_of(&ext) };
        Item {
            key: if key_by_path { e.path.to_string_lossy().into_owned() } else { e.name.clone() },
            low: e.name.to_lowercase(),
            name: e.name,
            ext,
            path: e.path,
            inner: None,
            trash_id: None,
            is_dir: e.is_dir,
            hidden: e.hidden,
            link: e.link,
            size: if e.is_dir { None } else { Some(e.size) },
            mtime: e.mtime,
            kind,
            note,
        }
    }
    fn from_zip(archive: &Path, z: &ZipEntry) -> Self {
        let name = z.path.rsplit('/').next().unwrap_or(&z.path).to_string();
        let ext = if z.is_dir { String::new() } else { fsops::ext_of(&name) };
        Item {
            key: z.path.clone(),
            low: name.to_lowercase(),
            kind: if z.is_dir { Kind::Folder } else { kind_of(&ext) },
            name,
            ext,
            path: archive.to_path_buf(),
            inner: Some(z.path.clone()),
            trash_id: None,
            is_dir: z.is_dir,
            hidden: false,
            link: false,
            size: if z.is_dir { None } else { Some(z.size) },
            mtime: z.mtime,
            note: None,
        }
    }
    fn from_trash(t: TrashItem) -> Self {
        let ext = if t.is_dir { String::new() } else { fsops::ext_of(&t.name) };
        Item {
            key: t.id.clone(),
            low: t.name.to_lowercase(),
            kind: if t.is_dir { Kind::Folder } else { kind_of(&ext) },
            path: t.orig_parent.join(&t.name),
            note: Some(t.orig_parent.display().to_string()),
            name: t.name,
            ext,
            inner: None,
            trash_id: Some(t.id),
            is_dir: t.is_dir,
            hidden: false,
            link: false,
            size: t.size,
            mtime: t.deleted,
        }
    }
    pub fn type_label(&self) -> String {
        if self.link && self.is_dir {
            return "Enlace a carpeta".into();
        }
        self.kind.label(&self.ext)
    }
}

/* ---------- pestañas y paneles ---------- */

pub struct Tab {
    pub id: u64,
    pub loc: Loc,
    pub back: Vec<Loc>,
    pub fwd: Vec<Loc>,
    pub items: Vec<Item>,
    pub view: Vec<usize>,
    pub sel: HashSet<String>,
    pub cursor: Option<String>,
    pub anchor: Option<String>,
    pub filter: String,
    pub sort: SortKey,
    pub asc: bool,
    pub mode: View,
    pub loading: bool,
    pub error: Option<String>,
    pub gen: u64,
    pub dirty: bool,
    pub scroll_to: Option<String>,
    pub scroll_top: bool,
    pub pending_sel: Vec<String>,
    pub rename: Option<(String, String, bool)>,
    pub path_edit: Option<String>,
    pub cancel: Option<Arc<AtomicBool>>,
    pub cols: usize,
    pub searching: bool,
    pub scroll_y: f32,
    pub view_h: f32,
    pub index: HashMap<String, usize>,
    pub t0: Instant,
}

impl Tab {
    pub fn new(id: u64, loc: Loc, mode: View) -> Self {
        Tab {
            id,
            loc,
            back: vec![],
            fwd: vec![],
            items: vec![],
            view: vec![],
            sel: HashSet::new(),
            cursor: None,
            anchor: None,
            filter: String::new(),
            sort: SortKey::Name,
            asc: true,
            mode,
            loading: false,
            error: None,
            gen: 0,
            dirty: true,
            scroll_to: None,
            scroll_top: false,
            pending_sel: vec![],
            rename: None,
            path_edit: None,
            cancel: None,
            cols: 1,
            searching: false,
            scroll_y: 0.0,
            view_h: 400.0,
            index: HashMap::new(),
            t0: Instant::now(),
        }
    }

    pub fn rebuild(&mut self, cfg: &Config) {
        if self.index.len() != self.items.len() || self.items.first().is_some_and(|it| self.index.get(&it.key) != Some(&0)) {
            self.index = self.items.iter().enumerate().map(|(i, it)| (it.key.clone(), i)).collect();
        }
        let terms: Vec<String> = self.filter.to_lowercase().split_whitespace().map(String::from).collect();
        let show_hidden = cfg.show_hidden || matches!(self.loc, Loc::Trash);
        let mut v: Vec<usize> = (0..self.items.len())
            .filter(|&i| {
                let it = &self.items[i];
                (show_hidden || !it.hidden)
                    && terms.iter().all(|t| match t.strip_prefix("*.") {
                        Some(e) => it.ext == e,
                        None => it.low.contains(t.as_str()),
                    })
            })
            .collect();
        let items = &self.items;
        let (key, asc, ff) = (self.sort, self.asc, cfg.folders_first);
        v.sort_by(|&a, &b| {
            let (x, y) = (&items[a], &items[b]);
            if ff && x.is_dir != y.is_dir {
                return y.is_dir.cmp(&x.is_dir);
            }
            let o = match key {
                SortKey::Name => util::natural_cmp(&x.low, &y.low),
                SortKey::Modified => x.mtime.cmp(&y.mtime),
                SortKey::Size => x.size.unwrap_or(0).cmp(&y.size.unwrap_or(0)),
                SortKey::Kind => x.ext.cmp(&y.ext).then_with(|| util::natural_cmp(&x.low, &y.low)),
            }
            .then_with(|| util::natural_cmp(&x.low, &y.low));
            if asc { o } else { o.reverse() }
        });
        self.view = v;
        let keep: HashSet<&str> = self.view.iter().map(|&i| self.items[i].key.as_str()).collect();
        self.sel.retain(|k| keep.contains(k.as_str()));
        if self.cursor.as_ref().is_some_and(|c| !keep.contains(c.as_str())) {
            self.cursor = None;
        }
        self.dirty = false;
    }

    pub fn pos_of(&self, key: &str) -> Option<usize> {
        self.view.iter().position(|&i| self.items[i].key == key)
    }

    pub fn item(&self, key: &str) -> Option<&Item> {
        match self.index.get(key) {
            Some(&i) if self.items.get(i).is_some_and(|it| it.key == key) => self.items.get(i),
            _ => self.items.iter().find(|it| it.key == key),
        }
    }

    pub fn cursor_item(&self) -> Option<&Item> {
        self.cursor.as_deref().and_then(|k| self.item(k))
    }

    pub fn selected(&self) -> Vec<&Item> {
        self.view.iter().map(|&i| &self.items[i]).filter(|it| self.sel.contains(&it.key)).collect()
    }

    pub fn selected_paths(&self) -> Vec<PathBuf> {
        self.selected().iter().map(|it| it.path.clone()).collect()
    }

    pub fn select_only(&mut self, key: &str) {
        self.sel.clear();
        self.sel.insert(key.to_string());
        self.cursor = Some(key.to_string());
        self.anchor = Some(key.to_string());
    }

    pub fn select_range(&mut self, key: &str, add: bool) {
        let a = self.anchor.clone().or_else(|| self.cursor.clone()).unwrap_or_else(|| key.to_string());
        let (Some(i), Some(j)) = (self.pos_of(&a), self.pos_of(key)) else {
            return self.select_only(key);
        };
        if !add {
            self.sel.clear();
        }
        for p in i.min(j)..=i.max(j) {
            self.sel.insert(self.items[self.view[p]].key.clone());
        }
        self.cursor = Some(key.to_string());
    }

    pub fn move_cursor(&mut self, delta: isize, shift: bool) {
        if self.view.is_empty() {
            return;
        }
        let cur = self.cursor.as_deref().and_then(|c| self.pos_of(c));
        let n = self.view.len() as isize;
        let next = match cur {
            None => {
                if delta < 0 { n - 1 } else { 0 }
            }
            Some(c) => (c as isize + delta).clamp(0, n - 1),
        } as usize;
        let key = self.items[self.view[next]].key.clone();
        if shift {
            self.select_range(&key, false);
        } else {
            self.select_only(&key);
        }
        self.scroll_to = Some(key);
    }

    pub fn is_writable(&self) -> bool {
        matches!(self.loc, Loc::Dir(_))
    }
}

pub struct Pane {
    pub tabs: Vec<Tab>,
    pub active: usize,
}

impl Pane {
    pub fn tab(&self) -> &Tab {
        &self.tabs[self.active]
    }
    pub fn tab_mut(&mut self) -> &mut Tab {
        &mut self.tabs[self.active]
    }
}

/* ---------- mensajes de los hilos de fondo ---------- */

pub enum PreviewData {
    Text { text: String, truncated: bool },
    Zip { names: Vec<String>, total: usize },
    Error(String),
}

pub enum Msg {
    Listed { tab: u64, gen: u64, res: Res<Vec<Item>> },
    Found { tab: u64, gen: u64, items: Vec<Item> },
    SearchDone { tab: u64, gen: u64 },
    Done { id: u64, label: String, res: Res<Option<Undo>>, select: Vec<PathBuf>, redo: Option<bool> },
    Preview { key: String, data: PreviewData },
    DirSize { path: PathBuf, size: u64, count: u64 },
    Changed(Vec<PathBuf>),
    Drives(Vec<Drive>),
    Info(String),
    Error(String),
}

#[derive(Clone, Debug)]
pub enum Undo {
    Move(Vec<(PathBuf, PathBuf)>),
    Copy(Vec<(PathBuf, PathBuf)>),
    Create(PathBuf, bool),
    Trash(Vec<PathBuf>),
}

impl Undo {
    fn label(&self) -> String {
        match self {
            Undo::Move(v) if v.len() == 1 && v[0].0.parent() == v[0].1.parent() => "cambio de nombre".into(),
            Undo::Move(v) => format!("mover {}", util::fmt_count(v.len(), "elemento", "elementos")),
            Undo::Copy(v) => format!("copiar {}", util::fmt_count(v.len(), "elemento", "elementos")),
            Undo::Create(..) => "crear".into(),
            Undo::Trash(v) => format!("enviar a la papelera {}", util::fmt_count(v.len(), "elemento", "elementos")),
        }
    }
}

pub struct Busy {
    pub id: u64,
    pub label: String,
    pub done: Arc<AtomicU64>,
    pub started: Instant,
}

#[derive(Clone, Copy, PartialEq)]
pub enum ToastKind {
    Ok,
    Err,
    Info,
}

pub struct Toast {
    pub text: String,
    pub kind: ToastKind,
    pub t0: Instant,
    pub undo: bool,
}

#[derive(Clone, Debug)]
pub struct DragPaths {
    pub paths: Vec<PathBuf>,
}

pub enum Confirm {
    Trash(Vec<PathBuf>),
    DeleteForever(Vec<PathBuf>),
    PurgeTrash(Option<Vec<String>>),
}

/* ---------- comandos (atajos, menú y paleta) ---------- */

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Cmd {
    NewTab,
    CloseTab,
    NextTab,
    PrevTab,
    Back,
    Forward,
    Up,
    Refresh,
    Home,
    Open,
    OpenWith,
    Reveal,
    Terminal,
    Copy,
    Cut,
    Paste,
    CopyPath,
    Rename,
    Trash,
    DeleteForever,
    NewFolder,
    NewFile,
    SelectAll,
    SelectNone,
    InvertSel,
    Undo,
    Redo,
    Compress,
    Extract,
    AddFav,
    Filter,
    Search,
    PathEdit,
    QuickLook,
    Palette,
    Settings,
    ToggleHidden,
    ToggleSidebar,
    TogglePreview,
    ToggleDual,
    SwitchPane,
    CopyToOther,
    MoveToOther,
    ViewDetails,
    ViewTiles,
    ViewGrid,
    OpenTrash,
    EmptyTrash,
    Restore,
    CalcSize,
    NextTheme,
}

use egui_phosphor::regular as ph;

impl Cmd {
    pub const ALL: [Cmd; 51] = [
        Cmd::NewTab,
        Cmd::CloseTab,
        Cmd::NextTab,
        Cmd::PrevTab,
        Cmd::Back,
        Cmd::Forward,
        Cmd::Up,
        Cmd::Refresh,
        Cmd::Home,
        Cmd::Open,
        Cmd::OpenWith,
        Cmd::Reveal,
        Cmd::Terminal,
        Cmd::Copy,
        Cmd::Cut,
        Cmd::Paste,
        Cmd::CopyPath,
        Cmd::Rename,
        Cmd::Trash,
        Cmd::DeleteForever,
        Cmd::NewFolder,
        Cmd::NewFile,
        Cmd::SelectAll,
        Cmd::SelectNone,
        Cmd::InvertSel,
        Cmd::Undo,
        Cmd::Redo,
        Cmd::Compress,
        Cmd::Extract,
        Cmd::AddFav,
        Cmd::Filter,
        Cmd::Search,
        Cmd::PathEdit,
        Cmd::QuickLook,
        Cmd::Palette,
        Cmd::Settings,
        Cmd::ToggleHidden,
        Cmd::ToggleSidebar,
        Cmd::TogglePreview,
        Cmd::ToggleDual,
        Cmd::SwitchPane,
        Cmd::CopyToOther,
        Cmd::MoveToOther,
        Cmd::ViewDetails,
        Cmd::ViewTiles,
        Cmd::ViewGrid,
        Cmd::OpenTrash,
        Cmd::EmptyTrash,
        Cmd::Restore,
        Cmd::CalcSize,
        Cmd::NextTheme,
    ];

    pub fn label(self) -> &'static str {
        match self {
            Cmd::NewTab => "Nueva pestaña",
            Cmd::CloseTab => "Cerrar pestaña",
            Cmd::NextTab => "Pestaña siguiente",
            Cmd::PrevTab => "Pestaña anterior",
            Cmd::Back => "Atrás",
            Cmd::Forward => "Adelante",
            Cmd::Up => "Subir a la carpeta superior",
            Cmd::Refresh => "Actualizar",
            Cmd::Home => "Ir a Inicio",
            Cmd::Open => "Abrir",
            Cmd::OpenWith => "Abrir con…",
            Cmd::Reveal => "Mostrar en el Explorador de Windows",
            Cmd::Terminal => "Abrir terminal aquí",
            Cmd::Copy => "Copiar",
            Cmd::Cut => "Cortar",
            Cmd::Paste => "Pegar",
            Cmd::CopyPath => "Copiar ruta",
            Cmd::Rename => "Cambiar nombre",
            Cmd::Trash => "Enviar a la papelera",
            Cmd::DeleteForever => "Eliminar definitivamente",
            Cmd::NewFolder => "Nueva carpeta",
            Cmd::NewFile => "Nuevo archivo de texto",
            Cmd::SelectAll => "Seleccionar todo",
            Cmd::SelectNone => "Quitar selección",
            Cmd::InvertSel => "Invertir selección",
            Cmd::Undo => "Deshacer",
            Cmd::Redo => "Rehacer",
            Cmd::Compress => "Comprimir en ZIP",
            Cmd::Extract => "Extraer aquí",
            Cmd::AddFav => "Añadir a favoritos",
            Cmd::Filter => "Filtrar esta carpeta",
            Cmd::Search => "Buscar en subcarpetas",
            Cmd::PathEdit => "Escribir una ruta",
            Cmd::QuickLook => "Vista rápida",
            Cmd::Palette => "Paleta de comandos",
            Cmd::Settings => "Ajustes y temas",
            Cmd::ToggleHidden => "Mostrar u ocultar archivos ocultos",
            Cmd::ToggleSidebar => "Mostrar u ocultar la barra lateral",
            Cmd::TogglePreview => "Mostrar u ocultar la vista previa",
            Cmd::ToggleDual => "Panel doble",
            Cmd::SwitchPane => "Cambiar de panel",
            Cmd::CopyToOther => "Copiar al otro panel",
            Cmd::MoveToOther => "Mover al otro panel",
            Cmd::ViewDetails => "Vista: detalles",
            Cmd::ViewTiles => "Vista: mosaico",
            Cmd::ViewGrid => "Vista: cuadrícula",
            Cmd::OpenTrash => "Abrir la papelera",
            Cmd::EmptyTrash => "Vaciar la papelera",
            Cmd::Restore => "Restaurar desde la papelera",
            Cmd::CalcSize => "Calcular tamaño",
            Cmd::NextTheme => "Cambiar al tema siguiente",
        }
    }

    pub fn icon(self) -> &'static str {
        match self {
            Cmd::NewTab => ph::PLUS,
            Cmd::CloseTab => ph::X,
            Cmd::NextTab | Cmd::Forward => ph::ARROW_RIGHT,
            Cmd::PrevTab | Cmd::Back => ph::ARROW_LEFT,
            Cmd::Up => ph::ARROW_UP,
            Cmd::Refresh => ph::ARROWS_CLOCKWISE,
            Cmd::Home => ph::HOUSE,
            Cmd::Open => ph::FOLDER_OPEN,
            Cmd::OpenWith => ph::APP_WINDOW,
            Cmd::Reveal => ph::ARROW_SQUARE_OUT,
            Cmd::Terminal => ph::TERMINAL_WINDOW,
            Cmd::Copy => ph::COPY,
            Cmd::Cut => ph::SCISSORS,
            Cmd::Paste => ph::CLIPBOARD,
            Cmd::CopyPath => ph::LINK,
            Cmd::Rename => ph::PENCIL_SIMPLE,
            Cmd::Trash => ph::TRASH,
            Cmd::DeleteForever => ph::X_CIRCLE,
            Cmd::NewFolder => ph::FOLDER_PLUS,
            Cmd::NewFile => ph::FILE_PLUS,
            Cmd::SelectAll => ph::CHECK_SQUARE,
            Cmd::SelectNone => ph::SQUARE,
            Cmd::InvertSel => ph::SWAP,
            Cmd::Undo => ph::ARROW_COUNTER_CLOCKWISE,
            Cmd::Redo => ph::ARROW_CLOCKWISE,
            Cmd::Compress => ph::FILE_ZIP,
            Cmd::Extract => ph::ARCHIVE,
            Cmd::AddFav => ph::STAR,
            Cmd::Filter => ph::FUNNEL,
            Cmd::Search => ph::MAGNIFYING_GLASS,
            Cmd::PathEdit => ph::TEXTBOX,
            Cmd::QuickLook => ph::EYE,
            Cmd::Palette => ph::COMMAND,
            Cmd::Settings => ph::GEAR_SIX,
            Cmd::ToggleHidden => ph::EYE_SLASH,
            Cmd::ToggleSidebar => ph::SIDEBAR,
            Cmd::TogglePreview => ph::SIDEBAR_SIMPLE,
            Cmd::ToggleDual => ph::COLUMNS,
            Cmd::SwitchPane => ph::ARROWS_LEFT_RIGHT,
            Cmd::CopyToOther => ph::COPY_SIMPLE,
            Cmd::MoveToOther => ph::ARROW_BEND_UP_RIGHT,
            Cmd::ViewDetails => ph::LIST,
            Cmd::ViewTiles => ph::ROWS,
            Cmd::ViewGrid => ph::SQUARES_FOUR,
            Cmd::OpenTrash | Cmd::EmptyTrash => ph::TRASH_SIMPLE,
            Cmd::Restore => ph::ARROW_U_UP_LEFT,
            Cmd::CalcSize => ph::CHART_PIE,
            Cmd::NextTheme => ph::PALETTE,
        }
    }

    pub fn keys(self) -> &'static str {
        match self {
            Cmd::NewTab => "Ctrl+T",
            Cmd::CloseTab => "Ctrl+W",
            Cmd::NextTab => "Ctrl+Tab",
            Cmd::PrevTab => "Ctrl+Mayús+Tab",
            Cmd::Back => "Alt+←",
            Cmd::Forward => "Alt+→",
            Cmd::Up => "Alt+↑",
            Cmd::Refresh => "F5",
            Cmd::Home => "Alt+Inicio",
            Cmd::Open => "Intro",
            Cmd::Copy => "Ctrl+C",
            Cmd::Cut => "Ctrl+X",
            Cmd::Paste => "Ctrl+V",
            Cmd::CopyPath => "Ctrl+Mayús+C",
            Cmd::Rename => "F2",
            Cmd::Trash => "Supr",
            Cmd::DeleteForever => "Mayús+Supr",
            Cmd::NewFolder => "Ctrl+Mayús+N",
            Cmd::NewFile => "Ctrl+Alt+N",
            Cmd::SelectAll => "Ctrl+A",
            Cmd::SelectNone => "Esc",
            Cmd::InvertSel => "Ctrl+I",
            Cmd::Undo => "Ctrl+Z",
            Cmd::Redo => "Ctrl+Y",
            Cmd::Filter => "Ctrl+F",
            Cmd::Search => "Ctrl+Mayús+F",
            Cmd::PathEdit => "Ctrl+L",
            Cmd::QuickLook => "Espacio",
            Cmd::Palette => "Ctrl+K",
            Cmd::Settings => "Ctrl+,",
            Cmd::ToggleHidden => "Ctrl+H",
            Cmd::ToggleSidebar => "Ctrl+B",
            Cmd::TogglePreview => "Alt+P",
            Cmd::ToggleDual => "F3",
            Cmd::SwitchPane => "Tab",
            Cmd::CopyToOther => "F6",
            Cmd::MoveToOther => "F7",
            Cmd::ViewDetails => "Ctrl+1",
            Cmd::ViewTiles => "Ctrl+2",
            Cmd::ViewGrid => "Ctrl+3",
            Cmd::Terminal => "Ctrl+`",
            _ => "",
        }
    }
}

/* ---------- la aplicación ---------- */

pub struct App {
    pub cfg: Config,
    pub pal: Pal,
    pub panes: Vec<Pane>,
    pub active: usize,
    pub next_id: u64,
    pub tx: Sender<Msg>,
    pub rx: Receiver<Msg>,
    pub ctx: egui::Context,
    pub thumbs: Thumbs,
    pub drives: Vec<Drive>,
    pub drives_at: Instant,
    pub clip: Option<(bool, Vec<PathBuf>)>,
    pub undo: Vec<Undo>,
    pub redo: Vec<Undo>,
    pub busy: Vec<Busy>,
    pub toasts: Vec<Toast>,
    pub confirm: Option<Confirm>,
    pub palette: Option<(String, usize)>,
    pub settings: bool,
    pub quicklook: bool,
    pub previews: HashMap<String, PreviewData>,
    pub preview_req: HashSet<String>,
    pub sizes: HashMap<PathBuf, (u64, u64)>,
    pub size_req: HashSet<PathBuf>,
    pub watcher: Option<notify::RecommendedWatcher>,
    pub watched: HashSet<PathBuf>,
    pub changed: HashMap<PathBuf, Instant>,
    pub typeahead: (String, Instant),
    pub focus_filter: bool,
    pub logo: Option<egui::TextureHandle>,
    pub cfg_dirty: Option<Instant>,
    pub shot: Option<crate::Shot>,
    pub frame_no: u64,
    /// Hay que volver a aplicar el fondo del sistema (modo cristal).
    pub backdrop_dirty: bool,
}

impl App {
    pub fn new(cc: &eframe::CreationContext<'_>, shot: Option<crate::Shot>) -> Self {
        let ctx = cc.egui_ctx.clone();
        theme::install_fonts(&ctx);
        let cfg = Config::load();
        let pal = make_pal(&cfg);
        theme::apply(&ctx, &pal);
        if let Some(z) = std::env::var("MUNDO_ZOOM").ok().and_then(|v| v.parse::<f32>().ok()) {
            ctx.set_zoom_factor(z.clamp(0.5, 4.0));
        }
        let (tx, rx) = channel();
        let logo = image::load_from_memory(include_bytes!("../assets/icon-256.png")).ok().map(|img| {
            let rgba = img.to_rgba8();
            ctx.load_texture(
                "logo",
                egui::ColorImage::from_rgba_unmultiplied([rgba.width() as usize, rgba.height() as usize], rgba.as_raw()),
                egui::TextureOptions::LINEAR,
            )
        });
        let mut app = App {
            thumbs: Thumbs::new(&ctx),
            pal,
            panes: vec![],
            active: 0,
            next_id: 1,
            tx,
            rx,
            ctx,
            drives: vec![],
            drives_at: Instant::now() - Duration::from_secs(60),
            clip: None,
            undo: vec![],
            redo: vec![],
            busy: vec![],
            toasts: vec![],
            confirm: None,
            palette: None,
            settings: false,
            quicklook: false,
            previews: HashMap::new(),
            preview_req: HashSet::new(),
            sizes: HashMap::new(),
            size_req: HashSet::new(),
            watcher: None,
            watched: HashSet::new(),
            changed: HashMap::new(),
            typeahead: (String::new(), Instant::now()),
            focus_filter: false,
            logo,
            cfg_dirty: None,
            shot,
            frame_no: 0,
            backdrop_dirty: true,
            cfg,
        };
        app.drives = fsops::drives();
        app.drives_at = Instant::now();
        app.start_watcher();

        // sesión anterior o la carpeta indicada al arrancar
        let start: Vec<Loc> = std::env::args_os()
            .skip(1)
            // «"C:\"» desde el menú contextual llega como «C:"»: se limpia la comilla
            .map(|a| PathBuf::from(a.to_string_lossy().trim_matches('"').to_string()))
            .map(|p| if p.as_os_str().len() == 2 && p.to_string_lossy().ends_with(':') { p.join("\\") } else { p })
            .filter(|p| p.is_dir())
            .map(Loc::Dir)
            .collect();
        let mut session: Vec<Vec<Loc>> = if !start.is_empty() {
            vec![start]
        } else if app.cfg.restore_session && app.shot.is_none() {
            app.cfg
                .session
                .iter()
                .map(|v| v.iter().filter(|p| p.is_dir()).cloned().map(Loc::Dir).collect::<Vec<_>>())
                .filter(|v: &Vec<Loc>| !v.is_empty())
                .collect()
        } else {
            vec![]
        };
        if session.is_empty() {
            session.push(vec![Loc::Home]);
        }
        let want = if app.cfg.dual { 2 } else { 1 };
        while session.len() < want {
            session.push(vec![Loc::Home]);
        }
        session.truncate(2);
        for locs in session {
            let mut pane = Pane { tabs: vec![], active: 0 };
            for loc in locs {
                let id = app.new_id();
                pane.tabs.push(Tab::new(id, loc, app.cfg.view));
            }
            app.panes.push(pane);
        }
        for p in 0..app.panes.len() {
            for t in 0..app.panes[p].tabs.len() {
                app.load(p, t);
            }
        }
        app
    }

    pub fn new_id(&mut self) -> u64 {
        self.next_id += 1;
        self.next_id
    }

    pub fn tab(&self) -> &Tab {
        self.panes[self.active].tab()
    }
    pub fn tab_mut(&mut self) -> &mut Tab {
        self.panes[self.active].tab_mut()
    }

    pub fn other_dir(&self) -> Option<PathBuf> {
        if self.panes.len() < 2 {
            return None;
        }
        self.panes[1 - self.active].tab().loc.dir().map(Path::to_path_buf)
    }

    pub fn find_tab(&mut self, id: u64) -> Option<&mut Tab> {
        self.panes.iter_mut().flat_map(|p| p.tabs.iter_mut()).find(|t| t.id == id)
    }

    pub fn toast(&mut self, kind: ToastKind, text: impl Into<String>) {
        self.toasts.push(Toast { text: text.into(), kind, t0: Instant::now(), undo: false });
        if self.toasts.len() > 4 {
            self.toasts.remove(0);
        }
    }

    pub fn save_cfg_soon(&mut self) {
        self.cfg_dirty = Some(Instant::now());
    }

    pub fn restyle(&mut self) {
        self.pal = make_pal(&self.cfg);
        theme::apply(&self.ctx, &self.pal);
        self.backdrop_dirty = true;
        self.save_cfg_soon();
    }

    pub fn session(&self) -> Vec<Vec<PathBuf>> {
        self.panes
            .iter()
            .map(|p| p.tabs.iter().filter_map(|t| t.loc.dir().map(Path::to_path_buf)).collect())
            .collect()
    }

    pub fn save_now(&mut self) {
        self.cfg.session = self.session();
        self.cfg.dual = self.panes.len() > 1;
        self.cfg.save();
        self.cfg_dirty = None;
    }

    /* ----- carga de carpetas ----- */

    pub fn load(&mut self, p: usize, t: usize) {
        let tx = self.tx.clone();
        let ctx = self.ctx.clone();
        let hidden = self.cfg.show_hidden;
        let tab = &mut self.panes[p].tabs[t];
        tab.gen += 1;
        tab.loading = true;
        tab.t0 = Instant::now();
        tab.error = None;
        if let Some(c) = tab.cancel.take() {
            c.store(true, Ordering::Relaxed);
        }
        let (id, gen) = (tab.id, tab.gen);
        match tab.loc.clone() {
            Loc::Home => {
                tab.loading = false;
                tab.items.clear();
                tab.dirty = true;
            }
            Loc::Dir(dir) => {
                std::thread::spawn(move || {
                    let res = fsops::list_dir(&dir)
                        .map(|v| v.into_iter().map(|e| Item::from_entry(e, false, None)).collect());
                    let _ = tx.send(Msg::Listed { tab: id, gen, res });
                    ctx.request_repaint();
                });
            }
            Loc::Zip { archive, inner } => {
                std::thread::spawn(move || {
                    let res = fsops::zip_list(&archive).map(|all| {
                        all.iter()
                            .filter(|z| match z.path.rsplit_once('/') {
                                Some((parent, _)) => parent == inner,
                                None => inner.is_empty(),
                            })
                            .map(|z| Item::from_zip(&archive, z))
                            .collect()
                    });
                    let _ = tx.send(Msg::Listed { tab: id, gen, res });
                    ctx.request_repaint();
                });
            }
            Loc::Trash => {
                std::thread::spawn(move || {
                    let res = fsops::systrash::list().map(|v| v.into_iter().map(Item::from_trash).collect());
                    let _ = tx.send(Msg::Listed { tab: id, gen, res });
                    ctx.request_repaint();
                });
            }
            Loc::Search { root, query } => {
                tab.items.clear();
                tab.dirty = true;
                tab.searching = true;
                let cancel = Arc::new(AtomicBool::new(false));
                tab.cancel = Some(cancel.clone());
                std::thread::spawn(move || {
                    let root2 = root.clone();
                    let tx2 = tx.clone();
                    let ctx2 = ctx.clone();
                    let found = move |v: Vec<fsops::Entry>| {
                        let items = v
                            .into_iter()
                            .map(|e| {
                                let note = e
                                    .path
                                    .parent()
                                    .and_then(|d| d.strip_prefix(&root2).ok())
                                    .map(|r| r.display().to_string())
                                    .filter(|s| !s.is_empty());
                                Item::from_entry(e, true, Some(note.unwrap_or_else(|| "·".into())))
                            })
                            .collect();
                        let _ = tx2.send(Msg::Found { tab: id, gen, items });
                        ctx2.request_repaint();
                    };
                    fsops::search(&root, &query, hidden, &cancel, &found);
                    let _ = tx.send(Msg::SearchDone { tab: id, gen });
                    ctx.request_repaint();
                });
            }
        }
    }

    pub fn reload_active(&mut self) {
        let p = self.active;
        let t = self.panes[p].active;
        self.load(p, t);
    }

    pub fn navigate(&mut self, p: usize, loc: Loc) {
        self.active = p;
        let t = self.panes[p].active;
        let tab = &mut self.panes[p].tabs[t];
        if tab.loc == loc {
            return;
        }
        // al subir, deja seleccionada la carpeta de la que venimos
        let came_from = match (&tab.loc, &loc) {
            (Loc::Dir(a), Loc::Dir(b)) if a.parent() == Some(b.as_path()) => Some(fsops::file_name(a)),
            (Loc::Zip { archive, inner }, Loc::Dir(b)) if inner.is_empty() && archive.parent() == Some(b.as_path()) => {
                Some(fsops::file_name(archive))
            }
            (Loc::Zip { inner: a, .. }, Loc::Zip { .. }) => Some(a.clone()),
            _ => None,
        };
        let old = std::mem::replace(&mut tab.loc, loc.clone());
        tab.back.push(old);
        tab.fwd.clear();
        self.after_nav(p, t, came_from);
        if let Loc::Dir(d) = &loc {
            self.cfg.push_recent(d.clone());
            self.save_cfg_soon();
        }
    }

    fn after_nav(&mut self, p: usize, t: usize, came_from: Option<String>) {
        let tab = &mut self.panes[p].tabs[t];
        tab.items.clear();
        tab.view.clear();
        tab.sel.clear();
        tab.cursor = None;
        tab.anchor = None;
        tab.filter.clear();
        tab.rename = None;
        tab.path_edit = None;
        tab.scroll_top = true;
        tab.pending_sel = came_from.into_iter().collect();
        self.thumbs.drop_queue();
        self.load(p, t);
        self.sync_watch();
    }

    pub fn back(&mut self) {
        let (p, t) = (self.active, self.panes[self.active].active);
        let tab = &mut self.panes[p].tabs[t];
        if let Some(prev) = tab.back.pop() {
            let cur = std::mem::replace(&mut tab.loc, prev);
            let came = cur.dir().map(fsops::file_name);
            tab.fwd.push(cur);
            self.after_nav(p, t, came);
        }
    }

    pub fn forward(&mut self) {
        let (p, t) = (self.active, self.panes[self.active].active);
        let tab = &mut self.panes[p].tabs[t];
        if let Some(next) = tab.fwd.pop() {
            let cur = std::mem::replace(&mut tab.loc, next);
            tab.back.push(cur);
            self.after_nav(p, t, None);
        }
    }

    pub fn up(&mut self) {
        if let Some(parent) = self.tab().loc.parent() {
            self.navigate(self.active, parent);
        } else if !matches!(self.tab().loc, Loc::Home) {
            self.navigate(self.active, Loc::Home);
        }
    }

    pub fn new_tab(&mut self, loc: Option<Loc>) {
        let loc = loc.unwrap_or_else(|| self.tab().loc.clone());
        let id = self.new_id();
        let mode = self.cfg.view;
        let pane = &mut self.panes[self.active];
        pane.tabs.insert(pane.active + 1, Tab::new(id, loc, mode));
        pane.active += 1;
        let (p, t) = (self.active, pane.active);
        self.load(p, t);
        self.sync_watch();
    }

    pub fn close_tab(&mut self, p: usize, t: usize) {
        let pane = &mut self.panes[p];
        if pane.tabs.len() == 1 {
            if self.panes.len() > 1 {
                self.panes.remove(p);
                self.active = 0;
                self.sync_watch();
            }
            return;
        }
        if let Some(c) = pane.tabs[t].cancel.take() {
            c.store(true, Ordering::Relaxed);
        }
        pane.tabs.remove(t);
        if pane.active >= t && pane.active > 0 {
            pane.active -= 1;
        }
        self.sync_watch();
    }

    pub fn toggle_dual(&mut self) {
        if self.panes.len() > 1 {
            self.panes.truncate(1);
            self.active = 0;
        } else {
            let id = self.new_id();
            let loc = self.tab().loc.clone();
            self.panes.push(Pane { tabs: vec![Tab::new(id, loc, self.cfg.view)], active: 0 });
            self.load(1, 0);
            self.active = 1;
        }
        self.cfg.dual = self.panes.len() > 1;
        self.sync_watch();
        self.save_cfg_soon();
    }

    /// Abre una ruta escrita a mano (admite ~ y %VARIABLES%).
    pub fn go_path(&mut self, raw: &str) {
        let mut s = raw.trim().trim_matches('"').to_string();
        if s.is_empty() {
            return;
        }
        if let Some(rest) = s.strip_prefix('~') {
            if let Some(h) = dirs::home_dir() {
                s = format!("{}{}", h.display(), rest);
            }
        }
        while let Some(a) = s.find('%') {
            let Some(b) = s[a + 1..].find('%') else { break };
            let var = &s[a + 1..a + 1 + b];
            let val = std::env::var(var).unwrap_or_default();
            if val.is_empty() {
                break;
            }
            s = format!("{}{}{}", &s[..a], val, &s[a + 2 + b..]);
        }
        let low = s.to_lowercase();
        if low == "papelera" || low == "shell:recyclebinfolder" {
            return self.navigate(self.active, Loc::Trash);
        }
        if low == "inicio" {
            return self.navigate(self.active, Loc::Home);
        }
        let mut p = PathBuf::from(&s);
        if cfg!(windows) && s.len() == 2 && s.ends_with(':') {
            p = PathBuf::from(format!("{s}\\"));
        }
        if p.is_dir() {
            self.navigate(self.active, Loc::Dir(p));
        } else if p.is_file() {
            if let Some(parent) = p.parent() {
                self.navigate(self.active, Loc::Dir(parent.to_path_buf()));
                self.tab_mut().pending_sel = vec![fsops::file_name(&p)];
            }
        } else {
            self.toast(ToastKind::Err, format!("No se encuentra «{s}»"));
        }
    }

    /* ----- abrir ----- */

    pub fn open_item(&mut self, p: usize, key: &str) {
        let Some(it) = self.panes[p].tab().item(key).cloned() else { return };
        if let (Some(inner), true) = (&it.inner, it.is_dir) {
            return self.navigate(p, Loc::Zip { archive: it.path.clone(), inner: inner.clone() });
        }
        if let Some(inner) = &it.inner {
            // archivo dentro de un zip: se extrae a temporales y se abre
            let (archive, inner, tx) = (it.path.clone(), inner.clone(), self.tx.clone());
            std::thread::spawn(move || {
                let dir = std::env::temp_dir().join("Mundo").join(format!("{:x}", hash(&archive)));
                let out = dir.join(inner.replace('/', std::path::MAIN_SEPARATOR_STR));
                let r = fsops::zip_read(&archive, &inner, u64::MAX).and_then(|data| {
                    if let Some(d) = out.parent() {
                        std::fs::create_dir_all(d).map_err(|e| fsops::ioe(e, d))?;
                    }
                    std::fs::write(&out, data).map_err(|e| fsops::ioe(e, &out))?;
                    fsops::open_path(&out)
                });
                if let Err(e) = r {
                    let _ = tx.send(Msg::Error(e));
                }
            });
            return;
        }
        if it.trash_id.is_some() {
            return self.toast(ToastKind::Info, "Restaura el elemento para abrirlo");
        }
        if it.is_dir {
            return self.navigate(p, Loc::Dir(it.path.clone()));
        }
        if it.ext == "zip" {
            return self.navigate(p, Loc::Zip { archive: it.path.clone(), inner: String::new() });
        }
        if let Err(e) = fsops::open_path(&it.path) {
            self.toast(ToastKind::Err, e);
        }
    }

    /* ----- operaciones en segundo plano ----- */

    pub fn spawn_op(
        &mut self,
        label: impl Into<String>,
        select: Vec<PathBuf>,
        redo: Option<bool>,
        f: impl FnOnce(&AtomicU64) -> Res<Option<Undo>> + Send + 'static,
    ) {
        let id = self.new_id();
        let label = label.into();
        let done = Arc::new(AtomicU64::new(0));
        self.busy.push(Busy { id, label: label.clone(), done: done.clone(), started: Instant::now() });
        let (tx, ctx) = (self.tx.clone(), self.ctx.clone());
        std::thread::spawn(move || {
            let res = f(&done);
            let _ = tx.send(Msg::Done { id, label, res, select, redo });
            ctx.request_repaint();
        });
    }

    pub fn clip_set(&mut self, cut: bool) {
        let paths = self.tab().selected_paths();
        if paths.is_empty() || !self.tab().is_writable() && cut {
            return;
        }
        if !matches!(self.tab().loc, Loc::Dir(_) | Loc::Search { .. }) {
            return self.toast(ToastKind::Info, "Aquí solo se puede extraer o abrir");
        }
        #[cfg(windows)]
        {
            let list: Vec<String> = paths.iter().map(|p| p.display().to_string()).collect();
            // también al portapapeles de Windows: así se puede pegar en el Explorador
            if let Ok(_c) = clipboard_win::Clipboard::new_attempts(10) {
                let _ = clipboard_win::raw::empty();
                let _ = clipboard_win::raw::set_file_list(&list);
            }
        }
        let n = paths.len();
        self.clip = Some((cut, paths));
        let what = util::fmt_count(n, "elemento", "elementos");
        self.toast(ToastKind::Info, if cut { format!("{what} para mover") } else { format!("{what} copiados") });
    }

    pub fn paste(&mut self) {
        let Some(dir) = self.tab().loc.dir().map(Path::to_path_buf) else {
            return self.toast(ToastKind::Info, "Abre una carpeta para pegar");
        };
        #[allow(unused_mut)]
        let mut clip = self.clip.clone();
        #[cfg(windows)]
        {
            // si en el portapapeles de Windows hay otros archivos (copiados desde el Explorador), mandan ellos
            if let Ok(list) = clipboard_win::get_clipboard::<Vec<String>, _>(clipboard_win::formats::FileList) {
                let os: Vec<PathBuf> = list.into_iter().map(PathBuf::from).collect();
                if !os.is_empty() && clip.as_ref().is_none_or(|(_, v)| *v != os) {
                    clip = Some((false, os));
                }
            }
        }
        let Some((cut, paths)) = clip else { return };
        self.transfer(paths, dir, !cut);
        if cut {
            self.clip = None;
        }
    }

    /// Copia o mueve rutas a una carpeta, sin pisar nada.
    pub fn transfer(&mut self, paths: Vec<PathBuf>, dir: PathBuf, copy: bool) {
        let mut pairs = Vec::new();
        for src in paths {
            let name = fsops::file_name(&src);
            if !copy && src.parent().is_some_and(|p| fsops::same_path(p, &dir)) {
                continue; // mover a la misma carpeta: nada que hacer
            }
            if fsops::same_path(&src, &dir) {
                continue;
            }
            let dst = fsops::unique_path(&dir, &name);
            pairs.push((src, dst));
        }
        if pairs.is_empty() {
            return;
        }
        let n = pairs.len();
        let label = format!(
            "{} {}",
            if copy { "Copiando" } else { "Moviendo" },
            util::fmt_count(n, "elemento", "elementos")
        );
        let select = pairs.iter().map(|(_, d)| d.clone()).collect();
        self.spawn_op(label, select, None, move |done| {
            let mut ok = Vec::new();
            let mut err = None;
            for (a, b) in pairs {
                let r = if copy { fsops::copy_path(&a, &b, done).map(|_| ()) } else { fsops::move_path(&a, &b, done) };
                match r {
                    Ok(()) => ok.push((a, b)),
                    Err(e) => {
                        err = Some(e);
                        break;
                    }
                }
            }
            match err {
                Some(e) if ok.is_empty() => Err(e),
                Some(e) => Err(format!("{e} (se completaron {} antes del error)", ok.len())),
                None => Ok(Some(if copy { Undo::Copy(ok) } else { Undo::Move(ok) })),
            }
        });
    }

    pub fn trash_selected(&mut self) {
        if matches!(self.tab().loc, Loc::Trash) {
            return self.purge_selected();
        }
        if !self.tab().is_writable() && !matches!(self.tab().loc, Loc::Search { .. }) {
            return;
        }
        let paths = self.tab().selected_paths();
        if paths.is_empty() {
            return;
        }
        if self.cfg.confirm_delete {
            self.confirm = Some(Confirm::Trash(paths));
            return;
        }
        self.trash_now(paths);
    }

    pub fn trash_now(&mut self, paths: Vec<PathBuf>) {
        let label = format!("A la papelera: {}", util::fmt_count(paths.len(), "elemento", "elementos"));
        self.spawn_op(label, vec![], None, move |done| {
            fsops::trash_paths(&paths)?;
            done.fetch_add(paths.len() as u64, Ordering::Relaxed);
            Ok(Some(Undo::Trash(paths)))
        });
    }

    pub fn delete_forever(&mut self, paths: Vec<PathBuf>) {
        let label = format!("Eliminando {}", util::fmt_count(paths.len(), "elemento", "elementos"));
        self.spawn_op(label, vec![], None, move |done| {
            for p in &paths {
                fsops::remove_path(p)?;
                done.fetch_add(1, Ordering::Relaxed);
            }
            Ok(None)
        });
    }

    pub fn purge_selected(&mut self) {
        let ids: Vec<String> = self.tab().selected().iter().filter_map(|it| it.trash_id.clone()).collect();
        if !ids.is_empty() {
            self.confirm = Some(Confirm::PurgeTrash(Some(ids)));
        }
    }

    pub fn purge(&mut self, ids: Option<Vec<String>>) {
        let label = if ids.is_none() { "Vaciando la papelera".to_string() } else { "Eliminando definitivamente".into() };
        self.spawn_op(label, vec![], None, move |_| fsops::systrash::purge(ids).map(|_| None));
    }

    pub fn restore_selected(&mut self) {
        let ids: Vec<String> = self.tab().selected().iter().filter_map(|it| it.trash_id.clone()).collect();
        if ids.is_empty() {
            return;
        }
        let label = format!("Restaurando {}", util::fmt_count(ids.len(), "elemento", "elementos"));
        self.spawn_op(label, vec![], None, move |_| fsops::systrash::restore_ids(&ids).map(|_| None));
    }

    pub fn create(&mut self, folder: bool) {
        let Some(dir) = self.tab().loc.dir().map(Path::to_path_buf) else { return };
        let path = fsops::unique_path(&dir, if folder { "Nueva carpeta" } else { "Nuevo documento.txt" });
        let r = if folder { fsops::make_dir(&path) } else { fsops::make_file(&path) };
        match r {
            Ok(()) => {
                self.push_undo(Undo::Create(path.clone(), folder));
                let name = fsops::file_name(&path);
                let tab = self.tab_mut();
                tab.pending_sel = vec![name.clone()];
                tab.rename = Some((name.clone(), name, true));
                self.reload_active();
            }
            Err(e) => self.toast(ToastKind::Err, e),
        }
    }

    pub fn commit_rename(&mut self, p: usize, key: String, new_name: String) {
        let tab = self.panes[p].tab_mut();
        tab.rename = None;
        let new_name = new_name.trim().to_string();
        let Some(it) = tab.item(&key).cloned() else { return };
        if new_name == it.name {
            return;
        }
        if let Err(e) = fsops::check_name(&new_name) {
            return self.toast(ToastKind::Err, e);
        }
        let Some(dir) = it.path.parent().map(Path::to_path_buf) else { return };
        let to = dir.join(&new_name);
        // cambiar solo mayúsculas/minúsculas en Windows: mismo archivo
        let case_only = it.name.to_lowercase() == new_name.to_lowercase();
        if !case_only && std::fs::symlink_metadata(&to).is_ok() {
            return self.toast(ToastKind::Err, format!("Ya existe «{new_name}»"));
        }
        let from = it.path.clone();
        let r = if case_only {
            std::fs::rename(&from, &to).map_err(|e| fsops::ioe(e, &from))
        } else {
            fsops::move_path(&from, &to, &AtomicU64::new(0))
        };
        match r {
            Ok(()) => {
                self.push_undo(Undo::Move(vec![(from, to)]));
                let tab = self.panes[p].tab_mut();
                tab.pending_sel = vec![new_name];
                let t = self.panes[p].active;
                self.load(p, t);
            }
            Err(e) => self.toast(ToastKind::Err, e),
        }
    }

    pub fn compress(&mut self) {
        let Some(dir) = self.tab().loc.dir().map(Path::to_path_buf) else { return };
        let paths = self.tab().selected_paths();
        if paths.is_empty() {
            return;
        }
        let base = if paths.len() == 1 {
            let n = fsops::file_name(&paths[0]);
            match n.rfind('.') {
                Some(i) if i > 0 && !paths[0].is_dir() => n[..i].to_string(),
                _ => n,
            }
        } else {
            "Archivos".to_string()
        };
        let dest = fsops::unique_path(&dir, &format!("{base}.zip"));
        let label = format!("Comprimiendo en «{}»", fsops::file_name(&dest));
        self.spawn_op(label, vec![dest.clone()], None, move |done| {
            fsops::zip_create(&paths, &dest, done)?;
            Ok(Some(Undo::Create(dest, false)))
        });
    }

    pub fn extract(&mut self) {
        let tab = self.tab();
        let Some(it) = tab.cursor_item().filter(|it| it.ext == "zip" && it.inner.is_none()).cloned() else {
            if let Loc::Zip { archive, .. } = &tab.loc {
                let a = archive.clone();
                return self.extract_zip(a);
            }
            return self.toast(ToastKind::Info, "Selecciona un archivo ZIP");
        };
        self.extract_zip(it.path);
    }

    fn extract_zip(&mut self, archive: PathBuf) {
        let Some(dir) = archive.parent().map(Path::to_path_buf) else { return };
        let name = fsops::file_name(&archive);
        let stem = name.rsplit_once('.').map(|(a, _)| a.to_string()).unwrap_or(name);
        let dest = fsops::unique_path(&dir, &stem);
        let label = format!("Extrayendo en «{}»", fsops::file_name(&dest));
        self.spawn_op(label, vec![dest.clone()], None, move |_| {
            fsops::zip_extract(&archive, &dest)?;
            Ok(Some(Undo::Create(dest, true)))
        });
    }

    pub fn push_undo(&mut self, u: Undo) {
        self.undo.push(u);
        if self.undo.len() > 100 {
            self.undo.remove(0);
        }
        self.redo.clear();
    }

    /// Deshace (`redo = false`) o rehace (`true`) la última operación.
    pub fn undo_redo(&mut self, redo: bool) {
        let Some(op) = (if redo { self.redo.pop() } else { self.undo.pop() }) else {
            return self.toast(ToastKind::Info, if redo { "Nada que rehacer" } else { "Nada que deshacer" });
        };
        let label = format!("{} {}", if redo { "Rehaciendo" } else { "Deshaciendo" }, op.label());
        let op2 = op.clone();
        self.spawn_op(label, vec![], Some(redo), move |done| {
            match (&op2, redo) {
                (Undo::Move(v), false) => {
                    for (a, b) in v.iter().rev() {
                        fsops::move_path(b, a, done)?;
                    }
                }
                (Undo::Move(v), true) => {
                    for (a, b) in v {
                        fsops::move_path(a, b, done)?;
                    }
                }
                (Undo::Copy(v), false) => {
                    let created: Vec<PathBuf> = v.iter().map(|(_, b)| b.clone()).collect();
                    fsops::trash_paths(&created)?;
                }
                (Undo::Copy(v), true) => {
                    for (a, b) in v {
                        fsops::copy_path(a, b, done)?;
                    }
                }
                (Undo::Create(p, _), false) => fsops::trash_paths(std::slice::from_ref(p))?,
                (Undo::Create(p, dir), true) => {
                    if *dir {
                        fsops::make_dir(p)?
                    } else {
                        fsops::make_file(p)?
                    }
                }
                (Undo::Trash(v), false) => {
                    let n = fsops::systrash::restore_paths(v)?;
                    if n == 0 {
                        return Err("No se encontró en la papelera".into());
                    }
                }
                (Undo::Trash(v), true) => fsops::trash_paths(v)?,
            }
            Ok(Some(op2))
        });
    }

    pub fn add_fav(&mut self) {
        let target = self
            .tab()
            .cursor_item()
            .filter(|it| it.is_dir && it.inner.is_none() && it.trash_id.is_none())
            .map(|it| it.path.clone())
            .or_else(|| self.tab().loc.dir().map(Path::to_path_buf));
        let Some(p) = target else { return };
        if self.cfg.favs.contains(&p) {
            self.cfg.favs.retain(|x| x != &p);
            self.toast(ToastKind::Info, format!("«{}» ya no está en favoritos", fsops::file_name(&p)));
        } else {
            self.toast(ToastKind::Ok, format!("«{}» añadido a favoritos", fsops::file_name(&p)));
            self.cfg.favs.push(p);
        }
        self.save_cfg_soon();
    }

    pub fn calc_size(&mut self, path: PathBuf) {
        if !self.size_req.insert(path.clone()) {
            return;
        }
        let (tx, ctx) = (self.tx.clone(), self.ctx.clone());
        std::thread::spawn(move || {
            let (size, count) = fsops::dir_size(&path, &AtomicBool::new(false));
            let _ = tx.send(Msg::DirSize { path, size, count });
            ctx.request_repaint();
        });
    }

    pub fn request_preview(&mut self, it: &Item) {
        let key = preview_key(it);
        if self.previews.contains_key(&key) || !self.preview_req.insert(key.clone()) {
            return;
        }
        let (tx, ctx) = (self.tx.clone(), self.ctx.clone());
        let (path, inner, ext, kind) = (it.path.clone(), it.inner.clone(), it.ext.clone(), it.kind);
        std::thread::spawn(move || {
            let data = if ext == "zip" && inner.is_none() {
                match fsops::zip_list(&path) {
                    Ok(v) => {
                        let total = v.iter().filter(|z| !z.is_dir).count();
                        let names = v.iter().filter(|z| !z.is_dir).take(300).map(|z| z.path.clone()).collect();
                        PreviewData::Zip { names, total }
                    }
                    Err(e) => PreviewData::Error(e),
                }
            } else {
                const MAX: u64 = 96 * 1024;
                let bytes = match &inner {
                    Some(i) => fsops::zip_read(&path, i, MAX + 1),
                    None => fsops::read_head(&path, MAX + 1),
                };
                match bytes {
                    Ok(b) => {
                        let truncated = b.len() as u64 > MAX;
                        let b = &b[..b.len().min(MAX as usize)];
                        let looks_text = kind.is_textual() || (!b.is_empty() && !b[..b.len().min(4096)].contains(&0));
                        if looks_text {
                            let text = String::from_utf8_lossy(b).replace("\r\n", "\n").replace('\t', "    ");
                            PreviewData::Text { text, truncated }
                        } else {
                            PreviewData::Error(String::new())
                        }
                    }
                    Err(e) => PreviewData::Error(e),
                }
            };
            let _ = tx.send(Msg::Preview { key, data });
            ctx.request_repaint();
        });
    }

    /* ----- vigilancia de cambios ----- */

    fn start_watcher(&mut self) {
        use notify::{EventKind, Watcher};
        let (tx, ctx) = (self.tx.clone(), self.ctx.clone());
        let w = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
            let Ok(ev) = res else { return };
            if matches!(ev.kind, EventKind::Access(_)) {
                return;
            }
            let dirs: Vec<PathBuf> = ev.paths.iter().filter_map(|x| x.parent().map(Path::to_path_buf)).collect();
            if !dirs.is_empty() {
                let _ = tx.send(Msg::Changed(dirs));
                ctx.request_repaint_after(Duration::from_millis(300));
            }
        });
        self.watcher = w.ok();
        let _ = self.watcher.as_mut().map(|w| w.configure(notify::Config::default()));
    }

    pub fn sync_watch(&mut self) {
        use notify::{RecursiveMode, Watcher};
        let want: HashSet<PathBuf> = self
            .panes
            .iter()
            .flat_map(|p| p.tabs.iter())
            .filter_map(|t| t.loc.dir().map(Path::to_path_buf))
            .collect();
        let Some(w) = self.watcher.as_mut() else { return };
        for old in self.watched.difference(&want) {
            let _ = w.unwatch(old);
        }
        let mut ok = HashSet::new();
        for d in &want {
            if self.watched.contains(d) || w.watch(d, RecursiveMode::NonRecursive).is_ok() {
                ok.insert(d.clone());
            }
        }
        self.watched = ok;
    }

    /* ----- bucle de mensajes ----- */

    pub fn pump(&mut self) {
        while let Ok(msg) = self.rx.try_recv() {
            match msg {
                Msg::Listed { tab, gen, res } => {
                    let cfg = self.cfg.clone();
                    let Some(t) = self.find_tab(tab) else { continue };
                    if t.gen != gen {
                        continue;
                    }
                    t.loading = false;
                    t.index.clear();
                    match res {
                        Ok(items) => {
                            t.items = items;
                            t.error = None;
                        }
                        Err(e) => {
                            t.items.clear();
                            t.error = Some(e);
                        }
                    }
                    t.rebuild(&cfg);
                    apply_pending(t);
                    if std::env::var_os("MUNDO_DEBUG").is_some() {
                        eprintln!("listado: {} elementos en {:?}", t.items.len(), t.t0.elapsed());
                    }
                }
                Msg::Found { tab, gen, items } => {
                    let cfg = self.cfg.clone();
                    let Some(t) = self.find_tab(tab) else { continue };
                    if t.gen != gen {
                        continue;
                    }
                    t.items.extend(items);
                    t.loading = false;
                    t.rebuild(&cfg);
                }
                Msg::SearchDone { tab, gen } => {
                    if let Some(t) = self.find_tab(tab) {
                        if t.gen == gen {
                            t.searching = false;
                            t.loading = false;
                        }
                    }
                }
                Msg::Done { id, label, res, select, redo } => {
                    self.busy.retain(|b| b.id != id);
                    match res {
                        Ok(u) => {
                            match (u, redo) {
                                (Some(u), Some(true)) => self.undo.push(u),
                                (Some(u), Some(false)) => self.redo.push(u),
                                (Some(u), None) => {
                                    let can_undo = !matches!(u, Undo::Create(..));
                                    self.push_undo(u);
                                    if can_undo {
                                        self.toasts.push(Toast {
                                            text: done_text(&label),
                                            kind: ToastKind::Ok,
                                            t0: Instant::now(),
                                            undo: true,
                                        });
                                    }
                                }
                                (None, _) => self.toast(ToastKind::Ok, done_text(&label)),
                            }
                            if redo.is_some() {
                                self.toast(ToastKind::Ok, done_text(&label));
                            }
                        }
                        Err(e) => self.toast(ToastKind::Err, e),
                    }
                    let names: Vec<(PathBuf, String)> = select
                        .iter()
                        .filter_map(|p| Some((p.parent()?.to_path_buf(), fsops::file_name(p))))
                        .collect();
                    for p in 0..self.panes.len() {
                        for t in 0..self.panes[p].tabs.len() {
                            let tab = &mut self.panes[p].tabs[t];
                            if let Loc::Dir(d) = &tab.loc {
                                let mine: Vec<String> =
                                    names.iter().filter(|(dd, _)| dd == d).map(|(_, n)| n.clone()).collect();
                                if !mine.is_empty() && p == self.active {
                                    tab.pending_sel = mine;
                                }
                            }
                            if !matches!(tab.loc, Loc::Home | Loc::Search { .. }) {
                                self.load(p, t);
                            }
                        }
                    }
                    self.sizes.clear();
                    self.size_req.clear();
                    self.drives_at = Instant::now() - Duration::from_secs(60);
                }
                Msg::Preview { key, data } => {
                    self.preview_req.remove(&key);
                    self.previews.insert(key, data);
                    if self.previews.len() > 64 {
                        let k = self.previews.keys().next().cloned();
                        if let Some(k) = k {
                            self.previews.remove(&k);
                        }
                    }
                }
                Msg::DirSize { path, size, count } => {
                    self.size_req.remove(&path);
                    self.sizes.insert(path, (size, count));
                }
                Msg::Changed(dirs) => {
                    let now = Instant::now();
                    for d in dirs {
                        self.changed.insert(d, now);
                    }
                }
                Msg::Drives(d) => self.drives = d,
                Msg::Info(s) => self.toast(ToastKind::Info, s),
                Msg::Error(s) => self.toast(ToastKind::Err, s),
            }
        }

        // cambios en disco: espera a que se calmen y recarga
        if !self.changed.is_empty() {
            let now = Instant::now();
            let ready: Vec<PathBuf> = self
                .changed
                .iter()
                .filter(|(_, t)| now.duration_since(**t) > Duration::from_millis(250))
                .map(|(d, _)| d.clone())
                .collect();
            for d in &ready {
                self.changed.remove(d);
            }
            if !ready.is_empty() {
                for p in 0..self.panes.len() {
                    for t in 0..self.panes[p].tabs.len() {
                        let hit = self.panes[p].tabs[t].loc.dir().is_some_and(|x| ready.iter().any(|d| d == x));
                        if hit && self.busy.is_empty() {
                            self.load(p, t);
                        }
                    }
                }
                self.previews.clear();
            }
            if !self.changed.is_empty() {
                self.ctx.request_repaint_after(Duration::from_millis(260));
            }
        }

        // unidades: se vuelven a mirar cada pocos segundos (USB que entran y salen)
        if self.drives_at.elapsed() > Duration::from_secs(6) {
            self.drives_at = Instant::now();
            let (tx, ctx) = (self.tx.clone(), self.ctx.clone());
            std::thread::spawn(move || {
                let _ = tx.send(Msg::Drives(fsops::drives()));
                ctx.request_repaint();
            });
        }

        for p in &mut self.panes {
            for t in &mut p.tabs {
                if t.dirty {
                    t.rebuild(&self.cfg);
                }
            }
        }

        if let Some(t) = self.cfg_dirty {
            if t.elapsed() > Duration::from_millis(800) {
                self.save_now();
            } else {
                self.ctx.request_repaint_after(Duration::from_millis(850));
            }
        }
        self.thumbs.poll(&self.ctx);
    }

    /* ----- ejecutar comandos ----- */

    pub fn run(&mut self, cmd: Cmd) {
        let p = self.active;
        match cmd {
            Cmd::NewTab => self.new_tab(None),
            Cmd::CloseTab => {
                let t = self.panes[p].active;
                self.close_tab(p, t)
            }
            Cmd::NextTab | Cmd::PrevTab => {
                let pane = &mut self.panes[p];
                let n = pane.tabs.len();
                pane.active = if cmd == Cmd::NextTab { (pane.active + 1) % n } else { (pane.active + n - 1) % n };
            }
            Cmd::Back => self.back(),
            Cmd::Forward => self.forward(),
            Cmd::Up => self.up(),
            Cmd::Refresh => {
                self.previews.clear();
                self.sizes.clear();
                self.size_req.clear();
                self.reload_active()
            }
            Cmd::Home => self.navigate(p, Loc::Home),
            Cmd::Open => {
                let keys: Vec<String> = self.tab().selected().iter().map(|it| it.key.clone()).collect();
                let keys = if keys.is_empty() { self.tab().cursor.clone().into_iter().collect() } else { keys };
                if keys.len() == 1 {
                    self.open_item(p, &keys[0]);
                } else {
                    for k in keys.iter().take(12) {
                        if let Some(it) = self.tab().item(k) {
                            if !it.is_dir && it.inner.is_none() {
                                let _ = fsops::open_path(&it.path);
                            }
                        }
                    }
                }
            }
            Cmd::OpenWith => {
                if let Some(it) = self.tab().cursor_item().filter(|it| it.inner.is_none()) {
                    if let Err(e) = fsops::open_with(&it.path) {
                        self.toast(ToastKind::Err, e);
                    }
                }
            }
            Cmd::Reveal => {
                let target = self
                    .tab()
                    .cursor_item()
                    .filter(|it| it.inner.is_none() && it.trash_id.is_none())
                    .map(|it| it.path.clone())
                    .or_else(|| match &self.tab().loc {
                        Loc::Zip { archive, .. } => Some(archive.clone()),
                        l => l.dir().map(Path::to_path_buf),
                    });
                if let Some(t) = target {
                    if let Err(e) = fsops::reveal_path(&t) {
                        self.toast(ToastKind::Err, e);
                    }
                }
            }
            Cmd::Terminal => {
                let dir = self.tab().loc.dir().map(Path::to_path_buf).or_else(dirs::home_dir);
                if let Some(d) = dir {
                    if let Err(e) = fsops::open_terminal(&d) {
                        self.toast(ToastKind::Err, e);
                    }
                }
            }
            Cmd::Copy => self.clip_set(false),
            Cmd::Cut => self.clip_set(true),
            Cmd::Paste => self.paste(),
            Cmd::CopyPath => {
                let paths: Vec<String> = self
                    .tab()
                    .selected()
                    .iter()
                    .map(|it| match &it.inner {
                        Some(i) => format!("{}\\{}", it.path.display(), i),
                        None => it.path.display().to_string(),
                    })
                    .collect();
                let text = if paths.is_empty() {
                    self.tab().loc.dir().map(|d| d.display().to_string()).unwrap_or_default()
                } else {
                    paths.join("\n")
                };
                if !text.is_empty() {
                    self.ctx.copy_text(text);
                    self.toast(ToastKind::Info, "Ruta copiada");
                }
            }
            Cmd::Rename => {
                if !self.tab().is_writable() {
                    return;
                }
                if let Some(it) = self.tab().cursor_item().cloned() {
                    self.tab_mut().rename = Some((it.key.clone(), it.name.clone(), true));
                }
            }
            Cmd::Trash => self.trash_selected(),
            Cmd::DeleteForever => {
                if matches!(self.tab().loc, Loc::Trash) {
                    return self.purge_selected();
                }
                if !self.tab().is_writable() && !matches!(self.tab().loc, Loc::Search { .. }) {
                    return;
                }
                let paths = self.tab().selected_paths();
                if !paths.is_empty() {
                    self.confirm = Some(Confirm::DeleteForever(paths));
                }
            }
            Cmd::NewFolder => self.create(true),
            Cmd::NewFile => self.create(false),
            Cmd::SelectAll => {
                let tab = self.tab_mut();
                tab.sel = tab.view.iter().map(|&i| tab.items[i].key.clone()).collect();
            }
            Cmd::SelectNone => self.tab_mut().sel.clear(),
            Cmd::InvertSel => {
                let tab = self.tab_mut();
                let all: HashSet<String> = tab.view.iter().map(|&i| tab.items[i].key.clone()).collect();
                tab.sel = all.difference(&tab.sel).cloned().collect();
            }
            Cmd::Undo => self.undo_redo(false),
            Cmd::Redo => self.undo_redo(true),
            Cmd::Compress => self.compress(),
            Cmd::Extract => self.extract(),
            Cmd::AddFav => self.add_fav(),
            Cmd::Filter => self.focus_filter = true,
            Cmd::Search => {
                let q = self.tab().filter.trim().to_string();
                let root = match &self.tab().loc {
                    Loc::Dir(d) => Some(d.clone()),
                    Loc::Search { root, .. } => Some(root.clone()),
                    _ => None,
                };
                match root {
                    Some(root) if !q.is_empty() => self.navigate(p, Loc::Search { root, query: q }),
                    _ => self.focus_filter = true,
                }
            }
            Cmd::PathEdit => {
                let s = match &self.tab().loc {
                    Loc::Dir(d) => d.display().to_string(),
                    Loc::Zip { archive, .. } => archive.display().to_string(),
                    Loc::Search { root, .. } => root.display().to_string(),
                    _ => String::new(),
                };
                self.tab_mut().path_edit = Some(s);
            }
            Cmd::QuickLook => {
                if self.tab().cursor_item().is_some() {
                    self.quicklook = !self.quicklook;
                }
            }
            Cmd::Palette => self.palette = Some((String::new(), 0)),
            Cmd::Settings => self.settings = !self.settings,
            Cmd::ToggleHidden => {
                self.cfg.show_hidden = !self.cfg.show_hidden;
                self.mark_all_dirty();
                self.toast(
                    ToastKind::Info,
                    if self.cfg.show_hidden { "Se muestran los archivos ocultos" } else { "Archivos ocultos escondidos" },
                );
                self.save_cfg_soon();
            }
            Cmd::ToggleSidebar => {
                self.cfg.sidebar = !self.cfg.sidebar;
                self.save_cfg_soon();
            }
            Cmd::TogglePreview => {
                self.cfg.preview = !self.cfg.preview;
                self.save_cfg_soon();
            }
            Cmd::ToggleDual => self.toggle_dual(),
            Cmd::SwitchPane => {
                if self.panes.len() > 1 {
                    self.active = 1 - self.active;
                }
            }
            Cmd::CopyToOther | Cmd::MoveToOther => {
                let Some(dir) = self.other_dir() else {
                    return self.toast(ToastKind::Info, "Abre el panel doble (F3) con una carpeta en el otro lado");
                };
                let paths = self.tab().selected_paths();
                if !paths.is_empty() && matches!(self.tab().loc, Loc::Dir(_) | Loc::Search { .. }) {
                    self.transfer(paths, dir, cmd == Cmd::CopyToOther);
                }
            }
            Cmd::ViewDetails | Cmd::ViewTiles | Cmd::ViewGrid => {
                let m = match cmd {
                    Cmd::ViewDetails => View::Details,
                    Cmd::ViewTiles => View::List,
                    _ => View::Grid,
                };
                self.tab_mut().mode = m;
                let key = self.tab().cursor.clone();
                self.tab_mut().scroll_to = key;
                self.cfg.view = m;
                self.save_cfg_soon();
            }
            Cmd::OpenTrash => self.navigate(p, Loc::Trash),
            Cmd::EmptyTrash => self.confirm = Some(Confirm::PurgeTrash(None)),
            Cmd::Restore => self.restore_selected(),
            Cmd::CalcSize => {
                let target = self
                    .tab()
                    .cursor_item()
                    .filter(|it| it.is_dir && it.inner.is_none())
                    .map(|it| it.path.clone())
                    .or_else(|| self.tab().loc.dir().map(Path::to_path_buf));
                if let Some(t) = target {
                    self.sizes.remove(&t);
                    self.calc_size(t);
                }
            }
            Cmd::NextTheme => {
                let i = theme::THEMES.iter().position(|t| t.id == self.cfg.theme).unwrap_or(0);
                let next = theme::THEMES[(i + 1) % theme::THEMES.len()];
                self.cfg.theme = next.id.into();
                self.restyle();
                self.toast(ToastKind::Info, format!("Tema: {}", next.name));
            }
        }
    }

    pub fn enabled(&self, cmd: Cmd) -> bool {
        let tab = self.tab();
        let has_sel = !tab.sel.is_empty();
        let w = tab.is_writable();
        match cmd {
            Cmd::Back => !tab.back.is_empty(),
            Cmd::Forward => !tab.fwd.is_empty(),
            Cmd::Up => !matches!(tab.loc, Loc::Home),
            Cmd::Copy | Cmd::CopyPath => has_sel && matches!(tab.loc, Loc::Dir(_) | Loc::Search { .. }),
            Cmd::Cut | Cmd::Trash | Cmd::DeleteForever | Cmd::Compress => {
                has_sel && (w || matches!(tab.loc, Loc::Search { .. }) || matches!(tab.loc, Loc::Trash) && cmd != Cmd::Cut && cmd != Cmd::Compress)
            }
            Cmd::Paste => w && (self.clip.is_some() || cfg!(windows)),
            Cmd::Rename => w && tab.cursor.is_some(),
            Cmd::NewFolder | Cmd::NewFile | Cmd::Terminal => w,
            Cmd::Undo => !self.undo.is_empty(),
            Cmd::Redo => !self.redo.is_empty(),
            Cmd::Extract => {
                matches!(tab.loc, Loc::Zip { .. }) || tab.cursor_item().is_some_and(|it| it.ext == "zip" && it.inner.is_none())
            }
            Cmd::Restore => matches!(tab.loc, Loc::Trash) && has_sel,
            Cmd::CopyToOther | Cmd::MoveToOther => has_sel && self.other_dir().is_some(),
            Cmd::SwitchPane => self.panes.len() > 1,
            Cmd::Open | Cmd::QuickLook | Cmd::OpenWith => tab.cursor.is_some(),
            _ => true,
        }
    }

    pub fn mark_all_dirty(&mut self) {
        for p in &mut self.panes {
            for t in &mut p.tabs {
                t.dirty = true;
            }
        }
    }
}

pub fn apply_pending(t: &mut Tab) {
    if t.pending_sel.is_empty() {
        return;
    }
    let want = std::mem::take(&mut t.pending_sel);
    let found: Vec<String> = want
        .into_iter()
        .filter_map(|n| t.items.iter().find(|it| it.name == n || it.key == n).map(|it| it.key.clone()))
        .collect();
    if let Some(first) = found.first() {
        t.sel = found.iter().cloned().collect();
        t.cursor = Some(first.clone());
        t.anchor = Some(first.clone());
        t.scroll_to = Some(first.clone());
        if let Some((k, _, _)) = &t.rename {
            if !t.items.iter().any(|it| &it.key == k) {
                t.rename = None;
            }
        }
    }
}

fn done_text(label: &str) -> String {
    let l = label
        .replacen("Copiando", "Copiados", 1)
        .replacen("Moviendo", "Movidos", 1)
        .replacen("Eliminando", "Eliminados", 1)
        .replacen("Comprimiendo en", "Creado", 1)
        .replacen("Extrayendo en", "Extraído en", 1)
        .replacen("Restaurando", "Restaurados", 1)
        .replacen("Vaciando la papelera", "Papelera vacía", 1)
        .replacen("Deshaciendo", "Deshecho:", 1)
        .replacen("Rehaciendo", "Rehecho:", 1);
    l
}

pub fn preview_key(it: &Item) -> String {
    format!("{}|{}|{}|{}", it.path.display(), it.inner.as_deref().unwrap_or(""), it.mtime, it.size.unwrap_or(0))
}

fn hash(p: &Path) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    p.hash(&mut h);
    h.finish()
}

pub fn make_pal(cfg: &Config) -> Pal {
    let t = theme::theme_by_id(&cfg.theme);
    let glass = (crate::glass::live() && crate::glass::wanted(&cfg.glass)).then_some(cfg.glass_alpha);
    Pal::new(t, theme::parse_hex(&cfg.accent), cfg.radius, &cfg.density, cfg.font_size, glass)
}
