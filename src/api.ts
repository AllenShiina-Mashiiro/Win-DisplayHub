/** Typed wrappers around the Rust commands. */
import { invoke } from "@tauri-apps/api/core";
import type {
  BrightnessInfo,
  ContrastInfo,
  DisabledDisplay,
  Display,
  DisplayCapabilities,
  DisplayDetails,
  DisplayMode,
  DisplayPosition,
  HdrInfo,
  InputSourceInfo,
  ScenePreset,
} from "./types";

export const api = {
  getDisplays: () => invoke<Display[]>("get_displays"),
  getDisplayModes: (deviceName: string) => invoke<DisplayMode[]>("get_display_modes", { deviceName }),
  setDisplayMode: (deviceName: string, width: number, height: number, refresh: number) =>
    invoke<void>("set_display_mode", { deviceName, width, height, refresh }),
  setPrimaryDisplay: (deviceName: string) => invoke<void>("set_primary_display", { deviceName }),
  setDisplayLayout: (positions: DisplayPosition[]) =>
    invoke<void>("set_display_layout", { positions }),

  getDisplayDetails: (deviceName: string) =>
    invoke<DisplayDetails>("get_display_details", { deviceName }),
  getDisplayHdr: (deviceName: string) => invoke<HdrInfo>("get_display_hdr", { deviceName }),
  setDisplayHdr: (deviceName: string, enabled: boolean) =>
    invoke<void>("set_display_hdr", { deviceName, enabled }),

  getDisplayCapabilities: (deviceName: string) =>
    invoke<DisplayCapabilities>("get_display_capabilities", { deviceName }),
  getDisplayBrightness: (deviceName: string) =>
    invoke<BrightnessInfo>("get_display_brightness", { deviceName }),
  setDisplayBrightness: (deviceName: string, percent: number) =>
    invoke<void>("set_display_brightness", { deviceName, percent }),
  getDisplayContrast: (deviceName: string) =>
    invoke<ContrastInfo>("get_display_contrast", { deviceName }),
  setDisplayContrast: (deviceName: string, percent: number) =>
    invoke<void>("set_display_contrast", { deviceName, percent }),
  getDisplayInputSource: (deviceName: string) =>
    invoke<InputSourceInfo>("get_display_input_source", { deviceName }),
  setDisplayInputSource: (deviceName: string, value: number) =>
    invoke<void>("set_display_input_source", { deviceName, value }),

  getDisabledDisplays: () => invoke<DisabledDisplay[]>("get_disabled_displays"),
  setDisplayEnabled: (deviceName: string, enabled: boolean) =>
    invoke<void>("set_display_enabled", { deviceName, enabled }),

  loadScenes: () => invoke<ScenePreset[]>("load_scenes"),
  saveScenes: (scenes: ScenePreset[]) => invoke<void>("save_scenes", { scenes }),
};

/** Turns a rejected command into a message that is safe to show in the UI. */
export function errorText(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  return String(error);
}
