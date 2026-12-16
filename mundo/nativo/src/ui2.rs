//! Inicio, vista previa, vista rápida, paleta de comandos, ajustes, avisos y diálogos.

use crate::app::*;
use crate::fsops::{self, Drive, Known};
use crate::theme::{self, mix, semi, Kind, Pal, THEMES};
use crate::ui::{drive_icon, known_icon, paint_file, paint_folder, text_at, Act, Cx};
use crate::util;
use egui::{pos2, vec2, Align2, Color32, CornerRadius, CursorIcon, FontId, Id, Key, Rect, RichText, Sense, Stroke, StrokeKind, Ui};
use egui_phosphor::regular as ph;
use std::path::PathBuf;
use std::time::Duration;

/* ---------- Inicio ---------- */

pub fn home(ui: &mut Ui, cx: &mut Cx, drives: &[Drive]) {
    let pal = *cx.pal;
    let p = cx.pane;
    egui::ScrollArea::vertical().id_salt(("home", p)).auto_shrink([false, false]).show(ui, |ui| {
        let w = ui.available_width();
        let pad = if w > 900.0 { 40.0 } else { 22.0 };
        ui.add_space(26.0);
        ui.horizontal(|ui| {
            ui.add_space(pad);
            ui.vertical(|ui| {
                let hour = chrono::Timelike::hour(&chrono::Local::now());
                let hi = match hour {
                    6..=13 => "Buenos días",
                    14..=20 => "Buenas tardes",
                    _ => "Buenas noches",
                };
                ui.label(RichText::new(hi).font(semi(26.0)).color(pal.t.fg));
                ui.add_space(2.0);
                ui.label(RichText::new(util::fmt_date_long(fsops::now())).color(pal.t.fg2));
            });
        });
        ui.add_space(22.0);
        let inner_w = w - pad * 2.0;

        section(ui, &pal, pad, "Carpetas");
        let known: Vec<(Known, PathBuf)> = Known::ALL.iter().filter_map(|k| k.path().map(|p| (*k, p))).collect();
        let cols = ((inner_w + 12.0) / 172.0).floor().max(1.0) as usize;
        let cw = (inner_w - (cols as f32 - 1.0) * 12.0) / cols as f32;
        for chunk in known.chunks(cols) {
            let (row, _) = ui.allocate_exact_size(vec2(w, 72.0), Sense::hover());
            for (i, (k, path)) in chunk.iter().enumerate() {
                let r = Rect::from_min_size(pos2(row.left() + pad + i as f32 * (cw + 12.0), row.top()), vec2(cw, 62.0));
                let resp = ui.interact(r, Id::new(("homek", p, i, path)), Sense::click()).on_hover_cursor(CursorIcon::PointingHand);
                card(ui, &pal, r, resp.hovered());
                let ir = Rect::from_min_size(r.left_top() + vec2(14.0, 15.0), vec2(36.0, 32.0));
                paint_folder(ui.painter(), ir, pal.t.folder, resp.hovered());
                ui.painter().text(ir.center() + vec2(0.0, 4.0), Align2::CENTER_CENTER, known_icon(*k), FontId::proportional(13.0), mix(pal.t.folder, Color32::BLACK, 0.55));
                text_at(ui, pos2(ir.right() + 12.0, r.center().y), Align2::LEFT_CENTER, k.label(), FontId::proportional(pal.font), pal.t.fg, r.width() - 70.0);
                if resp.clicked() {
                    cx.acts.push(Act::Nav(p, Loc::Dir(path.clone())));
                }
                if resp.middle_clicked() {
                    cx.acts.push(Act::NewTab(Loc::Dir(path.clone())));
                }
            }
        }

        ui.add_space(14.0);
        section(ui, &pal, pad, "Unidades");
        let cols = ((inner_w + 12.0) / 260.0).floor().max(1.0) as usize;
        let cw = (inner_w - (cols as f32 - 1.0) * 12.0) / cols as f32;
        for chunk in drives.chunks(cols) {
            let (row, _) = ui.allocate_exact_size(vec2(w, 92.0), Sense::hover());
            for (i, d) in chunk.iter().enumerate() {
                let r = Rect::from_min_size(pos2(row.left() + pad + i as f32 * (cw + 12.0), row.top()), vec2(cw, 80.0));
                let resp = ui.interact(r, Id::new(("homed", p, &d.path)), Sense::click()).on_hover_cursor(CursorIcon::PointingHand);
                card(ui, &pal, r, resp.hovered());
                let ic = r.left_top() + vec2(30.0, 28.0);
                ui.painter().circle_filled(ic, 17.0, mix(pal.t.bg2, pal.accent, 0.16));
                ui.painter().text(ic, Align2::CENTER_CENTER, drive_icon(&d.kind), FontId::proportional(18.0), pal.accent);
                text_at(ui, pos2(r.left() + 58.0, r.top() + 20.0), Align2::LEFT_CENTER, &d.label, semi(pal.font), pal.t.fg, r.width() - 70.0);
                if d.total > 0 {
                    let used = 1.0 - d.free as f32 / d.total as f32;
                    text_at(
                        ui,
                        pos2(r.left() + 58.0, r.top() + 39.0),
                        Align2::LEFT_CENTER,
                        &format!("{} libres de {}", util::fmt_size(d.free), util::fmt_size(d.total)),
                        FontId::proportional(pal.font - 1.5),
                        pal.t.fg2,
                        r.width() - 70.0,
                    );
                    let bar = Rect::from_min_size(pos2(r.left() + 16.0, r.bottom() - 18.0), vec2(r.width() - 32.0, 6.0));
                    ui.painter().rect_filled(bar, CornerRadius::same(3), pal.t.bg3);
                    let col = if used > 0.9 { Color32::from_rgb(0xe5, 0x48, 0x4d) } else { pal.accent };
                    ui.painter().rect_filled(Rect::from_min_size(bar.min, vec2(bar.width() * used, 6.0)), CornerRadius::same(3), col);
                } else {
                    text_at(ui, pos2(r.left() + 58.0, r.top() + 39.0), Align2::LEFT_CENTER, "Unidad de red", FontId::proportional(pal.font - 1.5), pal.t.fg2, r.width() - 70.0);
                }
                if resp.clicked() {
                    cx.acts.push(Act::Nav(p, Loc::Dir(d.path.clone())));
                }
            }
        }

        let lists = [("Favoritos", &cx.cfg.favs, ph::STAR), ("Recientes", &cx.cfg.recent, ph::CLOCK_COUNTER_CLOCKWISE)];
        for (title, list, icon) in lists {
            if list.is_empty() {
                continue;
            }
            ui.add_space(14.0);
            section(ui, &pal, pad, title);
            for (i, f) in list.iter().take(8).enumerate() {
                let (r, resp) = ui.allocate_exact_size(vec2(w, 34.0), Sense::click());
                let r = Rect::from_min_max(pos2(r.left() + pad - 8.0, r.top()), pos2(r.right() - pad + 8.0, r.bottom()));
                if resp.hovered() {
                    ui.painter().rect_filled(r, pal.rs(), pal.hover);
                }
                ui.painter().text(r.left_center() + vec2(18.0, 0.0), Align2::CENTER_CENTER, icon, FontId::proportional(15.0), if title == "Favoritos" { pal.accent } else { pal.t.fg2 });
                let nr = text_at(ui, r.left_center() + vec2(36.0, 0.0), Align2::LEFT_CENTER, &fsops::file_name(f), FontId::proportional(pal.font), pal.t.fg, 260.0);
                text_at(ui, pos2(nr.right() + 12.0, r.center().y), Align2::LEFT_CENTER, &f.display().to_string(), FontId::proportional(pal.font - 1.5), pal.t.fg2, r.right() - nr.right() - 24.0);
                let resp = resp.on_hover_cursor(CursorIcon::PointingHand);
                if resp.clicked() {
                    cx.acts.push(Act::Nav(p, Loc::Dir(f.clone())));
                }
                let _ = i;
            }
        }

        ui.add_space(18.0);
        ui.horizontal(|ui| {
            ui.add_space(pad);
            let tip = "Consejo: Ctrl+K abre la paleta para ir a cualquier carpeta o ejecutar cualquier acción. F3 abre el panel doble.";
            ui.label(RichText::new(format!("{}  {tip}", ph::LIGHTBULB)).color(pal.t.fg2).size(pal.font - 1.0));
        });
        ui.add_space(24.0);
    });
}

fn section(ui: &mut Ui, pal: &Pal, pad: f32, title: &str) {
    let (r, _) = ui.allocate_exact_size(vec2(ui.available_width(), 26.0), Sense::hover());
    ui.painter().text(pos2(r.left() + pad, r.center().y), Align2::LEFT_CENTER, title.to_uppercase(), semi(11.0), pal.t.fg2);
}

fn card(ui: &Ui, pal: &Pal, r: Rect, hovered: bool) {
    ui.painter().rect(
        r,
        CornerRadius::same(pal.radius.saturating_add(4)),
        if hovered { mix(pal.t.bg2, pal.t.fg, 0.04) } else { pal.t.bg2 },
        Stroke::new(1.0, if hovered { mix(pal.t.line, pal.accent, 0.5) } else { pal.t.line }),
        StrokeKind::Inside,
    );
}

/* ---------- vista previa ---------- */

pub fn preview_panel(app: &mut App, ui: &mut Ui, acts: &mut Vec<Act>) {
    let pal = app.pal;
    let tab = app.tab();
    let sel = tab.selected();
    if sel.len() > 1 {
        let n = sel.len();
        let bytes: u64 = sel.iter().filter_map(|it| it.size).sum();
        let dirs = sel.iter().filter(|it| it.is_dir).count();
        ui.add_space(40.0);
        ui.vertical_centered(|ui| {
            let (r, _) = ui.allocate_exact_size(vec2(120.0, 96.0), Sense::hover());
            for k in 0..3 {
                let o = (2 - k) as f32 * 8.0;
                let rr = Rect::from_center_size(r.center() + vec2(o - 8.0, -o + 8.0), vec2(70.0, 80.0));
                ui.painter().rect(rr, CornerRadius::same(8), mix(pal.t.bg3, pal.t.bg2, k as f32 * 0.3), Stroke::new(1.0, pal.t.line), StrokeKind::Inside);
            }
            ui.add_space(12.0);
            ui.label(RichText::new(format!("{n} elementos")).font(semi(18.0)));
            ui.label(RichText::new(format!("{} carpetas · {} archivos", dirs, n - dirs)).color(pal.t.fg2));
            if bytes > 0 {
                ui.label(RichText::new(util::fmt_size(bytes)).color(pal.t.fg2));
            }
        });
        return;
    }
    let item = tab.cursor_item().cloned().or_else(|| sel.first().map(|it| (*it).clone()));
    let Some(it) = item else {
        // sin selección: resumen de la carpeta
        let loc = tab.loc.clone();
        let count = tab.view.len();
        ui.add_space(30.0);
        ui.vertical_centered(|ui| {
            let (r, _) = ui.allocate_exact_size(vec2(110.0, 90.0), Sense::hover());
            match &loc {
                Loc::Home => {
                    if let Some(logo) = &app.logo {
                        ui.painter().image(logo.id(), Rect::from_center_size(r.center(), vec2(84.0, 84.0)), Rect::from_min_max(pos2(0.0, 0.0), pos2(1.0, 1.0)), Color32::WHITE);
                    }
                }
                Loc::Trash => {
                    ui.painter().text(r.center(), Align2::CENTER_CENTER, ph::TRASH, FontId::proportional(64.0), pal.t.fg2);
                }
                _ => paint_folder(ui.painter(), Rect::from_center_size(r.center(), vec2(96.0, 78.0)), pal.t.folder, true),
            }
            ui.add_space(10.0);
            ui.label(RichText::new(if matches!(loc, Loc::Home) { "Mundo".to_string() } else { loc.title() }).font(semi(17.0)));
            if !matches!(loc, Loc::Home) {
                ui.label(RichText::new(util::fmt_count(count, "elemento", "elementos")).color(pal.t.fg2));
            } else {
                ui.label(RichText::new("Selecciona algo para verlo aquí").color(pal.t.fg2));
            }
        });
        if let Some(dir) = loc.dir().map(|d| d.to_path_buf()) {
            ui.add_space(12.0);
            folder_size_row(app, ui, &dir, acts);
        }
        return;
    };

    // cabecera con imagen o icono
    let w = ui.available_width();
    let thumb = !it.is_dir && it.inner.is_none() && it.trash_id.is_none() && Kind::is_thumbable(&it.ext);
    let mut drawn = false;
    if thumb {
        if let Some(tex) = app.thumbs.get(&it.path, 768) {
            let s = tex.size_vec2();
            let fit = (w / s.x).min(320.0 / s.y).min(1.0);
            let (r, _) = ui.allocate_exact_size(vec2(w, s.y * fit), Sense::hover());
            let ir = Rect::from_center_size(r.center(), s * fit);
            ui.painter().rect_filled(ir.expand(1.0), CornerRadius::same(6), pal.t.line);
            ui.painter().image(tex.id(), ir, Rect::from_min_max(pos2(0.0, 0.0), pos2(1.0, 1.0)), Color32::WHITE);
            drawn = true;
        } else if !app.thumbs.failed(&it.path, 768) {
            let (r, _) = ui.allocate_exact_size(vec2(w, 200.0), Sense::hover());
            ui.painter().rect_filled(r, CornerRadius::same(6), pal.t.bg3);
            ui.ctx().request_repaint_after(Duration::from_millis(100));
            drawn = true;
        }
    }
    if !drawn {
        let (r, _) = ui.allocate_exact_size(vec2(w, 120.0), Sense::hover());
        if it.is_dir {
            paint_folder(ui.painter(), Rect::from_center_size(r.center(), vec2(104.0, 84.0)), pal.t.folder, false);
        } else {
            paint_file(ui, Rect::from_center_size(r.center(), vec2(100.0, 100.0)), it.kind, &it.ext, &pal);
        }
    }
    ui.add_space(10.0);
    ui.add(egui::Label::new(RichText::new(&it.name).font(semi(16.0)).color(pal.t.fg)).wrap());
    ui.label(RichText::new(it.type_label()).color(pal.t.fg2));
    ui.add_space(8.0);

    // acciones rápidas
    ui.horizontal(|ui| {
        let b = |ui: &mut Ui, icon: &str, text: &str| ui.add(egui::Button::new(RichText::new(format!("{icon}  {text}"))).fill(pal.t.bg3).corner_radius(pal.rs()));
        if it.trash_id.is_some() {
            if b(ui, ph::ARROW_U_UP_LEFT, "Restaurar").clicked() {
                acts.push(Act::Cmd(Cmd::Restore));
            }
        } else {
            if b(ui, ph::FOLDER_OPEN, "Abrir").clicked() {
                acts.push(Act::Cmd(Cmd::Open));
            }
            if it.inner.is_none() && b(ui, ph::COPY, "Ruta").on_hover_text("Copiar ruta").clicked() {
                acts.push(Act::Cmd(Cmd::CopyPath));
            }
            if it.inner.is_none() && b(ui, ph::ARROW_SQUARE_OUT, "Explorador").on_hover_text("Mostrar en el Explorador de Windows").clicked() {
                acts.push(Act::Cmd(Cmd::Reveal));
            }
        }
    });
    ui.add_space(10.0);

    // datos
    let mut rows: Vec<(&str, String)> = Vec::new();
    if let Some(s) = it.size {
        rows.push(("Tamaño", format!("{} ({} bytes)", util::fmt_size(s), util::fmt_count(s as usize, "", "").trim())));
    }
    rows.push((if it.trash_id.is_some() { "Eliminado" } else { "Modificado" }, util::fmt_date_long(it.mtime)));
    let place = match (&it.inner, &it.note) {
        (Some(_), _) => fsops::file_name(&it.path),
        (_, Some(n)) if it.trash_id.is_some() => n.clone(),
        _ => it.path.parent().map(|p| p.display().to_string()).unwrap_or_default(),
    };
    rows.push((if it.trash_id.is_some() { "Estaba en" } else { "Ubicación" }, place));
    if it.hidden {
        rows.push(("Atributos", "Oculto".into()));
    }
    if it.link {
        rows.push(("Enlace", "Sí (no se sigue al copiar)".into()));
    }
    egui::Grid::new("meta").num_columns(2).spacing(vec2(12.0, 6.0)).show(ui, |ui| {
        for (k, v) in rows {
            ui.label(RichText::new(k).color(pal.t.fg2));
            ui.add(egui::Label::new(v).wrap());
            ui.end_row();
        }
    });
    if it.is_dir && it.inner.is_none() && it.trash_id.is_none() {
        ui.add_space(8.0);
        let path = it.path.clone();
        folder_size_row(app, ui, &path, acts);
    }

    // contenido
    if !it.is_dir && it.trash_id.is_none() && (it.kind.is_textual() || it.ext == "zip" || matches!(it.kind, Kind::Other)) {
        let key = preview_key(&it);
        if !app.previews.contains_key(&key) {
            app.request_preview(&it);
        }
        ui.add_space(12.0);
        match app.previews.get(&key) {
            Some(PreviewData::Text { text, .. }) if text.trim().is_empty() => {
                ui.label(RichText::new("Archivo vacío").color(pal.t.fg2));
            }
            Some(PreviewData::Text { text, truncated }) => {
                let rest = ui.available_height().max(120.0);
                egui::Frame::new().fill(pal.t.bg).corner_radius(pal.r()).stroke(Stroke::new(1.0, pal.t.line)).inner_margin(egui::Margin::same(8)).show(ui, |ui| {
                    egui::ScrollArea::both().id_salt("prev-text").max_height(rest - 20.0).auto_shrink([false, true]).show(ui, |ui| {
                        code_view(ui, text, &it.ext, &pal);
                        if *truncated {
                            ui.label(RichText::new("… (vista previa recortada)").color(pal.t.fg2));
                        }
                    });
                });
            }
            Some(PreviewData::Zip { names, total }) => {
                ui.label(RichText::new(format!("{} {} dentro", ph::FILE_ZIP, util::fmt_count(*total, "archivo", "archivos"))).color(pal.t.fg2));
                ui.add_space(4.0);
                let rest = ui.available_height().max(120.0);
                egui::ScrollArea::vertical().id_salt("prev-zip").max_height(rest - 10.0).show(ui, |ui| {
                    for n in names {
                        ui.label(RichText::new(n).size(pal.font - 1.0));
                    }
                });
            }
            Some(PreviewData::Error(e)) if !e.is_empty() => {
                ui.label(RichText::new(e).color(pal.t.fg2));
            }
            Some(PreviewData::Error(_)) => {}
            None => {
                ui.spinner();
            }
        }
    }
}

fn folder_size_row(app: &mut App, ui: &mut Ui, path: &std::path::Path, acts: &mut Vec<Act>) {
    let pal = app.pal;
    match app.sizes.get(path) {
        Some((s, c)) => {
            ui.label(RichText::new(format!("{}  {} · {}", ph::CHART_PIE, util::fmt_size(*s), util::fmt_count(*c as usize, "elemento", "elementos"))).color(pal.t.fg2));
        }
        None if app.size_req.contains(path) => {
            ui.horizontal(|ui| {
                ui.spinner();
                ui.label(RichText::new("Calculando tamaño…").color(pal.t.fg2));
            });
        }
        None => {
            if ui.add(egui::Button::new(format!("{}  Calcular tamaño", ph::CHART_PIE)).fill(pal.t.bg3).corner_radius(pal.rs())).clicked() {
                acts.push(Act::Calc(path.to_path_buf()));
            }
        }
    }
}

/// Texto con números de línea y un resaltado sencillo de comentarios y cadenas.
fn code_view(ui: &mut Ui, text: &str, ext: &str, pal: &Pal) {
    use egui::text::{LayoutJob, TextFormat};
    let font = FontId::monospace(pal.font - 1.5);
    let code = !matches!(ext, "txt" | "md" | "log" | "csv" | "");
    let comment = if matches!(ext, "py" | "sh" | "toml" | "yaml" | "yml" | "ini" | "cfg" | "conf" | "ps1" | "rb") { "#" } else { "//" };
    let mut job = LayoutJob::default();
    let num = |job: &mut LayoutJob, n: usize| {
        job.append(&format!("{n:>4}  "), 0.0, TextFormat::simple(font.clone(), mix(pal.t.bg, pal.t.fg2, 0.6)));
    };
    for (i, line) in text.lines().take(1500).enumerate() {
        num(&mut job, i + 1);
        let trimmed = line.trim_start();
        let col = if code && (trimmed.starts_with(comment) || trimmed.starts_with("/*") || trimmed.starts_with('*') || trimmed.starts_with("--")) {
            mix(pal.t.fg2, Color32::from_rgb(0x30, 0xa4, 0x6c), 0.5)
        } else if ext == "md" && trimmed.starts_with('#') {
            pal.accent
        } else {
            pal.t.fg
        };
        if code && col == pal.t.fg && line.contains('"') {
            // cadenas entre comillas en otro color
            let mut inside = false;
            for (k, part) in line.split('"').enumerate() {
                if k > 0 {
                    job.append("\"", 0.0, TextFormat::simple(font.clone(), Color32::from_rgb(0xd9, 0xa0, 0x3b)));
                    inside = !inside;
                }
                let c = if inside { Color32::from_rgb(0xd9, 0xa0, 0x3b) } else { pal.t.fg };
                job.append(part, 0.0, TextFormat::simple(font.clone(), c));
            }
        } else {
            job.append(line, 0.0, TextFormat::simple(font.clone(), col));
        }
        job.append("\n", 0.0, TextFormat::simple(font.clone(), pal.t.fg));
    }
    ui.add(egui::Label::new(job).extend());
}

/* ---------- capas superiores ---------- */

pub fn overlays(app: &mut App, ctx: &egui::Context, acts: &mut Vec<Act>) {
    if app.quicklook {
        quicklook(app, ctx, acts);
    }
    if app.palette.is_some() {
        palette(app, ctx, acts);
    }
    if app.settings {
        settings(app, ctx);
    }
    if app.confirm.is_some() {
        confirm(app, ctx);
    }
    toasts(app, ctx, acts);
}

fn quicklook(app: &mut App, ctx: &egui::Context, acts: &mut Vec<Act>) {
    let pal = app.pal;
    let Some(it) = app.tab().cursor_item().cloned() else {
        app.quicklook = false;
        return;
    };
    let screen = ctx.content_rect();
    let size = vec2((screen.width() * 0.78).min(1200.0), (screen.height() * 0.8).min(900.0));
    let modal = egui::Modal::new(Id::new("quicklook")).frame(egui::Frame::new().fill(pal.over).corner_radius(CornerRadius::same(pal.radius + 6)).inner_margin(egui::Margin::same(16)).stroke(Stroke::new(1.0, pal.t.line))).show(ctx, |ui| {
        ui.set_width(size.x);
        ui.set_height(size.y);
        ui.horizontal(|ui| {
            ui.label(RichText::new(&it.name).font(semi(16.0)));
            ui.label(RichText::new(format!("  {}  ·  {}", it.type_label(), it.size.map(util::fmt_size).unwrap_or_default())).color(pal.t.fg2));
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui.add(egui::Button::new(ph::X).frame(false)).clicked() {
                    acts.push(Act::Cmd(Cmd::QuickLook));
                }
                if it.trash_id.is_none() && ui.add(egui::Button::new(format!("{}  Abrir", ph::ARROW_SQUARE_OUT))).clicked() {
                    acts.push(Act::Cmd(Cmd::Open));
                    acts.push(Act::Cmd(Cmd::QuickLook));
                }
                ui.label(RichText::new("← → para moverte · Espacio para cerrar").color(pal.t.fg2).size(pal.font - 1.5));
            });
        });
        ui.add_space(8.0);
        let area = ui.available_rect_before_wrap();
        let thumb = !it.is_dir && it.inner.is_none() && it.trash_id.is_none() && Kind::is_thumbable(&it.ext);
        if thumb {
            if let Some(tex) = app.thumbs.get(&it.path, 2048) {
                let s = tex.size_vec2();
                let fit = (area.width() / s.x).min(area.height() / s.y).min(1.0);
                let ir = Rect::from_center_size(area.center(), s * fit);
                ui.painter().image(tex.id(), ir, Rect::from_min_max(pos2(0.0, 0.0), pos2(1.0, 1.0)), Color32::WHITE);
            } else if !app.thumbs.failed(&it.path, 2048) {
                ui.painter().text(area.center(), Align2::CENTER_CENTER, "Cargando…", FontId::proportional(14.0), pal.t.fg2);
            }
            ui.allocate_rect(area, Sense::hover());
            return;
        }
        if !it.is_dir && it.trash_id.is_none() && (it.kind.is_textual() || matches!(it.kind, Kind::Other)) {
            let key = preview_key(&it);
            if !app.previews.contains_key(&key) {
                app.request_preview(&it);
            }
            if let Some(PreviewData::Text { text, .. }) = app.previews.get(&key) {
                egui::ScrollArea::both().id_salt("ql-text").auto_shrink([false, false]).show(ui, |ui| code_view(ui, text, &it.ext, &pal));
                return;
            }
        }
        let c = area.center();
        if it.is_dir {
            paint_folder(ui.painter(), Rect::from_center_size(c - vec2(0.0, 30.0), vec2(180.0, 145.0)), pal.t.folder, true);
        } else {
            paint_file(ui, Rect::from_center_size(c - vec2(0.0, 30.0), vec2(170.0, 170.0)), it.kind, &it.ext, &pal);
        }
        ui.painter().text(c + vec2(0.0, 80.0), Align2::CENTER_CENTER, util::fmt_date_long(it.mtime), FontId::proportional(pal.font), pal.t.fg2);
        ui.allocate_rect(area, Sense::hover());
    });
    if modal.should_close() {
        app.quicklook = false;
    }
}

struct Entry {
    icon: &'static str,
    title: String,
    hint: String,
    keys: &'static str,
    act: Option<Act>,
    score: i32,
}

fn palette(app: &mut App, ctx: &egui::Context, acts: &mut Vec<Act>) {
    let pal = app.pal;
    let Some((mut q, mut sel)) = app.palette.take() else { return };
    let p = app.active;

    // resultados
    let mut list: Vec<Entry> = Vec::new();
    let qt = q.trim().to_string();
    let looks_path = qt.contains('\\') || qt.contains('/') || qt.contains(':') || qt.starts_with('~') || qt.starts_with('%');
    if looks_path {
        list.push(Entry { icon: ph::ARROW_RIGHT, title: format!("Ir a «{qt}»"), hint: "Ruta".into(), keys: "", act: Some(Act::GoPath(p, qt.clone())), score: 10_000 });
    }
    let mut places: Vec<(&'static str, String, PathBuf, &str)> = Vec::new();
    for k in Known::ALL {
        if let Some(path) = k.path() {
            places.push((known_icon(k), k.label().to_string(), path, "Carpeta"));
        }
    }
    for d in &app.drives {
        places.push((drive_icon(&d.kind), d.label.clone(), d.path.clone(), "Unidad"));
    }
    for f in &app.cfg.favs {
        places.push((ph::STAR, fsops::file_name(f), f.clone(), "Favorito"));
    }
    for f in &app.cfg.recent {
        places.push((ph::CLOCK_COUNTER_CLOCKWISE, fsops::file_name(f), f.clone(), "Reciente"));
    }
    if let Loc::Dir(_) = &app.tab().loc {
        for it in app.tab().view.iter().map(|&i| &app.tab().items[i]).filter(|it| it.is_dir).take(400) {
            places.push((ph::FOLDER_SIMPLE, it.name.clone(), it.path.clone(), "Aquí"));
        }
    }
    let mut seen = std::collections::HashSet::new();
    for (icon, title, path, kind) in places {
        if !seen.insert(path.clone()) {
            continue;
        }
        if let Some(s) = util::fuzzy(&qt, &title) {
            let bonus = if kind == "Aquí" { 0 } else { 30 };
            list.push(Entry { icon, hint: format!("{kind} · {}", path.display()), title, keys: "", act: Some(Act::Nav(p, Loc::Dir(path))), score: s + bonus });
        }
    }
    for c in Cmd::ALL {
        if c == Cmd::Palette || !app.enabled(c) {
            continue;
        }
        if let Some(s) = util::fuzzy(&qt, c.label()) {
            list.push(Entry { icon: c.icon(), title: c.label().into(), hint: "Acción".into(), keys: c.keys(), act: Some(Act::Cmd(c)), score: s + 20 });
        }
    }
    for t in THEMES {
        if let Some(s) = util::fuzzy(&qt, &format!("tema {}", t.name)) {
            if !qt.is_empty() {
                list.push(Entry { icon: ph::PALETTE, title: format!("Tema {}", t.name), hint: "Apariencia".into(), keys: "", act: None, score: s });
            }
        }
    }
    if !qt.is_empty() && matches!(app.tab().loc, Loc::Dir(_)) {
        list.push(Entry { icon: ph::MAGNIFYING_GLASS, title: format!("Buscar «{qt}» en esta carpeta y subcarpetas"), hint: "Búsqueda".into(), keys: "", act: Some(Act::Search(p, qt.clone())), score: -1000 });
    }
    if qt.is_empty() {
        // sin texto: primero lugares, luego acciones frecuentes
        list.sort_by_key(|e| match e.hint.split(' ').next() {
            Some("Favorito") => 0,
            Some("Carpeta") => 1,
            Some("Unidad") => 2,
            Some("Reciente") => 3,
            Some("Acción") => 4,
            _ => 5,
        });
    } else {
        list.sort_by(|a, b| b.score.cmp(&a.score));
    }
    list.truncate(60);
    sel = sel.min(list.len().saturating_sub(1));

    let mut run: Option<usize> = None;
    let mut close = false;
    ctx.input_mut(|i| {
        if i.consume_key(egui::Modifiers::NONE, Key::ArrowDown) {
            sel = (sel + 1).min(list.len().saturating_sub(1));
        }
        if i.consume_key(egui::Modifiers::NONE, Key::ArrowUp) {
            sel = sel.saturating_sub(1);
        }
        if i.consume_key(egui::Modifiers::NONE, Key::Enter) {
            run = Some(sel);
        }
        if i.consume_key(egui::Modifiers::NONE, Key::Escape) {
            close = true;
        }
    });

    let screen = ctx.content_rect();
    let width = (screen.width() - 40.0).min(640.0);
    egui::Area::new(Id::new("palette-dim")).order(egui::Order::Middle).fixed_pos(screen.min).show(ctx, |ui| {
        let r = ui.allocate_rect(screen, Sense::click());
        ui.painter().rect_filled(screen, 0.0, Color32::from_black_alpha(if pal.t.dark { 120 } else { 60 }));
        if r.clicked() {
            close = true;
        }
    });
    egui::Area::new(Id::new("palette")).order(egui::Order::Foreground).fixed_pos(pos2(screen.center().x - width / 2.0, screen.top() + 70.0)).show(ctx, |ui| {
        egui::Frame::new()
            .fill(pal.over)
            .stroke(Stroke::new(1.0, pal.t.line))
            .corner_radius(CornerRadius::same(pal.radius + 6))
            .shadow(ctx.global_style().visuals.window_shadow)
            .inner_margin(egui::Margin::same(8))
            .show(ui, |ui| {
                ui.set_width(width);
                ui.horizontal(|ui| {
                    ui.add_space(6.0);
                    ui.label(RichText::new(ph::MAGNIFYING_GLASS).size(18.0).color(pal.accent));
                    let r = ui.add(
                        egui::TextEdit::singleline(&mut q)
                            .id(Id::new("palette-input"))
                            .frame(egui::Frame::NONE)
                            .hint_text("Escribe una carpeta, una acción o una ruta…")
                            .font(FontId::proportional(16.0))
                            .desired_width(width - 50.0),
                    );
                    r.request_focus();
                    if r.changed() {
                        sel = 0;
                    }
                });
                ui.add_space(4.0);
                ui.painter().hline(ui.max_rect().x_range(), ui.cursor().top(), Stroke::new(1.0, pal.t.line));
                ui.add_space(6.0);
                egui::ScrollArea::vertical().max_height(420.0).auto_shrink([false, true]).show(ui, |ui| {
                    ui.spacing_mut().item_spacing.y = 0.0;
                    if list.is_empty() {
                        ui.label(RichText::new("   Nada coincide").color(pal.t.fg2));
                    }
                    for (i, e) in list.iter().enumerate() {
                        let (r, resp) = ui.allocate_exact_size(vec2(width, 38.0), Sense::click());
                        let on = i == sel;
                        if on {
                            ui.painter().rect_filled(r, pal.rs(), pal.sel);
                            resp.scroll_to_me(None);
                        } else if resp.hovered() {
                            ui.painter().rect_filled(r, pal.rs(), pal.hover);
                        }
                        ui.painter().text(r.left_center() + vec2(18.0, 0.0), Align2::CENTER_CENTER, e.icon, FontId::proportional(16.0), if on { pal.accent } else { pal.t.fg2 });
                        let tr = text_at(ui, r.left_center() + vec2(40.0, 0.0), Align2::LEFT_CENTER, &e.title, FontId::proportional(pal.font + 0.5), pal.t.fg, r.width() * 0.55);
                        let right = if e.keys.is_empty() { r.right() - 12.0 } else {
                            let g = ui.painter().layout_no_wrap(e.keys.into(), FontId::proportional(11.0), pal.t.fg2);
                            let kr = Rect::from_center_size(pos2(r.right() - 14.0 - g.size().x / 2.0 - 5.0, r.center().y), g.size() + vec2(10.0, 6.0));
                            ui.painter().rect_filled(kr, CornerRadius::same(4), pal.t.bg3);
                            ui.painter().galley(kr.center() - g.size() / 2.0, g, pal.t.fg2);
                            kr.left() - 10.0
                        };
                        let hw = right - tr.right() - 16.0;
                        if hw > 40.0 {
                            text_at(ui, pos2(right, r.center().y), Align2::RIGHT_CENTER, &e.hint, FontId::proportional(pal.font - 2.0), pal.t.fg2, hw);
                        }
                        if resp.clicked() {
                            run = Some(i);
                        }
                        if resp.hovered() && ui.input(|i| i.pointer.delta().length() > 0.0) {
                            sel = i;
                        }
                    }
                });
            });
    });

    if let Some(i) = run {
        if let Some(e) = list.into_iter().nth(i) {
            match e.act {
                Some(a) => acts.push(a),
                None => {
                    if let Some(t) = THEMES.iter().find(|t| e.title.ends_with(t.name)) {
                        app.cfg.theme = t.id.into();
                        app.restyle();
                    }
                }
            }
        }
        close = true;
    }
    if !close {
        app.palette = Some((q, sel));
    }
}

fn settings(app: &mut App, ctx: &egui::Context) {
    let pal = app.pal;
    let mut changed = false;
    let mut restyle = false;
    let modal = egui::Modal::new(Id::new("settings"))
        .frame(egui::Frame::new().fill(pal.over).corner_radius(CornerRadius::same(pal.radius + 6)).inner_margin(egui::Margin::same(20)).stroke(Stroke::new(1.0, pal.t.line)))
        .show(ctx, |ui| {
            ui.set_width(600.0);
            ui.horizontal(|ui| {
                ui.label(RichText::new(format!("{}  Ajustes", ph::GEAR_SIX)).font(semi(19.0)));
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    if ui.add(egui::Button::new(ph::X).frame(false)).clicked() {
                        ui.close();
                    }
                });
            });
            ui.add_space(10.0);
            let sh = (ctx.content_rect().height() * 0.72).max(240.0);
            egui::ScrollArea::vertical().max_height(sh).min_scrolled_height(sh).show(ui, |ui| {
                head(ui, &pal, "Tema");
                let cw = (600.0 - 3.0 * 10.0) / 4.0;
                for row in THEMES.chunks(4) {
                    ui.horizontal(|ui| {
                        ui.spacing_mut().item_spacing.x = 10.0;
                        for t in row {
                            let (r, resp) = ui.allocate_exact_size(vec2(cw, 74.0), Sense::click());
                            let on = app.cfg.theme == t.id;
                            ui.painter().rect(r, CornerRadius::same(10), t.bg, Stroke::new(if on { 2.0 } else { 1.0 }, if on { pal.accent } else { pal.t.line }), StrokeKind::Inside);
                            let side = Rect::from_min_size(r.min + vec2(6.0, 6.0), vec2(22.0, 40.0));
                            ui.painter().rect_filled(side, CornerRadius::same(5), t.bg2);
                            for k in 0..3 {
                                let y = r.top() + 10.0 + k as f32 * 11.0;
                                ui.painter().rect_filled(Rect::from_min_size(pos2(side.right() + 8.0, y), vec2(cw - 56.0 - k as f32 * 14.0, 5.0)), CornerRadius::same(2), if k == 0 { t.accent } else { t.bg3 });
                            }
                            paint_folder(ui.painter(), Rect::from_min_size(side.min + vec2(4.0, 6.0), vec2(14.0, 11.0)), t.folder, false);
                            ui.painter().text(pos2(r.left() + 10.0, r.bottom() - 13.0), Align2::LEFT_CENTER, t.name, FontId::proportional(12.0), t.fg);
                            if on {
                                ui.painter().text(pos2(r.right() - 12.0, r.bottom() - 13.0), Align2::CENTER_CENTER, ph::CHECK_CIRCLE, FontId::proportional(14.0), pal.accent);
                            }
                            if resp.on_hover_cursor(CursorIcon::PointingHand).clicked() {
                                app.cfg.theme = t.id.into();
                                restyle = true;
                            }
                        }
                    });
                    ui.add_space(8.0);
                }

                head(ui, &pal, "Color de acento");
                ui.horizontal(|ui| {
                    ui.spacing_mut().item_spacing.x = 8.0;
                    let theme_acc = theme::theme_by_id(&app.cfg.theme).accent;
                    let mut swatch = |ui: &mut Ui, col: Color32, val: String, tip: &str| {
                        let (r, resp) = ui.allocate_exact_size(vec2(28.0, 28.0), Sense::click());
                        let on = app.cfg.accent == val;
                        if on {
                            ui.painter().circle_stroke(r.center(), 13.0, Stroke::new(2.0, pal.t.fg));
                        }
                        ui.painter().circle_filled(r.center(), 10.0, col);
                        if resp.on_hover_text(tip).clicked() {
                            app.cfg.accent = val;
                            restyle = true;
                        }
                    };
                    swatch(ui, theme_acc, String::new(), "El del tema");
                    for a in theme::ACCENTS {
                        let c = Color32::from_rgb((a >> 16) as u8, (a >> 8) as u8, a as u8);
                        swatch(ui, c, theme::to_hex(c), &theme::to_hex(c));
                    }
                    let mut c = pal.accent;
                    if ui.color_edit_button_srgba(&mut c).changed() {
                        app.cfg.accent = theme::to_hex(c);
                        restyle = true;
                    }
                });

                head(ui, &pal, "Aspecto");
                egui::Grid::new("look").num_columns(2).spacing(vec2(20.0, 10.0)).show(ui, |ui| {
                    ui.label("Densidad");
                    ui.horizontal(|ui| {
                        for (v, l) in [("compacta", "Compacta"), ("normal", "Normal"), ("amplia", "Amplia")] {
                            if ui.selectable_label(app.cfg.density == v, l).clicked() {
                                app.cfg.density = v.into();
                                restyle = true;
                            }
                        }
                    });
                    ui.end_row();
                    ui.label("Tamaño de letra");
                    if ui.add(egui::Slider::new(&mut app.cfg.font_size, 11.0..=18.0).step_by(0.5)).changed() {
                        restyle = true;
                    }
                    ui.end_row();
                    ui.label("Esquinas");
                    if ui.add(egui::Slider::new(&mut app.cfg.radius, 0..=14)).changed() {
                        restyle = true;
                    }
                    ui.end_row();
                    ui.label("Tamaño en cuadrícula");
                    if ui.add(egui::Slider::new(&mut app.cfg.grid_size, 64.0..=256.0).step_by(4.0)).changed() {
                        changed = true;
                    }
                    ui.end_row();
                });

                head(ui, &pal, "Efecto cristal");
                ui.horizontal_wrapped(|ui| {
                    for (v, l, tip) in crate::glass::MODES {
                        if ui.selectable_label(app.cfg.glass == v, l).on_hover_text(tip).clicked() && app.cfg.glass != v {
                            app.cfg.glass = v.into();
                            restyle = true;
                        }
                    }
                });
                if crate::glass::wanted(&app.cfg.glass) {
                    ui.add_space(6.0);
                    ui.horizontal(|ui| {
                        ui.label("Opacidad del fondo");
                        ui.add_space(12.0);
                        let s = egui::Slider::new(&mut app.cfg.glass_alpha, 0.1..=0.95).step_by(0.05).custom_formatter(|v, _| format!("{:.0} %", v * 100.0));
                        if ui.add(s).changed() {
                            restyle = true;
                        }
                    });
                    if !crate::glass::live() {
                        ui.add_space(6.0);
                        ui.horizontal(|ui| {
                            ui.label(RichText::new(format!("{}  Se activa al reiniciar Mundo.", ph::INFO)).color(pal.t.fg2));
                            if ui.button(format!("{}  Reiniciar ahora", ph::ARROW_CLOCKWISE)).clicked() {
                                app.save_now();
                                if crate::glass::relaunch() {
                                    ctx.send_viewport_cmd(egui::ViewportCommand::Close);
                                }
                            }
                        });
                    } else if cfg!(not(windows)) {
                        ui.label(RichText::new("El desenfoque depende del compositor de tu escritorio.").color(pal.t.fg2).size(pal.font - 1.5));
                    }
                }

                head(ui, &pal, "Comportamiento");
                let toggles: [(&mut bool, &str); 10] = [
                    (&mut app.cfg.show_hidden, "Mostrar archivos ocultos"),
                    (&mut app.cfg.show_ext, "Mostrar extensiones"),
                    (&mut app.cfg.folders_first, "Carpetas primero"),
                    (&mut app.cfg.relative_dates, "Fechas relativas («hace 5 min»)"),
                    (&mut app.cfg.single_click, "Abrir con un solo clic"),
                    (&mut app.cfg.confirm_delete, "Preguntar antes de enviar a la papelera"),
                    (&mut app.cfg.thumbs, "Miniaturas de imágenes"),
                    (&mut app.cfg.stripes, "Filas alternas en detalles"),
                    (&mut app.cfg.restore_session, "Recordar pestañas al cerrar"),
                    (&mut app.cfg.preview, "Panel de vista previa"),
                ];
                egui::Grid::new("toggles").num_columns(2).spacing(vec2(24.0, 8.0)).show(ui, |ui| {
                    for (i, (v, l)) in toggles.into_iter().enumerate() {
                        if toggle(ui, &pal, v, l).changed() {
                            changed = true;
                        }
                        if i % 2 == 1 {
                            ui.end_row();
                        }
                    }
                });

                head(ui, &pal, "Atajos principales");
                egui::Grid::new("keys").num_columns(4).spacing(vec2(14.0, 4.0)).show(ui, |ui| {
                    let ks = [Cmd::Palette, Cmd::NewTab, Cmd::ToggleDual, Cmd::QuickLook, Cmd::Filter, Cmd::Search, Cmd::PathEdit, Cmd::Rename, Cmd::NewFolder, Cmd::Undo, Cmd::CopyToOther, Cmd::MoveToOther, Cmd::ToggleHidden, Cmd::Terminal];
                    for (i, c) in ks.iter().enumerate() {
                        ui.label(RichText::new(c.keys()).monospace().color(pal.accent));
                        ui.label(c.label());
                        if i % 2 == 1 {
                            ui.end_row();
                        }
                    }
                });
                ui.add_space(14.0);
                ui.horizontal(|ui| {
                    if ui.button(format!("{}  Restablecer aspecto", ph::ARROW_COUNTER_CLOCKWISE)).clicked() {
                        let d = crate::config::Config::default();
                        app.cfg.theme = d.theme;
                        app.cfg.accent = d.accent;
                        app.cfg.density = d.density;
                        app.cfg.font_size = d.font_size;
                        app.cfg.radius = d.radius;
                        restyle = true;
                    }
                    ui.label(RichText::new(format!("Mundo {} · ajustes en {}", env!("CARGO_PKG_VERSION"), crate::config::dir().display())).color(pal.t.fg2).size(pal.font - 2.0));
                });
            });
        });
    if restyle {
        app.restyle();
    }
    if changed {
        app.mark_all_dirty();
        app.save_cfg_soon();
    }
    if modal.should_close() {
        app.settings = false;
    }
}

fn head(ui: &mut Ui, pal: &Pal, t: &str) {
    ui.add_space(10.0);
    ui.label(RichText::new(t.to_uppercase()).font(semi(11.0)).color(pal.t.fg2));
    ui.add_space(6.0);
}

/// Interruptor tipo iOS.
fn toggle(ui: &mut Ui, pal: &Pal, on: &mut bool, label: &str) -> egui::Response {
    let (r, mut resp) = ui.allocate_exact_size(vec2(270.0, 24.0), Sense::click());
    if resp.clicked() {
        *on = !*on;
        resp.mark_changed();
    }
    let t = ui.ctx().animate_bool_responsive(resp.id, *on);
    let sw = Rect::from_min_size(pos2(r.left(), r.center().y - 9.0), vec2(34.0, 18.0));
    ui.painter().rect_filled(sw, CornerRadius::same(9), mix(pal.t.bg3, pal.accent, t));
    let x = egui::lerp(sw.left() + 9.0..=sw.right() - 9.0, t);
    ui.painter().circle_filled(pos2(x, sw.center().y), 7.0, if t > 0.5 { pal.on_accent } else { pal.t.fg2 });
    text_at(ui, pos2(sw.right() + 10.0, r.center().y), Align2::LEFT_CENTER, label, FontId::proportional(pal.font - 0.5), pal.t.fg, r.width() - 50.0);
    resp.on_hover_cursor(CursorIcon::PointingHand)
}

fn confirm(app: &mut App, ctx: &egui::Context) {
    let pal = app.pal;
    let Some(c) = &app.confirm else { return };
    let (title, body, danger, ok) = match c {
        Confirm::Trash(v) => ("¿Enviar a la papelera?".to_string(), format!("{} irán a la papelera. Podrás deshacerlo con Ctrl+Z.", util::fmt_count(v.len(), "elemento", "elementos")), false, "Enviar a la papelera"),
        Confirm::DeleteForever(v) => (
            "¿Eliminar definitivamente?".to_string(),
            format!(
                "{} se borrarán sin pasar por la papelera. Esto no se puede deshacer.",
                if v.len() == 1 { format!("«{}»", fsops::file_name(&v[0])) } else { util::fmt_count(v.len(), "elemento", "elementos") }
            ),
            true,
            "Eliminar",
        ),
        Confirm::PurgeTrash(None) => ("¿Vaciar la papelera?".into(), "Todo lo que hay en la papelera se borrará para siempre.".into(), true, "Vaciar"),
        Confirm::PurgeTrash(Some(v)) => ("¿Eliminar definitivamente?".into(), format!("{} se borrarán para siempre.", util::fmt_count(v.len(), "elemento", "elementos")), true, "Eliminar"),
    };
    let mut answer: Option<bool> = None;
    let modal = egui::Modal::new(Id::new("confirm"))
        .frame(egui::Frame::new().fill(pal.over).corner_radius(CornerRadius::same(pal.radius + 6)).inner_margin(egui::Margin::same(20)).stroke(Stroke::new(1.0, pal.t.line)))
        .show(ctx, |ui| {
            ui.set_width(380.0);
            ui.horizontal(|ui| {
                ui.label(RichText::new(if danger { ph::WARNING } else { ph::TRASH }).size(22.0).color(if danger { Color32::from_rgb(0xe5, 0x48, 0x4d) } else { pal.accent }));
                ui.label(RichText::new(title).font(semi(16.0)));
            });
            ui.add_space(8.0);
            ui.label(RichText::new(body).color(pal.t.fg2));
            ui.add_space(16.0);
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                let col = if danger { Color32::from_rgb(0xe5, 0x48, 0x4d) } else { pal.accent };
                let fg = if danger { Color32::WHITE } else { pal.on_accent };
                if ui.add(egui::Button::new(RichText::new(ok).color(fg)).fill(col).corner_radius(pal.rs())).clicked() || ui.input(|i| i.key_pressed(Key::Enter)) {
                    answer = Some(true);
                }
                if ui.button("Cancelar").clicked() {
                    answer = Some(false);
                }
            });
        });
    if modal.should_close() && answer.is_none() {
        answer = Some(false);
    }
    if let Some(yes) = answer {
        let c = app.confirm.take();
        if yes {
            match c {
                Some(Confirm::Trash(v)) => app.trash_now(v),
                Some(Confirm::DeleteForever(v)) => app.delete_forever(v),
                Some(Confirm::PurgeTrash(ids)) => app.purge(ids),
                None => {}
            }
        }
    }
}

fn toasts(app: &mut App, ctx: &egui::Context, acts: &mut Vec<Act>) {
    let pal = app.pal;
    app.toasts.retain(|t| t.t0.elapsed() < Duration::from_secs(if t.undo { 7 } else { 4 }));
    if app.toasts.is_empty() {
        return;
    }
    ctx.request_repaint_after(Duration::from_millis(250));
    let screen = ctx.content_rect();
    let mut y = screen.bottom() - 40.0;
    let mut remove = None;
    for (i, t) in app.toasts.iter().enumerate().rev() {
        let (icon, col) = match t.kind {
            ToastKind::Ok => (ph::CHECK_CIRCLE, Color32::from_rgb(0x30, 0xa4, 0x6c)),
            ToastKind::Err => (ph::WARNING_CIRCLE, Color32::from_rgb(0xe5, 0x48, 0x4d)),
            ToastKind::Info => (ph::INFO, pal.accent),
        };
        let resp = egui::Area::new(Id::new(("toast", i, t.t0)))
            .order(egui::Order::Tooltip)
            .anchor(Align2::RIGHT_BOTTOM, vec2(-18.0, y - screen.bottom()))
            .show(ctx, |ui| {
                egui::Frame::new()
                    .fill(pal.over)
                    .stroke(Stroke::new(1.0, pal.t.line))
                    .corner_radius(pal.r())
                    .shadow(ctx.global_style().visuals.popup_shadow)
                    .inner_margin(egui::Margin::symmetric(14, 10))
                    .show(ui, |ui| {
                        ui.set_max_width(420.0);
                        ui.horizontal(|ui| {
                            ui.label(RichText::new(icon).size(17.0).color(col));
                            ui.add(egui::Label::new(RichText::new(&t.text).color(pal.t.fg)).wrap());
                            if t.undo && ui.add(egui::Button::new(RichText::new("Deshacer").color(pal.accent)).frame(false)).clicked() {
                                acts.push(Act::Cmd(Cmd::Undo));
                                remove = Some(i);
                            }
                        });
                    });
            });
        if resp.response.clicked() {
            remove = Some(i);
        }
        y -= resp.response.rect.height() + 8.0;
    }
    if let Some(i) = remove {
        app.toasts.remove(i);
    }
}
