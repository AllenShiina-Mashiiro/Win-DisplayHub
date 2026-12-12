//! Display enumeration, mode switching, desktop layout placement and
//! enable/disable of individual monitors.

use crate::geometry::{self, LayoutTarget, Rect};
use crate::store;
use crate::util::{disp_change_message, to_wide, wide_to_string};
use crate::AppState;
use serde::{Deserialize, Serialize};
use windows_sys::Win32::Foundation::POINTL;
use windows_sys::Win32::Graphics::Gdi::{
    ChangeDisplaySettingsExW, EnumDisplayDevicesW, EnumDisplaySettingsW, CDS_NORESET,
    CDS_SET_PRIMARY, CDS_TEST, CDS_UPDATEREGISTRY, DEVMODEW, DISPLAY_DEVICEW,
    DISPLAY_DEVICE_ACTIVE, DISPLAY_DEVICE_PRIMARY_DEVICE, DM_DISPLAYFREQUENCY, DM_PELSHEIGHT,
    DM_PELSWIDTH, DM_POSITION, ENUM_CURRENT_SETTINGS,
};

/// File that remembers the mode of every display this app switched off.
const DISABLED_FILE: &str = "disabled-displays.json";

/// One active display as reported to the UI.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DisplayInfo {
    pub id: u32,
    pub name: String,
    pub model: String,
    pub resolution: String,
    pub refresh: String,
    pub gpu: String,
    pub primary: bool,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub kind: String,
}

/// A display that this app turned off, together with the mode needed to turn
/// it back on.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DisabledDisplay {
    pub device_name: String,
    pub model: String,
    pub width: u32,
    pub height: u32,
    pub refresh: u32,
    pub x: i32,
    pub y: i32,
}

/// A requested desktop position for one display.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DisplayPosition {
    pub device_name: String,
    pub x: i32,
    pub y: i32,
}

/// One available display mode.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DisplayMode {
    pub width: u32,
    pub height: u32,
    pub refresh: u32,
    pub current: bool,
}

/// Intermediate view of an adapter from `EnumDisplayDevicesW`.
struct RawDisplay {
    name: String,
    adapter: String,
    model: String,
    primary: bool,
    width: u32,
    height: u32,
    refresh: u32,
    x: i32,
    y: i32,
    has_monitor: bool,
}

impl RawDisplay {
    fn rect(&self) -> Rect {
        Rect::from_origin(self.x, self.y, self.width, self.height)
    }
}

/// Enumerates every adapter that currently drives a desktop surface.
fn enumerate_active() -> Vec<RawDisplay> {
    let mut displays = Vec::new();
    let mut index = 0u32;

    loop {
        let mut adapter: DISPLAY_DEVICEW = unsafe { std::mem::zeroed() };
        adapter.cb = std::mem::size_of::<DISPLAY_DEVICEW>() as u32;
        let found = unsafe { EnumDisplayDevicesW(std::ptr::null(), index, &mut adapter, 0) };
        if found == 0 {
            break;
        }
        index += 1;

        if adapter.StateFlags & DISPLAY_DEVICE_ACTIVE == 0 {
            continue;
        }

        let device_name = wide_to_string(&adapter.DeviceName);
        let adapter_name = wide_to_string(&adapter.DeviceString);

        let mut mode: DEVMODEW = unsafe { std::mem::zeroed() };
        mode.dmSize = std::mem::size_of::<DEVMODEW>() as u16;
        let has_mode = unsafe {
            EnumDisplaySettingsW(
                adapter.DeviceName.as_ptr(),
                ENUM_CURRENT_SETTINGS,
                &mut mode,
            )
        } != 0;

        let mut monitor: DISPLAY_DEVICEW = unsafe { std::mem::zeroed() };
        monitor.cb = std::mem::size_of::<DISPLAY_DEVICEW>() as u32;
        let has_monitor =
            unsafe { EnumDisplayDevicesW(adapter.DeviceName.as_ptr(), 0, &mut monitor, 0) } != 0;
        let model = if has_monitor {
            let value = wide_to_string(&monitor.DeviceString);
            if value.is_empty() {
                "未知显示器".to_string()
            } else {
                value
            }
        } else {
            adapter_name.clone()
        };

        let (x, y) = if has_mode {
            mode_position(&mode)
        } else {
            (0, 0)
        };
        displays.push(RawDisplay {
            name: if device_name.is_empty() {
                format!("显示器 {}", displays.len() + 1)
            } else {
                device_name
            },
            adapter: adapter_name,
            model,
            primary: adapter.StateFlags & DISPLAY_DEVICE_PRIMARY_DEVICE != 0,
            width: if has_mode { mode.dmPelsWidth } else { 0 },
            height: if has_mode { mode.dmPelsHeight } else { 0 },
            refresh: if has_mode { mode.dmDisplayFrequency } else { 0 },
            x,
            y,
            has_monitor,
        });
    }

    displays
}

fn mode_position(mode: &DEVMODEW) -> (i32, i32) {
    let position: POINTL = unsafe { mode.Anonymous1.Anonymous2.dmPosition };
    (position.x, position.y)
}

/// Reads the mode Windows currently uses for one display.
fn current_devmode(device_name: &str) -> Result<DEVMODEW, String> {
    let wide = to_wide(device_name);
    let mut mode: DEVMODEW = unsafe { std::mem::zeroed() };
    mode.dmSize = std::mem::size_of::<DEVMODEW>() as u16;
    if unsafe { EnumDisplaySettingsW(wide.as_ptr(), ENUM_CURRENT_SETTINGS, &mut mode) } == 0 {
        return Err(format!("无法读取「{device_name}」的当前显示模式。"));
    }
    Ok(unsafe { std::ptr::read(&mode) })
}

/// Commits a display configuration that was staged with `CDS_NORESET`.
fn commit_display_settings() -> Result<(), String> {
    let result = unsafe {
        ChangeDisplaySettingsExW(
            std::ptr::null(),
            std::ptr::null(),
            std::ptr::null_mut(),
            0,
            std::ptr::null(),
        )
    };
    if result == 0 {
        Ok(())
    } else {
        Err(format!(
            "提交显示配置失败：{}（代码 {}）",
            disp_change_message(result),
            result
        ))
    }
}

fn stage_mode(wide_name: &[u16], mode: &DEVMODEW) -> i32 {
    unsafe {
        ChangeDisplaySettingsExW(
            wide_name.as_ptr(),
            mode,
            std::ptr::null_mut(),
            CDS_UPDATEREGISTRY | CDS_NORESET,
            std::ptr::null(),
        )
    }
}

fn revert_staged(originals: &[(Vec<u16>, DEVMODEW)]) {
    for (wide_name, mode) in originals {
        let _ = stage_mode(wide_name, mode);
    }
    let _ = commit_display_settings();
}

#[tauri::command]
pub fn get_displays() -> Result<Vec<DisplayInfo>, String> {
    let raw = enumerate_active();
    if raw.is_empty() {
        return Err("Windows 没有返回活动的显示设备。请检查显示器连接状态。".to_string());
    }

    Ok(raw
        .into_iter()
        .enumerate()
        .map(|(index, display)| DisplayInfo {
            id: index as u32 + 1,
            name: display.name,
            resolution: if display.width > 0 && display.height > 0 {
                format!("{} × {}", display.width, display.height)
            } else {
                "未知".to_string()
            },
            refresh: if display.refresh > 1 {
                format!("{} Hz", display.refresh)
            } else {
                "未知".to_string()
            },
            gpu: display.adapter,
            primary: display.primary,
            x: display.x,
            y: display.y,
            width: display.width,
            height: display.height,
            kind: if display.has_monitor {
                "外接显示器".to_string()
            } else {
                "显示输出".to_string()
            },
            model: display.model,
        })
        .collect())
}

#[tauri::command]
pub fn get_display_modes(device_name: String) -> Result<Vec<DisplayMode>, String> {
    let wide = to_wide(&device_name);
    let mut current: DEVMODEW = unsafe { std::mem::zeroed() };
    current.dmSize = std::mem::size_of::<DEVMODEW>() as u16;
    let has_current =
        unsafe { EnumDisplaySettingsW(wide.as_ptr(), ENUM_CURRENT_SETTINGS, &mut current) } != 0;

    let mut modes: Vec<DisplayMode> = Vec::new();
    let mut index = 0u32;
    while index < 4096 {
        let mut mode: DEVMODEW = unsafe { std::mem::zeroed() };
        mode.dmSize = std::mem::size_of::<DEVMODEW>() as u16;
        if unsafe { EnumDisplaySettingsW(wide.as_ptr(), index, &mut mode) } == 0 {
            break;
        }
        index += 1;

        if mode.dmPelsWidth < 640
            || mode.dmPelsHeight < 480
            || mode.dmDisplayFrequency < 24
            || mode.dmPelsWidth > 7680
            || mode.dmPelsHeight > 4320
        {
            continue;
        }

        let duplicate = modes.iter().any(|existing| {
            existing.width == mode.dmPelsWidth
                && existing.height == mode.dmPelsHeight
                && existing.refresh == mode.dmDisplayFrequency
        });
        if duplicate {
            continue;
        }

        modes.push(DisplayMode {
            width: mode.dmPelsWidth,
            height: mode.dmPelsHeight,
            refresh: mode.dmDisplayFrequency,
            current: has_current
                && mode.dmPelsWidth == current.dmPelsWidth
                && mode.dmPelsHeight == current.dmPelsHeight
                && mode.dmDisplayFrequency == current.dmDisplayFrequency,
        });
    }

    modes.sort_by_key(|mode| (mode.width, mode.height, mode.refresh));
    if modes.is_empty() {
        return Err("Windows 没有返回该显示器可用的显示模式。".to_string());
    }
    Ok(modes)
}

#[tauri::command]
pub fn set_display_mode(
    state: tauri::State<'_, AppState>,
    device_name: String,
    width: u32,
    height: u32,
    refresh: u32,
) -> Result<(), String> {
    let _guard = state.guard();
    geometry::validate_mode(width, height, refresh)?;
    if device_name.trim().is_empty() {
        return Err("显示设备名称无效。".to_string());
    }

    let wide = to_wide(&device_name);
    let mut mode = current_devmode(&device_name)?;
    mode.dmPelsWidth = width;
    mode.dmPelsHeight = height;
    mode.dmDisplayFrequency = refresh;
    mode.dmFields = DM_PELSWIDTH | DM_PELSHEIGHT | DM_DISPLAYFREQUENCY;

    let test = unsafe {
        ChangeDisplaySettingsExW(
            wide.as_ptr(),
            &mode,
            std::ptr::null_mut(),
            CDS_TEST,
            std::ptr::null(),
        )
    };
    if test != 0 {
        return Err(format!(
            "Windows 拒绝了该显示模式：{}（测试返回代码 {}）",
            disp_change_message(test),
            test
        ));
    }

    let result = unsafe {
        ChangeDisplaySettingsExW(
            wide.as_ptr(),
            &mode,
            std::ptr::null_mut(),
            CDS_UPDATEREGISTRY,
            std::ptr::null(),
        )
    };
    if result == 0 {
        Ok(())
    } else {
        Err(format!(
            "应用显示模式失败：{}（代码 {}）",
            disp_change_message(result),
            result
        ))
    }
}

#[tauri::command]
pub fn set_primary_display(
    state: tauri::State<'_, AppState>,
    device_name: String,
) -> Result<(), String> {
    let _guard = state.guard();
    if device_name.trim().is_empty() {
        return Err("显示设备名称无效。".to_string());
    }

    let wide = to_wide(&device_name);
    let result = unsafe {
        ChangeDisplaySettingsExW(
            wide.as_ptr(),
            std::ptr::null(),
            std::ptr::null_mut(),
            CDS_SET_PRIMARY | CDS_UPDATEREGISTRY,
            std::ptr::null(),
        )
    };
    if result != 0 {
        return Err(format!(
            "Windows 设置主显示器失败：{}（代码 {}）",
            disp_change_message(result),
            result
        ));
    }

    // The primary display change is staged in the registry; commit it so the
    // desktop, taskbar and fullscreen apps move right away.
    commit_display_settings()
}

#[tauri::command]
pub fn set_display_layout(
    state: tauri::State<'_, AppState>,
    positions: Vec<DisplayPosition>,
) -> Result<(), String> {
    let _guard = state.guard();

    // Read every current mode first: the layout is validated against the real
    // pixel size of each display, not against values supplied by the UI.
    let mut originals: Vec<(Vec<u16>, DEVMODEW)> = Vec::with_capacity(positions.len());
    let mut targets: Vec<LayoutTarget> = Vec::with_capacity(positions.len());
    for item in &positions {
        let mode = current_devmode(&item.device_name)?;
        if mode.dmPelsWidth == 0 || mode.dmPelsHeight == 0 {
            return Err(format!(
                "「{}」的当前分辨率无效，无法安全调整布局。",
                item.device_name
            ));
        }
        targets.push(LayoutTarget {
            device_name: item.device_name.clone(),
            x: item.x,
            y: item.y,
            width: mode.dmPelsWidth,
            height: mode.dmPelsHeight,
        });
        originals.push((to_wide(&item.device_name), mode));
    }

    // Duplicate names, out-of-range coordinates and overlaps are all rejected
    // before a single pixel moves.
    geometry::validate_layout(&targets)?;

    let mut staged: Vec<(Vec<u16>, DEVMODEW)> = Vec::with_capacity(positions.len());
    for (index, item) in positions.iter().enumerate() {
        let mut mode = originals[index].1;
        mode.Anonymous1.Anonymous2.dmPosition = POINTL {
            x: item.x,
            y: item.y,
        };
        mode.dmFields |= DM_POSITION;
        staged.push((originals[index].0.clone(), mode));
    }

    // Do not test each monitor independently: a valid multi-monitor move can
    // temporarily overlap the old position of another display. The full
    // topology is staged and committed as one Windows update instead.
    for (wide_name, mode) in &staged {
        let result = stage_mode(wide_name, mode);
        if result != 0 {
            revert_staged(&originals);
            return Err(format!(
                "暂存显示器位置失败：{}（代码 {}）；已请求恢复原布局。",
                disp_change_message(result),
                result
            ));
        }
    }

    match commit_display_settings() {
        Ok(()) => Ok(()),
        Err(error) => {
            revert_staged(&originals);
            Err(format!("{error}；已请求恢复原布局。"))
        }
    }
}

#[tauri::command]
pub fn get_disabled_displays(app: tauri::AppHandle) -> Vec<DisabledDisplay> {
    let saved = store::read_json::<Vec<DisabledDisplay>>(&app, DISABLED_FILE);
    if saved.is_empty() {
        return saved;
    }

    // A display may have been switched back on from Windows display settings.
    // Keeping such a record would offer a "re-enable" action that can only
    // fail, so stale entries are dropped here.
    let active = enumerate_active();
    let (still_disabled, reenabled): (Vec<_>, Vec<_>) = saved.into_iter().partition(|item| {
        !active
            .iter()
            .any(|display| display.name.eq_ignore_ascii_case(&item.device_name))
    });
    if !reenabled.is_empty() {
        let _ = store::write_json(&app, DISABLED_FILE, &still_disabled);
    }
    still_disabled
}

fn friendly_name(device_name: &str) -> Option<String> {
    let wide = to_wide(device_name);
    let mut monitor: DISPLAY_DEVICEW = unsafe { std::mem::zeroed() };
    monitor.cb = std::mem::size_of::<DISPLAY_DEVICEW>() as u32;
    let found = unsafe { EnumDisplayDevicesW(wide.as_ptr(), 0, &mut monitor, 0) } != 0;
    if !found {
        return None;
    }
    let name = wide_to_string(&monitor.DeviceString);
    if name.is_empty() {
        None
    } else {
        Some(name)
    }
}

fn remove_saved(app: &tauri::AppHandle, device_name: &str) {
    let mut saved = store::read_json::<Vec<DisabledDisplay>>(app, DISABLED_FILE);
    let before = saved.len();
    saved.retain(|item| !item.device_name.eq_ignore_ascii_case(device_name));
    if saved.len() != before {
        let _ = store::write_json(app, DISABLED_FILE, &saved);
    }
}

/// Turns a display off while remembering its mode, or back on again.
#[tauri::command]
pub fn set_display_enabled(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    device_name: String,
    enabled: bool,
) -> Result<(), String> {
    let _guard = state.guard();
    if device_name.trim().is_empty() {
        return Err("显示设备名称无效。".to_string());
    }

    let active = enumerate_active();
    let is_active = active
        .iter()
        .any(|display| display.name.eq_ignore_ascii_case(&device_name));

    if enabled {
        if is_active {
            return Err("该显示器已经处于活动状态。".to_string());
        }
        return enable_display(&app, &device_name);
    }

    if !is_active {
        return Err("该显示器当前没有活动显示输出，无需停用。".to_string());
    }
    if active.len() <= 1 {
        return Err("不能停用最后一台活动显示器，Windows 会失去可用的显示输出。".to_string());
    }

    let mode = current_devmode(&device_name)?;
    if mode.dmPelsWidth == 0 || mode.dmPelsHeight == 0 {
        return Err("无法读取该显示器的当前模式，已取消停用。".to_string());
    }
    let (x, y) = mode_position(&mode);
    let entry = DisabledDisplay {
        device_name: device_name.clone(),
        model: friendly_name(&device_name).unwrap_or_else(|| device_name.clone()),
        width: mode.dmPelsWidth,
        height: mode.dmPelsHeight,
        refresh: mode.dmDisplayFrequency,
        x,
        y,
    };

    // Persist the recovery data before touching the desktop, so a crash in the
    // middle of the switch still leaves a way back.
    let mut saved = store::read_json::<Vec<DisabledDisplay>>(&app, DISABLED_FILE);
    saved.retain(|item| !item.device_name.eq_ignore_ascii_case(&device_name));
    saved.push(entry);
    store::write_json(&app, DISABLED_FILE, &saved)?;

    let wide = to_wide(&device_name);
    let mut disable: DEVMODEW = unsafe { std::mem::zeroed() };
    disable.dmSize = std::mem::size_of::<DEVMODEW>() as u16;

    // A DEVMODE with no fields set is how the display configuration API marks
    // "this output is detached".
    let result = stage_mode(&wide, &disable);
    if result != 0 {
        remove_saved(&app, &device_name);
        return Err(format!(
            "停用显示器失败：{}（代码 {}）",
            disp_change_message(result),
            result
        ));
    }

    if let Err(error) = commit_display_settings() {
        let _ = stage_mode(&wide, &mode);
        let _ = commit_display_settings();
        remove_saved(&app, &device_name);
        return Err(error);
    }

    Ok(())
}

fn enable_display(app: &tauri::AppHandle, device_name: &str) -> Result<(), String> {
    let mut saved = store::read_json::<Vec<DisabledDisplay>>(app, DISABLED_FILE);
    let index = saved
        .iter()
        .position(|item| item.device_name.eq_ignore_ascii_case(device_name))
        .ok_or_else(|| {
            "没有找到该显示器的停用前模式。请使用 Windows 显示设置重新启用，或在重新连接后刷新。"
                .to_string()
        })?;
    let entry = saved[index].clone();

    // The old desktop position may have been taken while the display was off.
    let occupied: Vec<Rect> = enumerate_active().iter().map(RawDisplay::rect).collect();
    let (x, y) = geometry::next_free_position(&occupied, entry.width, entry.height);

    let mut mode: DEVMODEW = unsafe { std::mem::zeroed() };
    mode.dmSize = std::mem::size_of::<DEVMODEW>() as u16;
    mode.Anonymous1.Anonymous2.dmPosition = POINTL { x, y };
    mode.dmPelsWidth = entry.width;
    mode.dmPelsHeight = entry.height;
    mode.dmDisplayFrequency = entry.refresh;
    mode.dmFields = DM_POSITION | DM_PELSWIDTH | DM_PELSHEIGHT | DM_DISPLAYFREQUENCY;

    let wide = to_wide(device_name);
    let mut result = stage_mode(&wide, &mode);
    if result != 0 {
        // Some drivers refuse the remembered refresh rate after a topology
        // change; fall back to the panel's reported mode without it.
        mode.dmFields = DM_POSITION | DM_PELSWIDTH | DM_PELSHEIGHT;
        mode.dmDisplayFrequency = 0;
        result = stage_mode(&wide, &mode);
    }
    if result != 0 {
        return Err(format!(
            "启用显示器失败：{}（代码 {}）",
            disp_change_message(result),
            result
        ));
    }

    commit_display_settings()?;
    saved.remove(index);
    let _ = store::write_json(app, DISABLED_FILE, &saved);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn raw_display_rect_uses_current_mode() {
        let display = RawDisplay {
            name: "\\\\.\\DISPLAY2".to_string(),
            adapter: "GPU".to_string(),
            model: "Panel".to_string(),
            primary: false,
            width: 2560,
            height: 1440,
            refresh: 144,
            x: 1920,
            y: 0,
            has_monitor: true,
        };
        let rect = display.rect();
        assert_eq!(
            (rect.left, rect.top, rect.right, rect.bottom),
            (1920, 0, 4480, 1440)
        );
    }

    #[test]
    fn display_position_deserializes_camel_case_payloads() {
        let position: DisplayPosition =
            serde_json::from_str(r#"{"deviceName":"\\\\.\\DISPLAY1","x":-1920,"y":0}"#).unwrap();
        assert_eq!(position.device_name, "\\\\.\\DISPLAY1");
        assert_eq!((position.x, position.y), (-1920, 0));
    }

    /// Manual check against the real machine. Run with:
    /// `cargo test -- --ignored --nocapture probe_live`
    #[test]
    #[ignore = "requires a live Windows desktop session"]
    fn probe_live_displays() {
        let displays = enumerate_active();
        println!("active displays: {}", displays.len());
        for display in &displays {
            println!(
                "{} | {} | {}x{}@{} | ({}, {}) | primary={}",
                display.name,
                display.model,
                display.width,
                display.height,
                display.refresh,
                display.x,
                display.y,
                display.primary
            );
            match crate::topology::get_display_details(display.name.clone()) {
                Ok(details) => println!(
                    "  details: {} / {} / hdr={} / preferred={}x{}@{}",
                    details.friendly_name,
                    details.connector,
                    details.hdr_supported,
                    details.preferred_width,
                    details.preferred_height,
                    details.preferred_refresh
                ),
                Err(error) => println!("  details error: {error}"),
            }
        }
        assert!(!displays.is_empty(), "expected at least one active display");
    }
}
