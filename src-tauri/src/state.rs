use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::thread::sleep;
use std::time::Duration;

use serde::Serialize;

use crate::library::base_dir;

const FILE: &str = "state.json";
const BACKUP: &str = "state.json.bak";
const TEMP: &str = "state.json.tmp";
const MAX_BYTES: usize = 8 * 1024 * 1024;

#[derive(Serialize, Debug, PartialEq)]
pub struct Loaded {
    pub json: Option<String>,
    /// The main file was missing a valid copy and the backup (or nothing) was used.
    pub recovered: bool,
}

fn is_json(text: &str) -> bool {
    serde_json::from_str::<serde_json::Value>(text).is_ok()
}

fn read_valid(path: &Path) -> Option<String> {
    let text = fs::read_to_string(path).ok()?;
    is_json(&text).then_some(text)
}

pub fn read_from(dir: &Path) -> Loaded {
    let main = dir.join(FILE);
    if let Some(json) = read_valid(&main) {
        return Loaded {
            json: Some(json),
            recovered: false,
        };
    }
    let existed = main.exists();
    if existed {
        // Keep the unreadable file for inspection instead of overwriting it on the next save.
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |d| d.as_secs());
        let _ = fs::rename(&main, dir.join(format!("state.corrupt-{stamp}.json")));
    }
    let backup = read_valid(&dir.join(BACKUP));
    Loaded {
        recovered: existed || backup.is_some(),
        json: backup,
    }
}

pub fn write_to(dir: &Path, json: &str) -> Result<(), String> {
    if json.len() > MAX_BYTES {
        return Err("Settings are larger than 8 MB.".into());
    }
    if !is_json(json) {
        return Err("Settings are not valid JSON.".into());
    }
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let temp = dir.join(TEMP);
    {
        let mut file = fs::File::create(&temp).map_err(|e| e.to_string())?;
        file.write_all(json.as_bytes()).map_err(|e| e.to_string())?;
        file.sync_all().map_err(|e| e.to_string())?;
    }
    let main = dir.join(FILE);
    if read_valid(&main).is_some() {
        let _ = fs::copy(&main, dir.join(BACKUP));
    }
    // Antivirus or indexers can hold the target open for a moment.
    let mut last = String::new();
    for wait in [50, 100, 200, 400, 400, 400] {
        match fs::rename(&temp, &main) {
            Ok(()) => return Ok(()),
            Err(e) => {
                last = e.to_string();
                sleep(Duration::from_millis(wait));
            }
        }
    }
    Err(last)
}

/// Used by the tray when a skin has made the widget unusable: works even if the page is hung.
pub fn reset_look_in(dir: &Path) -> Result<(), String> {
    let mut value: serde_json::Value = match read_valid(&dir.join(FILE)) {
        Some(text) => serde_json::from_str(&text).map_err(|e| e.to_string())?,
        None => return Ok(()),
    };
    if let Some(look) = value.get_mut("look").and_then(|l| l.as_object_mut()) {
        look.insert("skin".into(), "glass".into());
        look.insert("customCssOn".into(), false.into());
    }
    write_to(dir, &value.to_string())
}

fn dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    base_dir(app)
}

pub fn reset_look(app: &tauri::AppHandle) -> Result<(), String> {
    reset_look_in(&dir(app)?)
}

#[tauri::command]
pub fn load_state(app: tauri::AppHandle) -> Result<Loaded, String> {
    Ok(read_from(&dir(&app)?))
}

#[tauri::command]
pub fn save_state(app: tauri::AppHandle, json: String) -> Result<(), String> {
    write_to(&dir(&app)?, &json)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_and_reads_back() {
        let tmp = tempfile::tempdir().unwrap();
        write_to(tmp.path(), r#"{"a":1}"#).unwrap();
        assert_eq!(
            read_from(tmp.path()),
            Loaded {
                json: Some(r#"{"a":1}"#.into()),
                recovered: false
            }
        );
    }

    #[test]
    fn keeps_the_previous_good_file_as_backup() {
        let tmp = tempfile::tempdir().unwrap();
        write_to(tmp.path(), r#"{"v":1}"#).unwrap();
        write_to(tmp.path(), r#"{"v":2}"#).unwrap();
        assert_eq!(
            fs::read_to_string(tmp.path().join(BACKUP)).unwrap(),
            r#"{"v":1}"#
        );
    }

    #[test]
    fn falls_back_to_backup_when_main_is_corrupt() {
        let tmp = tempfile::tempdir().unwrap();
        write_to(tmp.path(), r#"{"v":1}"#).unwrap();
        write_to(tmp.path(), r#"{"v":2}"#).unwrap();
        fs::write(tmp.path().join(FILE), "{broken").unwrap();
        assert_eq!(
            read_from(tmp.path()),
            Loaded {
                json: Some(r#"{"v":1}"#.into()),
                recovered: true
            }
        );
    }

    #[test]
    fn reports_recovery_when_nothing_is_readable() {
        let tmp = tempfile::tempdir().unwrap();
        fs::write(tmp.path().join(FILE), "nope").unwrap();
        assert_eq!(
            read_from(tmp.path()),
            Loaded {
                json: None,
                recovered: true
            }
        );
    }

    #[test]
    fn first_run_is_not_a_recovery() {
        let tmp = tempfile::tempdir().unwrap();
        assert_eq!(
            read_from(tmp.path()),
            Loaded {
                json: None,
                recovered: false
            }
        );
    }

    #[test]
    fn refuses_invalid_json_without_touching_the_file() {
        let tmp = tempfile::tempdir().unwrap();
        write_to(tmp.path(), r#"{"v":1}"#).unwrap();
        assert!(write_to(tmp.path(), "{oops").is_err());
        assert_eq!(read_from(tmp.path()).json.as_deref(), Some(r#"{"v":1}"#));
    }

    #[test]
    fn sets_a_corrupt_file_aside() {
        let tmp = tempfile::tempdir().unwrap();
        fs::write(tmp.path().join(FILE), "{broken").unwrap();
        read_from(tmp.path());
        let kept = fs::read_dir(tmp.path()).unwrap().flatten().any(|e| {
            e.file_name()
                .to_string_lossy()
                .starts_with("state.corrupt-")
        });
        assert!(kept);
    }

    #[test]
    fn reset_look_switches_to_glass_and_turns_custom_css_off() {
        let tmp = tempfile::tempdir().unwrap();
        write_to(
            tmp.path(),
            r##"{"look":{"skin":"weird","customCssOn":true,"accent":"#fff"},"v":1}"##,
        )
        .unwrap();
        reset_look_in(tmp.path()).unwrap();
        let v: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(tmp.path().join(FILE)).unwrap()).unwrap();
        assert_eq!(v["look"]["skin"], "glass");
        assert_eq!(v["look"]["customCssOn"], false);
        assert_eq!(v["look"]["accent"], "#fff");
        assert_eq!(v["v"], 1);
    }

    #[test]
    fn a_corrupt_main_file_does_not_overwrite_a_good_backup() {
        let tmp = tempfile::tempdir().unwrap();
        write_to(tmp.path(), r#"{"v":1}"#).unwrap();
        write_to(tmp.path(), r#"{"v":2}"#).unwrap();
        fs::write(tmp.path().join(FILE), "{broken").unwrap();
        write_to(tmp.path(), r#"{"v":3}"#).unwrap();
        assert_eq!(
            fs::read_to_string(tmp.path().join(BACKUP)).unwrap(),
            r#"{"v":1}"#
        );
    }
}
