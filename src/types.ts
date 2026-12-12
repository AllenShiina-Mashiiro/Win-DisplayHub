/** Shared types for the Display Hub UI. Mirrors the Rust command payloads. */

/** One active display as reported by `get_displays`. */
export type Display = {
  id: number;
  name: string;
  model: string;
  resolution: string;
  refresh: string;
  gpu: string;
  primary: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  kind: string;
};

/** Rich information from the Windows display configuration API. */
export type DisplayDetails = {
  deviceName: string;
  friendlyName: string;
  connector: string;
  outputTechnology: number;
  hdrSupported: boolean;
  hdrEnabled: boolean;
  bitsPerColorChannel: number;
  preferredWidth: number;
  preferredHeight: number;
  preferredRefresh: number;
};

export type DisplayMode = {
  width: number;
  height: number;
  refresh: number;
  current: boolean;
};

export type DisplayCapabilities = {
  ddcCi: boolean;
  brightness: boolean;
  contrast: boolean;
  colorTemperature: boolean;
};

export type HdrInfo = {
  supported: boolean;
  enabled: boolean;
  bitsPerColorChannel: number;
};

export type BrightnessInfo = { current: number; minimum: number; maximum: number };
export type ContrastInfo = { current: number; minimum: number; maximum: number };

export type InputSourceOption = { value: number; label: string };
export type InputSourceInfo = {
  current: number;
  supported: InputSourceOption[];
  listSource: "capabilities" | "default";
};

export type DisplayPosition = { deviceName: string; x: number; y: number };

export type DisabledDisplay = {
  deviceName: string;
  model: string;
  width: number;
  height: number;
  refresh: number;
  x: number;
  y: number;
};

export type SceneDisplay = {
  deviceName: string;
  model: string;
  width: number;
  height: number;
  refresh: number;
  primary: boolean;
  x?: number;
  y?: number;
  brightness?: number;
  contrast?: number;
};

export type ScenePreset = {
  id: string;
  name: string;
  createdAt?: number;
  displays: SceneDisplay[];
};

/** A display mode expressed as numbers, used by confirm/rollback flows. */
export type Mode = { width: number; height: number; refresh: number };
