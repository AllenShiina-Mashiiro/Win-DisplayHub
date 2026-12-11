use serde::Serialize;
use windows_sys::Win32::Devices::Display::{
    DestroyPhysicalMonitors, GetMonitorBrightness, GetMonitorCapabilities,
    GetMonitorContrast, SetMonitorContrast,
    GetNumberOfPhysicalMonitorsFromHMONITOR,
    GetPhysicalMonitorsFromHMONITOR, SetMonitorBrightness, PHYSICAL_MONITOR,
    DisplayConfigGetDeviceInfo, DisplayConfigSetDeviceInfo, GetDisplayConfigBufferSizes, QueryDisplayConfig,
    DISPLAYCONFIG_DEVICE_INFO_HEADER, DISPLAYCONFIG_GET_ADVANCED_COLOR_INFO,
    DISPLAYCONFIG_SET_ADVANCED_COLOR_STATE, DISPLAYCONFIG_SOURCE_DEVICE_NAME,
    DISPLAYCONFIG_PATH_INFO, DISPLAYCONFIG_MODE_INFO,
    DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME, DISPLAYCONFIG_DEVICE_INFO_GET_ADVANCED_COLOR_INFO,
    DISPLAYCONFIG_DEVICE_INFO_SET_ADVANCED_COLOR_STATE, QDC_ONLY_ACTIVE_PATHS,
};
use windows_sys::Win32::Foundation::POINT;
use windows_sys::Win32::Graphics::Gdi::{
    MonitorFromPoint, MONITOR_DEFAULTTONEAREST,
    EnumDisplayDevicesW, EnumDisplaySettingsW, DISPLAY_DEVICEW, DEVMODEW,
    ChangeDisplaySettingsExW, DISPLAY_DEVICE_ACTIVE, DISPLAY_DEVICE_PRIMARY_DEVICE,
    ENUM_CURRENT_SETTINGS, CDS_SET_PRIMARY, CDS_UPDATEREGISTRY, CDS_TEST,
    DM_PELSWIDTH, DM_PELSHEIGHT, DM_DISPLAYFREQUENCY, DM_POSITION, CDS_NORESET,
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

#[derive(Debug, Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct DisplayPosition {
    device_name: String,
    x: i32,
    y: i32,
}

#[tauri::command]
fn set_display_layout(positions: Vec<DisplayPosition>) -> Result<(), String> {
    if positions.is_empty() || positions.len() > 16 {
        return Err("布局必须包含 1 到 16 台显示器。".to_string());
    }

    let mut names = std::collections::HashSet::new();
    let mut original_modes: Vec<(Vec<u16>, DEVMODEW)> = Vec::new();
    let mut target_modes: Vec<(Vec<u16>, DEVMODEW)> = Vec::new();
    let mut rectangles: Vec<(i64, i64, i64, i64)> = Vec::new();

    for item in &positions {
        if item.device_name.trim().is_empty()
            || !(-32768..=32768).contains(&item.x)
            || !(-32768..=32768).contains(&item.y)
            || !names.insert(item.device_name.to_lowercase())
        {
            return Err("布局包含无效坐标、空设备名称或重复设备。".to_string());
        }

        let device_name: Vec<u16> = item.device_name.encode_utf16().chain(std::iter::once(0)).collect();
        let mut mode: DEVMODEW = unsafe { std::mem::zeroed() };
        mode.dmSize = std::mem::size_of::<DEVMODEW>() as u16;
        if unsafe { EnumDisplaySettingsW(device_name.as_ptr(), ENUM_CURRENT_SETTINGS, &mut mode) } == 0 {
            return Err(format!("无法读取「{}」的当前显示模式。", item.device_name));
        }

        if mode.dmPelsWidth == 0 || mode.dmPelsHeight == 0 {
            return Err(format!("「{}」的当前分辨率无效，无法安全调整布局。", item.device_name));
        }
        let left = item.x as i64;
        let top = item.y as i64;
        let right = left + mode.dmPelsWidth as i64;
        let bottom = top + mode.dmPelsHeight as i64;
        if rectangles.iter().any(|(other_left, other_top, other_right, other_bottom)| {
            left < *other_right && right > *other_left
                && top < *other_bottom && bottom > *other_top
        }) {
            return Err(format!("「{}」的新位置与其他显示器重叠。", item.device_name));
        }
        rectangles.push((left, top, right, bottom));

        let original = unsafe { std::ptr::read(&mode) };
        unsafe {
            mode.Anonymous1.Anonymous2.dmPosition = POINT { x: item.x, y: item.y };
        }
        mode.dmFields |= DM_POSITION;

        let test = unsafe {
            ChangeDisplaySettingsExW(
                device_name.as_ptr(),
                &mode,
                std::ptr::null_mut(),
                CDS_TEST,
                std::ptr::null(),
            )
        };
        if test != 0 {
            return Err(format!("Windows 拒绝了「{}」的新位置，测试返回代码：{test}", item.device_name));
        }

        original_modes.push((device_name.clone(), original));
        target_modes.push((device_name, mode));
    }

    let mut stage_error: Option<String> = None;
    for (device_name, mode) in &target_modes {
        let result = unsafe {
            ChangeDisplaySettingsExW(
                device_name.as_ptr(),
                mode,
                std::ptr::null_mut(),
                CDS_UPDATEREGISTRY | CDS_NORESET,
                std::ptr::null(),
            )
        };
        if result != 0 {
            stage_error = Some(format!("暂存显示器位置失败，Windows 返回代码：{result}"));
            break;
        }
    }

    if stage_error.is_none() {
        let result = unsafe {
            ChangeDisplaySettingsExW(
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null_mut(),
                0,
                std::ptr::null(),
            )
        };
        if result != 0 {
            stage_error = Some(format!("提交显示器布局失败，Windows 返回代码：{result}"));
        }
    }

    if let Some(error) = stage_error {
        for (device_name, mode) in &original_modes {
            let _ = unsafe {
                ChangeDisplaySettingsExW(
                    device_name.as_ptr(),
                    mode,
                    std::ptr::null_mut(),
                    CDS_UPDATEREGISTRY | CDS_NORESET,
                    std::ptr::null(),
                )
            };
        }
        let _ = unsafe {
            ChangeDisplaySettingsExW(
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null_mut(),
                0,
                std::ptr::null(),
            )
        };
        return Err(error + "；已请求恢复原布局。");
    }

    Ok(())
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

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct HdrInfo {
    supported: bool,
    enabled: bool,
    bits_per_color_channel: u32,
}

fn display_target_for_source(device_name: &str) -> Result<(windows_sys::Win32::Foundation::LUID, u32), String> {
    let mut path_count = 0u32;
    let mut mode_count = 0u32;
    let size_result = unsafe { GetDisplayConfigBufferSizes(QDC_ONLY_ACTIVE_PATHS, &mut path_count, &mut mode_count) };
    if size_result != 0 || path_count == 0 {
        return Err("Windows 无法读取当前显示拓扑。".to_string());
    }
    let mut paths: Vec<DISPLAYCONFIG_PATH_INFO> = (0..path_count).map(|_| unsafe { std::mem::zeroed() }).collect();
    let mut modes: Vec<DISPLAYCONFIG_MODE_INFO> = (0..mode_count).map(|_| unsafe { std::mem::zeroed() }).collect();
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
        return Err(format!("读取 Windows 显示拓扑失败，返回代码：{query_result}"));
    }

    for path in paths.iter().take(path_count as usize) {
        let mut source: DISPLAYCONFIG_SOURCE_DEVICE_NAME = unsafe { std::mem::zeroed() };
        source.header = DISPLAYCONFIG_DEVICE_INFO_HEADER {
            r#type: DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME,
            size: std::mem::size_of::<DISPLAYCONFIG_SOURCE_DEVICE_NAME>() as u32,
            adapterId: path.sourceInfo.adapterId,
            id: path.sourceInfo.id,
        };
        let result = unsafe {
            DisplayConfigGetDeviceInfo(&mut source.header as *mut DISPLAYCONFIG_DEVICE_INFO_HEADER)
        };
        if result == 0 && wide_to_string(&source.viewGdiDeviceName) == device_name {
            return Ok((path.targetInfo.adapterId, path.targetInfo.id));
        }
    }
    Err("无法将该显示器映射到 Windows HDR 设备路径。".to_string())
}

#[tauri::command]
fn get_display_hdr(device_name: String) -> Result<HdrInfo, String> {
    let (adapter_id, target_id) = display_target_for_source(&device_name)?;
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
    Ok(HdrInfo {
        supported: flags & 1 != 0,
        enabled: flags & 2 != 0,
        bits_per_color_channel: info.bitsPerColorChannel,
    })
}

#[tauri::command]
fn set_display_hdr(device_name: String, enabled: bool) -> Result<(), String> {
    let (adapter_id, target_id) = display_target_for_source(&device_name)?;
    let mut state: DISPLAYCONFIG_SET_ADVANCED_COLOR_STATE = unsafe { std::mem::zeroed() };
    state.header = DISPLAYCONFIG_DEVICE_INFO_HEADER {
        r#type: DISPLAYCONFIG_DEVICE_INFO_SET_ADVANCED_COLOR_STATE,
        size: std::mem::size_of::<DISPLAYCONFIG_SET_ADVANCED_COLOR_STATE>() as u32,
        adapterId: adapter_id,
        id: target_id,
    };
    unsafe { state.Anonymous.value = if enabled { 1 } else { 0 }; }
    let result = unsafe {
        DisplayConfigSetDeviceInfo(&state.header as *const DISPLAYCONFIG_DEVICE_INFO_HEADER)
    };
    if result == 0 {
        Ok(())
    } else {
        Err(format!("设置 HDR 失败，Windows 返回代码：{result}"))
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DisplayCapabilities {
    ddc_ci: bool,
    brightness: bool,
    contrast: bool,
    color_temperature: bool,
}

#[tauri::command]
fn get_display_capabilities(device_name: String) -> Result<DisplayCapabilities, String> {
    let physical = physical_monitors_for_device(&device_name)?;
    let mut monitor_caps = 0u32;
    let mut color_temps = 0u32;
    let success = unsafe {
        GetMonitorCapabilities(
            physical[0].hPhysicalMonitor,
            &mut monitor_caps,
            &mut color_temps,
        )
    } != 0;
    unsafe { DestroyPhysicalMonitors(physical.len() as u32, physical.as_ptr()); }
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

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DisplayMode {
    width: u32,
    height: u32,
    refresh: u32,
    current: bool,
}

#[tauri::command]
fn get_display_modes(device_name: String) -> Result<Vec<DisplayMode>, String> {
    let device_name_wide: Vec<u16> = device_name.encode_utf16().chain(std::iter::once(0)).collect();
    let mut current: DEVMODEW = unsafe { std::mem::zeroed() };
    current.dmSize = std::mem::size_of::<DEVMODEW>() as u16;
    let has_current = unsafe {
        EnumDisplaySettingsW(device_name_wide.as_ptr(), ENUM_CURRENT_SETTINGS, &mut current)
    } != 0;
    let mut modes = Vec::new();
    let mut index = 0u32;
    loop {
        let mut mode: DEVMODEW = unsafe { std::mem::zeroed() };
        mode.dmSize = std::mem::size_of::<DEVMODEW>() as u16;
        if unsafe { EnumDisplaySettingsW(device_name_wide.as_ptr(), index, &mut mode) } == 0 {
            break;
        }
        index += 1;
        if mode.dmPelsWidth < 640 || mode.dmPelsHeight < 480 || mode.dmDisplayFrequency < 24 {
            continue;
        }
        if mode.dmPelsWidth > 7680 || mode.dmPelsHeight > 4320 {
            continue;
        }
        let item = DisplayMode {
            width: mode.dmPelsWidth,
            height: mode.dmPelsHeight,
            refresh: mode.dmDisplayFrequency,
            current: has_current
                && mode.dmPelsWidth == current.dmPelsWidth
                && mode.dmPelsHeight == current.dmPelsHeight
                && mode.dmDisplayFrequency == current.dmDisplayFrequency,
        };
        if !modes.iter().any(|existing: &DisplayMode| {
            existing.width == item.width
                && existing.height == item.height
                && existing.refresh == item.refresh
        }) {
            modes.push(item);
        }
        if index > 4096 {
            break;
        }
    }
    modes.sort_by_key(|mode| (mode.width, mode.height, mode.refresh));
    if modes.is_empty() {
        return Err("Windows 没有返回该显示器可用的显示模式。".to_string());
    }
    Ok(modes)
}

#[tauri::command]
fn set_display_mode(device_name: String, width: u32, height: u32, refresh: u32) -> Result<(), String> {
    if width < 640 || height < 480 || width > 7680 || height > 4320 || refresh < 24 || refresh > 1000 {
        return Err("显示模式参数超出允许范围。".to_string());
    }
    let device_name_wide: Vec<u16> = device_name.encode_utf16().chain(std::iter::once(0)).collect();
    let mut mode: DEVMODEW = unsafe { std::mem::zeroed() };
    mode.dmSize = std::mem::size_of::<DEVMODEW>() as u16;
    if unsafe { EnumDisplaySettingsW(device_name_wide.as_ptr(), ENUM_CURRENT_SETTINGS, &mut mode) } == 0 {
        return Err("无法读取显示器当前模式。".to_string());
    }
    mode.dmPelsWidth = width;
    mode.dmPelsHeight = height;
    mode.dmDisplayFrequency = refresh;
    mode.dmFields = DM_PELSWIDTH | DM_PELSHEIGHT | DM_DISPLAYFREQUENCY;

    let test = unsafe {
        ChangeDisplaySettingsExW(
            device_name_wide.as_ptr(),
            &mode,
            std::ptr::null_mut(),
            CDS_TEST,
            std::ptr::null(),
        )
    };
    if test != 0 {
        return Err(format!("Windows 拒绝了该显示模式，测试返回代码：{test}"));
    }
    let result = unsafe {
        ChangeDisplaySettingsExW(
            device_name_wide.as_ptr(),
            &mode,
            std::ptr::null_mut(),
            CDS_UPDATEREGISTRY,
            std::ptr::null(),
        )
    };
    if result == 0 {
        Ok(())
    } else {
        Err(format!("应用显示模式失败，Windows 返回代码：{result}"))
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct BrightnessInfo {
    current: u32,
    minimum: u32,
    maximum: u32,
}

fn physical_monitors_for_device(device_name: &str) -> Result<Vec<PHYSICAL_MONITOR>, String> {
    let device_name_wide: Vec<u16> = device_name.encode_utf16().chain(std::iter::once(0)).collect();
    let mut mode: DEVMODEW = unsafe { std::mem::zeroed() };
    mode.dmSize = std::mem::size_of::<DEVMODEW>() as u16;
    let has_mode = unsafe {
        EnumDisplaySettingsW(device_name_wide.as_ptr(), ENUM_CURRENT_SETTINGS, &mut mode)
    } != 0;
    if !has_mode {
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
    if unsafe { GetNumberOfPhysicalMonitorsFromHMONITOR(monitor, &mut count) } == 0 || count == 0 {
        return Err("该显示器没有提供 DDC/CI 物理控制接口，或接口当前不可用。".to_string());
    }
    let mut physical: Vec<PHYSICAL_MONITOR> = (0..count)
        .map(|_| unsafe { std::mem::zeroed() })
        .collect();
    if unsafe { GetPhysicalMonitorsFromHMONITOR(monitor, count, physical.as_mut_ptr()) } == 0 {
        return Err("读取物理显示器句柄失败，请检查显示器的 DDC/CI 设置。".to_string());
    }
    Ok(physical)
}

#[tauri::command]
fn get_display_brightness(device_name: String) -> Result<BrightnessInfo, String> {
    let mut physical = physical_monitors_for_device(&device_name)?;
    let mut minimum = 0u32;
    let mut current = 0u32;
    let mut maximum = 0u32;
    let success = unsafe {
        GetMonitorBrightness(
            physical[0].hPhysicalMonitor,
            &mut minimum,
            &mut current,
            &mut maximum,
        )
    } != 0;
    unsafe { DestroyPhysicalMonitors(physical.len() as u32, physical.as_ptr()); }
    if !success {
        return Err("显示器未响应亮度读取请求。请确认 OSD 菜单已开启 DDC/CI。".to_string());
    }
    Ok(BrightnessInfo { current, minimum, maximum })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ContrastInfo {
    current: u32,
    minimum: u32,
    maximum: u32,
}

#[tauri::command]
fn get_display_contrast(device_name: String) -> Result<ContrastInfo, String> {
    let physical = physical_monitors_for_device(&device_name)?;
    let mut minimum = 0u32;
    let mut current = 0u32;
    let mut maximum = 0u32;
    let success = unsafe {
        GetMonitorContrast(
            physical[0].hPhysicalMonitor,
            &mut minimum,
            &mut current,
            &mut maximum,
        )
    } != 0;
    unsafe { DestroyPhysicalMonitors(physical.len() as u32, physical.as_ptr()); }
    if !success || maximum <= minimum {
        return Err("显示器未响应对比度读取请求。请确认 OSD 已开启 DDC/CI，且该型号支持标准对比度控制。".to_string());
    }
    Ok(ContrastInfo { current, minimum, maximum })
}

#[tauri::command]
fn set_display_contrast(device_name: String, percent: u32) -> Result<(), String> {
    if percent > 100 {
        return Err("对比度值必须在 0 到 100 之间。".to_string());
    }
    let physical = physical_monitors_for_device(&device_name)?;
    let mut minimum = 0u32;
    let mut current = 0u32;
    let mut maximum = 0u32;
    let readable = unsafe {
        GetMonitorContrast(
            physical[0].hPhysicalMonitor,
            &mut minimum,
            &mut current,
            &mut maximum,
        )
    } != 0;
    if !readable || maximum <= minimum {
        unsafe { DestroyPhysicalMonitors(physical.len() as u32, physical.as_ptr()); }
        return Err("显示器不支持标准 DDC/CI 对比度控制，或未开启该功能。".to_string());
    }
    let target = minimum + ((maximum - minimum) * percent / 100);
    let success = unsafe { SetMonitorContrast(physical[0].hPhysicalMonitor, target) } != 0;
    unsafe { DestroyPhysicalMonitors(physical.len() as u32, physical.as_ptr()); }
    if success {
        Ok(())
    } else {
        Err("显示器拒绝了对比度设置请求。请检查 OSD 中的 DDC/CI 开关。".to_string())
    }
}

#[tauri::command]
fn set_display_brightness(device_name: String, percent: u32) -> Result<(), String> {
    if percent > 100 {
        return Err("亮度值必须在 0 到 100 之间。".to_string());
    }
    let mut physical = physical_monitors_for_device(&device_name)?;
    let mut minimum = 0u32;
    let mut current = 0u32;
    let mut maximum = 0u32;
    let readable = unsafe {
        GetMonitorBrightness(
            physical[0].hPhysicalMonitor,
            &mut minimum,
            &mut current,
            &mut maximum,
        )
    } != 0;
    if !readable || maximum <= minimum {
        unsafe { DestroyPhysicalMonitors(physical.len() as u32, physical.as_ptr()); }
        return Err("显示器不支持标准 DDC/CI 亮度控制，或未开启该功能。".to_string());
    }
    let target = minimum + ((maximum - minimum) * percent / 100);
    let success = unsafe { SetMonitorBrightness(physical[0].hPhysicalMonitor, target) } != 0;
    unsafe { DestroyPhysicalMonitors(physical.len() as u32, physical.as_ptr()); }
    if success {
        Ok(())
    } else {
        Err("显示器拒绝了亮度设置请求。请检查 OSD 中的 DDC/CI 开关。".to_string())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![get_displays, set_display_layout, set_primary_display, get_display_brightness, set_display_brightness, get_display_contrast, set_display_contrast, get_display_modes, set_display_mode, get_display_capabilities, get_display_hdr, set_display_hdr])
        .run(tauri::generate_context!())
        .expect("error while running Display Hub");
}
