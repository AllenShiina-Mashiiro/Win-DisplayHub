//! Small JSON store for data that must survive an app restart.
//!
//! Everything lives under the Tauri app data directory, so the app never writes
//! next to the executable and never needs registry access for its own state.

use serde::de::DeserializeOwned;
use serde::Serialize;
use std::path::PathBuf;

/// Reads a JSON file from the app data directory.
///
/// A missing or unreadable file is not an error: the caller receives the
/// default value so the UI can start from a clean state.
pub fn read_json<T: DeserializeOwned + Default>(app: &tauri::AppHandle, file: &str) -> T {
    match data_dir(app) {
        Ok(dir) => match std::fs::read_to_string(dir.join(file)) {
            Ok(text) => serde_json::from_str(&text).unwrap_or_default(),
            Err(_) => T::default(),
        },
        Err(_) => T::default(),
    }
}

/// Writes a JSON file atomically (temp file + rename) into the app data
/// directory, creating the directory when needed.
pub fn write_json<T: Serialize>(
    app: &tauri::AppHandle,
    file: &str,
    value: &T,
) -> Result<(), String> {
    let dir = data_dir(app)?;
    let target = dir.join(file);
    let text =
        serde_json::to_string_pretty(value).map_err(|error| format!("序列化数据失败：{error}"))?;
    let temp = dir.join(format!("{file}.tmp"));
    std::fs::write(&temp, text)
        .map_err(|error| format!("写入 {} 失败：{error}", temp.display()))?;
    std::fs::rename(&temp, &target).map_err(|error| {
        let _ = std::fs::remove_file(&temp);
        format!("保存 {} 失败：{error}", target.display())
    })?;
    Ok(())
}

fn data_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    use tauri::Manager;
    let base = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("无法定位应用数据目录：{error}"))?;
    std::fs::create_dir_all(&base)
        .map_err(|error| format!("无法创建应用数据目录 {}：{error}", base.display()))?;
    Ok(base)
}
