//! Display topology queries built on the Windows display configuration API.
//!
//! `EnumDisplayDevicesW` only exposes GDI names and current modes; anything
//! modern (HDR state, connector type, preferred mode, EDID model name) has to
//! come from `QueryDisplayConfig`.

use crate::util::wide_to_string;
use serde::Serialize;
use windows_sys::Win32::Devices::Display::{
    DisplayConfigGetDeviceInfo, GetDisplayConfigBufferSizes, QueryDisplayConfig,
    DISPLAYCONFIG_DEVICE_INFO_GET_ADVANCED_COLOR_INFO, DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME,
    DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME, DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_PREFERRED_MODE,
    DISPLAYCONFIG_DEVICE_INFO_HEADER, DISPLAYCONFIG_GET_ADVANCED_COLOR_INFO,
    DISPLAYCONFIG_MODE_INFO, DISPLAYCONFIG_PATH_INFO, DISPLAYCONFIG_SOURCE_DEVICE_NAME,
    DISPLAYCONFIG_TARGET_DEVICE_NAME, DISPLAYCONFIG_TARGET_PREFERRED_MODE, QDC_ONLY_ACTIVE_PATHS,
};
use windows_sys::Win32::Foundation::LUID;

/// One active path between a GDI source and a physical display target.
#[derive(Clone)]
pub struct ActivePath {
    pub source: String,
    pub adapter_id: LUID,
    pub target_id: u32,
}

/// Lists every currently active display path.
pub fn active_paths() -> Result<Vec<ActivePath>, String> {
    let mut path_count = 0u32;
    let mut mode_count = 0u32;
    let size_result = unsafe {
        GetDisplayConfigBufferSizes(QDC_ONLY_ACTIVE_PATHS, &mut path_count, &mut mode_count)
    };
    if size_result != 0 || path_count == 0 {
        return Err("Windows 无法读取当前显示拓扑。".to_string());
    }

    let mut paths: Vec<DISPLAYCONFIG_PATH_INFO> = (0..path_count)
        .map(|_| unsafe { std::mem::zeroed() })
        .collect();
    let mut modes: Vec<DISPLAYCONFIG_MODE_INFO> = (0..mode_count)
        .map(|_| unsafe { std::mem::zeroed() })
        .collect();

    let query_result = unsafe {
        QueryDisplayConfig(
            QDC_ONLY_ACTIVE_PATHS,
            &mut path_count,
            paths.as_mut_ptr(),
            &mut mode_count,
            modes.as_mut_ptr(),
            std::ptr::null_mut(),
        )
    };
    if query_result != 0 {
        return Err(format!(
            "读取 Windows 显示拓扑失败，返回代码：{query_result}"
        ));
    }

    let mut result = Vec::with_capacity(path_count as usize);
    for path in paths.iter().take(path_count as usize) {
        let mut source: DISPLAYCONFIG_SOURCE_DEVICE_NAME = unsafe { std::mem::zeroed() };
        source.header = DISPLAYCONFIG_DEVICE_INFO_HEADER {
            r#type: DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME,
            size: std::mem::size_of::<DISPLAYCONFIG_SOURCE_DEVICE_NAME>() as u32,
            adapterId: path.sourceInfo.adapterId,
            id: path.sourceInfo.id,
        };
        let info_result = unsafe {
            DisplayConfigGetDeviceInfo(&mut source.header as *mut DISPLAYCONFIG_DEVICE_INFO_HEADER)
        };
        if info_result != 0 {
            continue;
        }
        result.push(ActivePath {
            source: wide_to_string(&source.viewGdiDeviceName),
            adapter_id: path.targetInfo.adapterId,
            target_id: path.targetInfo.id,
        });
    }

    Ok(result)
}

/// Finds the active path whose GDI source name matches `device_name`.
pub fn active_path_for_source(device_name: &str) -> Result<ActivePath, String> {
    let paths = active_paths()?;
    paths
        .into_iter()
        .find(|path| path.source.eq_ignore_ascii_case(device_name))
        .ok_or_else(|| "无法在 Windows 显示拓扑中定位该显示器。".to_string())
}

/// Reads the EDID friendly name and connector technology for a target.
pub fn target_name(adapter_id: LUID, target_id: u32) -> Result<(String, i32), String> {
    let mut name: DISPLAYCONFIG_TARGET_DEVICE_NAME = unsafe { std::mem::zeroed() };
    name.header = DISPLAYCONFIG_DEVICE_INFO_HEADER {
        r#type: DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME,
        size: std::mem::size_of::<DISPLAYCONFIG_TARGET_DEVICE_NAME>() as u32,
        adapterId: adapter_id,
        id: target_id,
    };
    let result = unsafe {
        DisplayConfigGetDeviceInfo(&mut name.header as *mut DISPLAYCONFIG_DEVICE_INFO_HEADER)
    };
    if result != 0 {
        return Err(format!(
            "读取显示器目标信息失败，Windows 返回代码：{result}"
        ));
    }
    Ok((
        wide_to_string(&name.monitorFriendlyDeviceName),
        name.outputTechnology,
    ))
}

/// Reads HDR support/state and the current colour depth for a target.
pub fn hdr_state(adapter_id: LUID, target_id: u32) -> Result<(bool, bool, u32), String> {
    let mut info: DISPLAYCONFIG_GET_ADVANCED_COLOR_INFO = unsafe { std::mem::zeroed() };
    info.header = DISPLAYCONFIG_DEVICE_INFO_HEADER {
        r#type: DISPLAYCONFIG_DEVICE_INFO_GET_ADVANCED_COLOR_INFO,
        size: std::mem::size_of::<DISPLAYCONFIG_GET_ADVANCED_COLOR_INFO>() as u32,
        adapterId: adapter_id,
        id: target_id,
    };
    let result = unsafe {
        DisplayConfigGetDeviceInfo(&mut info.header as *mut DISPLAYCONFIG_DEVICE_INFO_HEADER)
    };
    if result != 0 {
        return Err(format!("读取 HDR 能力失败，Windows 返回代码：{result}"));
    }
    let flags = unsafe { info.Anonymous.value };
    Ok((flags & 1 != 0, flags & 2 != 0, info.bitsPerColorChannel))
}

/// Reads the mode the display itself prefers (its native panel mode).
pub fn preferred_mode(adapter_id: LUID, target_id: u32) -> Result<(u32, u32, u32), String> {
    let mut mode: DISPLAYCONFIG_TARGET_PREFERRED_MODE = unsafe { std::mem::zeroed() };
    mode.header = DISPLAYCONFIG_DEVICE_INFO_HEADER {
        r#type: DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_PREFERRED_MODE,
        size: std::mem::size_of::<DISPLAYCONFIG_TARGET_PREFERRED_MODE>() as u32,
        adapterId: adapter_id,
        id: target_id,
    };
    let result = unsafe {
        DisplayConfigGetDeviceInfo(&mut mode.header as *mut DISPLAYCONFIG_DEVICE_INFO_HEADER)
    };
    if result != 0 {
        return Err(format!(
            "读取显示器首选模式失败，Windows 返回代码：{result}"
        ));
    }
    let signal = mode.targetMode.targetVideoSignalInfo;
    let refresh = signal
        .vSyncFreq
        .Numerator
        .checked_div(signal.vSyncFreq.Denominator)
        .unwrap_or(0);
    Ok((mode.width, mode.height, refresh))
}

/// Human-readable connector label for `DISPLAYCONFIG_VIDEO_OUTPUT_TECHNOLOGY`.
pub fn connector_label(technology: i32) -> &'static str {
    match technology {
        -2147483648 => "内建屏幕",
        11 => "eDP 内建连接",
        10 => "DisplayPort",
        5 => "HDMI",
        4 => "DVI",
        0 => "VGA / D-Sub",
        18 => "USB-C (DP Alt Mode)",
        16 => "无线 / 间接连接",
        17 => "虚拟显示器",
        15 => "Miracast",
        2 => "复合视频",
        3 => "色差视频",
        6 => "LVDS",
        12 => "UDI 外接",
        13 => "UDI 内建",
        14 => "SDTV 转接",
        _ => "其他连接",
    }
}

/// Everything the details panel needs for one display.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DisplayDetails {
    pub device_name: String,
    pub friendly_name: String,
    pub connector: String,
    pub output_technology: i32,
    pub hdr_supported: bool,
    pub hdr_enabled: bool,
    pub bits_per_color_channel: u32,
    pub preferred_width: u32,
    pub preferred_height: u32,
    pub preferred_refresh: u32,
}

#[tauri::command]
pub fn get_display_details(device_name: String) -> Result<DisplayDetails, String> {
    let path = active_path_for_source(&device_name)?;
    let (friendly_name, technology) = target_name(path.adapter_id, path.target_id)?;
    let (hdr_supported, hdr_enabled, bits) =
        hdr_state(path.adapter_id, path.target_id).unwrap_or((false, false, 0));
    let (preferred_width, preferred_height, preferred_refresh) =
        preferred_mode(path.adapter_id, path.target_id).unwrap_or((0, 0, 0));

    Ok(DisplayDetails {
        device_name: path.source,
        friendly_name: if friendly_name.is_empty() {
            "未知显示器".to_string()
        } else {
            friendly_name
        },
        connector: connector_label(technology).to_string(),
        output_technology: technology,
        hdr_supported,
        hdr_enabled,
        bits_per_color_channel: bits,
        preferred_width,
        preferred_height,
        preferred_refresh,
    })
}

/// Turns HDR on or off for one display target.
#[tauri::command]
pub fn set_display_hdr(device_name: String, enabled: bool) -> Result<(), String> {
    use windows_sys::Win32::Devices::Display::{
        DisplayConfigSetDeviceInfo, DISPLAYCONFIG_DEVICE_INFO_SET_ADVANCED_COLOR_STATE,
        DISPLAYCONFIG_SET_ADVANCED_COLOR_STATE,
    };

    let path = active_path_for_source(&device_name)?;
    let mut state: DISPLAYCONFIG_SET_ADVANCED_COLOR_STATE = unsafe { std::mem::zeroed() };
    state.header = DISPLAYCONFIG_DEVICE_INFO_HEADER {
        r#type: DISPLAYCONFIG_DEVICE_INFO_SET_ADVANCED_COLOR_STATE,
        size: std::mem::size_of::<DISPLAYCONFIG_SET_ADVANCED_COLOR_STATE>() as u32,
        adapterId: path.adapter_id,
        id: path.target_id,
    };
    state.Anonymous.value = if enabled { 1 } else { 0 };
    let result = unsafe {
        DisplayConfigSetDeviceInfo(&state.header as *const DISPLAYCONFIG_DEVICE_INFO_HEADER)
    };
    if result == 0 {
        Ok(())
    } else {
        Err(format!("设置 HDR 失败，Windows 返回代码：{result}"))
    }
}

/// Reads HDR state for one display target.
#[tauri::command]
pub fn get_display_hdr(device_name: String) -> Result<HdrInfo, String> {
    let path = active_path_for_source(&device_name)?;
    let (supported, enabled, bits) = hdr_state(path.adapter_id, path.target_id)?;
    Ok(HdrInfo {
        supported,
        enabled,
        bits_per_color_channel: bits,
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HdrInfo {
    pub supported: bool,
    pub enabled: bool,
    pub bits_per_color_channel: u32,
}

#[cfg(test)]
mod tests {
    use super::connector_label;

    #[test]
    fn connector_labels_cover_common_technologies() {
        assert_eq!(connector_label(5), "HDMI");
        assert_eq!(connector_label(10), "DisplayPort");
        assert_eq!(connector_label(-2147483648), "内建屏幕");
        assert_eq!(connector_label(9999), "其他连接");
    }
}
