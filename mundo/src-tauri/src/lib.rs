//! Mundo · motor nativo.
//! Comandos de sistema de archivos que la interfaz web llama con `invoke`.
//! Todo lo que toca disco corre fuera del hilo principal para que la ventana nunca se congele.

use rayon::prelude::*;
use serde::Serialize;
use std::collections::HashSet;
use std::fs;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State};

type Res<T> = Result<T, String>;

/* ---------- utilidades ---------- */

/// Convierte la ruta que llega de la interfaz al formato del sistema.
fn p(s: &str) -> PathBuf {
    #[cfg(windows)]
    {
        PathBuf::from(s.replace('/', "\\"))
    }
    #[cfg(not(windows))]
    {
        PathBuf::from(s)
    }
}

fn ioe(err: io::Error, path: &Path) -> String {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.to_string_lossy().into_owned());
    match err.kind() {
        io::ErrorKind::NotFound => format!("«{name}» ya no existe"),
        io::ErrorKind::PermissionDenied => format!("Acceso denegado a «{name}»"),
        io::ErrorKind::AlreadyExists => format!("Ya existe «{name}»"),
        _ => format!("«{name}»: {err}"),
    }
}

fn ms(t: io::Result<SystemTime>) -> f64 {
    t.ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as f64)
        .unwrap_or(0.0)
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Res<T> + Send + 'static) -> Res<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| e.to_string())?
}

fn same_path(a: &Path, b: &Path) -> bool {
    if cfg!(windows) {
        a.to_string_lossy().to_lowercase() == b.to_string_lossy().to_lowercase()
    } else {
        a == b
    }
}

/* ---------- listado ---------- */

/// (nombre, banderas: 1 carpeta · 2 oculto · 4 enlace, tamaño, fecha en ms)
type Entry = (String, u8, u64, f64);

fn read_entries(dir: &Path) -> io::Result<Vec<Entry>> {
    let mut out = Vec::with_capacity(64);
    for ent in fs::read_dir(dir)?.flatten() {
        let Ok(ft) = ent.file_type() else { continue };
        // En Windows estos metadatos vienen gratis con el listado (FindNextFile).
        let md = ent.metadata().ok();
        let mut is_dir = ft.is_dir();
        let mut flags = 0u8;
        if ft.is_symlink() {
            flags |= 4;
            #[cfg(windows)]
            {
                use std::os::windows::fs::MetadataExt;
                if let Some(m) = &md {
                    is_dir = m.file_attributes() & 0x10 != 0;
                }
            }
            #[cfg(not(windows))]
            {
                if let Ok(m) = fs::metadata(ent.path()) {
                    is_dir = m.is_dir();
                }
            }
        }
        if is_dir {
            flags |= 1;
        }
        #[cfg(windows)]
        {
            use std::os::windows::fs::MetadataExt;
            if let Some(m) = &md {
                if m.file_attributes() & 0x6 != 0 {
                    flags |= 2; // oculto o de sistema
                }
            }
        }
        let (size, mtime) = match &md {
            Some(m) => (if is_dir { 0 } else { m.len() }, ms(m.modified())),
            None => (0, 0.0),
        };
        out.push((ent.file_name().to_string_lossy().into_owned(), flags, size, mtime));
    }
    Ok(out)
}

#[tauri::command]
async fn list_dir(path: String) -> Res<Vec<Entry>> {
    blocking(move || {
        let d = p(&path);
        read_entries(&d).map_err(|e| ioe(e, &d))
    })
    .await
}

/// Lista muchas carpetas a la vez y en paralelo (búsquedas profundas y cálculo de tamaños).
#[tauri::command]
async fn list_many(paths: Vec<String>) -> Res<Vec<Option<Vec<Entry>>>> {
    blocking(move || Ok(paths.par_iter().map(|s| read_entries(&p(s)).ok()).collect())).await
}

/// Primeros `max` bytes de un archivo (vista previa sin leerlo entero).
#[tauri::command]
async fn read_head(path: String, max: u64) -> Res<tauri::ipc::Response> {
    blocking(move || {
        let f = p(&path);
        let mut buf = Vec::new();
        fs::File::open(&f)
            .and_then(|h| h.take(max).read_to_end(&mut buf))
            .map_err(|e| ioe(e, &f))?;
        Ok(tauri::ipc::Response::new(buf))
    })
    .await
}

/* ---------- escritura ---------- */

#[tauri::command]
async fn make_dir(path: String) -> Res<()> {
    blocking(move || {
        let d = p(&path);
        fs::create_dir(&d).map_err(|e| ioe(e, &d))
    })
    .await
}

fn pct_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Escribe un archivo. Los bytes llegan en crudo (sin JSON) y la ruta en la cabecera `x-path`.
#[tauri::command]
async fn write_file(request: tauri::ipc::Request<'_>) -> Res<()> {
    let tauri::ipc::InvokeBody::Raw(data) = request.body() else {
        return Err("Se esperaban datos binarios".into());
    };
    let path = request
        .headers()
        .get("x-path")
        .and_then(|v| v.to_str().ok())
        .map(pct_decode)
        .ok_or("Falta la ruta")?;
    let data = data.clone();
    blocking(move || {
        let f = p(&path);
        fs::File::create(&f)
            .and_then(|mut h| h.write_all(&data))
            .map_err(|e| ioe(e, &f))
    })
    .await
}

fn remove_any(path: &Path) -> io::Result<()> {
    let md = fs::symlink_metadata(path)?;
    if md.file_type().is_symlink() {
        fs::remove_file(path).or_else(|_| fs::remove_dir(path))
    } else if md.is_dir() {
        fs::remove_dir_all(path)
    } else {
        fs::remove_file(path)
    }
}

#[tauri::command]
async fn remove_path(path: String) -> Res<()> {
    blocking(move || {
        let f = p(&path);
        remove_any(&f).map_err(|e| ioe(e, &f))
    })
    .await
}

/// Copia recursiva. Devuelve cuántos elementos se copiaron.
fn copy_rec(from: &Path, to: &Path) -> io::Result<u64> {
    let md = fs::symlink_metadata(from)?;
    if md.file_type().is_symlink() {
        // enlaces a carpetas: no se siguen (evita bucles infinitos)
        return match fs::metadata(from) {
            Ok(m) if m.is_file() => fs::copy(from, to).map(|_| 1),
            _ => Ok(0),
        };
    }
    if md.is_dir() {
        fs::create_dir(to)?;
        let mut n = 1;
        for ent in fs::read_dir(from)?.flatten() {
            n += copy_rec(&ent.path(), &to.join(ent.file_name()))?;
        }
        Ok(n)
    } else {
        fs::copy(from, to).map(|_| 1)
    }
}

fn check_target(from: &Path, to: &Path) -> Res<()> {
    if to.exists() && !same_path(from, to) {
        return Err(ioe(io::ErrorKind::AlreadyExists.into(), to));
    }
    let (f, t) = (from.to_string_lossy().to_lowercase(), to.to_string_lossy().to_lowercase());
    let sep = std::path::MAIN_SEPARATOR;
    if t.starts_with(&format!("{f}{sep}")) {
        return Err("No se puede meter una carpeta dentro de sí misma".into());
    }
    Ok(())
}

#[tauri::command]
async fn copy_path(from: String, to: String) -> Res<u64> {
    blocking(move || {
        let (f, t) = (p(&from), p(&to));
        check_target(&f, &t)?;
        if same_path(&f, &t) {
            return Err(ioe(io::ErrorKind::AlreadyExists.into(), &t));
        }
        copy_rec(&f, &t).map_err(|e| ioe(e, &f))
    })
    .await
}

/// Mueve o renombra. Entre unidades distintas copia y luego borra el original.
#[tauri::command]
async fn move_path(from: String, to: String) -> Res<()> {
    blocking(move || {
        let (f, t) = (p(&from), p(&to));
        check_target(&f, &t)?;
        match fs::rename(&f, &t) {
            Ok(()) => Ok(()),
            // 17 = ERROR_NOT_SAME_DEVICE (Windows) · 18 = EXDEV (Unix)
            Err(e) if matches!(e.raw_os_error(), Some(17) | Some(18)) => {
                copy_rec(&f, &t).map_err(|e| ioe(e, &f))?;
                remove_any(&f).map_err(|e| ioe(e, &f))
            }
            Err(e) => Err(ioe(e, &f)),
        }
    })
    .await
}

/* ---------- papelera del sistema ---------- */

#[tauri::command]
async fn trash_paths(paths: Vec<String>) -> Res<()> {
    blocking(move || trash::delete_all(paths.iter().map(|s| p(s))).map_err(|e| e.to_string())).await
}

#[cfg(any(windows, target_os = "linux"))]
mod systrash {
    use super::*;
    use trash::os_limited;

    /// (id, nombre, carpeta original, tamaño o -1 si es carpeta, fecha de borrado en ms)
    pub type Item = (String, String, String, f64, f64);

    pub fn list() -> Res<Vec<Item>> {
        let items = os_limited::list().map_err(|e| e.to_string())?;
        Ok(items
            .iter()
            .map(|it| {
                let size = match os_limited::metadata(it) {
                    Ok(m) => match m.size {
                        trash::TrashItemSize::Bytes(b) => b as f64,
                        trash::TrashItemSize::Entries(_) => -1.0,
                    },
                    Err(_) => 0.0,
                };
                (
                    it.id.to_string_lossy().into_owned(),
                    it.name.to_string_lossy().into_owned(),
                    it.original_parent.to_string_lossy().into_owned(),
                    size,
                    it.time_deleted as f64 * 1000.0,
                )
            })
            .collect())
    }

    pub fn restore_ids(ids: &[String]) -> Res<u32> {
        let items: Vec<_> = os_limited::list()
            .map_err(|e| e.to_string())?
            .into_iter()
            .filter(|it| ids.iter().any(|i| *i == it.id.to_string_lossy()))
            .collect();
        let n = items.len() as u32;
        os_limited::restore_all(items).map_err(|e| e.to_string())?;
        Ok(n)
    }

    /// Recupera lo último que se borró desde cada ruta (para «Deshacer»).
    pub fn restore_paths(paths: &[String]) -> Res<u32> {
        let all = os_limited::list().map_err(|e| e.to_string())?;
        let mut pick = Vec::new();
        for s in paths {
            let want = p(s);
            if let Some(it) = all
                .iter()
                .filter(|it| same_path(&it.original_parent.join(&it.name), &want))
                .max_by_key(|it| it.time_deleted)
            {
                pick.push(it.clone());
            }
        }
        let n = pick.len() as u32;
        if n > 0 {
            os_limited::restore_all(pick).map_err(|e| e.to_string())?;
        }
        Ok(n)
    }

    pub fn purge(ids: Option<Vec<String>>) -> Res<()> {
        let items: Vec<_> = os_limited::list()
            .map_err(|e| e.to_string())?
            .into_iter()
            .filter(|it| ids.as_ref().map_or(true, |v| v.iter().any(|i| *i == it.id.to_string_lossy())))
            .collect();
        os_limited::purge_all(items).map_err(|e| e.to_string())
    }
}

#[cfg(not(any(windows, target_os = "linux")))]
mod systrash {
    use super::*;
    pub type Item = (String, String, String, f64, f64);
    const NO: &str = "La papelera del sistema no se puede gestionar desde aquí en este sistema";
    pub fn list() -> Res<Vec<Item>> { Ok(vec![]) }
    pub fn restore_ids(_: &[String]) -> Res<u32> { Err(NO.into()) }
    pub fn restore_paths(_: &[String]) -> Res<u32> { Err(NO.into()) }
    pub fn purge(_: Option<Vec<String>>) -> Res<()> { Err(NO.into()) }
}

#[tauri::command]
async fn trash_list() -> Res<Vec<systrash::Item>> {
    blocking(systrash::list).await
}
#[tauri::command]
async fn trash_restore(ids: Vec<String>) -> Res<u32> {
    blocking(move || systrash::restore_ids(&ids)).await
}
#[tauri::command]
async fn untrash_paths(paths: Vec<String>) -> Res<u32> {
    blocking(move || systrash::restore_paths(&paths)).await
}
#[tauri::command]
async fn trash_purge(ids: Option<Vec<String>>) -> Res<()> {
    blocking(move || systrash::purge(ids)).await
}

/* ---------- integración con el sistema ---------- */

#[tauri::command]
fn open_path(path: String) -> Res<()> {
    open::that_detached(p(&path)).map_err(|e| e.to_string())
}

#[tauri::command]
fn open_with(path: String) -> Res<()> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("rundll32.exe")
            .raw_arg(format!("shell32.dll,OpenAs_RunDLL {}", p(&path).display()))
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
    #[cfg(not(windows))]
    {
        open_path(path)
    }
}

#[tauri::command]
fn reveal_path(path: String) -> Res<()> {
    let f = p(&path);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("explorer.exe")
            .raw_arg(format!("/select,\"{}\"", f.display()))
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
    #[cfg(not(windows))]
    {
        open::that_detached(f.parent().unwrap_or(&f)).map_err(|e| e.to_string())
    }
}

#[tauri::command]
fn open_terminal(path: String) -> Res<()> {
    let d = p(&path);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const NO_WINDOW: u32 = 0x0800_0000;
        if std::process::Command::new("wt.exe").arg("-d").arg(&d).spawn().is_ok() {
            return Ok(());
        }
        std::process::Command::new("cmd.exe")
            .args(["/c", "start", "", "powershell.exe", "-NoExit"])
            .current_dir(&d)
            .creation_flags(NO_WINDOW)
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open").args(["-a", "Terminal"]).arg(&d).spawn().map(|_| ()).map_err(|e| e.to_string())
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        for t in ["x-terminal-emulator", "gnome-terminal", "konsole", "xterm"] {
            if std::process::Command::new(t).current_dir(&d).spawn().is_ok() {
                return Ok(());
            }
        }
        Err("No se encontró ninguna terminal".into())
    }
}

/* ---------- unidades y carpetas conocidas ---------- */

#[derive(Serialize)]
struct Root {
    path: String,
    label: String,
    kind: &'static str,
    total: u64,
    free: u64,
}

#[tauri::command]
fn roots(app: AppHandle) -> Vec<Root> {
    let disks = sysinfo::Disks::new_with_refreshed_list();
    let mut out: Vec<Root> = Vec::new();
    #[cfg(windows)]
    {
        let mut seen = HashSet::new();
        for d in disks.list() {
            let mp = d.mount_point().to_string_lossy().into_owned();
            let letter = mp.chars().next().unwrap_or('?').to_ascii_uppercase();
            if !seen.insert(letter) {
                continue;
            }
            let name = d.name().to_string_lossy().into_owned();
            let base = if name.trim().is_empty() {
                if d.is_removable() { "Unidad extraíble".into() } else { "Disco local".to_string() }
            } else {
                name
            };
            out.push(Root {
                path: format!("{letter}:\\"),
                label: format!("{base} ({letter}:)"),
                kind: if d.is_removable() { "usb" } else { "disk" },
                total: d.total_space(),
                free: d.available_space(),
            });
        }
        // unidades de red asignadas y otras que sysinfo no ve
        for l in b'A'..=b'Z' {
            let letter = l as char;
            if seen.contains(&letter) {
                continue;
            }
            let path = format!("{letter}:\\");
            if Path::new(&path).exists() {
                out.push(Root { path, label: format!("Unidad ({letter}:)"), kind: "net", total: 0, free: 0 });
            }
        }
        out.sort_by(|a, b| a.path.cmp(&b.path));
    }
    #[cfg(not(windows))]
    {
        let sys = disks.list().iter().find(|d| d.mount_point() == Path::new("/"));
        out.push(Root {
            path: "/".into(),
            label: "Sistema".into(),
            kind: "disk",
            total: sys.map_or(0, |d| d.total_space()),
            free: sys.map_or(0, |d| d.available_space()),
        });
    }
    let scope = app.asset_protocol_scope();
    for r in &out {
        let _ = scope.allow_directory(&r.path, true);
    }
    out
}

/// Da acceso de vista previa a una ruta de red (\\servidor\recurso) abierta a mano.
#[tauri::command]
fn allow_root(app: AppHandle, path: String) -> Res<()> {
    app.asset_protocol_scope().allow_directory(p(&path), true).map_err(|e| e.to_string())
}

#[tauri::command]
fn known_dirs() -> Vec<(String, String)> {
    let list = [
        ("home", dirs::home_dir()),
        ("desktop", dirs::desktop_dir()),
        ("documents", dirs::document_dir()),
        ("downloads", dirs::download_dir()),
        ("pictures", dirs::picture_dir()),
        ("music", dirs::audio_dir()),
        ("videos", dirs::video_dir()),
    ];
    list.into_iter()
        .filter_map(|(k, v)| v.filter(|p| p.exists()).map(|p| (k.to_string(), p.to_string_lossy().into_owned())))
        .collect()
}

/* ---------- ZIP ---------- */

fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe - 719468
}

fn zip_time(t: Option<zip::DateTime>) -> f64 {
    let Some(t) = t else { return 0.0 };
    let days = days_from_civil(t.year() as i64, t.month() as i64, t.day() as i64);
    ((days * 86400 + t.hour() as i64 * 3600 + t.minute() as i64 * 60 + t.second() as i64) * 1000) as f64
}

fn open_zip(path: &str) -> Res<zip::ZipArchive<io::BufReader<fs::File>>> {
    let f = p(path);
    let h = fs::File::open(&f).map_err(|e| ioe(e, &f))?;
    zip::ZipArchive::new(io::BufReader::new(h)).map_err(|e| format!("ZIP no válido: {e}"))
}

/// (ruta dentro del zip, es carpeta, tamaño, fecha)
#[tauri::command]
async fn zip_list(path: String) -> Res<Vec<(String, bool, u64, f64)>> {
    blocking(move || {
        let mut z = open_zip(&path)?;
        let mut out = Vec::with_capacity(z.len());
        for i in 0..z.len() {
            let Ok(e) = z.by_index_raw(i) else { continue };
            if e.enclosed_name().is_none() {
                continue; // rutas peligrosas (../) se ignoran
            }
            out.push((e.name().trim_end_matches('/').to_string(), e.is_dir(), e.size(), zip_time(e.last_modified())));
        }
        Ok(out)
    })
    .await
}

#[tauri::command]
async fn zip_read(path: String, entry: String) -> Res<tauri::ipc::Response> {
    blocking(move || {
        let mut z = open_zip(&path)?;
        let mut e = z.by_name(&entry).map_err(|e| e.to_string())?;
        let mut buf = Vec::with_capacity(e.size() as usize);
        e.read_to_end(&mut buf).map_err(|e| e.to_string())?;
        Ok(tauri::ipc::Response::new(buf))
    })
    .await
}

#[tauri::command]
async fn zip_extract(path: String, dest: String) -> Res<()> {
    blocking(move || {
        let d = p(&dest);
        if d.exists() {
            return Err(ioe(io::ErrorKind::AlreadyExists.into(), &d));
        }
        fs::create_dir_all(&d).map_err(|e| ioe(e, &d))?;
        open_zip(&path)?.extract(&d).map_err(|e| e.to_string())
    })
    .await
}

fn zip_add(
    w: &mut zip::ZipWriter<io::BufWriter<fs::File>>,
    src: &Path,
    rel: &str,
    n: &mut u64,
) -> Res<()> {
    use zip::write::SimpleFileOptions;
    let md = fs::symlink_metadata(src).map_err(|e| ioe(e, src))?;
    if md.file_type().is_symlink() {
        return Ok(());
    }
    if md.is_dir() {
        w.add_directory(format!("{rel}/"), SimpleFileOptions::default()).map_err(|e| e.to_string())?;
        for ent in fs::read_dir(src).map_err(|e| ioe(e, src))?.flatten() {
            let name = ent.file_name().to_string_lossy().into_owned();
            zip_add(w, &ent.path(), &format!("{rel}/{name}"), n)?;
        }
    } else {
        let opts = SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated)
            .large_file(md.len() >= u32::MAX as u64);
        w.start_file(rel, opts).map_err(|e| e.to_string())?;
        let mut f = fs::File::open(src).map_err(|e| ioe(e, src))?;
        io::copy(&mut f, w).map_err(|e| ioe(e, src))?;
    }
    *n += 1;
    Ok(())
}

#[tauri::command]
async fn zip_create(paths: Vec<String>, dest: String) -> Res<u64> {
    blocking(move || {
        let d = p(&dest);
        let out = fs::OpenOptions::new().write(true).create_new(true).open(&d).map_err(|e| ioe(e, &d))?;
        let mut w = zip::ZipWriter::new(io::BufWriter::new(out));
        let mut n = 0;
        let r = (|| {
            for s in &paths {
                let src = p(s);
                let name = src.file_name().map(|x| x.to_string_lossy().into_owned()).unwrap_or_default();
                zip_add(&mut w, &src, &name, &mut n)?;
            }
            w.finish().map_err(|e| e.to_string())?;
            Ok(n)
        })();
        if r.is_err() {
            let _ = fs::remove_file(&d);
        }
        r
    })
    .await
}

/* ---------- vigilancia de carpetas abiertas ---------- */

#[derive(Default)]
struct WatchState {
    watcher: Mutex<Option<notify::RecommendedWatcher>>,
    dirs: Mutex<HashSet<PathBuf>>,
}

/// Vigila (sin recursión) las carpetas visibles y avisa a la interfaz cuando cambian por fuera.
#[tauri::command]
fn watch_dirs(app: AppHandle, state: State<'_, WatchState>, paths: Vec<String>) -> Res<()> {
    use notify::{EventKind, RecursiveMode, Watcher};
    let mut guard = state.watcher.lock().map_err(|e| e.to_string())?;
    if guard.is_none() {
        let app2 = app.clone();
        let w = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
            let Ok(ev) = res else { return };
            if matches!(ev.kind, EventKind::Access(_)) {
                return;
            }
            let dirs: Vec<String> = ev
                .paths
                .iter()
                .filter_map(|x| x.parent().map(|d| d.to_string_lossy().into_owned()))
                .collect();
            if !dirs.is_empty() {
                let _ = app2.emit("fs-change", dirs);
            }
        })
        .map_err(|e| e.to_string())?;
        *guard = Some(w);
    }
    let w = guard.as_mut().unwrap();
    let want: HashSet<PathBuf> = paths.iter().map(|s| p(s)).collect();
    let mut cur = state.dirs.lock().map_err(|e| e.to_string())?;
    for old in cur.difference(&want) {
        let _ = w.unwatch(old);
    }
    let mut ok = HashSet::new();
    for d in &want {
        if cur.contains(d) || w.watch(d, RecursiveMode::NonRecursive).is_ok() {
            ok.insert(d.clone());
        }
    }
    *cur = ok;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .manage(WatchState::default())
        .invoke_handler(tauri::generate_handler![
            list_dir, list_many, read_head, make_dir, write_file, remove_path, copy_path, move_path,
            trash_paths, trash_list, trash_restore, untrash_paths, trash_purge,
            open_path, open_with, reveal_path, open_terminal,
            roots, allow_root, known_dirs,
            zip_list, zip_read, zip_extract, zip_create,
            watch_dirs
        ])
        .setup(|app| {
            // la ventana se muestra cuando ya está pintada: sin destello blanco
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.show();
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("no se pudo iniciar Mundo");
}
