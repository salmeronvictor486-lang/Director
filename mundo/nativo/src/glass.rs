//! Efecto cristal: ventana transparente con el desenfoque del sistema detrás.
//!
//! - **Cristal**: Acrílico de Windows (desenfoca lo que hay detrás de la ventana).
//! - **Mica**: tiñe la ventana con el fondo de escritorio (Windows 11).
//! - **Transparente**: sin desenfoque, solo transparencia.
//!
//! La transparencia de la ventana se decide al arrancar (necesita OpenGL), así que
//! activarlo por primera vez pide reiniciar Mundo. Cambiar de modo u opacidad es en directo.

use raw_window_handle::HasWindowHandle;
use std::sync::atomic::{AtomicBool, Ordering};

static LIVE: AtomicBool = AtomicBool::new(false);

/// La ventana se creó transparente (el efecto puede verse).
pub fn live() -> bool {
    LIVE.load(Ordering::Relaxed)
}

pub fn set_live(on: bool) {
    LIVE.store(on, Ordering::Relaxed);
}

pub fn wanted(mode: &str) -> bool {
    mode != "off"
}

pub const MODES: [(&str, &str, &str); 4] = [
    ("off", "Sin cristal", "Fondo opaco, el modo más ligero"),
    ("cristal", "Cristal", "Desenfoca lo que hay detrás (Acrílico de Windows)"),
    ("mica", "Mica", "Toma el color del fondo de escritorio (Windows 11)"),
    ("transparente", "Transparente", "Sin desenfoque: se ve todo lo de detrás"),
];

/// Aplica el fondo del sistema a la ventana. En otros sistemas no hace nada.
#[cfg(windows)]
pub fn apply(win: &impl HasWindowHandle, mode: &str, dark: bool) -> Result<(), String> {
    use raw_window_handle::RawWindowHandle;
    use windows_sys::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_USE_IMMERSIVE_DARK_MODE, DWMWA_WINDOW_CORNER_PREFERENCE};

    let handle = win.window_handle().map_err(|e| e.to_string())?;
    let RawWindowHandle::Win32(h) = handle.as_raw() else { return Ok(()) };
    let hwnd = h.hwnd.get() as windows_sys::Win32::Foundation::HWND;
    unsafe {
        // tinte claro u oscuro del Acrílico y esquinas redondeadas de Windows 11
        let dark_on: i32 = dark as i32;
        let round: i32 = 2;
        DwmSetWindowAttribute(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE as u32, &dark_on as *const i32 as _, 4);
        DwmSetWindowAttribute(hwnd, DWMWA_WINDOW_CORNER_PREFERENCE as u32, &round as *const i32 as _, 4);
    }
    let _ = window_vibrancy::clear_acrylic(&handle);
    let _ = window_vibrancy::clear_mica(&handle);
    let tint = if dark { (18, 18, 22, 0x30) } else { (245, 245, 245, 0x30) };
    let r = match mode {
        "cristal" => window_vibrancy::apply_acrylic(&handle, Some(tint)),
        "mica" => window_vibrancy::apply_mica(&handle, Some(dark)).or_else(|_| window_vibrancy::apply_acrylic(&handle, Some(tint))),
        _ => Ok(()),
    };
    r.map_err(|e| e.to_string())
}

#[cfg(not(windows))]
pub fn apply(_win: &impl HasWindowHandle, _mode: &str, _dark: bool) -> Result<(), String> {
    Ok(())
}

/// Abre otra copia de Mundo (para aplicar cambios que necesitan reiniciar).
pub fn relaunch() -> bool {
    std::env::current_exe().ok().and_then(|exe| std::process::Command::new(exe).spawn().ok()).is_some()
}
