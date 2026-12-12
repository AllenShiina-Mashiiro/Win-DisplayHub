//! DDC/CI hardware control: brightness, contrast, VCP features and input
//! source switching.
//!
//! Every physical monitor handle is owned by [`PhysicalMonitors`], which
//! destroys the handles on drop. Earlier versions leaked a handle whenever a
//! read failed in the middle of a command.

use crate::util::to_wide;
use crate::AppState;
use serde::Serialize;
use std::collections::BTreeMap;
use windows_sys::Win32::Devices::Display::{
    CapabilitiesRequestAndCapabilitiesReply, DestroyPhysicalMonitors, GetCapabilitiesStringLength,
    GetMonitorBrightness, GetMonitorCapabilities, GetMonitorContrast,
    GetNumberOfPhysicalMonitorsFromHMONITOR, GetPhysicalMonitorsFromHMONITOR,
    GetVCPFeatureAndVCPFeatureReply, SetMonitorBrightness, SetMonitorContrast, SetVCPFeature,
    PHYSICAL_MONITOR,
};
use windows_sys::Win32::Foundation::{HANDLE, POINT};
use windows_sys::Win32::Graphics::Gdi::{
    EnumDisplaySettingsW, MonitorFromPoint, DEVMODEW, ENUM_CURRENT_SETTINGS,
    MONITOR_DEFAULTTONEAREST,
};

/// MCCS VCP code for the active input source.
pub const VCP_INPUT_SOURCE: u8 = 0x60;

/// Owns the physical monitor handles for one display.
struct PhysicalMonitors(Vec<PHYSICAL_MONITOR>);

impl PhysicalMonitors {
    fn open(device_name: &str) -> Result<Self, String> {
        let wide = to_wide(device_name);
        let mut mode: DEVMODEW = unsafe { std::mem::zeroed() };
        mode.dmSize = std::mem::size_of::<DEVMODEW>() as u16;
        if unsafe { EnumDisplaySettingsW(wide.as_ptr(), ENUM_CURRENT_SETTINGS, &mut mode) } == 0 {
            return Err("无法读取该显示器的桌面位置，无法定位硬件控制接口。".to_string());
        }

        let position = unsafe { mode.Anonymous1.Anonymous2.dmPosition };
        let center = POINT {
            x: position.x + (mode.dmPelsWidth / 2) as i32,
            y: position.y + (mode.dmPelsHeight / 2) as i32,
        };
        let monitor = unsafe { MonitorFromPoint(center, MONITOR_DEFAULTTONEAREST) };
        if monitor.is_null() {
            return Err("Windows 无法定位该显示器的物理设备。".to_string());
        }

        let mut count = 0u32;
        if unsafe { GetNumberOfPhysicalMonitorsFromHMONITOR(monitor, &mut count) } == 0
            || count == 0
        {
            return Err("该显示器没有提供 DDC/CI 物理控制接口，或接口当前不可用。".to_string());
        }

        let mut physical: Vec<PHYSICAL_MONITOR> =
            (0..count).map(|_| unsafe { std::mem::zeroed() }).collect();
        if unsafe { GetPhysicalMonitorsFromHMONITOR(monitor, count, physical.as_mut_ptr()) } == 0 {
            return Err("读取物理显示器句柄失败，请检查显示器的 DDC/CI 设置。".to_string());
        }
        Ok(Self(physical))
    }

    fn handle(&self) -> HANDLE {
        self.0
            .first()
            .map(|item| item.hPhysicalMonitor)
            .unwrap_or(std::ptr::null_mut())
    }
}

impl Drop for PhysicalMonitors {
    fn drop(&mut self) {
        if !self.0.is_empty() {
            unsafe { DestroyPhysicalMonitors(self.0.len() as u32, self.0.as_ptr()) };
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrightnessInfo {
    pub current: u32,
    pub minimum: u32,
    pub maximum: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContrastInfo {
    pub current: u32,
    pub minimum: u32,
    pub maximum: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DisplayCapabilities {
    pub ddc_ci: bool,
    pub brightness: bool,
    pub contrast: bool,
    pub color_temperature: bool,
}

/// Reads the DDC/CI capabilities string of a monitor.
fn capabilities_string(handle: HANDLE) -> Result<String, String> {
    let mut length = 0u32;
    if unsafe { GetCapabilitiesStringLength(handle, &mut length) } == 0 || length == 0 {
        return Err("显示器未提供 DDC/CI 能力字符串。".to_string());
    }
    let mut buffer = vec![0u8; length as usize];
    let result =
        unsafe { CapabilitiesRequestAndCapabilitiesReply(handle, buffer.as_mut_ptr(), length) };
    if result == 0 {
        return Err("读取 DDC/CI 能力字符串失败。".to_string());
    }
    Ok(String::from_utf8_lossy(&buffer)
        .trim_end_matches('\0')
        .to_string())
}

fn find_subsequence(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() || haystack.len() < needle.len() {
        return None;
    }
    haystack
        .windows(needle.len())
        .position(|window| window == needle)
}

/// Returns the byte range inside a balanced parenthesis pair.
///
/// `start` points at the first byte after an opening `(`; the returned range
/// excludes the matching closing `)`.
fn balanced_span(bytes: &[u8], start: usize) -> Option<(usize, usize)> {
    let mut depth = 1usize;
    let mut index = start;
    while index < bytes.len() {
        match bytes[index] {
            b'(' => depth += 1,
            b')' => {
                depth -= 1;
                if depth == 0 {
                    return Some((start, index));
                }
            }
            _ => {}
        }
        index += 1;
    }
    None
}

fn hex_value(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        _ => None,
    }
}

fn parse_hex_token(token: &[u8]) -> Option<u8> {
    if token.len() != 2 {
        return None;
    }
    Some(hex_value(token[0])? * 16 + hex_value(token[1])?)
}

/// Parses the `vcp(...)` section of a DDC/CI capabilities string.
///
/// Example input: `vcp(02 04 05 0C 60(01 03 04 05 0F 10))`
///
/// Returns every advertised VCP code and, for enumerated codes, the list of
/// supported values. Parsing is deliberately forgiving: a malformed section
/// yields an empty map instead of an error.
pub fn parse_vcp_capabilities(input: &str) -> BTreeMap<u8, Vec<u8>> {
    let normalised = input.to_ascii_uppercase();
    let bytes = normalised.as_bytes();
    let mut map = BTreeMap::new();

    let Some(found) = find_subsequence(bytes, b"VCP(") else {
        return map;
    };
    let inner_start = found + 4;
    let Some((start, end)) = balanced_span(bytes, inner_start) else {
        return map;
    };
    let section = &bytes[start..end];

    let mut index = 0usize;
    while index < section.len() {
        let code = match (
            hex_value(section[index]),
            section.get(index + 1).copied().and_then(hex_value),
        ) {
            (Some(high), Some(low)) => Some(high * 16 + low),
            _ => None,
        };
        let Some(code) = code else {
            index += 1;
            continue;
        };
        index += 2;

        let mut values = Vec::new();
        if section.get(index) == Some(&b'(') {
            if let Some((value_start, value_end)) = balanced_span(section, index + 1) {
                values = section[value_start..value_end]
                    .split(|byte| *byte == b' ' || *byte == b',')
                    .filter_map(parse_hex_token)
                    .collect();
                index = value_end + 1;
            }
        }
        map.insert(code, values);
    }

    map
}

/// Human-readable name for a standard MCCS input source value.
fn input_source_name(value: u32) -> &'static str {
    match value {
        0x01 => "VGA / D-Sub",
        0x02 => "DVI-A",
        0x03 => "DVI-D",
        0x04 => "HDMI-1",
        0x05 => "HDMI-2",
        0x06 => "DVI-D 2",
        0x0F => "DisplayPort-1",
        0x10 => "DisplayPort-2",
        0x11 => "DisplayPort-3",
        0x12 => "HDMI-3",
        0x13 => "HDMI-4",
        0x1E => "USB-C / DP Alt",
        _ => "自定义输入",
    }
}

fn input_source_label(value: u32) -> String {
    format!("{}（0x{:02X}）", input_source_name(value), value)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InputSourceOption {
    pub value: u32,
    pub label: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InputSourceInfo {
    pub current: u32,
    pub supported: Vec<InputSourceOption>,
    /// `capabilities` when the monitor reported its own list, `default` when
    /// the common MCCS values are shown as a fallback.
    pub list_source: String,
}

#[tauri::command]
pub fn get_display_capabilities(device_name: String) -> Result<DisplayCapabilities, String> {
    let physical = PhysicalMonitors::open(&device_name)?;
    let mut monitor_caps = 0u32;
    let mut color_temps = 0u32;
    let success =
        unsafe { GetMonitorCapabilities(physical.handle(), &mut monitor_caps, &mut color_temps) }
            != 0;
    if !success {
        return Ok(DisplayCapabilities {
            ddc_ci: false,
            brightness: false,
            contrast: false,
            color_temperature: false,
        });
    }
    Ok(DisplayCapabilities {
        ddc_ci: monitor_caps != 0,
        brightness: monitor_caps & 2 != 0,
        contrast: monitor_caps & 4 != 0,
        color_temperature: monitor_caps & 8 != 0 && color_temps != 0,
    })
}

#[tauri::command]
pub fn get_display_brightness(device_name: String) -> Result<BrightnessInfo, String> {
    let physical = PhysicalMonitors::open(&device_name)?;
    let mut minimum = 0u32;
    let mut current = 0u32;
    let mut maximum = 0u32;
    if unsafe { GetMonitorBrightness(physical.handle(), &mut minimum, &mut current, &mut maximum) }
        == 0
    {
        return Err("显示器未响应亮度读取请求。请确认 OSD 菜单已开启 DDC/CI。".to_string());
    }
    Ok(BrightnessInfo {
        current,
        minimum,
        maximum,
    })
}

#[tauri::command]
pub fn set_display_brightness(
    state: tauri::State<'_, AppState>,
    device_name: String,
    percent: u32,
) -> Result<(), String> {
    let _guard = state.guard();
    if percent > 100 {
        return Err("亮度值必须在 0 到 100 之间。".to_string());
    }
    let physical = PhysicalMonitors::open(&device_name)?;
    let mut minimum = 0u32;
    let mut current = 0u32;
    let mut maximum = 0u32;
    let readable = unsafe {
        GetMonitorBrightness(physical.handle(), &mut minimum, &mut current, &mut maximum)
    } != 0;
    if !readable || maximum <= minimum {
        return Err("显示器不支持标准 DDC/CI 亮度控制，或未开启该功能。".to_string());
    }
    let target = minimum + ((maximum - minimum) * percent / 100);
    if unsafe { SetMonitorBrightness(physical.handle(), target) } == 0 {
        return Err("显示器拒绝了亮度设置请求。请检查 OSD 中的 DDC/CI 开关。".to_string());
    }
    Ok(())
}

#[tauri::command]
pub fn get_display_contrast(device_name: String) -> Result<ContrastInfo, String> {
    let physical = PhysicalMonitors::open(&device_name)?;
    let mut minimum = 0u32;
    let mut current = 0u32;
    let mut maximum = 0u32;
    let success =
        unsafe { GetMonitorContrast(physical.handle(), &mut minimum, &mut current, &mut maximum) }
            != 0;
    if !success || maximum <= minimum {
        return Err(
            "显示器未响应对比度读取请求。请确认 OSD 已开启 DDC/CI，且该型号支持标准对比度控制。"
                .to_string(),
        );
    }
    Ok(ContrastInfo {
        current,
        minimum,
        maximum,
    })
}

#[tauri::command]
pub fn set_display_contrast(
    state: tauri::State<'_, AppState>,
    device_name: String,
    percent: u32,
) -> Result<(), String> {
    let _guard = state.guard();
    if percent > 100 {
        return Err("对比度值必须在 0 到 100 之间。".to_string());
    }
    let physical = PhysicalMonitors::open(&device_name)?;
    let mut minimum = 0u32;
    let mut current = 0u32;
    let mut maximum = 0u32;
    let readable =
        unsafe { GetMonitorContrast(physical.handle(), &mut minimum, &mut current, &mut maximum) }
            != 0;
    if !readable || maximum <= minimum {
        return Err("显示器不支持标准 DDC/CI 对比度控制，或未开启该功能。".to_string());
    }
    let target = minimum + ((maximum - minimum) * percent / 100);
    if unsafe { SetMonitorContrast(physical.handle(), target) } == 0 {
        return Err("显示器拒绝了对比度设置请求。请检查 OSD 中的 DDC/CI 开关。".to_string());
    }
    Ok(())
}

#[tauri::command]
pub fn get_display_input_source(device_name: String) -> Result<InputSourceInfo, String> {
    let physical = PhysicalMonitors::open(&device_name)?;
    let handle = physical.handle();

    let mut current = 0u32;
    let mut maximum = 0u32;
    let mut vcp_type = 0i32;
    let read = unsafe {
        GetVCPFeatureAndVCPFeatureReply(
            handle,
            VCP_INPUT_SOURCE,
            &mut vcp_type,
            &mut current,
            &mut maximum,
        )
    } != 0;
    if !read {
        return Err("显示器未响应输入源查询，可能不支持 DDC/CI 输入切换。".to_string());
    }

    let (values, list_source) = match capabilities_string(handle) {
        Ok(text) => match parse_vcp_capabilities(&text)
            .get(&VCP_INPUT_SOURCE)
            .cloned()
        {
            Some(values) if !values.is_empty() => (
                values.into_iter().map(u32::from).collect::<Vec<u32>>(),
                "capabilities".to_string(),
            ),
            _ => (default_input_sources(), "default".to_string()),
        },
        Err(_) => (default_input_sources(), "default".to_string()),
    };

    let mut supported: Vec<InputSourceOption> = values
        .iter()
        .map(|value| InputSourceOption {
            value: *value,
            label: input_source_label(*value),
        })
        .collect();
    if !supported.iter().any(|option| option.value == current) {
        supported.push(InputSourceOption {
            value: current,
            label: input_source_label(current),
        });
    }

    Ok(InputSourceInfo {
        current,
        supported,
        list_source,
    })
}

fn default_input_sources() -> Vec<u32> {
    vec![0x01, 0x03, 0x04, 0x05, 0x0F, 0x10, 0x1E]
}

#[tauri::command]
pub fn set_display_input_source(
    state: tauri::State<'_, AppState>,
    device_name: String,
    value: u32,
) -> Result<(), String> {
    let _guard = state.guard();
    if !(1..=255).contains(&value) {
        return Err("输入源取值无效。".to_string());
    }
    let physical = PhysicalMonitors::open(&device_name)?;
    if unsafe { SetVCPFeature(physical.handle(), VCP_INPUT_SOURCE, value) } == 0 {
        return Err(format!(
            "显示器拒绝了输入源切换（0x{:02X}）。请在 OSD 中确认 DDC/CI 已开启。",
            value
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const DELL: &str = "(prot(monitor)type(lcd)model(DELL U2720Q)cmds(01 02 03 07 0C E3)vcp(02 04 05 0C 10 12 60(01 03 04 05 0F 10)))";

    #[test]
    fn parses_flat_and_enumerated_codes() {
        let map = parse_vcp_capabilities(DELL);
        assert_eq!(map.get(&0x02), Some(&vec![]));
        assert_eq!(
            map.get(&0x60),
            Some(&vec![0x01, 0x03, 0x04, 0x05, 0x0F, 0x10])
        );
        assert_eq!(map.get(&0x0C), Some(&vec![]));
    }

    #[test]
    fn parses_lowercase_and_extra_spaces() {
        let map = parse_vcp_capabilities("vcp( 60(01  0f) 0c )");
        assert_eq!(map.get(&0x60), Some(&vec![0x01, 0x0F]));
        assert!(map.contains_key(&0x0C));
    }

    #[test]
    fn missing_section_yields_empty_map() {
        assert!(parse_vcp_capabilities("(prot(monitor)type(lcd))").is_empty());
        assert!(parse_vcp_capabilities("").is_empty());
    }

    #[test]
    fn unbalanced_section_is_ignored() {
        assert!(parse_vcp_capabilities("vcp(02 04 05 ").is_empty());
    }

    #[test]
    fn labels_include_raw_code() {
        assert_eq!(input_source_label(0x0F), "DisplayPort-1（0x0F）");
        assert_eq!(input_source_label(0x7A), "自定义输入（0x7A）");
    }

    /// Manual check against the real machine. Run with:
    /// `cargo test -- --ignored --nocapture probe_live`
    #[test]
    #[ignore = "requires a live Windows desktop session"]
    fn probe_live_ddc() {
        let paths = crate::topology::active_paths().expect("active paths");
        for path in paths {
            println!("{}", path.source);
            match get_display_brightness(path.source.clone()) {
                Ok(info) => println!(
                    "  brightness: {}/{}-{}",
                    info.current, info.minimum, info.maximum
                ),
                Err(error) => println!("  brightness error: {error}"),
            }
            match get_display_contrast(path.source.clone()) {
                Ok(info) => println!(
                    "  contrast: {}/{}-{}",
                    info.current, info.minimum, info.maximum
                ),
                Err(error) => println!("  contrast error: {error}"),
            }
            match get_display_input_source(path.source.clone()) {
                Ok(info) => println!(
                    "  input: 0x{:02X} ({}) from {:?}",
                    info.current,
                    info.supported.len(),
                    info.list_source
                ),
                Err(error) => println!("  input error: {error}"),
            }
        }
    }
}
