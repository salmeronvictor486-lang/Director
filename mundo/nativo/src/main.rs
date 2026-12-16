//! Mundo · explorador de archivos nativo para Windows, escrito en Rust.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
#![allow(deprecated)]

mod app;
mod config;
mod fsops;
mod glass;
mod theme;
mod thumbs;
mod ui;
mod ui2;
mod util;

use std::path::PathBuf;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Instant;

/// Momento de arranque (para medir cuánto tarda en salir la primera imagen).
pub static START: OnceLock<Instant> = OnceLock::new();

/// Modo captura (MUNDO_SHOT): prepara una escena, hace una foto de la ventana y cierra.
/// Sirve para las capturas del README y para probar la interfaz sin tocarla.
pub struct Shot {
    out: PathBuf,
    steps: Vec<String>,
    applied: bool,
    requested: bool,
    image: Arc<Mutex<Option<Arc<egui::ColorImage>>>>,
    started: u64,
}

impl Shot {
    fn from_env() -> Option<Self> {
        let out = std::env::var_os("MUNDO_SHOT")?;
        let steps = std::env::var("MUNDO_SHOT_DO")
            .unwrap_or_default()
            .split(';')
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();
        Some(Shot { out: out.into(), steps, applied: false, requested: false, image: Default::default(), started: 0 })
    }
}

pub fn shot_step(app: &mut app::App, ctx: &egui::Context) {
    let Some(mut shot) = app.shot.take() else { return };
    ctx.request_repaint();
    if !shot.applied && app.frame_no > 3 {
        shot.applied = true;
        shot.started = app.frame_no;
        for s in shot.steps.clone() {
            let (k, v) = s.split_once('=').unwrap_or((s.as_str(), ""));
            match k {
                "dir" => app.go_path(v),
                "dir2" => {
                    if app.panes.len() < 2 {
                        app.toggle_dual();
                    }
                    app.active = 1;
                    app.go_path(v);
                }
                "pane" => app.active = v.parse().unwrap_or(0).min(app.panes.len() - 1),
                "theme" => {
                    app.cfg.theme = v.into();
                    app.restyle();
                }
                "view" => app.run(match v {
                    "grid" => app::Cmd::ViewGrid,
                    "tiles" => app::Cmd::ViewTiles,
                    _ => app::Cmd::ViewDetails,
                }),
                "select" => {
                    let t = app.tab_mut();
                    t.pending_sel = v.split(',').map(String::from).collect();
                    if !t.loading {
                        app::apply_pending(t);
                    }
                }
                "filter" => {
                    app.tab_mut().filter = v.into();
                    app.tab_mut().dirty = true;
                }
                "search" => {
                    if let Some(root) = app.tab().loc.dir().map(|d| d.to_path_buf()) {
                        let p = app.active;
                        app.navigate(p, app::Loc::Search { root, query: v.into() });
                    }
                }
                "trash" => app.run(app::Cmd::OpenTrash),
                "home" => app.run(app::Cmd::Home),
                "palette" => app.palette = Some((v.into(), 0)),
                "settings" => app.settings = true,
                "quicklook" => app.quicklook = true,
                "nopreview" => app.cfg.preview = false,
                "preview" => app.cfg.preview = true,
                "nosidebar" => app.cfg.sidebar = false,
                "toast" => app.toast(app::ToastKind::Ok, v),
                "rename" => app.run(app::Cmd::Rename),
                "grid" => app.cfg.grid_size = v.parse().unwrap_or(112.0),
                "menu" => {}
                _ => eprintln!("paso desconocido: {k}"),
            }
        }
    }
    let busy = app.panes.iter().any(|p| p.tabs.iter().any(|t| t.loading || t.searching)) || !app.busy.is_empty();
    let waited = app.frame_no.saturating_sub(shot.started);
    if shot.applied && !shot.requested && ((waited > 40 && !busy) || waited > 400) {
        shot.requested = true;
        let slot = shot.image.clone();
        ctx.send_viewport_cmd(egui::ViewportCommand::Screenshot(egui::ScreenshotCallback::new(move |img| {
            *slot.lock().unwrap() = Some(img);
        })));
    }
    let img = shot.image.lock().unwrap().take();
    if let Some(img) = img {
        let [w, h] = img.size();
        let mut buf = Vec::with_capacity(w * h * 4);
        for p in img.pixels() {
            if glass::live() {
                buf.extend_from_slice(&p.to_srgba_unmultiplied());
            } else {
                buf.extend_from_slice(&[p.r(), p.g(), p.b(), 255]);
            }
        }
        match image::RgbaImage::from_raw(w as u32, h as u32, buf).map(|i| i.save(&shot.out)) {
            Some(Ok(())) => eprintln!("captura guardada en {}", shot.out.display()),
            _ => eprintln!("no se pudo guardar la captura"),
        }
        ctx.send_viewport_cmd(egui::ViewportCommand::Close);
        return;
    }
    app.shot = Some(shot);
}

struct Mundo(app::App);

impl eframe::App for Mundo {
    fn ui(&mut self, ui: &mut egui::Ui, frame: &mut eframe::Frame) {
        ui::draw(&mut self.0, ui);
        let app = &mut self.0;
        if app.backdrop_dirty && glass::live() {
            app.backdrop_dirty = false;
            if let Err(e) = glass::apply(frame, &app.cfg.glass, app.pal.t.dark) {
                eprintln!("efecto cristal no disponible: {e}");
            }
        }
    }

    fn on_exit(&mut self, _gl: Option<&eframe::glow::Context>) {
        self.0.save_now();
    }

    fn clear_color(&self, _visuals: &egui::Visuals) -> [f32; 4] {
        if glass::live() {
            // la ventana es transparente: el fondo lo pintan los paneles (con su opacidad)
            return [0.0; 4];
        }
        let c = self.0.pal.t.bg;
        [c.r() as f32 / 255.0, c.g() as f32 / 255.0, c.b() as f32 / 255.0, 1.0]
    }
}

fn icon() -> egui::IconData {
    let img = image::load_from_memory(include_bytes!("../assets/icon-256.png")).expect("icono").to_rgba8();
    let (w, h) = img.dimensions();
    egui::IconData { rgba: img.into_raw(), width: w, height: h }
}

fn options(renderer: eframe::Renderer, shot: bool, transparent: bool) -> eframe::NativeOptions {
    let size = std::env::var("MUNDO_SIZE")
        .ok()
        .and_then(|s| s.split_once('x').and_then(|(a, b)| Some([a.parse().ok()?, b.parse().ok()?])))
        .unwrap_or([1320.0, 840.0]);
    eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_title("Mundo")
            .with_app_id("mundo")
            .with_inner_size(size)
            .with_min_inner_size([760.0, 480.0])
            .with_decorations(false)
            .with_transparent(transparent)
            .with_icon(icon()),
        renderer,
        // Ctrl+C/X/V y Mayús+Supr llegan como teclas: Mundo decide si son archivos o texto
        clipboard_shortcuts: false,
        persist_window: !shot,
        centered: true,
        ..Default::default()
    }
}

fn main() -> eframe::Result {
    START.get_or_init(Instant::now);
    let shot = Shot::from_env();
    let is_shot = shot.is_some();
    let shot = Mutex::new(shot);
    let mut pick = std::env::var("MUNDO_RENDERER").unwrap_or_default().to_lowercase();
    // El cristal necesita una ventana transparente, que en Windows solo va bien con OpenGL.
    let transparent = glass::wanted(&config::Config::load().glass);
    glass::set_live(transparent);
    if transparent && pick.is_empty() {
        pick = "glow".into();
    }
    let first = if pick == "glow" { eframe::Renderer::Glow } else { eframe::Renderer::Wgpu };
    let run = |r: eframe::Renderer| {
        eframe::run_native(
            "Mundo",
            options(r, is_shot, transparent),
            Box::new(|cc| Ok(Box::new(Mundo(app::App::new(cc, shot.lock().unwrap().take()))))),
        )
    };
    match run(first) {
        // sin GPU compatible con wgpu (máquinas virtuales, drivers viejos): probamos con OpenGL
        Err(e) if pick.is_empty() => {
            eprintln!("wgpu no disponible ({e}); se usa OpenGL");
            run(eframe::Renderer::Glow)
        }
        r => r,
    }
}
