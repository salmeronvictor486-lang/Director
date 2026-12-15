//! Formatos (tamaños, fechas), orden natural y búsqueda difusa.

use chrono::{DateTime, Datelike, Local, TimeZone};
use std::cmp::Ordering;

pub fn fmt_size(b: u64) -> String {
    const U: [&str; 5] = ["B", "KB", "MB", "GB", "TB"];
    if b < 1024 {
        return format!("{b} B");
    }
    let mut v = b as f64;
    let mut i = 0;
    while v >= 1024.0 && i < U.len() - 1 {
        v /= 1024.0;
        i += 1;
    }
    let s = if v >= 100.0 { format!("{v:.0}") } else if v >= 10.0 { format!("{v:.1}") } else { format!("{v:.2}") };
    let s = if s.contains('.') { s.trim_end_matches('0').trim_end_matches('.').to_string() } else { s };
    format!("{} {}", s.replace('.', ","), U[i])
}

pub fn fmt_count(n: usize, one: &str, many: &str) -> String {
    let num = n.to_string();
    // separador de miles a la española
    let mut out = String::new();
    for (i, c) in num.chars().enumerate() {
        if i > 0 && (num.len() - i) % 3 == 0 && num.len() > 4 {
            out.push('.');
        }
        out.push(c);
    }
    format!("{out} {}", if n == 1 { one } else { many })
}

const MESES: [&str; 12] = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic"];

fn local(secs: i64) -> Option<DateTime<Local>> {
    Local.timestamp_opt(secs, 0).single()
}

pub fn fmt_date(secs: i64, relative: bool) -> String {
    if secs <= 0 {
        return "—".into();
    }
    let Some(t) = local(secs) else { return "—".into() };
    let now = Local::now();
    let m = MESES[t.month0() as usize];
    if relative {
        let diff = now.timestamp() - secs;
        if (0..60).contains(&diff) {
            return "ahora mismo".into();
        }
        if (60..3600).contains(&diff) {
            return format!("hace {} min", diff / 60);
        }
        let days = now.date_naive().signed_duration_since(t.date_naive()).num_days();
        if days == 0 {
            return format!("hoy, {}", t.format("%H:%M"));
        }
        if days == 1 {
            return format!("ayer, {}", t.format("%H:%M"));
        }
        if t.year() == now.year() {
            return format!("{} {m}, {}", t.day(), t.format("%H:%M"));
        }
        return format!("{} {m} {}", t.day(), t.year());
    }
    format!("{} {m} {}, {}", t.day(), t.year(), t.format("%H:%M"))
}

pub fn fmt_date_long(secs: i64) -> String {
    if secs <= 0 {
        return "—".into();
    }
    const DIAS: [&str; 7] = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];
    const MES: [&str; 12] = [
        "enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre",
        "noviembre", "diciembre",
    ];
    match local(secs) {
        Some(t) => format!(
            "{} {} de {} de {}, {}",
            DIAS[t.weekday().num_days_from_monday() as usize],
            t.day(),
            MES[t.month0() as usize],
            t.year(),
            t.format("%H:%M")
        ),
        None => "—".into(),
    }
}

/// «foto2» va antes que «foto10».
pub fn natural_cmp(a: &str, b: &str) -> Ordering {
    let (mut x, mut y) = (a.as_bytes(), b.as_bytes());
    loop {
        match (x.first(), y.first()) {
            (None, None) => return Ordering::Equal,
            (None, _) => return Ordering::Less,
            (_, None) => return Ordering::Greater,
            (Some(c), Some(d)) if c.is_ascii_digit() && d.is_ascii_digit() => {
                let lx = x.iter().take_while(|c| c.is_ascii_digit()).count();
                let ly = y.iter().take_while(|c| c.is_ascii_digit()).count();
                let (nx, ny) = (&x[..lx], &y[..ly]);
                let tx = nx.iter().skip_while(|c| **c == b'0').count();
                let ty = ny.iter().skip_while(|c| **c == b'0').count();
                let o = tx.cmp(&ty).then_with(|| nx[lx - tx..].cmp(&ny[ly - ty..])).then(lx.cmp(&ly));
                if o != Ordering::Equal {
                    return o;
                }
                x = &x[lx..];
                y = &y[ly..];
            }
            (Some(c), Some(d)) => {
                if c != d {
                    return c.cmp(d);
                }
                x = &x[1..];
                y = &y[1..];
            }
        }
    }
}

/// Coincidencia difusa: todas las letras en orden. Más puntos si van seguidas o al inicio de palabra.
pub fn fuzzy(query: &str, text: &str) -> Option<i32> {
    if query.is_empty() {
        return Some(0);
    }
    let t: Vec<char> = text.to_lowercase().chars().collect();
    let mut score = 0i32;
    let mut ti = 0usize;
    let mut prev: Option<usize> = None;
    for qc in query.to_lowercase().chars().filter(|c| !c.is_whitespace()) {
        let mut found = None;
        while ti < t.len() {
            if t[ti] == qc {
                found = Some(ti);
                break;
            }
            ti += 1;
        }
        let i = found?;
        score += 1;
        if prev == Some(i.wrapping_sub(1)) {
            score += 4;
        }
        if i == 0 || !t[i - 1].is_alphanumeric() {
            score += 6;
        }
        prev = Some(i);
        ti = i + 1;
    }
    let low: String = t.iter().collect();
    let q = query.to_lowercase();
    let bonus = if low.starts_with(&q) {
        120
    } else if low.split(|c: char| !c.is_alphanumeric()).any(|w| w.starts_with(&q)) {
        90
    } else if low.contains(&q) {
        60
    } else {
        0
    };
    Some(score * 10 + bonus - t.len() as i32)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn formatos() {
        assert_eq!(fmt_size(10), "10 B");
        assert_eq!(fmt_size(1536), "1,5 KB");
        assert_eq!(fmt_size(10 * 1024 * 1024), "10 MB");
        assert_eq!(fmt_count(12345, "elemento", "elementos"), "12.345 elementos");
        assert_eq!(fmt_count(1, "elemento", "elementos"), "1 elemento");
        assert_eq!(natural_cmp("foto2", "foto10"), Ordering::Less);
        assert_eq!(natural_cmp("a", "a"), Ordering::Equal);
        assert_eq!(natural_cmp("img007", "img7"), Ordering::Greater);
        assert!(fuzzy("nc", "Nueva carpeta").is_some());
        assert!(fuzzy("xz", "Nueva carpeta").is_none());
        assert!(fuzzy("nue", "Nueva carpeta").unwrap() > fuzzy("nue", "Abrir una nueva").unwrap());
    }
}
