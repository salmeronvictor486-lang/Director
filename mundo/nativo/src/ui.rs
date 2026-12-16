//! Interfaz: ventana, barra lateral, paneles y vistas de archivos.

use crate::app::*;
use crate::config::{Config, SortKey, View};
use crate::fsops::{self, DriveKind, Known};
use crate::theme::{mix, semi, Kind, Pal};
use crate::thumbs::Thumbs;
use crate::ui2;
use crate::util;
use egui::text::{LayoutJob, TextWrapping};
use egui::{
    pos2, vec2, Align, Align2, Color32, CornerRadius, CursorIcon, FontId, Galley, Id, Key, Modifiers, Painter,
    Pos2, Rect, Response, Sense, Stroke, StrokeKind, Ui, UiBuilder, ViewportCommand,
};
use egui_phosphor::regular as ph;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

/// Lo que la interfaz pide hacer; se aplica al final del fotograma.
pub enum Act {
    Cmd(Cmd),
    Nav(usize, Loc),
    NewTab(Loc),
    Focus(usize),
    SelTab(usize, usize),
    CloseTab(usize, usize),
    Open(usize, String),
    Rename(usize, String, String),
    Drop { dest: PathBuf, paths: Vec<PathBuf>, copy: bool },
    GoPath(usize, String),
    Search(usize, String),
    Sort(usize, SortKey),
    RemoveFav(PathBuf),
    Calc(PathBuf),
}

/// Lo que necesitan las vistas mientras dibujan una pestaña.
pub struct Cx<'a> {
    pub pal: &'a Pal,
    pub cfg: &'a Config,
    pub thumbs: &'a mut Thumbs,
    pub sizes: &'a HashMap<PathBuf, (u64, u64)>,
    pub cut: &'a HashSet<PathBuf>,
    pub acts: &'a mut Vec<Act>,
    pub enabled: &'a [bool],
    pub pane: usize,
    pub active: bool,
}

/* ---------- dibujo de piezas pequeñas ---------- */

pub fn galley(ui: &Ui, text: &str, font: FontId, color: Color32, width: f32) -> Arc<Galley> {
    let mut job = LayoutJob::simple_singleline(text.to_owned(), font, color);
    job.wrap = TextWrapping::truncate_at_width(width.max(8.0));
    ui.painter().layout_job(job)
}

pub fn text_at(ui: &Ui, pos: Pos2, align: Align2, text: &str, font: FontId, color: Color32, width: f32) -> Rect {
    let g = galley(ui, text, font, color, width);
    let rect = align.anchor_size(pos, g.size());
    ui.painter().galley(rect.min, g, color);
    rect
}

/// Carpeta dibujada (más vistosa que un icono de fuente).
pub fn paint_folder(p: &Painter, r: Rect, color: Color32, open: bool) {
    let w = r.width();
    let h = r.height();
    let rad = (w * 0.09).clamp(1.5, 10.0) as u8;
    let back = mix(color, Color32::BLACK, 0.22);
    let tab = Rect::from_min_size(pos2(r.left(), r.top() + h * 0.12), vec2(w * 0.42, h * 0.2));
    p.rect_filled(tab, CornerRadius::same(rad), back);
    let body_back = Rect::from_min_max(pos2(r.left(), r.top() + h * 0.2), pos2(r.right(), r.bottom() - h * 0.06));
    p.rect_filled(body_back, CornerRadius::same(rad), back);
    let lift = if open { h * 0.12 } else { 0.0 };
    let front = Rect::from_min_max(pos2(r.left(), r.top() + h * 0.3 + lift), pos2(r.right(), r.bottom() - h * 0.06));
    p.rect_filled(front, CornerRadius::same(rad), color);
    let shine = Rect::from_min_max(front.left_top() + vec2(0.0, 0.0), pos2(front.right(), front.top() + (h * 0.05).max(1.0)));
    p.rect_filled(
        shine,
        CornerRadius { nw: rad, ne: rad, sw: 0, se: 0 },
        mix(color, Color32::WHITE, 0.25),
    );
}

/// Hoja con la esquina doblada y una etiqueta con la extensión.
pub fn paint_file(ui: &Ui, r: Rect, it_kind: Kind, ext: &str, pal: &Pal) {
    let p = ui.painter();
    let w = r.height() * 0.78;
    let page = Rect::from_center_size(r.center(), vec2(w, r.height()));
    let fold = w * 0.3;
    let paper = if pal.t.dark { Color32::from_rgb(0x2c, 0x2d, 0x33) } else { Color32::WHITE };
    let edge = if pal.t.dark { Color32::from_rgb(0x4a, 0x4b, 0x53) } else { Color32::from_rgb(0xc9, 0xc3, 0xb6) };
    let pts = vec![
        page.left_top(),
        pos2(page.right() - fold, page.top()),
        pos2(page.right(), page.top() + fold),
        page.right_bottom(),
        page.left_bottom(),
    ];
    p.add(egui::Shape::convex_polygon(pts, paper, Stroke::new(1.0, edge)));
    p.add(egui::Shape::convex_polygon(
        vec![pos2(page.right() - fold, page.top()), pos2(page.right() - fold, page.top() + fold), pos2(page.right(), page.top() + fold)],
        mix(paper, edge, 0.6),
        Stroke::new(1.0, edge),
    ));
    let c = it_kind.color(pal);
    let icon_size = (w * 0.42).max(8.0);
    p.text(page.center() - vec2(0.0, page.height() * 0.06), Align2::CENTER_CENTER, it_kind.icon(), FontId::proportional(icon_size), c);
    if !ext.is_empty() && r.height() >= 40.0 {
        let label = ext.to_uppercase();
        let label = if label.chars().count() > 5 { label.chars().take(5).collect() } else { label };
        let f = semi((w * 0.17).clamp(8.0, 13.0));
        let g = ui.painter().layout_no_wrap(label, f, Color32::WHITE);
        let badge = Rect::from_center_size(
            pos2(page.left() + w * 0.08 + g.size().x / 2.0 + 4.0, page.bottom() - page.height() * 0.2),
            g.size() + vec2(8.0, 2.0),
        );
        p.rect_filled(badge, CornerRadius::same(3), c);
        p.galley(badge.center() - g.size() / 2.0, g, Color32::WHITE);
    }
}

pub fn icon_btn(ui: &mut Ui, icon: &str, tip: &str, on: bool, pal: &Pal) -> Response {
    let (rect, r) = ui.allocate_exact_size(vec2(30.0, 28.0), Sense::click());
    let col = if on {
        ui.painter().rect_filled(rect, pal.rs(), mix(pal.t.bg, pal.accent, 0.18));
        pal.accent
    } else if r.hovered() {
        ui.painter().rect_filled(rect, pal.rs(), pal.hover);
        pal.t.fg
    } else {
        pal.t.fg2
    };
    ui.painter().text(rect.center(), Align2::CENTER_CENTER, icon, FontId::proportional(16.0), col);
    let r = if tip.is_empty() { r } else { r.on_hover_text(tip) };
    r.on_hover_cursor(CursorIcon::PointingHand)
}

fn icon_btn_enabled(ui: &mut Ui, icon: &str, tip: &str, enabled: bool, pal: &Pal) -> bool {
    let (rect, r) = ui.allocate_exact_size(vec2(30.0, 28.0), if enabled { Sense::click() } else { Sense::hover() });
    let col = if !enabled {
        mix(pal.t.bg, pal.t.fg2, 0.45)
    } else if r.hovered() {
        ui.painter().rect_filled(rect, pal.rs(), pal.hover);
        pal.t.fg
    } else {
        pal.t.fg2
    };
    ui.painter().text(rect.center(), Align2::CENTER_CENTER, icon, FontId::proportional(16.0), col);
    enabled && r.on_hover_text(tip).clicked()
}

pub fn menu_item(ui: &mut Ui, cx_enabled: &[bool], cmd: Cmd, acts: &mut Vec<Act>) {
    let on = cx_enabled[cmd as usize];
    let btn = egui::Button::new(format!("{}   {}", cmd.icon(), cmd.label())).shortcut_text(cmd.keys());
    if ui.add_enabled(on, btn).clicked() {
        acts.push(Act::Cmd(cmd));
        ui.close();
    }
}

/* ---------- fotograma completo ---------- */

pub fn draw(app: &mut App, ui: &mut Ui) {
    let ctx = ui.ctx().clone();
    app.frame_no += 1;
    if app.frame_no == 2 && std::env::var_os("MUNDO_DEBUG").is_some() {
        if let Some(t) = crate::START.get() {
            eprintln!("primera imagen en {:?}", t.elapsed());
        }
    }
    app.pump();
    let modal_open = app.palette.is_some() || app.settings || app.confirm.is_some();
    if !modal_open {
        keys(app, &ctx);
    }

    let mut acts: Vec<Act> = Vec::new();
    let enabled: Vec<bool> = Cmd::ALL.iter().map(|c| app.enabled(*c)).collect();
    let pal = app.pal;

    titlebar(app, ui, &ctx, &mut acts);
    statusbar(app, ui, &mut acts);
    if app.cfg.sidebar {
        egui::Panel::left("sidebar")
            .resizable(true)
            .default_size(app.cfg.side_w)
            .size_range(170.0..=380.0)
            .frame(egui::Frame::new().fill(pal.t.bg2).inner_margin(egui::Margin { left: 8, right: 6, top: 8, bottom: 8 }))
            .show(ui, |ui| sidebar(app, ui, &mut acts));
    }
    if app.cfg.preview {
        egui::Panel::right("preview")
            .resizable(true)
            .default_size(app.cfg.prev_w)
            .size_range(240.0..=640.0)
            .frame(egui::Frame::new().fill(pal.t.bg2).inner_margin(egui::Margin::same(14)))
            .show(ui, |ui| ui2::preview_panel(app, ui, &mut acts));
    }
    egui::CentralPanel::no_frame().show(ui, |ui| {
        let full = ui.available_rect_before_wrap();
        if pal.glass {
            // con la ventana transparente no hay color de fondo: lo pinta el propio panel
            ui.painter().rect_filled(full, 0.0, pal.t.bg);
        }
        let n = app.panes.len();
        let w = (full.width() - (n as f32 - 1.0)) / n as f32;
        for p in 0..n {
            let rect = Rect::from_min_size(pos2(full.left() + p as f32 * (w + 1.0), full.top()), vec2(w, full.height()));
            if p > 0 {
                ui.painter().vline(rect.left() - 0.5, full.y_range(), Stroke::new(1.0, pal.t.line));
            }
            let mut child = ui.new_child(UiBuilder::new().max_rect(rect).id_salt(("pane", p)));
            child.set_clip_rect(rect);
            pane(app, &mut child, p, &enabled, &mut acts);
            if ctx.input(|i| i.pointer.any_pressed()) && ctx.pointer_interact_pos().is_some_and(|q| rect.contains(q)) {
                acts.push(Act::Focus(p));
            }
        }
    });

    ui2::overlays(app, &ctx, &mut acts);
    external_drop(app, &ctx);
    drag_ghost(app, &ctx);
    resize_edges(&ctx);

    for a in acts {
        apply(app, a);
    }
    crate::shot_step(app, &ctx);
}

fn apply(app: &mut App, a: Act) {
    match a {
        Act::Cmd(c) => app.run(c),
        Act::Nav(p, loc) => {
            if p < app.panes.len() {
                app.navigate(p, loc)
            }
        }
        Act::NewTab(loc) => app.new_tab(Some(loc)),
        Act::Focus(p) => {
            if p < app.panes.len() {
                app.active = p
            }
        }
        Act::SelTab(p, t) => {
            app.active = p;
            app.panes[p].active = t;
        }
        Act::CloseTab(p, t) => app.close_tab(p, t),
        Act::Open(p, key) => app.open_item(p, &key),
        Act::Rename(p, key, name) => app.commit_rename(p, key, name),
        Act::Drop { dest, paths, copy } => app.transfer(paths, dest, copy),
        Act::GoPath(p, s) => {
            app.active = p;
            app.tab_mut().path_edit = None;
            app.go_path(&s)
        }
        Act::Search(p, q) => {
            app.active = p;
            let root = match &app.tab().loc {
                Loc::Dir(d) => Some(d.clone()),
                Loc::Search { root, .. } => Some(root.clone()),
                _ => None,
            };
            if let Some(root) = root {
                if !q.trim().is_empty() {
                    app.navigate(p, Loc::Search { root, query: q.trim().to_string() });
                }
            }
        }
        Act::Sort(p, k) => {
            let tab = app.panes[p].tab_mut();
            if tab.sort == k {
                tab.asc = !tab.asc;
            } else {
                tab.sort = k;
                tab.asc = !matches!(k, SortKey::Modified | SortKey::Size);
            }
            tab.dirty = true;
        }
        Act::RemoveFav(p) => {
            app.cfg.favs.retain(|x| x != &p);
            app.save_cfg_soon();
        }
        Act::Calc(p) => app.calc_size(p),
    }
}

/* ---------- teclado ---------- */

/// Texto del portapapeles del sistema (para pegar en los cuadros de texto).
fn clipboard_text() -> Option<String> {
    arboard::Clipboard::new().ok()?.get_text().ok().filter(|t| !t.is_empty())
}

fn keys(app: &mut App, ctx: &egui::Context) {
    let typing = ctx.text_edit_focused();
    if typing {
        // los atajos de portapapeles se entregan a mano a los cuadros de texto
        ctx.input_mut(|i| {
            let c = Modifiers::COMMAND;
            if i.consume_key(c, Key::C) || i.consume_key(c, Key::Insert) {
                i.events.push(egui::Event::Copy);
            }
            if i.consume_key(c, Key::X) {
                i.events.push(egui::Event::Cut);
            }
            if i.consume_key(c, Key::V) || i.consume_key(Modifiers::SHIFT, Key::Insert) {
                if let Some(t) = clipboard_text() {
                    i.events.push(egui::Event::Paste(t.replace("\r\n", "\n")));
                }
            }
        });
    }
    let mut cmds: Vec<Cmd> = Vec::new();
    let mut moves: Vec<(isize, bool)> = Vec::new();
    let mut text = String::new();
    let cols = app.tab().cols.max(1) as isize;
    let grid = app.tab().mode != View::Details;
    let page = ((app.tab().view_h / app.pal.row_h) as isize - 1).max(1);
    let ql = app.quicklook;
    let mut zoom = 1.0;
    ctx.input_mut(|i| {
        let c = Modifiers::COMMAND;
        let cs = Modifiers::COMMAND | Modifiers::SHIFT;
        let ca = Modifiers::COMMAND | Modifiers::ALT;
        let a = Modifiers::ALT;
        let s = Modifiers::SHIFT;
        let n = Modifiers::NONE;
        let mut k = |m: Modifiers, key: Key, cmd: Cmd| {
            if i.consume_key(m, key) {
                cmds.push(cmd);
            }
        };
        k(c, Key::K, Cmd::Palette);
        k(cs, Key::P, Cmd::Palette);
        k(c, Key::Comma, Cmd::Settings);
        if typing {
            return;
        }
        k(cs, Key::Tab, Cmd::PrevTab);
        k(c, Key::Tab, Cmd::NextTab);
        k(c, Key::T, Cmd::NewTab);
        k(c, Key::W, Cmd::CloseTab);
        k(a, Key::ArrowLeft, Cmd::Back);
        k(a, Key::ArrowRight, Cmd::Forward);
        k(a, Key::ArrowUp, Cmd::Up);
        k(a, Key::Home, Cmd::Home);
        k(n, Key::Backspace, Cmd::Up);
        k(n, Key::F5, Cmd::Refresh);
        k(c, Key::R, Cmd::Refresh);
        k(cs, Key::C, Cmd::CopyPath);
        k(c, Key::C, Cmd::Copy);
        k(c, Key::X, Cmd::Cut);
        k(c, Key::V, Cmd::Paste);
        k(n, Key::F2, Cmd::Rename);
        k(s, Key::Delete, Cmd::DeleteForever);
        k(n, Key::Delete, Cmd::Trash);
        k(cs, Key::N, Cmd::NewFolder);
        k(ca, Key::N, Cmd::NewFile);
        k(c, Key::A, Cmd::SelectAll);
        k(c, Key::I, Cmd::InvertSel);
        k(cs, Key::Z, Cmd::Redo);
        k(c, Key::Z, Cmd::Undo);
        k(c, Key::Y, Cmd::Redo);
        k(cs, Key::F, Cmd::Search);
        k(c, Key::F, Cmd::Filter);
        k(c, Key::L, Cmd::PathEdit);
        k(a, Key::D, Cmd::PathEdit);
        k(c, Key::H, Cmd::ToggleHidden);
        k(c, Key::B, Cmd::ToggleSidebar);
        k(a, Key::P, Cmd::TogglePreview);
        k(n, Key::F3, Cmd::ToggleDual);
        k(n, Key::F6, Cmd::CopyToOther);
        k(n, Key::F7, Cmd::MoveToOther);
        k(n, Key::Tab, Cmd::SwitchPane);
        k(c, Key::Num1, Cmd::ViewDetails);
        k(c, Key::Num2, Cmd::ViewTiles);
        k(c, Key::Num3, Cmd::ViewGrid);
        k(c, Key::Backtick, Cmd::Terminal);
        k(c, Key::D, Cmd::AddFav);
        k(a, Key::Enter, Cmd::Reveal);
        k(n, Key::Enter, Cmd::Open);
        k(n, Key::Space, Cmd::QuickLook);
        if i.consume_key(n, Key::Escape) {
            if ql {
                cmds.push(Cmd::QuickLook);
            } else {
                cmds.push(Cmd::SelectNone);
            }
        }
        let shift = i.modifiers.shift;
        let mut mv = |key: Key, d: isize| {
            if i.consume_key(n, key) {
                moves.push((d, shift));
            }
        };
        mv(Key::ArrowDown, if grid && !ql { cols } else { 1 });
        mv(Key::ArrowUp, if grid && !ql { -cols } else { -1 });
        if grid || ql {
            mv(Key::ArrowRight, 1);
            mv(Key::ArrowLeft, -1);
        }
        mv(Key::PageDown, page);
        mv(Key::PageUp, -page);
        mv(Key::Home, -1_000_000_000);
        mv(Key::End, 1_000_000_000);
        if i.pointer.button_pressed(egui::PointerButton::Extra1) {
            cmds.push(Cmd::Back);
        }
        if i.pointer.button_pressed(egui::PointerButton::Extra2) {
            cmds.push(Cmd::Forward);
        }
        if !i.modifiers.ctrl && !i.modifiers.alt {
            for ev in &i.events {
                if let egui::Event::Text(t) = ev {
                    text.push_str(t);
                }
            }
        }
        if i.modifiers.command {
            zoom = i.zoom_delta();
        }
    });
    for c in cmds {
        if app.enabled(c) || matches!(c, Cmd::Palette | Cmd::Settings) {
            app.run(c);
        }
    }
    for (d, shift) in moves {
        app.tab_mut().move_cursor(d, shift);
    }
    if zoom != 1.0 && app.tab().mode == View::Grid {
        app.cfg.grid_size = (app.cfg.grid_size * zoom).clamp(64.0, 256.0);
        app.save_cfg_soon();
    }
    // escribir el nombre salta al elemento (búsqueda al teclear)
    let text: String = text.chars().filter(|c| !c.is_control()).collect();
    if !text.is_empty() && !(text == " " && app.typeahead.0.is_empty()) {
        if app.typeahead.1.elapsed() > Duration::from_millis(900) {
            app.typeahead.0.clear();
        }
        app.typeahead.0.push_str(&text.to_lowercase());
        app.typeahead.1 = Instant::now();
        let q = app.typeahead.0.clone();
        let tab = app.tab_mut();
        let hit = tab.view.iter().map(|&i| &tab.items[i]).find(|it| it.low.starts_with(&q)).map(|it| it.key.clone());
        if let Some(k) = hit {
            tab.select_only(&k);
            tab.scroll_to = Some(k);
        }
    }
}

/* ---------- barra de título ---------- */

fn titlebar(app: &mut App, ui: &mut Ui, ctx: &egui::Context, acts: &mut Vec<Act>) {
    let pal = app.pal;
    let maximized = ctx.input(|i| i.viewport().maximized.unwrap_or(false));
    egui::Panel::top("titlebar")
        .exact_size(42.0)
        .frame(egui::Frame::new().fill(pal.t.bg2))
        .show_separator_line(false)
        .show(ui, |ui| {
            let bar = ui.max_rect();
            let drag = ui.interact(bar, Id::new("titlebar-drag"), Sense::click_and_drag());
            if drag.drag_started_by(egui::PointerButton::Primary) {
                ctx.send_viewport_cmd(ViewportCommand::StartDrag);
            }
            if drag.double_clicked() {
                ctx.send_viewport_cmd(ViewportCommand::Maximized(!maximized));
            }
            ui.painter().hline(bar.x_range(), bar.bottom() - 0.5, Stroke::new(1.0, pal.t.line));

            // logo y nombre
            let mut x = bar.left() + 14.0;
            if let Some(logo) = &app.logo {
                let r = Rect::from_center_size(pos2(x + 11.0, bar.center().y), vec2(22.0, 22.0));
                ui.painter().image(logo.id(), r, Rect::from_min_max(pos2(0.0, 0.0), pos2(1.0, 1.0)), Color32::WHITE);
                x += 30.0;
            }
            ui.painter().text(pos2(x, bar.center().y), Align2::LEFT_CENTER, "Mundo", semi(14.5), pal.t.fg);

            // botón central: paleta de comandos
            let pw = (bar.width() * 0.36).clamp(220.0, 460.0);
            let pr = Rect::from_center_size(bar.center(), vec2(pw, 28.0));
            let presp = ui.interact(pr, Id::new("palette-btn"), Sense::click()).on_hover_cursor(CursorIcon::PointingHand);
            ui.painter().rect(
                pr,
                pal.r(),
                if presp.hovered() { mix(pal.t.bg, pal.t.fg, 0.05) } else { pal.t.bg },
                Stroke::new(1.0, pal.t.line),
                StrokeKind::Inside,
            );
            ui.painter().text(pr.left_center() + vec2(12.0, 0.0), Align2::LEFT_CENTER, ph::MAGNIFYING_GLASS, FontId::proportional(14.0), pal.t.fg2);
            ui.painter().text(pr.left_center() + vec2(32.0, 0.0), Align2::LEFT_CENTER, "Ir a, buscar o ejecutar…", FontId::proportional(13.0), pal.t.fg2);
            let kb = "Ctrl K";
            let g = ui.painter().layout_no_wrap(kb.into(), FontId::proportional(11.0), pal.t.fg2);
            let kr = Rect::from_center_size(pr.right_center() - vec2(g.size().x / 2.0 + 12.0, 0.0), g.size() + vec2(10.0, 4.0));
            ui.painter().rect_filled(kr, CornerRadius::same(4), pal.t.bg3);
            ui.painter().galley(kr.center() - g.size() / 2.0, g, pal.t.fg2);
            if presp.clicked() {
                acts.push(Act::Cmd(Cmd::Palette));
            }

            // botones de la derecha
            let wbw = 46.0;
            let right = bar.right() - 3.0 * wbw;
            let mut rx = right - 8.0;
            let toggles = [
                (Cmd::Settings, ph::GEAR_SIX, false, "Ajustes y temas (Ctrl+,)"),
                (Cmd::TogglePreview, ph::SIDEBAR_SIMPLE, app.cfg.preview, "Vista previa (Alt+P)"),
                (Cmd::ToggleDual, ph::COLUMNS, app.panes.len() > 1, "Panel doble (F3)"),
                (Cmd::ToggleSidebar, ph::SIDEBAR, app.cfg.sidebar, "Barra lateral (Ctrl+B)"),
            ];
            for (cmd, icon, on, tip) in toggles {
                rx -= 32.0;
                let r = Rect::from_min_size(pos2(rx, bar.center().y - 14.0), vec2(30.0, 28.0));
                let mut child = ui.new_child(UiBuilder::new().max_rect(r));
                if icon_btn(&mut child, icon, tip, on, &pal).clicked() {
                    acts.push(Act::Cmd(cmd));
                }
            }

            // controles de ventana
            let btns = [
                (ph::MINUS, 0),
                (if maximized { ph::CORNERS_IN } else { ph::SQUARE }, 1),
                (ph::X, 2),
            ];
            for (icon, i) in btns {
                let r = Rect::from_min_size(pos2(right + i as f32 * wbw, bar.top()), vec2(wbw, bar.height() - 1.0));
                let resp = ui.interact(r, Id::new(("win", i)), Sense::click());
                let hot = resp.hovered();
                let (bg, fg) = match (i, hot) {
                    (2, true) => (Color32::from_rgb(0xe8, 0x11, 0x23), Color32::WHITE),
                    (_, true) => (pal.hover, pal.t.fg),
                    _ => (Color32::TRANSPARENT, pal.t.fg2),
                };
                ui.painter().rect_filled(r, 0.0, bg);
                ui.painter().text(r.center(), Align2::CENTER_CENTER, icon, FontId::proportional(14.0), fg);
                if resp.clicked() {
                    match i {
                        0 => ctx.send_viewport_cmd(ViewportCommand::Minimized(true)),
                        1 => ctx.send_viewport_cmd(ViewportCommand::Maximized(!maximized)),
                        _ => ctx.send_viewport_cmd(ViewportCommand::Close),
                    }
                }
            }
        });
}

fn resize_edges(ctx: &egui::Context) {
    let maximized = ctx.input(|i| i.viewport().maximized.unwrap_or(false) || i.viewport().fullscreen.unwrap_or(false));
    if maximized {
        return;
    }
    let r = ctx.content_rect();
    let Some(p) = ctx.pointer_hover_pos() else { return };
    let m = 5.0;
    let (l, rr, t, b) = (p.x < r.left() + m, p.x > r.right() - m, p.y < r.top() + m, p.y > r.bottom() - m);
    use egui::ResizeDirection as D;
    let dir = match (l, rr, t, b) {
        (true, _, true, _) => Some((D::NorthWest, CursorIcon::ResizeNorthWest)),
        (_, true, true, _) => Some((D::NorthEast, CursorIcon::ResizeNorthEast)),
        (true, _, _, true) => Some((D::SouthWest, CursorIcon::ResizeSouthWest)),
        (_, true, _, true) => Some((D::SouthEast, CursorIcon::ResizeSouthEast)),
        (true, ..) => Some((D::West, CursorIcon::ResizeWest)),
        (_, true, ..) => Some((D::East, CursorIcon::ResizeEast)),
        (_, _, true, _) => Some((D::North, CursorIcon::ResizeNorth)),
        (.., true) => Some((D::South, CursorIcon::ResizeSouth)),
        _ => None,
    };
    if let Some((d, icon)) = dir {
        ctx.set_cursor_icon(icon);
        if ctx.input(|i| i.pointer.primary_pressed()) {
            ctx.send_viewport_cmd(ViewportCommand::BeginResize(d));
        }
    }
}

/* ---------- barra lateral ---------- */

fn side_row(ui: &mut Ui, pal: &Pal, icon: &str, icon_col: Color32, label: &str, active: bool) -> Response {
    let (rect, r) = ui.allocate_exact_size(vec2(ui.available_width(), 28.0), Sense::click());
    let hovered = r.hovered();
    if active {
        ui.painter().rect_filled(rect, pal.rs(), pal.sel);
    } else if hovered {
        ui.painter().rect_filled(rect, pal.rs(), pal.hover);
    }
    ui.painter().text(rect.left_center() + vec2(10.0, 0.0), Align2::LEFT_CENTER, icon, FontId::proportional(16.0), icon_col);
    text_at(
        ui,
        rect.left_center() + vec2(34.0, 0.0),
        Align2::LEFT_CENTER,
        label,
        FontId::proportional(pal.font),
        if active { pal.t.fg } else { mix(pal.t.fg2, pal.t.fg, 0.55) },
        rect.width() - 40.0,
    );
    r.on_hover_cursor(CursorIcon::PointingHand)
}

fn side_head(ui: &mut Ui, pal: &Pal, text: &str) {
    ui.add_space(10.0);
    let (rect, _) = ui.allocate_exact_size(vec2(ui.available_width(), 18.0), Sense::hover());
    ui.painter().text(rect.left_center() + vec2(10.0, 0.0), Align2::LEFT_CENTER, text.to_uppercase(), semi(10.5), pal.t.fg2);
}

/// Acepta archivos arrastrados sobre una carpeta de la barra lateral o del listado.
fn drop_target(ui: &Ui, r: &Response, dest: &Path, pal: &Pal, acts: &mut Vec<Act>) {
    if r.dnd_hover_payload::<DragPaths>().is_some() {
        ui.painter().rect_stroke(r.rect.shrink(1.0), pal.rs(), Stroke::new(1.5, pal.accent), StrokeKind::Inside);
    }
    if let Some(pl) = r.dnd_release_payload::<DragPaths>() {
        let ctrl = ui.input(|i| i.modifiers.command);
        let copy = ctrl || pl.paths.first().is_some_and(|s| !same_root(s, dest));
        acts.push(Act::Drop { dest: dest.to_path_buf(), paths: pl.paths.clone(), copy });
    }
}

pub fn same_root(a: &Path, b: &Path) -> bool {
    let ra = a.components().next().map(|c| c.as_os_str().to_string_lossy().to_lowercase());
    let rb = b.components().next().map(|c| c.as_os_str().to_string_lossy().to_lowercase());
    ra == rb
}

pub fn known_icon(k: Known) -> &'static str {
    match k {
        Known::Home => ph::USER_CIRCLE,
        Known::Desktop => ph::DESKTOP,
        Known::Documents => ph::FILE_TEXT,
        Known::Downloads => ph::DOWNLOAD_SIMPLE,
        Known::Pictures => ph::IMAGE,
        Known::Music => ph::MUSIC_NOTES,
        Known::Videos => ph::FILM_STRIP,
    }
}

pub fn drive_icon(k: &DriveKind) -> &'static str {
    match k {
        DriveKind::Disk => ph::HARD_DRIVE,
        DriveKind::Usb => ph::USB,
        DriveKind::Net => ph::NETWORK,
    }
}

fn sidebar(app: &mut App, ui: &mut Ui, acts: &mut Vec<Act>) {
    let pal = app.pal;
    let cur = app.tab().loc.clone();
    let p = app.active;
    egui::ScrollArea::vertical().auto_shrink([false, false]).show(ui, |ui| {
        ui.spacing_mut().item_spacing.y = 1.0;
        if side_row(ui, &pal, ph::HOUSE, pal.accent, "Inicio", cur == Loc::Home).clicked() {
            acts.push(Act::Nav(p, Loc::Home));
        }
        side_head(ui, &pal, "Accesos");
        for k in Known::ALL {
            let Some(path) = k.path() else { continue };
            let active = cur == Loc::Dir(path.clone());
            let r = side_row(ui, &pal, known_icon(k), pal.t.folder, k.label(), active);
            if r.clicked() {
                acts.push(Act::Nav(p, Loc::Dir(path.clone())));
            }
            if r.middle_clicked() {
                acts.push(Act::NewTab(Loc::Dir(path.clone())));
            }
            drop_target(ui, &r, &path, &pal, acts);
        }
        if !app.cfg.favs.is_empty() {
            side_head(ui, &pal, "Favoritos");
            for f in app.cfg.favs.clone() {
                let active = cur == Loc::Dir(f.clone());
                let r = side_row(ui, &pal, ph::STAR, pal.accent, &fsops::file_name(&f), active)
                    .on_hover_text(f.display().to_string());
                if r.clicked() {
                    acts.push(Act::Nav(p, Loc::Dir(f.clone())));
                }
                if r.middle_clicked() {
                    acts.push(Act::NewTab(Loc::Dir(f.clone())));
                }
                drop_target(ui, &r, &f, &pal, acts);
                r.context_menu(|ui| {
                    if ui.button(format!("{}   Abrir en una pestaña nueva", ph::PLUS)).clicked() {
                        acts.push(Act::NewTab(Loc::Dir(f.clone())));
                        ui.close();
                    }
                    if ui.button(format!("{}   Quitar de favoritos", ph::STAR)).clicked() {
                        acts.push(Act::RemoveFav(f.clone()));
                        ui.close();
                    }
                });
            }
        }
        side_head(ui, &pal, "Unidades");
        for d in app.drives.clone() {
            let active = matches!(&cur, Loc::Dir(x) if x == &d.path);
            let r = side_row(ui, &pal, drive_icon(&d.kind), pal.t.fg2, &d.label, active);
            if r.clicked() {
                acts.push(Act::Nav(p, Loc::Dir(d.path.clone())));
            }
            if r.middle_clicked() {
                acts.push(Act::NewTab(Loc::Dir(d.path.clone())));
            }
            drop_target(ui, &r, &d.path, &pal, acts);
            if d.total > 0 {
                let used = 1.0 - d.free as f32 / d.total as f32;
                let (rect, _) = ui.allocate_exact_size(vec2(ui.available_width(), 7.0), Sense::hover());
                let bar = Rect::from_min_size(rect.left_top() + vec2(34.0, 0.0), vec2(rect.width() - 46.0, 3.0));
                ui.painter().rect_filled(bar, CornerRadius::same(2), pal.t.bg3);
                let col = if used > 0.9 { Color32::from_rgb(0xe5, 0x48, 0x4d) } else { pal.accent };
                ui.painter().rect_filled(
                    Rect::from_min_size(bar.min, vec2(bar.width() * used, bar.height())),
                    CornerRadius::same(2),
                    col,
                );
                r.on_hover_text(format!(
                    "{} libres de {}",
                    util::fmt_size(d.free),
                    util::fmt_size(d.total)
                ));
            }
        }
        ui.add_space(6.0);
        let r = side_row(ui, &pal, ph::TRASH, pal.t.fg2, "Papelera", cur == Loc::Trash);
        if r.clicked() {
            acts.push(Act::Nav(p, Loc::Trash));
        }
        if r.dnd_hover_payload::<DragPaths>().is_some() {
            ui.painter().rect_stroke(r.rect.shrink(1.0), pal.rs(), Stroke::new(1.5, pal.accent), StrokeKind::Inside);
        }
        if r.dnd_release_payload::<DragPaths>().is_some() {
            acts.push(Act::Cmd(Cmd::Trash));
        }
        if !app.cfg.recent.is_empty() {
            side_head(ui, &pal, "Recientes");
            for f in app.cfg.recent.iter().take(6).cloned() {
                let r = side_row(ui, &pal, ph::CLOCK_COUNTER_CLOCKWISE, pal.t.fg2, &fsops::file_name(&f), false)
                    .on_hover_text(f.display().to_string());
                if r.clicked() {
                    acts.push(Act::Nav(p, Loc::Dir(f)));
                }
            }
        }
    });
}

/* ---------- barra de estado ---------- */

fn statusbar(app: &mut App, ui: &mut Ui, acts: &mut Vec<Act>) {
    let pal = app.pal;
    egui::Panel::bottom("status")
        .exact_size(26.0)
        .frame(egui::Frame::new().fill(pal.t.bg2).inner_margin(egui::Margin::symmetric(12, 0)))
        .show_separator_line(false)
        .show(ui, |ui| {
            let r = ui.max_rect();
            ui.painter().hline(r.x_range(), r.top(), Stroke::new(1.0, pal.t.line));
            let tab = app.tab();
            let f = FontId::proportional(pal.font - 1.5);
            let mut left = if tab.loading {
                "Cargando…".to_string()
            } else if matches!(tab.loc, Loc::Home) {
                "Inicio".into()
            } else {
                let mut s = util::fmt_count(tab.view.len(), "elemento", "elementos");
                if tab.view.len() != tab.items.len() && !tab.filter.is_empty() {
                    s.push_str(&format!(" (de {})", tab.items.len()));
                }
                if tab.searching {
                    s.push_str(" · buscando…");
                }
                s
            };
            let sel = tab.selected();
            if !sel.is_empty() {
                let bytes: u64 = sel.iter().filter_map(|it| it.size).sum();
                left.push_str(&format!(
                    "   ·   {} {}{}",
                    sel.len(),
                    if sel.len() == 1 { "seleccionado" } else { "seleccionados" },
                    if bytes > 0 { format!(" ({})", util::fmt_size(bytes)) } else { String::new() }
                ));
            }
            ui.painter().text(r.left_center() + vec2(12.0, 0.0), Align2::LEFT_CENTER, left, f.clone(), pal.t.fg2);

            // operaciones en curso
            if let Some(b) = app.busy.first() {
                let t = ui.input(|i| i.time) as f32;
                let c = r.center() - vec2(80.0, 0.0);
                for k in 0..8 {
                    let a = t * 6.0 + k as f32 * std::f32::consts::TAU / 8.0;
                    let alpha = (k as f32 + 1.0) / 8.0;
                    ui.painter().circle_filled(
                        c + vec2(a.cos(), a.sin()) * 5.0,
                        1.3,
                        pal.accent.gamma_multiply(alpha),
                    );
                }
                let n = b.done.load(std::sync::atomic::Ordering::Relaxed);
                let extra = if app.busy.len() > 1 { format!(" (+{})", app.busy.len() - 1) } else { String::new() };
                let secs = b.started.elapsed().as_secs();
                ui.painter().text(
                    c + vec2(12.0, 0.0),
                    Align2::LEFT_CENTER,
                    format!("{}{} · {} hechos{}", b.label, extra, n, if secs > 2 { format!(" · {secs} s") } else { String::new() }),
                    f.clone(),
                    pal.t.fg,
                );
                ui.ctx().request_repaint_after(Duration::from_millis(50));
            }

            // espacio libre de la unidad actual
            let mut rx = r.right() - 12.0;
            if let Some(dir) = tab.loc.dir() {
                if let Some(d) = app.drives.iter().filter(|d| dir.starts_with(&d.path)).max_by_key(|d| d.path.as_os_str().len()) {
                    if d.total > 0 {
                        let s = format!("{} libres", util::fmt_size(d.free));
                        let rr = ui.painter().text(pos2(rx, r.center().y), Align2::RIGHT_CENTER, s, f.clone(), pal.t.fg2);
                        rx = rr.left() - 16.0;
                    }
                }
            }
            if let Some((cut, v)) = &app.clip {
                let s = format!("{} {} en el portapapeles", if *cut { ph::SCISSORS } else { ph::CLIPBOARD }, v.len());
                ui.painter().text(pos2(rx, r.center().y), Align2::RIGHT_CENTER, s, f.clone(), pal.t.fg2);
            }
            let _ = acts;
        });
}

/* ---------- panel: pestañas, barra y contenido ---------- */

fn pane(app: &mut App, ui: &mut Ui, p: usize, enabled: &[bool], acts: &mut Vec<Act>) {
    let pal = app.pal;
    let active = p == app.active;
    let dual = app.panes.len() > 1;

    // pestañas
    let (strip, _) = ui.allocate_exact_size(vec2(ui.available_width(), 36.0), Sense::hover());
    ui.painter().rect_filled(strip, 0.0, pal.t.bg2);
    let n = app.panes[p].tabs.len();
    let plus_w = 34.0;
    let tw = ((strip.width() - plus_w - 12.0) / n as f32).clamp(64.0, 220.0);
    let mut x = strip.left() + 6.0;
    for t in 0..n {
        let tab = &app.panes[p].tabs[t];
        let r = Rect::from_min_size(pos2(x, strip.top() + 5.0), vec2(tw - 2.0, strip.height() - 5.0));
        let resp = ui.interact(r, Id::new(("tab", p, tab.id)), Sense::click_and_drag());
        let is_cur = app.panes[p].active == t;
        let shape_r = CornerRadius { nw: pal.radius, ne: pal.radius, sw: 0, se: 0 };
        if is_cur {
            ui.painter().rect_filled(r, shape_r, pal.t.bg);
            if active && dual {
                ui.painter().hline(r.x_range().shrink(pal.radius as f32), r.top() + 0.5, Stroke::new(2.0, pal.accent));
            }
        } else if resp.hovered() {
            ui.painter().rect_filled(r.shrink2(vec2(0.0, 2.0)).translate(vec2(0.0, -2.0)), pal.r(), pal.hover);
        }
        let (icon, ic) = match &tab.loc {
            Loc::Home => (ph::HOUSE, pal.accent),
            Loc::Trash => (ph::TRASH, pal.t.fg2),
            Loc::Search { .. } => (ph::MAGNIFYING_GLASS, pal.accent),
            Loc::Zip { .. } => (ph::FILE_ZIP, Kind::Archive.color(&pal)),
            Loc::Dir(_) => (ph::FOLDER_SIMPLE, pal.t.folder),
        };
        ui.painter().text(r.left_center() + vec2(12.0, 0.0), Align2::LEFT_CENTER, icon, FontId::proportional(14.0), ic);
        let close_r = Rect::from_center_size(r.right_center() - vec2(14.0, 0.0), vec2(18.0, 18.0));
        let show_close = n > 1 || dual;
        text_at(
            ui,
            r.left_center() + vec2(32.0, 0.0),
            Align2::LEFT_CENTER,
            &tab.loc.title(),
            FontId::proportional(pal.font - 0.5),
            if is_cur { pal.t.fg } else { pal.t.fg2 },
            r.width() - 32.0 - if show_close { 28.0 } else { 8.0 },
        );
        if show_close && (resp.hovered() || is_cur) {
            let cr = ui.interact(close_r, Id::new(("tabx", p, tab.id)), Sense::click());
            if cr.hovered() {
                ui.painter().rect_filled(close_r, CornerRadius::same(4), pal.t.bg3);
            }
            ui.painter().text(close_r.center(), Align2::CENTER_CENTER, ph::X, FontId::proportional(11.0), pal.t.fg2);
            if cr.clicked() {
                acts.push(Act::CloseTab(p, t));
            }
        }
        if resp.clicked() {
            acts.push(Act::SelTab(p, t));
        }
        if resp.middle_clicked() && show_close {
            acts.push(Act::CloseTab(p, t));
        }
        if let Some(dir) = tab.loc.dir() {
            drop_target(ui, &resp, dir, &pal, acts);
        }
        let loc = tab.loc.clone();
        resp.context_menu(|ui| {
            if ui.button(format!("{}   Duplicar pestaña", ph::COPY)).clicked() {
                acts.push(Act::NewTab(loc.clone()));
                ui.close();
            }
            if ui.button(format!("{}   Cerrar pestaña", ph::X)).clicked() {
                acts.push(Act::CloseTab(p, t));
                ui.close();
            }
        });
        x += tw;
    }
    let pr = Rect::from_min_size(pos2(x + 2.0, strip.top() + 7.0), vec2(28.0, 26.0));
    let mut child = ui.new_child(UiBuilder::new().max_rect(pr));
    if icon_btn(&mut child, ph::PLUS, "Nueva pestaña (Ctrl+T)", false, &pal).clicked() {
        acts.push(Act::Focus(p));
        acts.push(Act::Cmd(Cmd::NewTab));
    }

    // barra de herramientas
    let (bar, _) = ui.allocate_exact_size(vec2(ui.available_width(), 44.0), Sense::hover());
    let mut bui = ui.new_child(UiBuilder::new().max_rect(bar.shrink2(vec2(8.0, 7.0))).layout(egui::Layout::left_to_right(Align::Center)));
    toolbar(app, &mut bui, p, enabled, acts);
    ui.painter().hline(bar.x_range(), bar.bottom() - 0.5, Stroke::new(1.0, pal.t.line));

    let content = ui.available_rect_before_wrap();
    let App { panes, thumbs, cfg, sizes, clip, pal, drives, .. } = app;
    let tab = panes[p].tab_mut();
    let cut: HashSet<PathBuf> = match clip {
        Some((true, v)) => v.iter().cloned().collect(),
        _ => HashSet::new(),
    };
    let mut cx = Cx {
        pal,
        cfg,
        thumbs,
        sizes,
        cut: &cut,
        acts,
        enabled,
        pane: p,
        active,
    };
    let mut cui = ui.new_child(UiBuilder::new().max_rect(content).id_salt(("content", tab.id)));
    cui.set_clip_rect(content.intersect(ui.clip_rect()));
    if matches!(tab.loc, Loc::Home) {
        ui2::home(&mut cui, &mut cx, drives);
        return;
    }
    if let Some(err) = &tab.error {
        empty_state(&mut cui, cx.pal, ph::WARNING_CIRCLE, "No se puede abrir", err);
        return;
    }
    if tab.view.is_empty() && !tab.loading {
        let (title, sub) = match &tab.loc {
            Loc::Trash => ("La papelera está vacía", "Lo que borres aparecerá aquí."),
            Loc::Search { .. } if tab.searching => ("Buscando…", "Los resultados aparecen según se encuentran."),
            Loc::Search { .. } => ("Sin resultados", "Prueba con otras palabras."),
            _ if !tab.filter.is_empty() => ("Nada coincide con el filtro", "Pulsa Intro para buscar también en las subcarpetas."),
            _ => ("Carpeta vacía", "Arrastra archivos aquí o crea una carpeta con Ctrl+Mayús+N."),
        };
        let r = empty_state(&mut cui, cx.pal, if matches!(tab.loc, Loc::Trash) { ph::TRASH } else { ph::FOLDER_OPEN }, title, sub);
        if let Some(dir) = tab.loc.dir() {
            drop_target(&cui, &r, dir, cx.pal, cx.acts);
            bg_menu(&r, &mut cx);
        }
        return;
    }
    match tab.mode {
        View::Details => details(&mut cui, tab, &mut cx),
        View::List | View::Grid => grid(&mut cui, tab, &mut cx),
    }
}

fn empty_state(ui: &mut Ui, pal: &Pal, icon: &str, title: &str, sub: &str) -> Response {
    let rect = ui.max_rect();
    let r = ui.interact(rect, ui.id().with("empty"), Sense::click());
    let c = rect.center() - vec2(0.0, 30.0);
    ui.painter().text(c, Align2::CENTER_CENTER, icon, FontId::proportional(44.0), mix(pal.t.bg, pal.t.fg2, 0.6));
    ui.painter().text(c + vec2(0.0, 42.0), Align2::CENTER_CENTER, title, semi(pal.font + 2.0), pal.t.fg);
    ui.painter().text(c + vec2(0.0, 64.0), Align2::CENTER_CENTER, sub, FontId::proportional(pal.font - 0.5), pal.t.fg2);
    r
}

fn toolbar(app: &mut App, ui: &mut Ui, p: usize, enabled: &[bool], acts: &mut Vec<Act>) {
    let pal = app.pal;
    let is_active = p == app.active;
    let tab = app.panes[p].tab();
    let can = |c: Cmd| if is_active { enabled[c as usize] } else { true };
    ui.spacing_mut().item_spacing.x = 2.0;
    for (cmd, icon, en) in [
        (Cmd::Back, ph::ARROW_LEFT, !tab.back.is_empty()),
        (Cmd::Forward, ph::ARROW_RIGHT, !tab.fwd.is_empty()),
        (Cmd::Up, ph::ARROW_UP, !matches!(tab.loc, Loc::Home)),
        (Cmd::Refresh, ph::ARROWS_CLOCKWISE, true),
    ] {
        let _ = can;
        if icon_btn_enabled(ui, icon, &format!("{} ({})", cmd.label(), cmd.keys()), en, &pal) {
            acts.push(Act::Focus(p));
            acts.push(Act::Cmd(cmd));
        }
    }
    ui.add_space(6.0);

    // en paneles estrechos el filtro encoge y los botones de vista se esconden
    let avail = ui.available_width();
    let show_views = avail > 560.0;
    let filter_w = if avail > 700.0 { 200.0 } else { 130.0 };
    let right_w = if show_views { 30.0 * 3.0 + 6.0 } else { 0.0 } + filter_w + 10.0;
    let crumb_w = (avail - right_w - 8.0).max(80.0);
    let (crect, cresp) = ui.allocate_exact_size(vec2(crumb_w, 30.0), Sense::click());
    breadcrumb(app, ui, p, crect, &cresp, acts);
    ui.add_space(6.0);

    // filtro
    let tab = app.panes[p].tab_mut();
    let (frect, _) = ui.allocate_exact_size(vec2(filter_w, 30.0), Sense::hover());
    ui.painter().rect(frect, pal.r(), pal.t.bg2, Stroke::new(1.0, pal.t.line), StrokeKind::Inside);
    ui.painter().text(frect.left_center() + vec2(11.0, 0.0), Align2::LEFT_CENTER, ph::FUNNEL, FontId::proportional(14.0), pal.t.fg2);
    let id = Id::new(("filter", tab.id));
    let hint = "Filtrar…";
    let te = egui::TextEdit::singleline(&mut tab.filter)
        .id(id)
        .hint_text(hint)
        .frame(egui::Frame::NONE)
        .desired_width(frect.width() - 40.0)
        .font(FontId::proportional(pal.font - 0.5));
    let mut fui = ui.new_child(UiBuilder::new().max_rect(Rect::from_min_max(frect.min + vec2(28.0, 6.0), frect.max - vec2(22.0, 4.0))));
    let out = te.show(&mut fui);
    if out.response.changed() {
        tab.dirty = true;
    }
    if is_active && app.focus_filter {
        app.focus_filter = false;
        out.response.request_focus();
    }
    if out.response.lost_focus() && ui.input(|i| i.key_pressed(Key::Enter)) && !tab.filter.trim().is_empty() {
        acts.push(Act::Search(p, tab.filter.clone()));
    }
    if out.response.has_focus() && ui.input(|i| i.key_pressed(Key::Escape)) {
        tab.filter.clear();
        tab.dirty = true;
    }
    if !tab.filter.is_empty() {
        let xr = Rect::from_center_size(frect.right_center() - vec2(13.0, 0.0), vec2(18.0, 18.0));
        let xresp = ui.interact(xr, id.with("x"), Sense::click());
        ui.painter().text(xr.center(), Align2::CENTER_CENTER, ph::X_CIRCLE, FontId::proportional(14.0), if xresp.hovered() { pal.t.fg } else { pal.t.fg2 });
        if xresp.clicked() {
            tab.filter.clear();
            tab.dirty = true;
        }
    }
    if !show_views {
        return;
    }
    ui.add_space(6.0);
    let mode = tab.mode;
    for (cmd, icon, m) in [
        (Cmd::ViewDetails, ph::LIST, View::Details),
        (Cmd::ViewTiles, ph::ROWS, View::List),
        (Cmd::ViewGrid, ph::SQUARES_FOUR, View::Grid),
    ] {
        if icon_btn(ui, icon, &format!("{} ({})", cmd.label(), cmd.keys()), mode == m, &pal).clicked() {
            acts.push(Act::Focus(p));
            acts.push(Act::Cmd(cmd));
        }
    }
}

fn breadcrumb(app: &mut App, ui: &mut Ui, p: usize, rect: Rect, resp: &Response, acts: &mut Vec<Act>) {
    let pal = app.pal;
    let tab = app.panes[p].tab_mut();
    ui.painter().rect(rect, pal.r(), pal.t.bg2, Stroke::new(1.0, pal.t.line), StrokeKind::Inside);

    if let Some(buf) = &mut tab.path_edit {
        let id = Id::new(("path", tab.id));
        let mut pui = ui.new_child(UiBuilder::new().max_rect(rect.shrink2(vec2(10.0, 6.0))));
        let out = egui::TextEdit::singleline(buf)
            .id(id)
            .frame(egui::Frame::NONE)
            .desired_width(rect.width() - 20.0)
            .font(FontId::proportional(pal.font))
            .show(&mut pui);
        if !out.response.has_focus() && !out.response.lost_focus() && pui.ctx().data(|d| d.get_temp::<u64>(id) != Some(tab.gen + 1)) {
            out.response.request_focus();
            let mut st = out.state.clone();
            st.cursor.set_char_range(Some(egui::text::CCursorRange::select_all_str(buf)));
            st.store(pui.ctx(), id);
            pui.ctx().data_mut(|d| d.insert_temp(id, tab.gen + 1));
        }
        if out.response.lost_focus() {
            pui.ctx().data_mut(|d| d.remove_temp::<u64>(id));
            if pui.input(|i| i.key_pressed(Key::Enter)) {
                acts.push(Act::GoPath(p, buf.clone()));
            } else {
                tab.path_edit = None;
            }
        }
        return;
    }

    // segmentos clicables
    let mut segs: Vec<(String, Loc)> = Vec::new();
    match &tab.loc {
        Loc::Home => segs.push(("Inicio".into(), Loc::Home)),
        Loc::Trash => segs.push(("Papelera".into(), Loc::Trash)),
        Loc::Dir(d) => {
            for a in d.ancestors().collect::<Vec<_>>().into_iter().rev() {
                let name = fsops::file_name(a);
                let name = if name.is_empty() || a.parent().is_none() {
                    let s = a.display().to_string();
                    let s = s.trim_end_matches(['\\', '/']).to_string();
                    if s.is_empty() { "/".into() } else { s }
                } else {
                    name
                };
                segs.push((name, Loc::Dir(a.to_path_buf())));
            }
        }
        Loc::Zip { archive, inner } => {
            if let Some(parent) = archive.parent() {
                segs.push((fsops::file_name(parent), Loc::Dir(parent.to_path_buf())));
            }
            segs.push((fsops::file_name(archive), Loc::Zip { archive: archive.clone(), inner: String::new() }));
            let mut acc = String::new();
            for part in inner.split('/').filter(|s| !s.is_empty()) {
                if !acc.is_empty() {
                    acc.push('/');
                }
                acc.push_str(part);
                segs.push((part.to_string(), Loc::Zip { archive: archive.clone(), inner: acc.clone() }));
            }
        }
        Loc::Search { root, query } => {
            segs.push((fsops::file_name(root), Loc::Dir(root.clone())));
            segs.push((format!("Resultados de «{query}»"), tab.loc.clone()));
        }
    }
    let font = FontId::proportional(pal.font);
    let sep_w = 16.0;
    let widths: Vec<f32> = segs
        .iter()
        .map(|(s, _)| ui.painter().layout_no_wrap(s.clone(), font.clone(), pal.t.fg).size().x.min(180.0) + 12.0)
        .collect();
    let avail = rect.width() - 16.0;
    let mut first = 0;
    let mut total: f32 = widths.iter().sum::<f32>() + sep_w * (segs.len() as f32 - 1.0);
    while total > avail && first + 1 < segs.len() {
        total -= widths[first] + sep_w;
        first += 1;
    }
    let mut x = rect.left() + 6.0;
    if first > 0 {
        ui.painter().text(pos2(x + 4.0, rect.center().y), Align2::LEFT_CENTER, "…", font.clone(), pal.t.fg2);
        x += 18.0;
    }
    let last = segs.len() - 1;
    for (i, (s, loc)) in segs.iter().enumerate().skip(first) {
        let w = widths[i];
        let r = Rect::from_min_size(pos2(x, rect.top() + 3.0), vec2(w, rect.height() - 6.0));
        let sr = ui.interact(r, Id::new(("crumb", tab.id, i)), Sense::click());
        if sr.hovered() {
            ui.painter().rect_filled(r, pal.rs(), pal.hover);
        }
        text_at(
            ui,
            r.left_center() + vec2(6.0, 0.0),
            Align2::LEFT_CENTER,
            s,
            if i == last { semi(pal.font) } else { font.clone() },
            if i == last { pal.t.fg } else { pal.t.fg2 },
            180.0,
        );
        if sr.clicked() && i != last {
            acts.push(Act::Nav(p, loc.clone()));
        }
        if sr.middle_clicked() {
            acts.push(Act::NewTab(loc.clone()));
        }
        if let Loc::Dir(d) = loc {
            drop_target(ui, &sr, d, &pal, acts);
        }
        x += w;
        if i != last {
            ui.painter().text(pos2(x + sep_w / 2.0, rect.center().y), Align2::CENTER_CENTER, ph::CARET_RIGHT, FontId::proportional(11.0), pal.t.fg2);
            x += sep_w;
        }
    }
    if resp.clicked() {
        acts.push(Act::Focus(p));
        acts.push(Act::Cmd(Cmd::PathEdit));
    }
}

/* ---------- vistas de archivos ---------- */

fn row_bg(ui: &Ui, rect: Rect, pal: &Pal, selected: bool, cursor: bool, hovered: bool, active: bool) {
    let r = rect.shrink2(vec2(6.0, 1.0));
    if selected {
        let fill = if active { pal.sel } else { mix(pal.t.bg, pal.t.fg, 0.09) };
        ui.painter().rect_filled(r, pal.rs(), fill);
    } else if hovered {
        ui.painter().rect_filled(r, pal.rs(), pal.hover);
    }
    if cursor && active {
        ui.painter().rect_stroke(r, pal.rs(), Stroke::new(1.0, if selected { pal.sel_line } else { mix(pal.t.bg, pal.t.fg2, 0.5) }), StrokeKind::Inside);
    }
}

/// Clic, doble clic, menú contextual, arrastrar y soltar sobre un elemento.
fn item_interact(ui: &Ui, resp: &Response, tab: &mut Tab, it_idx: usize, cx: &mut Cx) {
    let it = tab.items[it_idx].clone();
    let key = it.key.clone();
    let mods = ui.input(|i| i.modifiers);
    if resp.clicked() {
        cx.acts.push(Act::Focus(cx.pane));
        if mods.command {
            if !tab.sel.remove(&key) {
                tab.sel.insert(key.clone());
            }
            tab.cursor = Some(key.clone());
            tab.anchor = Some(key.clone());
        } else if mods.shift {
            tab.select_range(&key, false);
        } else {
            tab.select_only(&key);
            if cx.cfg.single_click {
                cx.acts.push(Act::Open(cx.pane, key.clone()));
            }
        }
    }
    if resp.double_clicked() && !cx.cfg.single_click {
        cx.acts.push(Act::Open(cx.pane, key.clone()));
    }
    if resp.middle_clicked() && it.is_dir && it.inner.is_none() && it.trash_id.is_none() {
        cx.acts.push(Act::NewTab(Loc::Dir(it.path.clone())));
    }
    if resp.secondary_clicked() {
        cx.acts.push(Act::Focus(cx.pane));
        if !tab.sel.contains(&key) {
            tab.select_only(&key);
        }
    }
    if resp.drag_started() && matches!(tab.loc, Loc::Dir(_) | Loc::Search { .. }) {
        if !tab.sel.contains(&key) {
            tab.select_only(&key);
        }
        let paths = tab.selected_paths();
        resp.dnd_set_drag_payload(DragPaths { paths });
    }
    if it.is_dir && it.inner.is_none() && it.trash_id.is_none() && !tab.sel.contains(&key) {
        drop_target(ui, resp, &it.path, cx.pal, cx.acts);
    }
    let trash = matches!(tab.loc, Loc::Trash);
    let zip = matches!(tab.loc, Loc::Zip { .. });
    let is_zip_file = it.ext == "zip" && it.inner.is_none() && !trash;
    let is_dir = it.is_dir && !trash && !zip;
    resp.context_menu(|ui| {
        ui.set_min_width(250.0);
        let e = cx.enabled;
        let a = &mut *cx.acts;
        if trash {
            menu_item(ui, e, Cmd::Restore, a);
            menu_item(ui, e, Cmd::DeleteForever, a);
            ui.separator();
            menu_item(ui, e, Cmd::EmptyTrash, a);
            return;
        }
        menu_item(ui, e, Cmd::Open, a);
        if !zip {
            if is_dir {
                if ui.button(format!("{}   Abrir en una pestaña nueva", ph::PLUS)).clicked() {
                    a.push(Act::NewTab(Loc::Dir(it.path.clone())));
                    ui.close();
                }
            } else {
                menu_item(ui, e, Cmd::OpenWith, a);
            }
            menu_item(ui, e, Cmd::QuickLook, a);
        }
        ui.separator();
        if zip {
            menu_item(ui, e, Cmd::Extract, a);
            menu_item(ui, e, Cmd::QuickLook, a);
            return;
        }
        menu_item(ui, e, Cmd::Cut, a);
        menu_item(ui, e, Cmd::Copy, a);
        menu_item(ui, e, Cmd::CopyPath, a);
        if e[Cmd::CopyToOther as usize] {
            menu_item(ui, e, Cmd::CopyToOther, a);
            menu_item(ui, e, Cmd::MoveToOther, a);
        }
        ui.separator();
        menu_item(ui, e, Cmd::Rename, a);
        if is_zip_file {
            menu_item(ui, e, Cmd::Extract, a);
        } else {
            menu_item(ui, e, Cmd::Compress, a);
        }
        if is_dir {
            menu_item(ui, e, Cmd::AddFav, a);
            menu_item(ui, e, Cmd::CalcSize, a);
        }
        menu_item(ui, e, Cmd::Reveal, a);
        ui.separator();
        menu_item(ui, e, Cmd::Trash, a);
        menu_item(ui, e, Cmd::DeleteForever, a);
    });
}

fn bg_menu(resp: &Response, cx: &mut Cx) {
    resp.context_menu(|ui| {
        ui.set_min_width(250.0);
        let e = cx.enabled;
        let a = &mut *cx.acts;
        menu_item(ui, e, Cmd::Paste, a);
        menu_item(ui, e, Cmd::NewFolder, a);
        menu_item(ui, e, Cmd::NewFile, a);
        ui.separator();
        menu_item(ui, e, Cmd::SelectAll, a);
        menu_item(ui, e, Cmd::Refresh, a);
        menu_item(ui, e, Cmd::Undo, a);
        ui.separator();
        menu_item(ui, e, Cmd::Terminal, a);
        menu_item(ui, e, Cmd::Reveal, a);
        menu_item(ui, e, Cmd::AddFav, a);
        menu_item(ui, e, Cmd::CalcSize, a);
    });
}

/// Icono pequeño (filas): carpeta dibujada, miniatura o glifo del tipo.
fn small_icon(ui: &Ui, r: Rect, it: &Item, cx: &mut Cx) {
    if it.is_dir {
        paint_folder(ui.painter(), r.shrink2(vec2(0.0, 1.5)), cx.pal.t.folder, false);
        if it.link {
            ui.painter().text(r.right_bottom() + vec2(1.0, 1.0), Align2::RIGHT_BOTTOM, ph::ARROW_BEND_UP_RIGHT, FontId::proportional(9.0), cx.pal.t.fg);
        }
        return;
    }
    if cx.cfg.thumbs && it.inner.is_none() && it.trash_id.is_none() && Kind::is_thumbable(&it.ext) {
        if let Some(tex) = cx.thumbs.get(&it.path, 64) {
            let s = tex.size_vec2();
            let fit = (r.width() / s.x).min(r.height() / s.y);
            let ir = Rect::from_center_size(r.center(), s * fit);
            ui.painter().image(tex.id(), ir, Rect::from_min_max(pos2(0.0, 0.0), pos2(1.0, 1.0)), Color32::WHITE);
            return;
        }
    }
    ui.painter().text(r.center(), Align2::CENTER_CENTER, it.kind.icon(), FontId::proportional(r.height()), it.kind.color(cx.pal));
}

fn big_icon(ui: &Ui, r: Rect, it: &Item, cx: &mut Cx) {
    if it.is_dir {
        let s = r.width().min(r.height()) * 0.86;
        paint_folder(ui.painter(), Rect::from_center_size(r.center(), vec2(s, s * 0.8)), cx.pal.t.folder, false);
        return;
    }
    if cx.cfg.thumbs && it.inner.is_none() && it.trash_id.is_none() && Kind::is_thumbable(&it.ext) {
        let size = if r.width() > 120.0 { 384 } else { 256 };
        if let Some(tex) = cx.thumbs.get(&it.path, size) {
            let s = tex.size_vec2();
            let fit = (r.width() / s.x).min(r.height() / s.y).min(2.0);
            let ir = Rect::from_center_size(r.center(), s * fit);
            ui.painter().rect_filled(ir.expand(1.0), CornerRadius::same(4), cx.pal.t.line);
            ui.painter().image(tex.id(), ir, Rect::from_min_max(pos2(0.0, 0.0), pos2(1.0, 1.0)), Color32::WHITE);
            return;
        }
    }
    let s = r.width().min(r.height()) * 0.82;
    paint_file(ui, Rect::from_center_size(r.center(), vec2(s, s)), it.kind, &it.ext, cx.pal);
}

fn display_name(it: &Item, cfg: &Config) -> String {
    if cfg.show_ext || it.is_dir || it.ext.is_empty() {
        it.name.clone()
    } else {
        it.name[..it.name.len() - it.ext.len() - 1].to_string()
    }
}

fn size_text(it: &Item, cx: &Cx) -> String {
    match it.size {
        Some(s) => util::fmt_size(s),
        None if it.is_dir => match cx.sizes.get(&it.path) {
            Some((s, _)) => util::fmt_size(*s),
            None => String::new(),
        },
        None => String::new(),
    }
}

/// Coloca la vista para que el elemento pedido sea visible.
fn wanted_offset(tab: &mut Tab, stride: f32, per_row: usize) -> Option<f32> {
    if tab.scroll_top {
        tab.scroll_top = false;
        tab.scroll_to = None;
        return Some(0.0);
    }
    let key = tab.scroll_to.take()?;
    let pos = tab.pos_of(&key)?;
    let y = (pos / per_row.max(1)) as f32 * stride;
    if y < tab.scroll_y {
        Some(y)
    } else if y + stride > tab.scroll_y + tab.view_h {
        Some(y + stride - tab.view_h)
    } else {
        None
    }
}

fn rename_box(ui: &mut Ui, tab: &mut Tab, key: &str, rect: Rect, pal: &Pal, acts: &mut Vec<Act>, pane: usize, center: bool) {
    let Some((rk, buf, first)) = &mut tab.rename else { return };
    if rk != key {
        return;
    }
    let id = Id::new(("rename", tab.id));
    ui.painter().rect(rect.expand(2.0), pal.rs(), pal.t.bg, Stroke::new(1.5, pal.accent), StrokeKind::Outside);
    let mut rui = ui.new_child(UiBuilder::new().max_rect(rect));
    let mut te = egui::TextEdit::singleline(buf)
        .id(id)
        .frame(egui::Frame::NONE)
        .desired_width(rect.width())
        .font(FontId::proportional(pal.font));
    if center {
        te = te.horizontal_align(Align::Center);
    }
    let out = te.show(&mut rui);
    if *first {
        *first = false;
        out.response.request_focus();
        let mut st = out.state.clone();
        let stem = match buf.rfind('.') {
            Some(i) if i > 0 => buf[..i].chars().count(),
            _ => buf.chars().count(),
        };
        st.cursor.set_char_range(Some(egui::text::CCursorRange::two(
            egui::text::CCursor::new(0),
            egui::text::CCursor::new(stem),
        )));
        st.store(ui.ctx(), id);
    } else if out.response.lost_focus() {
        if ui.input(|i| i.key_pressed(Key::Escape)) {
            tab.rename = None;
        } else {
            acts.push(Act::Rename(pane, key.to_string(), buf.clone()));
        }
    } else if !out.response.has_focus() {
        tab.rename = None;
    }
}

fn details(ui: &mut Ui, tab: &mut Tab, cx: &mut Cx) {
    let pal = *cx.pal;
    let w = ui.available_width();
    let row_h = pal.row_h;
    let has_note = tab.items.first().is_some_and(|it| it.note.is_some());
    let trash = matches!(tab.loc, Loc::Trash);
    // columnas: (título, ancho, orden)
    let mut cols: Vec<(&str, f32, Option<SortKey>)> = vec![];
    if has_note {
        cols.push((if trash { "Ubicación original" } else { "Carpeta" }, (w * 0.22).clamp(120.0, 300.0), None));
    }
    cols.push((if trash { "Eliminado" } else { "Modificado" }, 150.0, Some(SortKey::Modified)));
    if w > 620.0 {
        cols.push(("Tipo", 140.0, Some(SortKey::Kind)));
    }
    cols.push(("Tamaño", 92.0, Some(SortKey::Size)));
    let fixed: f32 = cols.iter().map(|c| c.1).sum();
    let name_w = (w - fixed - 16.0).max(140.0);

    // cabecera
    let (hr, _) = ui.allocate_exact_size(vec2(w, 28.0), Sense::hover());
    let mut x = hr.left() + 12.0;
    let head_font = FontId::proportional(pal.font - 1.5);
    let mut heads = vec![("Nombre", name_w, Some(SortKey::Name))];
    heads.extend(cols.iter().cloned());
    for (i, (label, cw, key)) in heads.iter().enumerate() {
        let r = Rect::from_min_size(pos2(x - 6.0, hr.top()), vec2(*cw, hr.height()));
        let hresp = ui.interact(r, Id::new(("head", tab.id, i)), Sense::click());
        if hresp.hovered() && key.is_some() {
            ui.painter().rect_filled(r.shrink(3.0), pal.rs(), pal.hover);
        }
        let right = *label == "Tamaño";
        let on = *key == Some(tab.sort);
        let col = if on { pal.t.fg } else { pal.t.fg2 };
        let tr = if right {
            ui.painter().text(pos2(r.right() - 14.0, r.center().y), Align2::RIGHT_CENTER, *label, head_font.clone(), col)
        } else {
            ui.painter().text(pos2(x, r.center().y), Align2::LEFT_CENTER, *label, head_font.clone(), col)
        };
        if on {
            let arrow = if tab.asc { ph::CARET_UP } else { ph::CARET_DOWN };
            let ax = if right { tr.left() - 10.0 } else { tr.right() + 8.0 };
            ui.painter().text(pos2(ax, r.center().y), Align2::CENTER_CENTER, arrow, FontId::proportional(10.0), pal.accent);
        }
        if hresp.clicked() {
            if let Some(k) = key {
                cx.acts.push(Act::Sort(cx.pane, *k));
            }
        }
        x += cw;
    }
    ui.painter().hline(hr.x_range().shrink(6.0), hr.bottom() - 0.5, Stroke::new(1.0, pal.t.line));

    let n = tab.view.len();
    let mut area = egui::ScrollArea::vertical().id_salt(("list", tab.id)).auto_shrink([false, false]);
    if let Some(off) = wanted_offset(tab, row_h, 1) {
        area = area.vertical_scroll_offset(off);
    }
    let out = ui.scope(|ui| {
        ui.spacing_mut().item_spacing = vec2(0.0, 0.0);
        area.show_rows(ui, row_h, n, |ui, range| {
            for vi in range {
                let idx = tab.view[vi];
                let (rect, resp) = ui.allocate_exact_size(vec2(w, row_h), Sense::click_and_drag());
                let it = &tab.items[idx];
                let selected = tab.sel.contains(&it.key);
                let is_cur = tab.cursor.as_deref() == Some(it.key.as_str());
                if cx.cfg.stripes && vi % 2 == 1 && !selected {
                    ui.painter().rect_filled(rect.shrink2(vec2(6.0, 0.0)), 0.0, mix(pal.t.bg, pal.t.fg, 0.025));
                }
                row_bg(ui, rect, &pal, selected, is_cur, resp.hovered(), cx.active);
                let dim = it.hidden || cx.cut.contains(&it.path);
                let fg = if dim { mix(pal.t.bg, pal.t.fg, 0.55) } else { pal.t.fg };
                let fg2 = if dim { mix(pal.t.bg, pal.t.fg2, 0.6) } else { pal.t.fg2 };
                let ih = (row_h - 9.0).clamp(14.0, 20.0);
                let ir = Rect::from_center_size(pos2(rect.left() + 22.0, rect.center().y), vec2(ih, ih));
                let it_c = it.clone();
                small_icon(ui, ir, &it_c, cx);
                let font = FontId::proportional(pal.font);
                let name_rect = Rect::from_min_size(pos2(rect.left() + 38.0, rect.top() + 3.0), vec2(name_w - 34.0, row_h - 6.0));
                let renaming = tab.rename.as_ref().is_some_and(|r| r.0 == it.key);
                if !renaming {
                    text_at(ui, name_rect.left_center(), Align2::LEFT_CENTER, &display_name(it, cx.cfg), font.clone(), fg, name_rect.width() - 6.0);
                }
                let mut x = rect.left() + 12.0 + name_w;
                let small = FontId::proportional(pal.font - 1.0);
                for (label, cw, _) in &cols {
                    let text = match *label {
                        "Modificado" | "Eliminado" => util::fmt_date(it.mtime, cx.cfg.relative_dates),
                        "Tipo" => it.type_label(),
                        "Tamaño" => size_text(it, cx),
                        _ => it.note.clone().unwrap_or_default(),
                    };
                    if *label == "Tamaño" {
                        ui.painter().text(pos2(x + cw - 20.0, rect.center().y), Align2::RIGHT_CENTER, text, small.clone(), fg2);
                    } else {
                        text_at(ui, pos2(x, rect.center().y), Align2::LEFT_CENTER, &text, small.clone(), fg2, cw - 12.0);
                    }
                    x += cw;
                }
                item_interact(ui, &resp, tab, idx, cx);
                if renaming {
                    let key = tab.items[idx].key.clone();
                    rename_box(ui, tab, &key, name_rect.shrink2(vec2(0.0, 1.0)), &pal, cx.acts, cx.pane, false);
                }
            }
            // espacio libre bajo la lista: clic para quitar la selección y menú de carpeta
            let rest = ui.available_rect_before_wrap();
            if rest.height() > 2.0 {
                let r = ui.allocate_rect(rest, Sense::click());
                background_click(&r, tab, cx);
            }
        })
    });
    let o = out.inner;
    tab.scroll_y = o.state.offset().y;
    tab.view_h = o.inner_rect.height();
    let bg = ui.interact(o.inner_rect, Id::new(("listbg", tab.id)), Sense::click());
    background_click(&bg, tab, cx);
}

fn background_click(r: &Response, tab: &mut Tab, cx: &mut Cx) {
    if r.clicked() {
        cx.acts.push(Act::Focus(cx.pane));
        tab.sel.clear();
    }
    if r.secondary_clicked() {
        cx.acts.push(Act::Focus(cx.pane));
        tab.sel.clear();
    }
    if let Some(dir) = tab.loc.dir() {
        let dir = dir.to_path_buf();
        if r.dnd_hover_payload::<DragPaths>().is_some_and(|p| !p.paths.iter().any(|x| x.parent() == Some(dir.as_path()))) {
            r.ctx.layer_painter(egui::LayerId::new(egui::Order::Foreground, Id::new("bg-drop"))).rect_stroke(r.rect.shrink(2.0), cx.pal.r(), Stroke::new(1.5, cx.pal.accent), StrokeKind::Inside);
        }
        if let Some(pl) = r.dnd_release_payload::<DragPaths>() {
            let ctrl = r.ctx.input(|i| i.modifiers.command);
            let copy = ctrl || pl.paths.first().is_some_and(|s| !same_root(s, &dir));
            cx.acts.push(Act::Drop { dest: dir, paths: pl.paths.clone(), copy });
        }
        bg_menu(r, cx);
    }
}

fn grid(ui: &mut Ui, tab: &mut Tab, cx: &mut Cx) {
    let pal = *cx.pal;
    let tiles = tab.mode == View::List;
    let w = ui.available_width() - 12.0;
    let (cell_w0, cell_h) = if tiles {
        (270.0, (pal.row_h * 2.0).max(50.0))
    } else {
        let g = cx.cfg.grid_size;
        (g + 28.0, g + 44.0 + pal.font)
    };
    let cols = ((w / cell_w0).floor() as usize).max(1);
    let cell_w = w / cols as f32;
    tab.cols = cols;
    let n = tab.view.len();
    let rows = n.div_ceil(cols);
    let mut area = egui::ScrollArea::vertical().id_salt(("grid", tab.id)).auto_shrink([false, false]);
    if let Some(off) = wanted_offset(tab, cell_h, cols) {
        area = area.vertical_scroll_offset(off);
    }
    let out = ui.scope(|ui| {
        ui.spacing_mut().item_spacing = vec2(0.0, 0.0);
        area.show_rows(ui, cell_h, rows, |ui, range| {
            for row in range {
                let (row_rect, _) = ui.allocate_exact_size(vec2(w + 12.0, cell_h), Sense::hover());
                for c in 0..cols {
                    let vi = row * cols + c;
                    if vi >= n {
                        break;
                    }
                    let idx = tab.view[vi];
                    let rect = Rect::from_min_size(pos2(row_rect.left() + 6.0 + c as f32 * cell_w, row_rect.top()), vec2(cell_w, cell_h));
                    let resp = ui.interact(rect.shrink(3.0), Id::new(("cell", tab.id, &tab.items[idx].key)), Sense::click_and_drag());
                    let it = tab.items[idx].clone();
                    let selected = tab.sel.contains(&it.key);
                    let is_cur = tab.cursor.as_deref() == Some(it.key.as_str());
                    let box_r = rect.shrink(3.0);
                    if selected {
                        ui.painter().rect_filled(box_r, pal.r(), if cx.active { pal.sel } else { mix(pal.t.bg, pal.t.fg, 0.09) });
                    } else if resp.hovered() {
                        ui.painter().rect_filled(box_r, pal.r(), pal.hover);
                    }
                    if is_cur && cx.active {
                        ui.painter().rect_stroke(box_r, pal.r(), Stroke::new(1.0, if selected { pal.sel_line } else { mix(pal.t.bg, pal.t.fg2, 0.5) }), StrokeKind::Inside);
                    }
                    let dim = it.hidden || cx.cut.contains(&it.path);
                    let fg = if dim { mix(pal.t.bg, pal.t.fg, 0.55) } else { pal.t.fg };
                    let renaming = tab.rename.as_ref().is_some_and(|r| r.0 == it.key);
                    let name_rect;
                    if tiles {
                        let ic = cell_h - 14.0;
                        let ir = Rect::from_min_size(pos2(box_r.left() + 8.0, box_r.center().y - ic / 2.0), vec2(ic, ic));
                        big_icon(ui, ir, &it, cx);
                        let tx = ir.right() + 10.0;
                        let tw = box_r.right() - tx - 8.0;
                        name_rect = Rect::from_min_size(pos2(tx, box_r.center().y - pal.font - 2.0), vec2(tw, pal.font + 6.0));
                        if !renaming {
                            text_at(ui, pos2(tx, box_r.center().y - 1.0), Align2::LEFT_BOTTOM, &display_name(&it, cx.cfg), FontId::proportional(pal.font), fg, tw);
                        }
                        let sub = if it.is_dir {
                            match (&it.note, cx.sizes.get(&it.path)) {
                                (Some(n), _) => n.clone(),
                                (_, Some((s, c))) => format!("{} · {}", util::fmt_count(*c as usize, "elemento", "elementos"), util::fmt_size(*s)),
                                _ => "Carpeta".into(),
                            }
                        } else {
                            format!("{} · {}", it.type_label(), size_text(&it, cx))
                        };
                        text_at(ui, pos2(tx, box_r.center().y + 2.0), Align2::LEFT_TOP, &sub, FontId::proportional(pal.font - 1.5), pal.t.fg2, tw);
                    } else {
                        let g = cx.cfg.grid_size;
                        let ir = Rect::from_center_size(pos2(box_r.center().x, box_r.top() + 8.0 + g / 2.0), vec2(g, g));
                        big_icon(ui, ir, &it, cx);
                        let ty = ir.bottom() + 6.0;
                        let tw = box_r.width() - 10.0;
                        name_rect = Rect::from_min_size(pos2(box_r.left() + 5.0, ty), vec2(tw, pal.font + 6.0));
                        if !renaming {
                            let mut job = LayoutJob::simple(display_name(&it, cx.cfg), FontId::proportional(pal.font - 0.5), fg, tw);
                            job.wrap.max_rows = 2;
                            job.wrap.break_anywhere = true;
                            job.halign = Align::Center;
                            let gal = ui.painter().layout_job(job);
                            ui.painter().galley(pos2(box_r.center().x, ty), gal, fg);
                        }
                    }
                    item_interact(ui, &resp, tab, idx, cx);
                    if renaming {
                        let key = it.key.clone();
                        rename_box(ui, tab, &key, name_rect, &pal, cx.acts, cx.pane, !tiles);
                    }
                }
            }
            let rest = ui.available_rect_before_wrap();
            if rest.height() > 2.0 {
                let r = ui.allocate_rect(rest, Sense::click());
                background_click(&r, tab, cx);
            }
        })
    });
    let o = out.inner;
    tab.scroll_y = o.state.offset().y;
    tab.view_h = o.inner_rect.height();
    let bg = ui.interact(o.inner_rect, Id::new(("gridbg", tab.id)), Sense::click());
    background_click(&bg, tab, cx);
}

/* ---------- arrastrar desde fuera y fantasma de arrastre ---------- */

fn external_drop(app: &mut App, ctx: &egui::Context) {
    let hovering = ctx.input(|i| !i.raw.hovered_files.is_empty());
    let dropped: Vec<PathBuf> = ctx.input(|i| i.raw.dropped_files.iter().map(|f| f.path().to_path_buf()).filter(|p| !p.as_os_str().is_empty()).collect());
    let pal = app.pal;
    if hovering {
        let r = ctx.content_rect();
        let painter = ctx.layer_painter(egui::LayerId::new(egui::Order::Foreground, Id::new("drop-overlay")));
        painter.rect_filled(r, 0.0, pal.t.bg.gamma_multiply(0.75));
        painter.rect_stroke(r.shrink(10.0), pal.r(), Stroke::new(2.0, pal.accent), StrokeKind::Inside);
        let msg = match app.tab().loc.dir() {
            Some(d) => format!("Suelta para copiar en «{}»", fsops::file_name(d)),
            None => "Abre una carpeta para soltar archivos".into(),
        };
        painter.text(r.center(), Align2::CENTER_CENTER, msg, semi(18.0), pal.t.fg);
    }
    if !dropped.is_empty() {
        match app.tab().loc.dir().map(Path::to_path_buf) {
            Some(d) => {
                let ctrl = ctx.input(|i| i.modifiers.command);
                let copy = !ctrl || !dropped.iter().all(|s| same_root(s, &d));
                app.transfer(dropped, d, copy || !ctrl);
            }
            None => app.toast(ToastKind::Info, "Abre una carpeta para soltar archivos"),
        }
    }
}

fn drag_ghost(app: &App, ctx: &egui::Context) {
    let Some(pl) = egui::DragAndDrop::payload::<DragPaths>(ctx) else { return };
    let Some(pos) = ctx.pointer_interact_pos() else { return };
    let pal = app.pal;
    let n = pl.paths.len();
    let text = if n == 1 { fsops::file_name(&pl.paths[0]) } else { util::fmt_count(n, "elemento", "elementos") };
    let ctrl = ctx.input(|i| i.modifiers.command);
    egui::Area::new(Id::new("drag-ghost"))
        .order(egui::Order::Tooltip)
        .fixed_pos(pos + vec2(14.0, 10.0))
        .interactable(false)
        .show(ctx, |ui| {
            egui::Frame::new()
                .fill(pal.accent)
                .corner_radius(pal.r())
                .inner_margin(egui::Margin::symmetric(10, 5))
                .show(ui, |ui| {
                    ui.label(egui::RichText::new(format!("{}  {}", if ctrl { ph::COPY } else { ph::ARROW_BEND_UP_RIGHT }, text)).color(pal.on_accent));
                });
        });
}
