//! Pure geometry and validation for Windows desktop layouts.
//!
//! Keeping this logic free of Win32 calls makes the safety checks unit-testable
//! without touching a real display configuration.

/// Maximum number of displays a single layout command accepts.
pub const MAX_DISPLAYS: usize = 16;
/// Lowest desktop coordinate we accept for a display origin.
pub const MIN_COORD: i32 = -32_768;
/// Highest desktop coordinate we accept for a display origin.
pub const MAX_COORD: i32 = 32_768;
/// Smallest usable desktop width for one display.
pub const MIN_WIDTH: u32 = 640;
/// Smallest usable desktop height for one display.
pub const MIN_HEIGHT: u32 = 480;

/// Pixels of desktop space covered by one display.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rect {
    pub left: i64,
    pub top: i64,
    pub right: i64,
    pub bottom: i64,
}

impl Rect {
    /// Builds a rectangle from a desktop origin and a pixel size.
    pub fn from_origin(x: i32, y: i32, width: u32, height: u32) -> Self {
        Self {
            left: x as i64,
            top: y as i64,
            right: x as i64 + width as i64,
            bottom: y as i64 + height as i64,
        }
    }

    /// True when the two rectangles share at least one pixel.
    ///
    /// Monitors that only touch along an edge are valid neighbours, so the
    /// comparison is strict on both axes.
    pub fn intersects(&self, other: &Rect) -> bool {
        self.left < other.right
            && self.right > other.left
            && self.top < other.bottom
            && self.bottom > other.top
    }
}

/// A display the caller wants to place on the desktop.
#[derive(Debug, Clone)]
pub struct LayoutTarget {
    pub device_name: String,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

/// Validates a full layout and returns the rectangles it covers.
///
/// The check is intentionally all-or-nothing: an invalid item rejects the whole
/// request so the desktop never ends up half moved.
pub fn validate_layout(targets: &[LayoutTarget]) -> Result<Vec<Rect>, String> {
    if targets.is_empty() || targets.len() > MAX_DISPLAYS {
        return Err(format!("布局必须包含 1 到 {} 台显示器。", MAX_DISPLAYS));
    }

    let mut seen = std::collections::HashSet::new();
    let mut rects: Vec<Rect> = Vec::with_capacity(targets.len());

    for target in targets {
        let name = target.device_name.trim();
        if name.is_empty() {
            return Err("布局中存在空设备名称。".to_string());
        }
        if !seen.insert(name.to_lowercase()) {
            return Err(format!("「{}」在布局中重复出现。", name));
        }
        if !(MIN_COORD..=MAX_COORD).contains(&target.x)
            || !(MIN_COORD..=MAX_COORD).contains(&target.y)
        {
            return Err(format!("「{}」的新坐标超出允许范围。", name));
        }
        if target.width < MIN_WIDTH || target.height < MIN_HEIGHT {
            return Err(format!("「{}」的当前分辨率无效，无法安全调整布局。", name));
        }

        let rect = Rect::from_origin(target.x, target.y, target.width, target.height);
        if let Some(other) = rects.iter().find(|existing| existing.intersects(&rect)) {
            let _ = other;
            return Err(format!("「{}」的新位置与其他显示器重叠。", name));
        }
        rects.push(rect);
    }

    Ok(rects)
}

/// Finds a free desktop position for a display that is being re-enabled.
///
/// The monitor is placed to the right of everything currently on the desktop,
/// aligned with the smallest top edge so the layout stays readable.
pub fn next_free_position(existing: &[Rect], width: u32, height: u32) -> (i32, i32) {
    if existing.is_empty() {
        return (0, 0);
    }
    let right = existing.iter().map(|rect| rect.right).max().unwrap_or(0);
    let top = existing.iter().map(|rect| rect.top).min().unwrap_or(0);
    // Guard against overflowing the coordinate range we accept elsewhere.
    let x = right.clamp(MIN_COORD as i64, MAX_COORD as i64) as i32;
    let y = top.clamp(MIN_COORD as i64, MAX_COORD as i64) as i32;
    let _ = (width, height);
    (x, y)
}

/// Checks a width/height/refresh triple before it reaches Win32.
pub fn validate_mode(width: u32, height: u32, refresh: u32) -> Result<(), String> {
    if !(MIN_WIDTH..=7680).contains(&width) || !(MIN_HEIGHT..=4320).contains(&height) {
        return Err("分辨率超出允许范围（最宽 7680，最高 4320）。".to_string());
    }
    if !(24..=1000).contains(&refresh) {
        return Err("刷新率超出允许范围（24–1000 Hz）。".to_string());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn target(name: &str, x: i32, y: i32) -> LayoutTarget {
        LayoutTarget {
            device_name: name.to_string(),
            x,
            y,
            width: 1920,
            height: 1080,
        }
    }

    #[test]
    fn side_by_side_layout_is_valid() {
        let rects = validate_layout(&[target("a", 0, 0), target("b", 1920, 0)])
            .expect("side by side layout should be accepted");
        assert_eq!(rects.len(), 2);
        assert!(!rects[0].intersects(&rects[1]));
    }

    #[test]
    fn touching_edges_are_not_an_overlap() {
        let left = Rect::from_origin(0, 0, 1920, 1080);
        let right = Rect::from_origin(1920, 0, 1920, 1080);
        let below = Rect::from_origin(0, 1080, 1920, 1080);
        assert!(!left.intersects(&right));
        assert!(!left.intersects(&below));
    }

    #[test]
    fn overlapping_layout_is_rejected() {
        let error = validate_layout(&[target("a", 0, 0), target("b", 100, 100)])
            .expect_err("overlapping layout must fail");
        assert!(error.contains("重叠"), "unexpected error: {error}");
    }

    #[test]
    fn duplicate_device_names_are_rejected() {
        let error = validate_layout(&[target("DISPLAY1", 0, 0), target("display1", 1920, 0)])
            .expect_err("duplicate device names must fail");
        assert!(error.contains("重复"), "unexpected error: {error}");
    }

    #[test]
    fn empty_and_oversized_layouts_are_rejected() {
        assert!(validate_layout(&[]).is_err());
        let targets: Vec<LayoutTarget> = (0..=MAX_DISPLAYS)
            .map(|index| target(&format!("display{index}"), index as i32 * 1920, 0))
            .collect();
        assert!(validate_layout(&targets).is_err());
    }

    #[test]
    fn out_of_range_coordinates_are_rejected() {
        assert!(validate_layout(&[target("a", MAX_COORD + 1, 0)]).is_err());
        assert!(validate_layout(&[target("a", 0, MIN_COORD - 1)]).is_err());
    }

    #[test]
    fn tiny_or_empty_names_are_rejected() {
        assert!(validate_layout(&[target("   ", 0, 0)]).is_err());
    }

    #[test]
    fn degenerate_resolution_is_rejected() {
        let broken = LayoutTarget {
            device_name: "a".to_string(),
            x: 0,
            y: 0,
            width: 0,
            height: 0,
        };
        assert!(validate_layout(&[broken]).is_err());
    }

    #[test]
    fn next_free_position_places_display_on_the_right() {
        let existing = [
            Rect::from_origin(0, 120, 1920, 1080),
            Rect::from_origin(1920, 0, 2560, 1440),
        ];
        assert_eq!(next_free_position(&existing, 1920, 1080), (4480, 0));
        assert_eq!(next_free_position(&[], 1920, 1080), (0, 0));
    }

    #[test]
    fn mode_validation_accepts_common_modes() {
        assert!(validate_mode(1920, 1080, 60).is_ok());
        assert!(validate_mode(3840, 2160, 144).is_ok());
        assert!(validate_mode(1280, 720, 24).is_ok());
    }

    #[test]
    fn mode_validation_rejects_impossible_modes() {
        assert!(validate_mode(320, 200, 60).is_err());
        assert!(validate_mode(1920, 1080, 1).is_err());
        assert!(validate_mode(1920, 1080, 2000).is_err());
        assert!(validate_mode(9000, 1080, 60).is_err());
    }
}
