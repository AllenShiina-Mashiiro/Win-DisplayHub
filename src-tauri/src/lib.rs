//! Win-DisplayHub backend: Windows display control exposed to the React UI.
//!
//! The crate is split by concern:
//! - [`display`] enumeration, modes, layout and enable/disable
//! - [`topology`] display-config queries (HDR, connector type, preferred mode)
//! - [`ddc`] DDC/CI hardware control
//! - [`scenes`] persisted scene presets
//! - [`geometry`] pure layout validation shared by the UI-facing commands

mod ddc;
mod display;
mod geometry;
mod scenes;
mod store;
mod topology;
mod util;

use std::sync::{Mutex, MutexGuard};

/// Shared state used to serialise commands that change the desktop.
///
/// Switching modes or moving displays while another change is in flight is the
/// fastest way to end up with a half-applied topology, so every mutating
/// command takes this lock.
#[derive(Default)]
pub struct AppState {
    display_lock: Mutex<()>,
}

impl AppState {
    /// Acquires the desktop lock, recovering from a poisoned mutex.
    pub fn guard(&self) -> MutexGuard<'_, ()> {
        self.display_lock
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            display::get_displays,
            display::get_disabled_displays,
            display::set_display_enabled,
            display::get_display_modes,
            display::set_display_mode,
            display::set_primary_display,
            display::set_display_layout,
            topology::get_display_details,
            topology::get_display_hdr,
            topology::set_display_hdr,
            ddc::get_display_capabilities,
            ddc::get_display_brightness,
            ddc::set_display_brightness,
            ddc::get_display_contrast,
            ddc::set_display_contrast,
            ddc::get_display_input_source,
            ddc::set_display_input_source,
            scenes::load_scenes,
            scenes::save_scenes,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Display Hub");
}
