use serde::Serialize;
use windows_sys::Win32::Graphics::Gdi::{
    EnumDisplayDevicesW, EnumDisplaySettingsW, DISPLAY_DEVICEW, DEVMODEW,
    ChangeDisplaySettingsExW, DISPLAY_DEVICE_ACTIVE, DISPLAY_DEVICE_PRIMARY_DEVICE,
    ENUM_CURRENT_SETTINGS, CDS_SET_PRIMARY, CDS_UPDATEREGISTRY,
};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DisplayInfo {
    id: u32,
    name: String,
    model: String,
    resolution: String,
    refresh: String,
    gpu: String,
    primary: bool,
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    kind: String,
}

fn wide_to_string(value: &[u16]) -> String {
    let end = value.iter().position(|c| *c == 0).unwrap_or(value.len());
    String::from_utf16_lossy(&value[..end]).trim().to_string()
}

#[tauri::command]
fn get_displays() -> Result<Vec<DisplayInfo>, String> {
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
            EnumDisplaySettingsW(adapter.DeviceName.as_ptr(), ENUM_CURRENT_SETTINGS, &mut mode)
        } != 0;

        let mut monitor: DISPLAY_DEVICEW = unsafe { std::mem::zeroed() };
        monitor.cb = std::mem::size_of::<DISPLAY_DEVICEW>() as u32;
        let has_monitor = unsafe { EnumDisplayDevicesW(adapter.DeviceName.as_ptr(), 0, &mut monitor, 0) } != 0;
        let model = if has_monitor {
            let value = wide_to_string(&monitor.DeviceString);
            if value.is_empty() { "未知显示器".to_string() } else { value }
        } else {
            adapter_name.clone()
        };

        let width = if has_mode { mode.dmPelsWidth } else { 0 };
        let height = if has_mode { mode.dmPelsHeight } else { 0 };
        let refresh_rate = if has_mode { mode.dmDisplayFrequency } else { 0 };
        let (x, y) = if has_mode {
            let position = unsafe { mode.Anonymous1.Anonymous2.dmPosition };
            (position.x, position.y)
        } else {
            (0, 0)
        };

        displays.push(DisplayInfo {
            id: displays.len() as u32 + 1,
            name: if device_name.is_empty() { format!("显示器 {}", displays.len() + 1) } else { device_name },
            model,
            resolution: if width > 0 && height > 0 { format!("{} × {}", width, height) } else { "未知".to_string() },
            refresh: if refresh_rate > 1 { format!("{} Hz", refresh_rate) } else { "未知".to_string() },
            gpu: adapter_name,
            primary: adapter.StateFlags & DISPLAY_DEVICE_PRIMARY_DEVICE != 0,
            x,
            y,
            width,
            height,
            kind: if has_monitor { "外接显示器".to_string() } else { "显示输出".to_string() },
        });
    }

    if displays.is_empty() {
        return Err("Windows 没有返回活动的显示设备。请检查显示器连接状态。".to_string());
    }
    Ok(displays)
}

#[tauri::command]
fn set_primary_display(device_name: String) -> Result<(), String> {
    if device_name.trim().is_empty() {
        return Err("显示设备名称无效。".to_string());
    }

    let device_name_wide: Vec<u16> = device_name.encode_utf16().chain(std::iter::once(0)).collect();
    let result = unsafe {
        ChangeDisplaySettingsExW(
            device_name_wide.as_ptr(),
            std::ptr::null(),
            std::ptr::null_mut(),
            CDS_SET_PRIMARY | CDS_UPDATEREGISTRY,
            std::ptr::null(),
        )
    };

    if result == 0 {
        Ok(())
    } else {
        Err(format!("Windows 设置主显示器失败，返回代码：{result}"))
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![get_displays, set_primary_display])
        .run(tauri::generate_context!())
        .expect("error while running Display Hub");
}
