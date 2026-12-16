//! Preferencias y sesión, guardadas como JSON en la carpeta de configuración del usuario.

use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Default)]
pub enum View {
    #[default]
    Details,
    List,
    Grid,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Default)]
pub enum SortKey {
    #[default]
    Name,
    Modified,
    Kind,
    Size,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct Config {
    pub theme: String,
    /// Acento propio en hex; vacío = el del tema.
    pub accent: String,
    pub density: String,
    pub font_size: f32,
    pub radius: u8,
    pub show_hidden: bool,
    pub show_ext: bool,
    pub folders_first: bool,
    pub relative_dates: bool,
    pub single_click: bool,
    pub confirm_delete: bool,
    pub thumbs: bool,
    pub stripes: bool,
    pub view: View,
    pub grid_size: f32,
    pub sidebar: bool,
    pub preview: bool,
    /// Efecto cristal: off, cristal, mica o transparente.
    pub glass: String,
    /// Opacidad del fondo en modo cristal (0–1).
    pub glass_alpha: f32,
    pub dual: bool,
    pub side_w: f32,
    pub prev_w: f32,
    pub favs: Vec<PathBuf>,
    pub recent: Vec<PathBuf>,
    pub session: Vec<Vec<PathBuf>>,
    pub restore_session: bool,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            theme: "grafito".into(),
            accent: String::new(),
            density: "normal".into(),
            font_size: 13.5,
            radius: 8,
            show_hidden: false,
            show_ext: true,
            folders_first: true,
            relative_dates: true,
            single_click: false,
            confirm_delete: false,
            thumbs: true,
            stripes: false,
            view: View::Details,
            grid_size: 112.0,
            sidebar: true,
            preview: true,
            glass: "off".into(),
            glass_alpha: 0.55,
            dual: false,
            side_w: 232.0,
            prev_w: 320.0,
            favs: Vec::new(),
            recent: Vec::new(),
            session: Vec::new(),
            restore_session: true,
        }
    }
}

pub fn dir() -> PathBuf {
    if let Some(d) = std::env::var_os("MUNDO_CONFIG_DIR") {
        return PathBuf::from(d);
    }
    dirs::config_dir().unwrap_or_else(std::env::temp_dir).join("Mundo")
}

fn file() -> PathBuf {
    dir().join("config.json")
}

impl Config {
    pub fn load() -> Self {
        std::fs::read(file())
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default()
    }

    pub fn save(&self) {
        let d = dir();
        let _ = std::fs::create_dir_all(&d);
        if let Ok(json) = serde_json::to_vec_pretty(self) {
            // escribir y renombrar: si se corta la luz no queda un archivo a medias
            let tmp = d.join("config.json.tmp");
            if std::fs::write(&tmp, json).is_ok() {
                let _ = std::fs::rename(&tmp, file());
            }
        }
    }

    pub fn push_recent(&mut self, p: PathBuf) {
        self.recent.retain(|x| x != &p);
        self.recent.insert(0, p);
        self.recent.truncate(12);
    }
}
