use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::Manager;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind {
    Skins,
    Plugins,
}

impl Kind {
    fn parse(s: &str) -> Result<Kind, String> {
        match s {
            "skins" => Ok(Kind::Skins),
            "plugins" => Ok(Kind::Plugins),
            _ => Err(format!("Unknown folder: {s}")),
        }
    }

    fn folder(self) -> &'static str {
        match self {
            Kind::Skins => "skins",
            Kind::Plugins => "plugins",
        }
    }

    fn extensions(self) -> &'static [&'static str] {
        match self {
            Kind::Skins => &[".tonearm-skin.json", ".css"],
            Kind::Plugins => &[".plugin.js"],
        }
    }

    fn max_bytes(self, name: &str) -> u64 {
        match self {
            Kind::Skins if name.ends_with(".json") => 8 * 1024 * 1024,
            Kind::Skins => 512 * 1024,
            Kind::Plugins => 256 * 1024,
        }
    }
}

const RESERVED: &[&str] = &[
    "con", "prn", "aux", "nul", "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8",
    "com9", "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9",
];

/// Only bare file names with a known extension: no folders, no device names.
pub fn valid_name(kind: Kind, name: &str) -> bool {
    let lower = name.to_lowercase();
    let stem = lower.split('.').next().unwrap_or("");
    !name.is_empty()
        && name.chars().count() <= 120
        && !name
            .chars()
            .any(|c| c.is_control() || "\\/:*?\"<>|".contains(c))
        && !name.starts_with('.')
        && !name.ends_with(' ')
        && !name.contains("..")
        && !RESERVED.contains(&stem)
        && kind
            .extensions()
            .iter()
            .any(|ext| lower.ends_with(ext) && lower.len() > ext.len())
}

pub fn base_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .data_dir()
        .map(|d| d.join("Tonearm"))
        .map_err(|e| e.to_string())
}

fn folder(app: &tauri::AppHandle, kind: Kind) -> Result<PathBuf, String> {
    let dir = base_dir(app)?.join(kind.folder());
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn regular_file(path: &Path) -> Result<fs::Metadata, String> {
    let meta = fs::symlink_metadata(path).map_err(|_| "File not found.".to_string())?;
    if !meta.file_type().is_file() {
        return Err("Not a regular file.".into());
    }
    Ok(meta)
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Entry {
    pub name: String,
    pub size: u64,
    pub modified: u64,
}

pub fn list_in(dir: &Path, kind: Kind) -> Vec<Entry> {
    let Ok(read) = fs::read_dir(dir) else {
        return vec![];
    };
    let mut out: Vec<Entry> = read
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().into_string().ok()?;
            if !valid_name(kind, &name) {
                return None;
            }
            let meta = regular_file(&e.path()).ok()?;
            if meta.len() > kind.max_bytes(&name) {
                return None;
            }
            let modified = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map_or(0, |d| d.as_millis() as u64);
            Some(Entry {
                name,
                size: meta.len(),
                modified,
            })
        })
        .collect();
    out.sort_by_key(|e| e.name.to_lowercase());
    out
}

pub fn read_in(dir: &Path, kind: Kind, name: &str) -> Result<Vec<u8>, String> {
    if !valid_name(kind, name) {
        return Err("That file name is not allowed.".into());
    }
    let path = dir.join(name);
    let meta = regular_file(&path)?;
    if meta.len() > kind.max_bytes(name) {
        return Err("The file is too large.".into());
    }
    fs::read(path).map_err(|e| e.to_string())
}

/// Saves without overwriting: "Calm.css" becomes "Calm (2).css" when taken.
pub fn save_in(dir: &Path, kind: Kind, name: &str, data: &[u8]) -> Result<String, String> {
    if !valid_name(kind, name) {
        return Err("That file name is not allowed.".into());
    }
    if data.len() as u64 > kind.max_bytes(name) {
        return Err("The file is too large.".into());
    }
    let ext = kind
        .extensions()
        .iter()
        .find(|ext| name.to_lowercase().ends_with(*ext))
        .copied()
        .unwrap_or("");
    let stem = &name[..name.len() - ext.len()];
    let mut candidate = name.to_string();
    let mut n = 2;
    while dir.join(&candidate).exists() {
        candidate = format!("{stem} ({n}){}", &name[name.len() - ext.len()..]);
        n += 1;
        if n > 99 {
            return Err("Too many files with that name.".into());
        }
    }
    fs::write(dir.join(&candidate), data).map_err(|e| e.to_string())?;
    Ok(candidate)
}

#[tauri::command]
pub fn list_library(app: tauri::AppHandle, kind: String) -> Result<Vec<Entry>, String> {
    let kind = Kind::parse(&kind)?;
    Ok(list_in(&folder(&app, kind)?, kind))
}

#[tauri::command]
pub fn read_library_text(
    app: tauri::AppHandle,
    kind: String,
    name: String,
) -> Result<String, String> {
    let kind = Kind::parse(&kind)?;
    let bytes = read_in(&folder(&app, kind)?, kind, &name)?;
    String::from_utf8(bytes).map_err(|_| "The file is not UTF-8 text.".into())
}

#[tauri::command]
pub fn save_library_text(
    app: tauri::AppHandle,
    kind: String,
    name: String,
    text: String,
    replace: Option<bool>,
) -> Result<String, String> {
    let kind = Kind::parse(&kind)?;
    let dir = folder(&app, kind)?;
    if replace == Some(true) && valid_name(kind, &name) && dir.join(&name).is_file() {
        // The old version goes to the Recycle Bin so a bad update can be undone.
        trash::delete(dir.join(&name)).map_err(|e| e.to_string())?;
    }
    save_in(&dir, kind, &name, text.as_bytes())
}

/// Asks where to save an exported skin pack and writes it there. The path never comes from the page.
#[tauri::command]
pub async fn export_skin(
    app: tauri::AppHandle,
    name: String,
    text: String,
) -> Result<bool, String> {
    use tauri_plugin_dialog::DialogExt;
    if text.len() > 8 * 1024 * 1024 {
        return Err("The file is too large.".into());
    }
    let safe: String = name
        .chars()
        .filter(|c| !c.is_control() && !"\\/:*?\"<>|".contains(*c))
        .take(60)
        .collect();
    let picked = app
        .dialog()
        .file()
        .add_filter("Tonearm skin", &["json"])
        .set_file_name(format!("{}.tonearm-skin.json", safe.trim()))
        .blocking_save_file();
    let Some(path) = picked.and_then(|p| p.into_path().ok()) else {
        return Ok(false);
    };
    let path = if path
        .to_string_lossy()
        .to_lowercase()
        .ends_with(".tonearm-skin.json")
    {
        path
    } else {
        path.with_extension("tonearm-skin.json")
    };
    fs::write(path, text)
        .map(|_| true)
        .map_err(|e| e.to_string())
}

/// Opens Tonearm's own pages and the Windows taskbar settings, nothing else.
#[tauri::command]
pub fn open_external(app: tauri::AppHandle, target: String) -> Result<(), String> {
    let allowed = target == "ms-settings:taskbar"
        || target == "data"
        || target.starts_with("https://github.com/deAYS/tonearm");
    if !allowed {
        return Err("Not allowed.".into());
    }
    let arg = if target == "data" {
        base_dir(&app)?.to_string_lossy().into_owned()
    } else {
        target
    };
    #[cfg(windows)]
    let program = "explorer";
    #[cfg(target_os = "macos")]
    let program = "open";
    #[cfg(all(unix, not(target_os = "macos")))]
    let program = "xdg-open";
    std::process::Command::new(program)
        .arg(arg)
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn remove_library_file(
    app: tauri::AppHandle,
    kind: String,
    name: String,
) -> Result<(), String> {
    let kind = Kind::parse(&kind)?;
    if !valid_name(kind, &name) {
        return Err("That file name is not allowed.".into());
    }
    let path = folder(&app, kind)?.join(&name);
    regular_file(&path)?;
    trash::delete(&path).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn open_library_folder(app: tauri::AppHandle, kind: String) -> Result<(), String> {
    let kind = Kind::parse(&kind)?;
    let dir = folder(&app, kind)?;
    #[cfg(windows)]
    let program = "explorer";
    #[cfg(target_os = "macos")]
    let program = "open";
    #[cfg(all(unix, not(target_os = "macos")))]
    let program = "xdg-open";
    std::process::Command::new(program)
        .arg(dir)
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_plain_names_with_known_extensions() {
        assert!(valid_name(Kind::Skins, "Calm.css"));
        assert!(valid_name(Kind::Skins, "dusk.css"));
        assert!(valid_name(Kind::Skins, "Night Train.tonearm-skin.json"));
        assert!(valid_name(Kind::Plugins, "clock.plugin.js"));
    }

    #[test]
    fn rejects_paths_devices_and_wrong_extensions() {
        for bad in [
            "../x.css",
            "a\\b.css",
            "C:x.css",
            "con.css",
            "nul.theme.css",
            ".css",
            "x.css ",
            "x.js",
            "",
            "a..css",
        ] {
            assert!(!valid_name(Kind::Skins, bad), "{bad}");
        }
        assert!(!valid_name(Kind::Plugins, "x.js"));
    }

    #[test]
    fn saving_never_overwrites() {
        let tmp = tempfile::tempdir().unwrap();
        assert_eq!(
            save_in(tmp.path(), Kind::Skins, "Calm.css", b"a").unwrap(),
            "Calm.css"
        );
        assert_eq!(
            save_in(tmp.path(), Kind::Skins, "Calm.css", b"b").unwrap(),
            "Calm (2).css"
        );
        assert_eq!(
            fs::read_to_string(tmp.path().join("Calm.css")).unwrap(),
            "a"
        );
    }

    #[test]
    fn saving_keeps_double_extensions() {
        let tmp = tempfile::tempdir().unwrap();
        save_in(tmp.path(), Kind::Skins, "Fog.tonearm-skin.json", b"{}").unwrap();
        assert_eq!(
            save_in(tmp.path(), Kind::Skins, "Fog.tonearm-skin.json", b"{}").unwrap(),
            "Fog (2).tonearm-skin.json"
        );
    }

    #[test]
    fn refuses_oversized_files() {
        let tmp = tempfile::tempdir().unwrap();
        let big = vec![b'a'; 300 * 1024];
        assert!(save_in(tmp.path(), Kind::Plugins, "big.plugin.js", &big).is_err());
    }

    #[test]
    fn lists_only_valid_files_sorted() {
        let tmp = tempfile::tempdir().unwrap();
        fs::write(tmp.path().join("b.css"), "x").unwrap();
        fs::write(tmp.path().join("A.css"), "x").unwrap();
        fs::write(tmp.path().join("notes.txt"), "x").unwrap();
        fs::create_dir(tmp.path().join("folder.css")).unwrap();
        let names: Vec<_> = list_in(tmp.path(), Kind::Skins)
            .into_iter()
            .map(|e| e.name)
            .collect();
        assert_eq!(names, ["A.css", "b.css"]);
    }

    #[test]
    fn reads_reject_bad_names() {
        let tmp = tempfile::tempdir().unwrap();
        assert!(read_in(tmp.path(), Kind::Skins, "../secret.css").is_err());
    }
}
