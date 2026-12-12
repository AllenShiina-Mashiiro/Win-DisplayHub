//! Small helpers shared by the platform modules.

/// Reads a NUL-terminated UTF-16 buffer into a trimmed `String`.
pub fn wide_to_string(value: &[u16]) -> String {
    let end = value.iter().position(|c| *c == 0).unwrap_or(value.len());
    String::from_utf16_lossy(&value[..end]).trim().to_string()
}

/// Converts a Rust string into a NUL-terminated UTF-16 buffer for Win32 calls.
pub fn to_wide(value: &str) -> Vec<u16> {
    value.encode_utf16().chain(std::iter::once(0)).collect()
}

/// Maps a `ChangeDisplaySettingsExW` return code to a message users can act on.
pub fn disp_change_message(code: i32) -> &'static str {
    match code {
        0 => "成功",
        1 => {
            "Windows 拒绝了这次设置（DISP_CHANGE_FAILED），通常是显卡驱动或当前桌面配置不允许该组合"
        }
        2 => "显示器不支持该显示模式（DISP_CHANGE_BADMODE）",
        3 => "主显示器不能在该位置（DISP_CHANGE_NOTUPDATED）",
        4 => "设置已应用，但需要重启才能生效（DISP_CHANGE_RESTART）",
        5 => "参数无效（DISP_CHANGE_BADPARAM），可能是设备名称或坐标格式不正确",
        6 => "显卡不支持该设置（DISP_CHANGE_BADFLAGS）",
        _ => "Windows 返回了未知结果代码",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wide_to_string_stops_at_nul() {
        let buffer = [0x0041, 0x0042, 0, 0x0043];
        assert_eq!(wide_to_string(&buffer), "AB");
    }

    #[test]
    fn wide_to_string_trims_and_handles_empty() {
        let buffer = [0x0020, 0, 0];
        assert_eq!(wide_to_string(&buffer), "");
        assert_eq!(wide_to_string(&[]), "");
    }

    #[test]
    fn to_wide_is_nul_terminated() {
        let wide = to_wide("A屏");
        assert_eq!(wide.last(), Some(&0));
        assert_eq!(wide.len(), 3);
    }
}
