//! Miniaturas: se decodifican en hilos de fondo y lo último que se pide se atiende primero.

use egui::{ColorImage, TextureHandle, TextureOptions};
use std::collections::{HashMap, HashSet, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::{Arc, Condvar, Mutex};

type Key = (PathBuf, u32);

enum Slot {
    Pending,
    Ready(TextureHandle),
    Failed,
}

struct Queue {
    jobs: Mutex<Vec<Key>>,
    cv: Condvar,
}

pub struct Thumbs {
    q: Arc<Queue>,
    rx: Receiver<(Key, Option<ColorImage>)>,
    cache: HashMap<Key, Slot>,
    order: VecDeque<Key>,
    queued: HashSet<Key>,
}

const MAX_BYTES: u64 = 120 * 1024 * 1024;
const MAX_CACHED: usize = 700;

fn decode(path: &Path, size: u32) -> Option<ColorImage> {
    let len = std::fs::metadata(path).ok()?.len();
    if len == 0 || len > MAX_BYTES {
        return None;
    }
    let mut r = image::ImageReader::open(path).ok()?.with_guessed_format().ok()?;
    let mut lim = image::Limits::default();
    lim.max_alloc = Some(512 * 1024 * 1024);
    r.limits(lim);
    let img = r.decode().ok()?;
    let img = if img.width() > size || img.height() > size { img.thumbnail(size, size) } else { img };
    let rgba = img.to_rgba8();
    Some(ColorImage::from_rgba_unmultiplied([rgba.width() as usize, rgba.height() as usize], rgba.as_raw()))
}

impl Thumbs {
    pub fn new(ctx: &egui::Context) -> Self {
        let q = Arc::new(Queue { jobs: Mutex::new(Vec::new()), cv: Condvar::new() });
        let (tx, rx): (Sender<(Key, Option<ColorImage>)>, _) = channel();
        let n = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4).clamp(2, 4);
        for i in 0..n {
            let q = q.clone();
            let tx = tx.clone();
            let ctx = ctx.clone();
            std::thread::Builder::new()
                .name(format!("miniaturas-{i}"))
                .spawn(move || loop {
                    let key = {
                        let mut jobs = q.jobs.lock().unwrap();
                        loop {
                            if let Some(k) = jobs.pop() {
                                break k;
                            }
                            jobs = q.cv.wait(jobs).unwrap();
                        }
                    };
                    let img = decode(&key.0, key.1);
                    if tx.send((key, img)).is_err() {
                        return;
                    }
                    ctx.request_repaint();
                })
                .expect("hilo de miniaturas");
        }
        Self { q, rx, cache: HashMap::new(), order: VecDeque::new(), queued: HashSet::new() }
    }

    /// Recoge lo que ya terminaron los hilos y lo sube a la GPU.
    pub fn poll(&mut self, ctx: &egui::Context) {
        while let Ok((key, img)) = self.rx.try_recv() {
            self.queued.remove(&key);
            let slot = match img {
                Some(img) => Slot::Ready(ctx.load_texture(
                    format!("thumb:{}:{}", key.0.display(), key.1),
                    img,
                    TextureOptions::LINEAR,
                )),
                None => Slot::Failed,
            };
            self.cache.insert(key.clone(), slot);
            self.order.push_back(key);
        }
        while self.order.len() > MAX_CACHED {
            if let Some(old) = self.order.pop_front() {
                self.cache.remove(&old);
            }
        }
    }

    /// Devuelve la miniatura si ya está; si no, la pide.
    pub fn get(&mut self, path: &Path, size: u32) -> Option<TextureHandle> {
        let key = (path.to_path_buf(), size);
        match self.cache.get(&key) {
            Some(Slot::Ready(t)) => Some(t.clone()),
            Some(Slot::Failed) => None,
            Some(Slot::Pending) => {
                // sigue haciendo falta: súbela en la cola
                let mut jobs = self.q.jobs.lock().unwrap();
                if let Some(i) = jobs.iter().position(|k| *k == key) {
                    let k = jobs.remove(i);
                    jobs.push(k);
                } else if !self.queued.contains(&key) {
                    jobs.push(key.clone());
                    self.queued.insert(key);
                    self.q.cv.notify_one();
                }
                None
            }
            None => {
                self.cache.insert(key.clone(), Slot::Pending);
                self.queued.insert(key.clone());
                self.q.jobs.lock().unwrap().push(key);
                self.q.cv.notify_one();
                None
            }
        }
    }

    pub fn failed(&self, path: &Path, size: u32) -> bool {
        matches!(self.cache.get(&(path.to_path_buf(), size)), Some(Slot::Failed))
    }

    /// Olvida lo pendiente (al cambiar de carpeta) para no gastar CPU en lo que ya no se ve.
    pub fn drop_queue(&mut self) {
        let mut jobs = self.q.jobs.lock().unwrap();
        for k in jobs.drain(..) {
            self.queued.remove(&k);
            if matches!(self.cache.get(&k), Some(Slot::Pending)) {
                self.cache.remove(&k);
            }
        }
    }

    /// El archivo cambió en disco: hay que volver a generarla.
    pub fn forget(&mut self, path: &Path) {
        self.cache.retain(|k, _| k.0 != path);
    }
}
