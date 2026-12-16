//! Temas, tipografía e iconos por tipo de archivo.

use egui::{Color32, CornerRadius, FontData, FontDefinitions, FontFamily, FontId, Stroke, TextStyle};
use egui_phosphor::regular as ph;
use std::sync::Arc;

#[derive(Clone, Copy)]
pub struct Theme {
    pub id: &'static str,
    pub name: &'static str,
    pub dark: bool,
    pub bg: Color32,
    pub bg2: Color32,
    pub bg3: Color32,
    pub fg: Color32,
    pub fg2: Color32,
    pub line: Color32,
    pub accent: Color32,
    pub folder: Color32,
}

const fn hex(v: u32) -> Color32 {
    Color32::from_rgb((v >> 16) as u8, (v >> 8) as u8, v as u8)
}

macro_rules! theme {
    ($id:literal, $name:literal, $dark:expr, $bg:expr, $bg2:expr, $bg3:expr, $fg:expr, $fg2:expr, $line:expr, $acc:expr, $fold:expr) => {
        Theme {
            id: $id,
            name: $name,
            dark: $dark,
            bg: hex($bg),
            bg2: hex($bg2),
            bg3: hex($bg3),
            fg: hex($fg),
            fg2: hex($fg2),
            line: hex($line),
            accent: hex($acc),
            folder: hex($fold),
        }
    };
}

pub const THEMES: [Theme; 8] = [
    theme!("grafito", "Grafito", true, 0x141518, 0x1b1c20, 0x26272d, 0xecebe7, 0x9a9893, 0x2b2c32, 0xff7a45, 0xe9b44c),
    theme!("papel", "Papel", false, 0xf6f3ec, 0xece7dc, 0xe2dccf, 0x26231e, 0x7a7468, 0xdcd4c4, 0xc2410c, 0xd99a2b),
    theme!("medianoche", "Medianoche", true, 0x0c1120, 0x11182b, 0x1b2540, 0xe4e9f5, 0x8592b0, 0x1f2a44, 0x6aa8ff, 0x7fb0ff),
    theme!("bosque", "Bosque", true, 0x0f1512, 0x141c18, 0x1d2822, 0xe3ece5, 0x87998d, 0x22302a, 0x5fd39a, 0xc9b458),
    theme!("terracota", "Terracota", false, 0xf3e9df, 0xe9dbcd, 0xdfccbb, 0x2b1d16, 0x86695a, 0xdbc5b2, 0xb5452b, 0xc4733a),
    theme!("neon", "Neón", true, 0x09090b, 0x111114, 0x1b1b21, 0xf2f2f5, 0x8a8a99, 0x232329, 0xd4ff3a, 0xb08cff),
    theme!("nieve", "Nieve", false, 0xffffff, 0xf3f4f6, 0xe7e9ee, 0x111827, 0x6b7280, 0xe5e7eb, 0x2563eb, 0xf2b33d),
    theme!("contraste", "Alto contraste", true, 0x000000, 0x000000, 0x1f1f1f, 0xffffff, 0xe0e0e0, 0xffffff, 0xffd400, 0xffd400),
];

pub const ACCENTS: [u32; 8] = [0xff7a45, 0xe5484d, 0xf5c518, 0x30a46c, 0x2563eb, 0x6aa8ff, 0x8e4ec6, 0xd4ff3a];

pub fn theme_by_id(id: &str) -> Theme {
    *THEMES.iter().find(|t| t.id == id).unwrap_or(&THEMES[0])
}

pub fn parse_hex(s: &str) -> Option<Color32> {
    let s = s.trim().trim_start_matches('#');
    if s.len() != 6 {
        return None;
    }
    u32::from_str_radix(s, 16).ok().map(hex)
}

pub fn to_hex(c: Color32) -> String {
    format!("#{:02x}{:02x}{:02x}", c.r(), c.g(), c.b())
}

fn lum(c: Color32) -> f32 {
    let f = |v: u8| {
        let v = v as f32 / 255.0;
        if v <= 0.03928 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) }
    };
    0.2126 * f(c.r()) + 0.7152 * f(c.g()) + 0.0722 * f(c.b())
}

/// Mezcla dos colores. También mezcla la transparencia, para que el modo cristal siga siendo cristal.
pub fn mix(a: Color32, b: Color32, t: f32) -> Color32 {
    let l = |x: u8, y: u8| (x as f32 + (y as f32 - x as f32) * t).round() as u8;
    if a.is_opaque() && b.is_opaque() {
        return Color32::from_rgb(l(a.r(), b.r()), l(a.g(), b.g()), l(a.b(), b.b()));
    }
    let (a, b) = (a.to_srgba_unmultiplied(), b.to_srgba_unmultiplied());
    Color32::from_rgba_unmultiplied(l(a[0], b[0]), l(a[1], b[1]), l(a[2], b[2]), l(a[3], b[3]))
}

fn alpha(c: Color32, a: f32) -> Color32 {
    Color32::from_rgba_unmultiplied(c.r(), c.g(), c.b(), (a.clamp(0.0, 1.0) * 255.0).round() as u8)
}

/// Vuelve translúcidos los fondos del tema. `a` es la opacidad del fondo principal (0–1).
pub fn glassify(t: &mut Theme, a: f32) {
    t.bg = alpha(t.bg, a);
    // barras laterales algo más transparentes: dan profundidad, como capas de cristal
    t.bg2 = alpha(t.bg2, a * 0.82);
    t.bg3 = alpha(t.bg3, 0.25 + a * 0.6);
    // bordes con brillo, el «filo» del cristal
    t.line = alpha(Color32::WHITE, if t.dark { 0.10 } else { 0.55 });
    // detrás puede haber cualquier cosa: el texto secundario necesita más contraste
    t.fg2 = mix(t.fg2, t.fg, if t.dark { 0.25 } else { 0.45 });
}

/// Paleta ya resuelta (tema + acento elegido) que usa toda la interfaz.
#[derive(Clone, Copy)]
pub struct Pal {
    pub t: Theme,
    pub accent: Color32,
    pub on_accent: Color32,
    pub sel: Color32,
    pub sel_line: Color32,
    pub hover: Color32,
    pub file: Color32,
    pub radius: u8,
    pub row_h: f32,
    pub font: f32,
    /// Fondo de lo que flota (ventanas, menús, paleta): casi opaco también en modo cristal.
    pub over: Color32,
    pub glass: bool,
}

impl Pal {
    pub fn new(mut t: Theme, accent: Option<Color32>, radius: u8, density: &str, font: f32, glass: Option<f32>) -> Self {
        let over = match glass {
            Some(_) => alpha(t.bg2, 0.94),
            None => t.bg2,
        };
        if let Some(a) = glass {
            glassify(&mut t, a);
        }
        let accent = accent.unwrap_or(t.accent);
        let on_accent = if lum(accent) > 0.45 { hex(0x111111) } else { Color32::WHITE };
        let sel = mix(t.bg, accent, if t.dark { 0.22 } else { 0.16 });
        let sel_line = mix(t.bg, accent, 0.55);
        let hover = mix(t.bg, t.fg, if t.dark { 0.06 } else { 0.05 });
        let file = if t.dark { hex(0xb9b7b0) } else { hex(0x8a857a) };
        let base = match density {
            "compacta" => 22.0,
            "amplia" => 32.0,
            _ => 27.0,
        };
        Pal { t, accent, on_accent, sel, sel_line, hover, file, radius, row_h: base + (font - 13.0), font, over, glass: glass.is_some() }
    }
    pub fn r(&self) -> CornerRadius {
        CornerRadius::same(self.radius)
    }
    pub fn rs(&self) -> CornerRadius {
        CornerRadius::same(self.radius.saturating_sub(2))
    }
}

pub fn install_fonts(ctx: &egui::Context) {
    let mut fonts = FontDefinitions::default();
    fonts.font_data.insert(
        "inter".into(),
        Arc::new(FontData::from_static(include_bytes!("../assets/fonts/Inter-Regular.ttf"))),
    );
    fonts.font_data.insert(
        "inter-semi".into(),
        Arc::new(FontData::from_static(include_bytes!("../assets/fonts/Inter-SemiBold.ttf"))),
    );
    egui_phosphor::add_to_fonts(&mut fonts, egui_phosphor::Variant::Regular);
    // Inter va primero; los iconos (zona privada de Unicode) detrás. Inter viene sin esa zona para no taparlos.
    let icons: Vec<String> = fonts.families[&FontFamily::Proportional]
        .iter()
        .filter(|n| n.contains("phosphor"))
        .cloned()
        .collect();
    let rest: Vec<String> = fonts.families[&FontFamily::Proportional]
        .iter()
        .filter(|n| !n.contains("phosphor"))
        .cloned()
        .collect();
    let mut prop = vec!["inter".to_string()];
    prop.extend(icons.iter().cloned());
    prop.extend(rest.iter().cloned());
    fonts.families.insert(FontFamily::Proportional, prop);
    let mut bold = vec!["inter-semi".to_string()];
    bold.extend(icons.iter().cloned());
    bold.extend(rest.iter().cloned());
    fonts.families.insert(FontFamily::Name("semi".into()), bold);
    if let Some(m) = fonts.families.get_mut(&FontFamily::Monospace) {
        m.extend(icons);
    }
    ctx.set_fonts(fonts);
}

pub fn semi(size: f32) -> FontId {
    FontId::new(size, FontFamily::Name("semi".into()))
}

pub fn apply(ctx: &egui::Context, p: &Pal) {
    let t = p.t;
    let mut v = if t.dark { egui::Visuals::dark() } else { egui::Visuals::light() };
    v.panel_fill = t.bg;
    v.window_fill = p.over;
    v.extreme_bg_color = if t.dark { mix(t.bg, Color32::BLACK, 0.25) } else { Color32::WHITE };
    v.faint_bg_color = t.bg2;
    v.window_stroke = Stroke::new(1.0, t.line);
    v.window_corner_radius = CornerRadius::same(p.radius.saturating_add(4));
    v.menu_corner_radius = p.r();
    v.override_text_color = Some(t.fg);
    v.hyperlink_color = p.accent;
    v.selection.bg_fill = mix(t.bg, p.accent, 0.4);
    v.selection.stroke = Stroke::new(1.0, p.accent);
    v.text_cursor.stroke = Stroke::new(2.0, p.accent);
    v.popup_shadow = egui::Shadow {
        offset: [0, 8],
        blur: 24,
        spread: 0,
        color: Color32::from_black_alpha(if t.dark { 140 } else { 45 }),
    };
    v.window_shadow = egui::Shadow {
        offset: [0, 16],
        blur: 48,
        spread: 0,
        color: Color32::from_black_alpha(if t.dark { 160 } else { 50 }),
    };
    let w = &mut v.widgets;
    for (st, fill) in [
        (&mut w.noninteractive, t.bg2),
        (&mut w.inactive, t.bg3),
        (&mut w.hovered, mix(t.bg3, t.fg, 0.08)),
        (&mut w.active, mix(t.bg3, t.fg, 0.14)),
        (&mut w.open, t.bg3),
    ] {
        st.bg_fill = fill;
        st.weak_bg_fill = fill;
        st.corner_radius = p.rs();
        st.fg_stroke.color = t.fg;
    }
    w.noninteractive.bg_stroke = Stroke::new(1.0, t.line);
    w.noninteractive.fg_stroke.color = t.fg2;
    w.inactive.bg_stroke = Stroke::NONE;
    w.inactive.weak_bg_fill = Color32::TRANSPARENT;
    w.hovered.bg_stroke = Stroke::NONE;
    w.active.bg_stroke = Stroke::NONE;
    let f = p.font;
    ctx.set_theme(if t.dark { egui::Theme::Dark } else { egui::Theme::Light });
    ctx.all_styles_mut(|s| {
        s.visuals = v.clone();
        s.text_styles = [
            (TextStyle::Small, FontId::proportional(f - 2.0)),
            (TextStyle::Body, FontId::proportional(f)),
            (TextStyle::Button, FontId::proportional(f)),
            (TextStyle::Heading, semi(f + 6.0)),
            (TextStyle::Monospace, FontId::monospace(f - 0.5)),
        ]
        .into();
        s.spacing.item_spacing = egui::vec2(6.0, 4.0);
        s.spacing.button_padding = egui::vec2(8.0, 4.0);
        s.spacing.interact_size.y = 26.0;
        s.spacing.menu_margin = egui::Margin::same(6);
        s.spacing.scroll.bar_width = 8.0;
        s.spacing.scroll.floating = true;
        s.interaction.selectable_labels = false;
        s.animation_time = 0.12;
    });
}

/* ---------- iconos y tipos ---------- */

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Kind {
    Folder,
    Image,
    Video,
    Audio,
    Text,
    Code,
    Pdf,
    Archive,
    Doc,
    Sheet,
    Slides,
    Exe,
    Font,
    Other,
}

pub fn kind_of(ext: &str) -> Kind {
    match ext {
        "png" | "jpg" | "jpeg" | "gif" | "bmp" | "webp" | "ico" | "tif" | "tiff" | "svg" | "heic" | "avif" | "psd"
        | "raw" | "cr2" | "nef" => Kind::Image,
        "mp4" | "mkv" | "mov" | "avi" | "webm" | "wmv" | "flv" | "m4v" | "mpg" | "mpeg" => Kind::Video,
        "mp3" | "wav" | "flac" | "ogg" | "m4a" | "aac" | "wma" | "opus" | "mid" => Kind::Audio,
        "txt" | "md" | "log" | "ini" | "cfg" | "conf" | "csv" | "tsv" | "nfo" | "rtf" => Kind::Text,
        "rs" | "c" | "h" | "cpp" | "hpp" | "cs" | "java" | "kt" | "py" | "js" | "mjs" | "ts" | "tsx" | "jsx"
        | "html" | "htm" | "css" | "scss" | "json" | "toml" | "yaml" | "yml" | "xml" | "sh" | "bat" | "cmd"
        | "ps1" | "go" | "php" | "rb" | "lua" | "sql" | "vue" | "svelte" | "swift" | "dart" | "gradle" | "lock" => {
            Kind::Code
        }
        "pdf" => Kind::Pdf,
        "zip" | "rar" | "7z" | "tar" | "gz" | "bz2" | "xz" | "zst" | "cab" | "iso" => Kind::Archive,
        "doc" | "docx" | "odt" | "pages" => Kind::Doc,
        "xls" | "xlsx" | "ods" | "numbers" => Kind::Sheet,
        "ppt" | "pptx" | "odp" | "key" => Kind::Slides,
        "exe" | "msi" | "appx" | "msix" | "dll" | "lnk" | "app" | "apk" | "deb" | "rpm" => Kind::Exe,
        "ttf" | "otf" | "woff" | "woff2" => Kind::Font,
        _ => Kind::Other,
    }
}

impl Kind {
    pub fn icon(self) -> &'static str {
        match self {
            Kind::Folder => ph::FOLDER_SIMPLE,
            Kind::Image => ph::FILE_IMAGE,
            Kind::Video => ph::FILE_VIDEO,
            Kind::Audio => ph::FILE_AUDIO,
            Kind::Text => ph::FILE_TEXT,
            Kind::Code => ph::FILE_CODE,
            Kind::Pdf => ph::FILE_PDF,
            Kind::Archive => ph::FILE_ZIP,
            Kind::Doc => ph::FILE_DOC,
            Kind::Sheet => ph::FILE_XLS,
            Kind::Slides => ph::FILE_PPT,
            Kind::Exe => ph::APP_WINDOW,
            Kind::Font => ph::TEXT_AA,
            Kind::Other => ph::FILE,
        }
    }
    pub fn color(self, p: &Pal) -> Color32 {
        match self {
            Kind::Folder => p.t.folder,
            Kind::Image => hex(0x3fb37f),
            Kind::Video => hex(0xe5484d),
            Kind::Audio => hex(0xb26cf0),
            Kind::Text => p.file,
            Kind::Code => hex(0x4c9bf5),
            Kind::Pdf => hex(0xe5534b),
            Kind::Archive => hex(0xd9a03b),
            Kind::Doc => hex(0x3e7ef7),
            Kind::Sheet => hex(0x2f9e63),
            Kind::Slides => hex(0xf0713a),
            Kind::Exe => hex(0x7c8cf8),
            Kind::Font => hex(0xd36aa8),
            Kind::Other => p.file,
        }
    }
    pub fn label(self, ext: &str) -> String {
        let e = ext.to_uppercase();
        match self {
            Kind::Folder => "Carpeta".into(),
            Kind::Image => format!("Imagen {e}"),
            Kind::Video => format!("Vídeo {e}"),
            Kind::Audio => format!("Audio {e}"),
            Kind::Pdf => "Documento PDF".into(),
            Kind::Archive => format!("Archivo {e}"),
            Kind::Doc => "Documento de texto".into(),
            Kind::Sheet => "Hoja de cálculo".into(),
            Kind::Slides => "Presentación".into(),
            Kind::Exe if ext == "lnk" => "Acceso directo".into(),
            Kind::Exe => format!("Aplicación {e}"),
            Kind::Font => format!("Fuente {e}"),
            _ if e.is_empty() => "Archivo".into(),
            _ => format!("Archivo {e}"),
        }
    }
    pub fn is_thumbable(ext: &str) -> bool {
        matches!(ext, "png" | "jpg" | "jpeg" | "gif" | "bmp" | "webp" | "ico" | "tif" | "tiff")
    }
    pub fn is_textual(self) -> bool {
        matches!(self, Kind::Text | Kind::Code)
    }
}
