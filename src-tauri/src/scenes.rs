//! Scene presets: a named multi-display configuration persisted next to the
//! app data. Presets used to live only in `localStorage`; they now survive
//! WebView data resets and can carry desktop positions and DDC/CI levels.

use crate::store;
use serde::{Deserialize, Serialize};

/// Upper bound for the number of stored presets.
pub const MAX_SCENES: usize = 64;
/// Upper bound for the displays inside one preset.
pub const MAX_SCENE_DISPLAYS: usize = 16;

const SCENES_FILE: &str = "scenes.json";

/// One display inside a preset.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneDisplay {
    pub device_name: String,
    pub model: String,
    pub width: u32,
    pub height: u32,
    pub refresh: u32,
    pub primary: bool,
    #[serde(default)]
    pub x: Option<i32>,
    #[serde(default)]
    pub y: Option<i32>,
    #[serde(default)]
    pub brightness: Option<u32>,
    #[serde(default)]
    pub contrast: Option<u32>,
}

/// A named set of display modes and positions.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScenePreset {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub created_at: Option<u64>,
    #[serde(default)]
    pub displays: Vec<SceneDisplay>,
}

/// Rejects presets that could not be applied safely.
pub fn validate_scenes(scenes: &[ScenePreset]) -> Result<(), String> {
    if scenes.len() > MAX_SCENES {
        return Err(format!("最多保存 {MAX_SCENES} 个场景预设。"));
    }

    let mut ids = std::collections::HashSet::new();
    for scene in scenes {
        if scene.id.trim().is_empty() {
            return Err("场景预设缺少标识。".to_string());
        }
        if !ids.insert(scene.id.as_str()) {
            return Err(format!("场景「{}」的标识重复。", scene.name));
        }
        if scene.name.trim().is_empty() {
            return Err("场景预设的名称不能为空。".to_string());
        }
        if scene.name.chars().count() > 60 {
            return Err("场景预设名称不能超过 60 个字符。".to_string());
        }
        if scene.displays.len() > MAX_SCENE_DISPLAYS {
            return Err(format!("场景「{}」包含的显示器过多。", scene.name));
        }

        let mut names = std::collections::HashSet::new();
        for display in &scene.displays {
            if display.device_name.trim().is_empty() {
                return Err(format!("场景「{}」中存在空的显示器名称。", scene.name));
            }
            if !names.insert(display.device_name.to_lowercase()) {
                return Err(format!("场景「{}」重复包含同一台显示器。", scene.name));
            }
            if display.width < 640 || display.height < 480 {
                return Err(format!("场景「{}」包含无效的分辨率。", scene.name));
            }
            if !(24..=1000).contains(&display.refresh) {
                return Err(format!("场景「{}」包含无效的刷新率。", scene.name));
            }
            if display.brightness.is_some_and(|value| value > 100) {
                return Err(format!("场景「{}」包含无效的亮度值。", scene.name));
            }
            if display.contrast.is_some_and(|value| value > 100) {
                return Err(format!("场景「{}」包含无效的对比度值。", scene.name));
            }
        }
    }

    Ok(())
}

/// Loads every stored preset.
#[tauri::command]
pub fn load_scenes(app: tauri::AppHandle) -> Vec<ScenePreset> {
    store::read_json::<Vec<ScenePreset>>(&app, SCENES_FILE)
}

/// Validates and stores the complete preset list.
#[tauri::command]
pub fn save_scenes(app: tauri::AppHandle, scenes: Vec<ScenePreset>) -> Result<(), String> {
    validate_scenes(&scenes)?;
    store::write_json(&app, SCENES_FILE, &scenes)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn display(name: &str) -> SceneDisplay {
        SceneDisplay {
            device_name: name.to_string(),
            model: "Panel".to_string(),
            width: 1920,
            height: 1080,
            refresh: 60,
            primary: false,
            x: Some(0),
            y: Some(0),
            brightness: Some(50),
            contrast: None,
        }
    }

    fn scene(id: &str, name: &str, displays: Vec<SceneDisplay>) -> ScenePreset {
        ScenePreset {
            id: id.to_string(),
            name: name.to_string(),
            created_at: Some(1),
            displays,
        }
    }

    #[test]
    fn valid_scene_is_accepted() {
        let scenes = vec![scene("a", "工作模式", vec![display("\\\\.\\DISPLAY1")])];
        assert!(validate_scenes(&scenes).is_ok());
    }

    #[test]
    fn empty_ids_names_and_display_names_are_rejected() {
        assert!(validate_scenes(&[scene(" ", "x", vec![])]).is_err());
        assert!(validate_scenes(&[scene("a", "  ", vec![])]).is_err());
        assert!(validate_scenes(&[scene("a", "x", vec![display("  ")])]).is_err());
    }

    #[test]
    fn duplicate_ids_and_duplicate_displays_are_rejected() {
        assert!(validate_scenes(&[scene("a", "one", vec![]), scene("a", "two", vec![])]).is_err());
        assert!(validate_scenes(&[scene(
            "a",
            "one",
            vec![display("\\\\.\\DISPLAY1"), display("\\\\.\\display1")]
        )])
        .is_err());
    }

    #[test]
    fn impossible_modes_and_levels_are_rejected() {
        let mut broken = display("\\\\.\\DISPLAY1");
        broken.width = 100;
        assert!(validate_scenes(&[scene("a", "x", vec![broken])]).is_err());

        let mut too_fast = display("\\\\.\\DISPLAY1");
        too_fast.refresh = 5;
        assert!(validate_scenes(&[scene("a", "x", vec![too_fast])]).is_err());

        let mut too_bright = display("\\\\.\\DISPLAY1");
        too_bright.brightness = Some(120);
        assert!(validate_scenes(&[scene("a", "x", vec![too_bright])]).is_err());
    }

    #[test]
    fn preset_count_is_bounded() {
        let scenes: Vec<ScenePreset> = (0..=MAX_SCENES)
            .map(|index| scene(&format!("id{index}"), "x", vec![]))
            .collect();
        assert!(validate_scenes(&scenes).is_err());
    }

    #[test]
    fn older_presets_without_optional_fields_still_load() {
        let json = r#"[{"id":"a","name":"旧预设","displays":[{"deviceName":"\\\\.\\DISPLAY1","model":"Panel","width":1920,"height":1080,"refresh":60,"primary":true}]}]"#;
        let scenes: Vec<ScenePreset> = serde_json::from_str(json).unwrap();
        assert_eq!(scenes[0].displays[0].brightness, None);
        assert_eq!(scenes[0].created_at, None);
        assert!(validate_scenes(&scenes).is_ok());
    }
}
