//! Operaciones de disco. Todo es síncrono: la interfaz las lanza en hilos de fondo.

use rayon::prelude::*;
use std::collections::HashSet;
use std::fs;
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

pub type Res<T> = Result<T, String>;

/* ---------- utilidades ---------- */

pub fn ioe(err: io::Error, path: &Path) -> String {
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

pub fn secs(t: io::Result<SystemTime>) -> i64 {
    t.ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

pub fn now() -> i64 {
    secs(Ok(SystemTime::now()))
}

/// Ruta troceada en componentes: en Windows acepta `/` y `\\` y no distingue mayúsculas.
fn parts(p: &Path) -> Vec<String> {
    p.components()
        .filter(|c| !matches!(c, std::path::Component::CurDir))
        .map(|c| {
            let s = c.as_os_str().to_string_lossy();
            if cfg!(windows) {
                s.to_lowercase()
            } else {
                s.into_owned()
            }
        })
        .collect()
}

/// Forma absoluta y sin enlaces: resuelve la parte que existe y le añade la que aún no.
fn resolved(p: &Path) -> PathBuf {
    let mut rest = Vec::new();
    let mut cur = p;
    loop {
        if let Ok(c) = cur.canonicalize() {
            return rest.iter().rev().fold(c, |acc: PathBuf, n: &&std::ffi::OsStr| acc.join(n));
        }
        match (cur.parent(), cur.file_name()) {
            (Some(dir), Some(name)) => {
                rest.push(name);
                cur = dir;
            }
            _ => return p.to_path_buf(),
        }
    }
}

pub fn same_path(a: &Path, b: &Path) -> bool {
    parts(a) == parts(b)
}

/// `true` si `child` está dentro de `parent` (sin ser la misma ruta).
pub fn is_inside(child: &Path, parent: &Path) -> bool {
    let (c, p) = (parts(&resolved(child)), parts(&resolved(parent)));
    c.len() > p.len() && c.starts_with(&p)
}

pub fn ext_of(name: &str) -> String {
    match name.rfind('.') {
        Some(i) if i > 0 && i + 1 < name.len() => name[i + 1..].to_lowercase(),
        _ => String::new(),
    }
}

pub fn file_name(p: &Path) -> String {
    p.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| p.to_string_lossy().into_owned())
}

/// «informe.pdf» → «informe (2).pdf» hasta encontrar un nombre libre.
pub fn unique_path(dir: &Path, name: &str) -> PathBuf {
    let first = dir.join(name);
    if fs::symlink_metadata(&first).is_err() {
        return first;
    }
    let (stem, ext) = match name.rfind('.') {
        Some(i) if i > 0 => (&name[..i], &name[i..]),
        _ => (name, ""),
    };
    for n in 2.. {
        let cand = dir.join(format!("{stem} ({n}){ext}"));
        if fs::symlink_metadata(&cand).is_err() {
            return cand;
        }
    }
    unreachable!()
}

/// Nombre válido en Windows (y en el resto de sistemas).
pub fn check_name(name: &str) -> Res<()> {
    let n = name.trim();
    if n.is_empty() || n == "." || n == ".." {
        return Err("El nombre no puede estar vacío".into());
    }
    if let Some(c) = n.chars().find(|c| r#"<>:"/\|?*"#.contains(*c) || (*c as u32) < 32) {
        return Err(format!("El nombre no puede contener «{c}»"));
    }
    if n.ends_with('.') || n.ends_with(' ') {
        return Err("El nombre no puede acabar en punto o espacio".into());
    }
    let base = n.split('.').next().unwrap_or("").to_uppercase();
    let reserved = ["CON", "PRN", "AUX", "NUL"];
    if reserved.contains(&base.as_str())
        || (base.len() == 4 && (base.starts_with("COM") || base.starts_with("LPT")) && base.as_bytes()[3].is_ascii_digit())
    {
        return Err(format!("«{n}» es un nombre reservado de Windows"));
    }
    Ok(())
}

/* ---------- listado ---------- */

#[derive(Clone, Debug)]
pub struct Entry {
    pub name: String,
    pub path: PathBuf,
    pub is_dir: bool,
    pub hidden: bool,
    pub link: bool,
    pub size: u64,
    pub mtime: i64,
}

pub fn read_entries(dir: &Path) -> io::Result<Vec<Entry>> {
    let mut out = Vec::with_capacity(64);
    for ent in fs::read_dir(dir)?.flatten() {
        let Ok(ft) = ent.file_type() else { continue };
        // En Windows estos metadatos vienen gratis con el listado (FindNextFile).
        let md = ent.metadata().ok();
        let mut is_dir = ft.is_dir();
        let link = ft.is_symlink();
        if link {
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
        let name = ent.file_name().to_string_lossy().into_owned();
        #[allow(unused_mut)]
        let mut hidden = name.starts_with('.');
        #[cfg(windows)]
        {
            use std::os::windows::fs::MetadataExt;
            if let Some(m) = &md {
                hidden = m.file_attributes() & 0x6 != 0; // oculto o de sistema
            }
        }
        let (size, mtime) = match &md {
            Some(m) => (if is_dir { 0 } else { m.len() }, secs(m.modified())),
            None => (0, 0),
        };
        out.push(Entry { name, path: ent.path(), is_dir, hidden, link, size, mtime });
    }
    Ok(out)
}

pub fn list_dir(dir: &Path) -> Res<Vec<Entry>> {
    read_entries(dir).map_err(|e| ioe(e, dir))
}

/// Primeros `max` bytes de un archivo (vista previa sin leerlo entero).
pub fn read_head(path: &Path, max: u64) -> Res<Vec<u8>> {
    let mut buf = Vec::new();
    fs::File::open(path)
        .and_then(|h| h.take(max).read_to_end(&mut buf))
        .map_err(|e| ioe(e, path))?;
    Ok(buf)
}

/// Tamaño total y número de elementos de una carpeta, en paralelo y sin seguir enlaces.
pub fn dir_size(dir: &Path, cancel: &AtomicBool) -> (u64, u64) {
    let size = AtomicU64::new(0);
    let count = AtomicU64::new(0);
    fn walk(d: &Path, size: &AtomicU64, count: &AtomicU64, cancel: &AtomicBool) {
        if cancel.load(Ordering::Relaxed) {
            return;
        }
        let Ok(list) = read_entries(d) else { return };
        count.fetch_add(list.len() as u64, Ordering::Relaxed);
        let mut sub = Vec::new();
        for e in list {
            if e.is_dir {
                if !e.link {
                    sub.push(e.path);
                }
            } else {
                size.fetch_add(e.size, Ordering::Relaxed);
            }
        }
        sub.par_iter().for_each(|s| walk(s, size, count, cancel));
    }
    walk(dir, &size, &count, cancel);
    (size.into_inner(), count.into_inner())
}

/// Búsqueda recursiva y paralela. Llama a `found` con lotes de resultados.
pub fn search(root: &Path, query: &str, hidden: bool, cancel: &AtomicBool, found: &(dyn Fn(Vec<Entry>) + Sync)) {
    let terms: Vec<String> = query.to_lowercase().split_whitespace().map(String::from).collect();
    if terms.is_empty() {
        return;
    }
    fn walk(
        d: &Path,
        terms: &[String],
        hidden: bool,
        cancel: &AtomicBool,
        found: &(dyn Fn(Vec<Entry>) + Sync),
    ) {
        if cancel.load(Ordering::Relaxed) {
            return;
        }
        let Ok(list) = read_entries(d) else { return };
        let mut hits = Vec::new();
        let mut sub = Vec::new();
        for e in list {
            if e.hidden && !hidden {
                continue;
            }
            let low = e.name.to_lowercase();
            if terms.iter().all(|t| low.contains(t.as_str())) {
                hits.push(e.clone());
            }
            if e.is_dir && !e.link {
                sub.push(e.path);
            }
        }
        if !hits.is_empty() {
            found(hits);
        }
        sub.par_iter().for_each(|s| walk(s, terms, hidden, cancel, found));
    }
    walk(root, &terms, hidden, cancel, found);
}

/* ---------- escritura ---------- */

pub fn make_dir(path: &Path) -> Res<()> {
    fs::create_dir(path).map_err(|e| ioe(e, path))
}

pub fn make_file(path: &Path) -> Res<()> {
    fs::OpenOptions::new().write(true).create_new(true).open(path).map(|_| ()).map_err(|e| ioe(e, path))
}

pub fn remove_any(path: &Path) -> io::Result<()> {
    let md = fs::symlink_metadata(path)?;
    if md.file_type().is_symlink() {
        fs::remove_file(path).or_else(|_| fs::remove_dir(path))
    } else if md.is_dir() {
        fs::remove_dir_all(path)
    } else {
        fs::remove_file(path)
    }
}

pub fn remove_path(path: &Path) -> Res<()> {
    remove_any(path).map_err(|e| ioe(e, path))
}

/// Copia recursiva. Devuelve cuántos elementos se copiaron; `done` cuenta el avance.
pub fn copy_rec(from: &Path, to: &Path, done: &AtomicU64) -> io::Result<u64> {
    let md = fs::symlink_metadata(from)?;
    if md.file_type().is_symlink() {
        // enlaces a carpetas: no se siguen (evita bucles infinitos)
        return match fs::metadata(from) {
            Ok(m) if m.is_file() => fs::copy(from, to).map(|_| {
                done.fetch_add(1, Ordering::Relaxed);
                1
            }),
            _ => Ok(0),
        };
    }
    if md.is_dir() {
        fs::create_dir(to)?;
        let mut n = 1;
        done.fetch_add(1, Ordering::Relaxed);
        for ent in fs::read_dir(from)?.flatten() {
            n += copy_rec(&ent.path(), &to.join(ent.file_name()), done)?;
        }
        Ok(n)
    } else {
        fs::copy(from, to)?;
        done.fetch_add(1, Ordering::Relaxed);
        Ok(1)
    }
}

pub fn check_target(from: &Path, to: &Path) -> Res<()> {
    if fs::symlink_metadata(to).is_ok() && !same_path(from, to) {
        return Err(ioe(io::ErrorKind::AlreadyExists.into(), to));
    }
    if is_inside(to, from) {
        return Err("No se puede meter una carpeta dentro de sí misma".into());
    }
    Ok(())
}

pub fn copy_path(from: &Path, to: &Path, done: &AtomicU64) -> Res<u64> {
    check_target(from, to)?;
    if same_path(from, to) {
        return Err(ioe(io::ErrorKind::AlreadyExists.into(), to));
    }
    let r = copy_rec(from, to, done).map_err(|e| ioe(e, from));
    if r.is_err() {
        // no dejamos copias a medias
        let _ = remove_any(to);
    }
    r
}

/// Mueve o renombra. Entre unidades distintas copia y luego borra el original.
pub fn move_path(from: &Path, to: &Path, done: &AtomicU64) -> Res<()> {
    check_target(from, to)?;
    match fs::rename(from, to) {
        Ok(()) => {
            done.fetch_add(1, Ordering::Relaxed);
            Ok(())
        }
        // 17 = ERROR_NOT_SAME_DEVICE (Windows) · 18 = EXDEV (Unix)
        Err(e) if matches!(e.raw_os_error(), Some(17) | Some(18)) => {
            if let Err(e) = copy_rec(from, to, done) {
                let _ = remove_any(to);
                return Err(ioe(e, from));
            }
            remove_any(from).map_err(|e| ioe(e, from))
        }
        Err(e) => Err(ioe(e, from)),
    }
}

/* ---------- papelera del sistema ---------- */

pub fn trash_paths(paths: &[PathBuf]) -> Res<()> {
    trash::delete_all(paths).map_err(|e| e.to_string())
}

#[derive(Clone, Debug)]
pub struct TrashItem {
    pub id: String,
    pub name: String,
    pub orig_parent: PathBuf,
    pub size: Option<u64>,
    pub is_dir: bool,
    pub deleted: i64,
}

#[cfg(any(windows, target_os = "linux"))]
pub mod systrash {
    use super::*;
    use trash::os_limited;

    pub fn list() -> Res<Vec<TrashItem>> {
        let items = os_limited::list().map_err(|e| e.to_string())?;
        Ok(items
            .iter()
            .map(|it| {
                let (size, is_dir) = match os_limited::metadata(it) {
                    Ok(m) => match m.size {
                        trash::TrashItemSize::Bytes(b) => (Some(b), false),
                        trash::TrashItemSize::Entries(_) => (None, true),
                    },
                    Err(_) => (None, false),
                };
                TrashItem {
                    id: it.id.to_string_lossy().into_owned(),
                    name: it.name.to_string_lossy().into_owned(),
                    orig_parent: it.original_parent.clone(),
                    size,
                    is_dir,
                    deleted: it.time_deleted,
                }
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
    pub fn restore_paths(paths: &[PathBuf]) -> Res<u32> {
        let all = os_limited::list().map_err(|e| e.to_string())?;
        let mut pick = Vec::new();
        for want in paths {
            if let Some(it) = all
                .iter()
                .filter(|it| same_path(&it.original_parent.join(&it.name), want))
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
            .filter(|it| ids.as_ref().is_none_or(|v| v.iter().any(|i| *i == it.id.to_string_lossy())))
            .collect();
        os_limited::purge_all(items).map_err(|e| e.to_string())
    }
}

#[cfg(not(any(windows, target_os = "linux")))]
pub mod systrash {
    use super::*;
    const NO: &str = "La papelera del sistema no se puede gestionar desde aquí en este sistema";
    pub fn list() -> Res<Vec<TrashItem>> {
        Ok(vec![])
    }
    pub fn restore_ids(_: &[String]) -> Res<u32> {
        Err(NO.into())
    }
    pub fn restore_paths(_: &[PathBuf]) -> Res<u32> {
        Err(NO.into())
    }
    pub fn purge(_: Option<Vec<String>>) -> Res<()> {
        Err(NO.into())
    }
}

/* ---------- integración con el sistema ---------- */

pub fn open_path(path: &Path) -> Res<()> {
    open::that_detached(path).map_err(|e| e.to_string())
}

pub fn open_with(path: &Path) -> Res<()> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("rundll32.exe")
            .raw_arg(format!("shell32.dll,OpenAs_RunDLL {}", path.display()))
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
    #[cfg(not(windows))]
    {
        open_path(path)
    }
}

pub fn reveal_path(path: &Path) -> Res<()> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("explorer.exe")
            .raw_arg(format!("/select,\"{}\"", path.display()))
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
    #[cfg(not(windows))]
    {
        open::that_detached(path.parent().unwrap_or(path)).map_err(|e| e.to_string())
    }
}

pub fn open_terminal(dir: &Path) -> Res<()> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const NO_WINDOW: u32 = 0x0800_0000;
        if std::process::Command::new("wt.exe").arg("-d").arg(dir).spawn().is_ok() {
            return Ok(());
        }
        std::process::Command::new("cmd.exe")
            .args(["/c", "start", "", "powershell.exe", "-NoExit"])
            .current_dir(dir)
            .creation_flags(NO_WINDOW)
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .args(["-a", "Terminal"])
            .arg(dir)
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        for t in ["x-terminal-emulator", "gnome-terminal", "konsole", "xterm"] {
            if std::process::Command::new(t).current_dir(dir).spawn().is_ok() {
                return Ok(());
            }
        }
        Err("No se encontró ninguna terminal".into())
    }
}

/* ---------- unidades y carpetas conocidas ---------- */

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum DriveKind {
    Disk,
    Usb,
    Net,
}

#[derive(Clone, Debug)]
pub struct Drive {
    pub path: PathBuf,
    pub label: String,
    pub kind: DriveKind,
    pub total: u64,
    pub free: u64,
}

pub fn drives() -> Vec<Drive> {
    let disks = sysinfo::Disks::new_with_refreshed_list();
    #[allow(unused_mut)]
    let mut out: Vec<Drive> = Vec::new();
    #[cfg(windows)]
    {
        let mut seen = HashSet::new();
        for d in disks.list() {
            let mp = d.mount_point().to_string_lossy().into_owned();
            let letter = mp.chars().next().unwrap_or('?').to_ascii_uppercase();
            if !letter.is_ascii_alphabetic() || !seen.insert(letter) {
                continue;
            }
            let name = d.name().to_string_lossy().into_owned();
            let base = if name.trim().is_empty() {
                if d.is_removable() { "Unidad extraíble".to_string() } else { "Disco local".to_string() }
            } else {
                name
            };
            out.push(Drive {
                path: PathBuf::from(format!("{letter}:\\")),
                label: format!("{base} ({letter}:)"),
                kind: if d.is_removable() { DriveKind::Usb } else { DriveKind::Disk },
                total: d.total_space(),
                free: d.available_space(),
            });
        }
        // unidades de red asignadas y otras que sysinfo no ve
        for l in b'C'..=b'Z' {
            let letter = l as char;
            if seen.contains(&letter) {
                continue;
            }
            let path = PathBuf::from(format!("{letter}:\\"));
            if path.exists() {
                out.push(Drive { path, label: format!("Unidad ({letter}:)"), kind: DriveKind::Net, total: 0, free: 0 });
            }
        }
        out.sort_by(|a, b| a.path.cmp(&b.path));
    }
    #[cfg(not(windows))]
    {
        let sys = disks.list().iter().find(|d| d.mount_point() == Path::new("/"));
        out.push(Drive {
            path: "/".into(),
            label: "Sistema".into(),
            kind: DriveKind::Disk,
            total: sys.map_or(0, |d| d.total_space()),
            free: sys.map_or(0, |d| d.available_space()),
        });
        let mut seen = HashSet::new();
        for d in disks.list() {
            let mp = d.mount_point();
            let s = mp.to_string_lossy();
            if (s.starts_with("/media/") || s.starts_with("/mnt/") || s.starts_with("/run/media/"))
                && seen.insert(mp.to_path_buf())
            {
                out.push(Drive {
                    path: mp.to_path_buf(),
                    label: file_name(mp),
                    kind: if d.is_removable() { DriveKind::Usb } else { DriveKind::Disk },
                    total: d.total_space(),
                    free: d.available_space(),
                });
            }
        }
    }
    out
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Known {
    Home,
    Desktop,
    Documents,
    Downloads,
    Pictures,
    Music,
    Videos,
}

impl Known {
    pub const ALL: [Known; 7] =
        [Known::Home, Known::Desktop, Known::Documents, Known::Downloads, Known::Pictures, Known::Music, Known::Videos];
    pub fn label(self) -> &'static str {
        match self {
            Known::Home => "Carpeta personal",
            Known::Desktop => "Escritorio",
            Known::Documents => "Documentos",
            Known::Downloads => "Descargas",
            Known::Pictures => "Imágenes",
            Known::Music => "Música",
            Known::Videos => "Vídeos",
        }
    }
    pub fn path(self) -> Option<PathBuf> {
        let p = match self {
            Known::Home => dirs::home_dir(),
            Known::Desktop => dirs::desktop_dir(),
            Known::Documents => dirs::document_dir(),
            Known::Downloads => dirs::download_dir(),
            Known::Pictures => dirs::picture_dir(),
            Known::Music => dirs::audio_dir(),
            Known::Videos => dirs::video_dir(),
        }?;
        p.exists().then_some(p)
    }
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

fn zip_time(t: Option<zip::DateTime>) -> i64 {
    let Some(t) = t else { return 0 };
    let days = days_from_civil(t.year() as i64, t.month() as i64, t.day() as i64);
    days * 86400 + t.hour() as i64 * 3600 + t.minute() as i64 * 60 + t.second() as i64
}

fn open_zip(path: &Path) -> Res<zip::ZipArchive<io::BufReader<fs::File>>> {
    let h = fs::File::open(path).map_err(|e| ioe(e, path))?;
    zip::ZipArchive::new(io::BufReader::new(h)).map_err(|e| format!("ZIP no válido: {e}"))
}

#[derive(Clone, Debug)]
pub struct ZipEntry {
    /// Ruta dentro del zip, sin barra final («carpeta/archivo.txt»).
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    pub mtime: i64,
}

/// Todas las entradas del zip, con las carpetas implícitas ya creadas.
pub fn zip_list(path: &Path) -> Res<Vec<ZipEntry>> {
    let mut z = open_zip(path)?;
    let mut out = Vec::with_capacity(z.len());
    let mut dirs: HashSet<String> = HashSet::new();
    for i in 0..z.len() {
        let Ok(e) = z.by_index_raw(i) else { continue };
        if e.enclosed_name().is_none() {
            continue; // rutas peligrosas (../) se ignoran
        }
        let name = e.name().replace('\\', "/").trim_end_matches('/').to_string();
        if name.is_empty() {
            continue;
        }
        let mut cur = String::new();
        let parts: Vec<&str> = name.split('/').collect();
        for part in &parts[..parts.len() - 1] {
            if !cur.is_empty() {
                cur.push('/');
            }
            cur.push_str(part);
            if dirs.insert(cur.clone()) {
                out.push(ZipEntry { path: cur.clone(), is_dir: true, size: 0, mtime: 0 });
            }
        }
        if e.is_dir() {
            if dirs.insert(name.clone()) {
                out.push(ZipEntry { path: name, is_dir: true, size: 0, mtime: zip_time(e.last_modified()) });
            }
        } else {
            out.push(ZipEntry { path: name, is_dir: false, size: e.size(), mtime: zip_time(e.last_modified()) });
        }
    }
    Ok(out)
}

pub fn zip_read(path: &Path, entry: &str, max: u64) -> Res<Vec<u8>> {
    let mut z = open_zip(path)?;
    let e = z.by_name(entry).map_err(|e| e.to_string())?;
    let mut buf = Vec::with_capacity(e.size().min(max) as usize);
    e.take(max).read_to_end(&mut buf).map_err(|e| e.to_string())?;
    Ok(buf)
}

pub fn zip_extract(path: &Path, dest: &Path) -> Res<()> {
    if dest.exists() {
        return Err(ioe(io::ErrorKind::AlreadyExists.into(), dest));
    }
    fs::create_dir_all(dest).map_err(|e| ioe(e, dest))?;
    let r = open_zip(path)?.extract(dest).map_err(|e| e.to_string());
    if r.is_err() {
        let _ = fs::remove_dir_all(dest);
    }
    r
}

fn zip_add(
    w: &mut zip::ZipWriter<io::BufWriter<fs::File>>,
    src: &Path,
    rel: &str,
    done: &AtomicU64,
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
            zip_add(w, &ent.path(), &format!("{rel}/{name}"), done)?;
        }
    } else {
        let opts = SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated)
            .large_file(md.len() >= u32::MAX as u64);
        w.start_file(rel, opts).map_err(|e| e.to_string())?;
        let mut f = fs::File::open(src).map_err(|e| ioe(e, src))?;
        io::copy(&mut f, w).map_err(|e| ioe(e, src))?;
    }
    done.fetch_add(1, Ordering::Relaxed);
    Ok(())
}

pub fn zip_create(paths: &[PathBuf], dest: &Path, done: &AtomicU64) -> Res<()> {
    let out = fs::OpenOptions::new().write(true).create_new(true).open(dest).map_err(|e| ioe(e, dest))?;
    let mut w = zip::ZipWriter::new(io::BufWriter::new(out));
    let r = (|| {
        for src in paths {
            zip_add(&mut w, src, &file_name(src), done)?;
        }
        w.finish().map_err(|e| e.to_string())?;
        Ok(())
    })();
    if r.is_err() {
        let _ = fs::remove_file(dest);
    }
    r
}

/* ---------- pruebas ---------- */

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("mundo-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn nombres() {
        assert!(check_name("hola.txt").is_ok());
        assert!(check_name("").is_err());
        assert!(check_name("a/b").is_err());
        assert!(check_name("con.txt").is_err());
        assert!(check_name("COM1").is_err());
        assert!(check_name("comida").is_ok());
        assert!(check_name("fin.").is_err());
        assert_eq!(ext_of("foto.JPG"), "jpg");
        assert_eq!(ext_of(".bashrc"), "");
        assert_eq!(ext_of("sin"), "");
    }

    #[test]
    fn listar_copiar_mover() {
        let d = tmp("ops");
        fs::create_dir(d.join("a")).unwrap();
        fs::write(d.join("a/x.txt"), b"hola").unwrap();
        fs::write(d.join("y.bin"), vec![0u8; 1000]).unwrap();
        let mut l = list_dir(&d).unwrap();
        l.sort_by(|a, b| a.name.cmp(&b.name));
        assert_eq!(l.len(), 2);
        assert!(l[0].is_dir && l[0].name == "a");
        assert_eq!(l[1].size, 1000);

        let n = AtomicU64::new(0);
        assert_eq!(copy_path(&d.join("a"), &d.join("b"), &n).unwrap(), 2);
        assert_eq!(fs::read(d.join("b/x.txt")).unwrap(), b"hola");
        assert!(copy_path(&d.join("a"), &d.join("b"), &n).is_err(), "no pisa destinos");
        assert!(copy_path(&d.join("a"), &d.join("a/dentro"), &n).is_err(), "no se copia en sí misma");
        assert!(copy_path(&d.join("a"), &d.join("a").join("dentro"), &n).is_err(), "no se copia en sí misma");
        assert!(copy_path(&d.join("A"), &d.join("a").join("x"), &n).is_err() || !cfg!(windows));
        assert!(is_inside(&d.join("a/b/c"), &d.join("a")) && !is_inside(&d.join("ab"), &d.join("a")));

        move_path(&d.join("y.bin"), &d.join("b/y.bin"), &n).unwrap();
        assert!(!d.join("y.bin").exists() && d.join("b/y.bin").exists());

        assert_eq!(unique_path(&d, "a").file_name().unwrap(), "a (2)");
        assert_eq!(unique_path(&d.join("b"), "x.txt").file_name().unwrap(), "x (2).txt");

        let c = AtomicBool::new(false);
        let (size, count) = dir_size(&d, &c);
        assert_eq!(size, 1008);
        assert_eq!(count, 5);

        let hits = std::sync::Mutex::new(Vec::new());
        search(&d, "X.T", false, &c, &|v| hits.lock().unwrap().extend(v));
        assert_eq!(hits.lock().unwrap().len(), 2);

        remove_path(&d.join("b")).unwrap();
        assert!(!d.join("b").exists());
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn zip_ida_y_vuelta() {
        let d = tmp("zip");
        fs::create_dir_all(d.join("src/sub")).unwrap();
        fs::write(d.join("src/sub/n.txt"), b"nota").unwrap();
        fs::write(d.join("src/r.txt"), b"raiz").unwrap();
        let n = AtomicU64::new(0);
        zip_create(&[d.join("src")], &d.join("o.zip"), &n).unwrap();
        let l = zip_list(&d.join("o.zip")).unwrap();
        assert!(l.iter().any(|e| e.path == "src/sub" && e.is_dir));
        assert!(l.iter().any(|e| e.path == "src/sub/n.txt" && e.size == 4));
        assert_eq!(zip_read(&d.join("o.zip"), "src/r.txt", 100).unwrap(), b"raiz");
        zip_extract(&d.join("o.zip"), &d.join("out")).unwrap();
        assert_eq!(fs::read(d.join("out/src/sub/n.txt")).unwrap(), b"nota");
        assert!(zip_create(&[d.join("src")], &d.join("o.zip"), &n).is_err(), "no pisa el zip");
        fs::remove_dir_all(&d).unwrap();
    }
}
