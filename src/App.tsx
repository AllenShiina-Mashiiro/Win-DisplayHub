import { useEffect, useRef, useState, type DragEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Activity, Aperture, ArrowDownToLine, AudioWaveform, Check,
  ChevronDown, CircleHelp, Command, Gauge,
  LayoutDashboard, Monitor, Moon, MoreHorizontal, Power, RefreshCw,
  Settings2, SlidersHorizontal, Sun, Zap, Trash2, Play, Save
} from "lucide-react";

type DisplayMode = { width: number; height: number; refresh: number; current: boolean };
type DisplayCapabilities = { ddcCi: boolean; brightness: boolean; contrast: boolean; colorTemperature: boolean };
type HdrInfo = { supported: boolean; enabled: boolean; bitsPerColorChannel: number };
type PendingModeConfirmation = {
  token: number;
  deviceName: string;
  model: string;
  previous: { width: number; height: number; refresh: number };
  target: { width: number; height: number; refresh: number };
  deadline: number;
};

type PendingLayoutConfirmation = {
  previous: Array<{ deviceName: string; x: number; y: number }>;
  displayCount: number;
  deadline: number;
};

type Display = {
  id: number; name: string; model: string; resolution: string; refresh: string;
  gpu: string; primary: boolean; x: number; y: number; width: number; height: number;
  kind: string;
};

const navItems = [
  { label: "显示器总览", icon: LayoutDashboard },
  { label: "显示设置", icon: SlidersHorizontal },
  { label: "场景预设", icon: Aperture }
];

function GpuIcon() {
  return (
    <svg className="gpu-icon" width="19" height="19" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3" y="5" width="15" height="12" rx="1.8" stroke="currentColor" strokeWidth="1.6"/>
      <rect x="7" y="8" width="7" height="6" rx="1" stroke="currentColor" strokeWidth="1.4"/>
      <path d="M18 9h2v5h-2M6 17v2m4-2v2m4-2v2M3 8H1m2 4H1m17 5h2v-2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  );
}


type ScenePreset = {
  id: string;
  name: string;
  displays: Array<{ deviceName: string; model: string; width: number; height: number; refresh: number; primary: boolean }>;
};

type PendingPresetConfirmation = {
  token: number;
  name: string;
  primaryDeviceName?: string;
  previous: Array<{ deviceName: string; model: string; width: number; height: number; refresh: number }>;
  deadline: number;
};

function ScenePresets({ displays }: { displays: Display[] }) {
  const [presets, setPresets] = useState<ScenePreset[]>(() => {
    try { return JSON.parse(localStorage.getItem("display-hub-scenes") || "[]") as ScenePreset[]; }
    catch { return []; }
  });
  const [message, setMessage] = useState("");
  const [applying, setApplying] = useState(false);
  const [pendingPreset, setPendingPreset] = useState<PendingPresetConfirmation | null>(null);
  const [countdownNow, setCountdownNow] = useState(Date.now());

  useEffect(() => {
    try { localStorage.setItem("display-hub-scenes", JSON.stringify(presets)); }
    catch { setMessage("本机存储不可用，预设无法保存。"); }
  }, [presets]);

  const saveCurrent = () => {
    if (!displays.length) return;
    const name = window.prompt("为当前显示器配置命名：", "我的显示方案");
    if (!name?.trim()) return;
    const snapshot = displays.map(display => {
      const resolution = display.resolution.match(/(\d+)\s*[×x]\s*(\d+)/);
      const refresh = Number(display.refresh.match(/\d+/)?.[0] || 0);
      return {
        deviceName: display.name, model: display.model,
        width: Number(resolution?.[1] || 0), height: Number(resolution?.[2] || 0),
        refresh, primary: display.primary,
      };
    });
    setPresets(current => [...current, { id: Date.now().toString() + Math.random().toString(36).slice(2, 7), name: name.trim(), displays: snapshot }]);
    setMessage("已保存显示器、分辨率、刷新率和主屏幕配置。");
  };

  const rollbackPreset = async (pending: PendingPresetConfirmation) => {
    setPendingPreset(null);
    setApplying(true);
    setMessage("正在恢复场景应用前的显示模式…");
    const failures: string[] = [];
    for (const item of [...pending.previous].reverse()) {
      try {
        await invoke("set_display_mode", {
          deviceName: item.deviceName,
          width: item.width,
          height: item.height,
          refresh: item.refresh,
        });
      } catch (error) {
        failures.push(item.model + "：" + String(error));
      }
    }
    setApplying(false);
    if (failures.length) {
      setMessage("部分显示器自动恢复失败，请在 Windows 显示设置中检查：" + failures.join("；"));
    } else {
      setMessage("已恢复「" + pending.name + "」应用前的显示模式。");
    }
  };

  const confirmPreset = async () => {
    if (!pendingPreset) return;
    const pending = pendingPreset;
    setPendingPreset(null);
    setApplying(true);
    try {
      if (pending.primaryDeviceName) {
        await invoke("set_primary_display", { deviceName: pending.primaryDeviceName });
      }
      setMessage("已确认并保留「" + pending.name + "」场景配置。");
    } catch (error) {
      setMessage("显示模式已保留，但设置主显示器失败：" + String(error));
    } finally {
      setApplying(false);
    }
  };

  const applyPreset = async (preset: ScenePreset) => {
    if (applying || pendingPreset || !window.confirm("应用「" + preset.name + "」？所有目标显示器切换成功后，会有 15 秒确认时间；超时将恢复原模式。")) return;

    if (!preset.displays.length) {
      setMessage("这个场景没有可应用的显示器配置。");
      return;
    }
    const previous: PendingPresetConfirmation["previous"] = [];
    for (const item of preset.displays) {
      if (item.width < 640 || item.height < 480 || item.refresh < 24) {
        setMessage("预设中的显示模式参数无效，已取消应用。");
        return;
      }
      const current = displays.find(display => display.name === item.deviceName);
      if (!current) {
        setMessage("无法应用：未检测到预设中的显示器「" + item.model + "」。");
        return;
      }
      const resolution = current.resolution.match(/(\d+)\s*[×x]\s*(\d+)/);
      const refresh = Number(current.refresh.match(/\d+/)?.[0] || 0);
      const width = Number(resolution?.[1] || 0);
      const height = Number(resolution?.[2] || 0);
      if (!width || !height || refresh < 24) {
        setMessage("无法可靠读取「" + item.model + "」当前模式，已取消场景应用。");
        return;
      }
      previous.push({ deviceName: current.name, model: current.model, width, height, refresh });
    }

    setApplying(true);
    setMessage("正在应用场景显示模式…");
    try {
      for (const item of preset.displays) {
        if (item.width && item.height && item.refresh >= 24) {
          await invoke("set_display_mode", {
            deviceName: item.deviceName,
            width: item.width,
            height: item.height,
            refresh: item.refresh,
          });
        }
      }
      setPendingPreset({
        token: Date.now(),
        name: preset.name,
        primaryDeviceName: preset.displays.find(item => item.primary)?.deviceName,
        previous,
        deadline: Date.now() + 15000,
      });
      setCountdownNow(Date.now());
      setMessage("请检查所有显示器画面是否正常。");
    } catch (error) {
      const rollbackFailures: string[] = [];
      for (const item of [...previous].reverse()) {
        try {
          await invoke("set_display_mode", {
            deviceName: item.deviceName,
            width: item.width,
            height: item.height,
            refresh: item.refresh,
          });
        } catch (rollbackError) {
          rollbackFailures.push(item.model + "：" + String(rollbackError));
        }
      }
      setMessage(rollbackFailures.length
        ? "场景应用失败，且部分显示器恢复失败：" + rollbackFailures.join("；")
        : "场景应用失败，已恢复原显示模式：" + String(error));
    } finally {
      setApplying(false);
    }
  };

  useEffect(() => {
    if (!pendingPreset) return;
    const timeout = window.setTimeout(() => {
      void rollbackPreset(pendingPreset);
    }, Math.max(0, pendingPreset.deadline - Date.now()));
    const ticker = window.setInterval(() => setCountdownNow(Date.now()), 250);
    return () => {
      window.clearTimeout(timeout);
      window.clearInterval(ticker);
    };
  }, [pendingPreset]);

  return (
    <div className="scene-page">
      <div className="page-heading">
        <div><h1>场景预设</h1><p>保存和恢复常用的多显示器配置。</p></div>
        <button className="refresh-button" onClick={saveCurrent} disabled={!displays.length || applying}><Save size={15}/>保存当前配置</button>
      </div>
      <div className="notice"><Aperture size={16}/><span>预设保存在本机；当前包含显示器、分辨率、刷新率和主屏幕。亮度与厂商 OSD 模式暂未纳入。</span></div>
      {message && <p className="scene-message">{message}</p>}
      {!presets.length ? <div className="scene-empty"><Monitor size={30}/><strong>还没有场景预设</strong><span>先调整显示器配置，再保存当前配置。</span></div> :
        <div className="scene-list">{presets.map(preset => (
          <article className="scene-card" key={preset.id}>
            <div className="scene-card-top"><div className="scene-icon"><Aperture size={20}/></div><strong>{preset.name}</strong></div>
            <div className="scene-device-list">{preset.displays.map(item => (
              <div key={item.deviceName}><span>{item.model}{item.primary ? " · 主屏幕" : ""}</span><small>{item.width && item.height ? item.width + " × " + item.height + " · " + item.refresh + " Hz" : "显示模式未知"}</small></div>
            ))}</div>
            <div className="scene-card-actions">
              <button className="secondary-action" onClick={() => void applyPreset(preset)} disabled={applying}><Play size={14}/>{applying ? "正在应用…" : "应用方案"}</button>
              <button className="scene-delete" title="删除预设" aria-label={"删除" + preset.name} onClick={() => setPresets(current => current.filter(item => item.id !== preset.id))}><Trash2 size={16}/></button>
            </div>
          </article>
        ))}</div>}
      {pendingPreset && (
        <div className="mode-confirm-backdrop">
          <section className="mode-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="preset-confirm-title">
            <div className="mode-confirm-icon"><Aperture size={22}/></div>
            <h2 id="preset-confirm-title">确认场景配置</h2>
            <p>「{pendingPreset.name}」的显示模式已应用。请检查所有显示器画面是否正常。</p>
            <div className="mode-confirm-modes">
              <div><span>涉及设备</span><strong>{pendingPreset.previous.length} 台显示器</strong></div>
              <div><span>恢复方式</span><strong>自动恢复各设备原分辨率与刷新率</strong></div>
            </div>
            <div className="mode-confirm-countdown">若不确认，将在 <strong>{Math.max(0, Math.ceil((pendingPreset.deadline - countdownNow) / 1000))}</strong> 秒后自动恢复。</div>
            <div className="mode-confirm-actions">
              <button className="secondary-action" onClick={() => void rollbackPreset(pendingPreset)}>恢复原配置</button>
              <button className="apply-button" onClick={() => void confirmPreset()}>保留此场景</button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function App() {
  const [activeNav, setActiveNav] = useState("显示器总览");
  const [selectedId, setSelectedId] = useState(0);
  const [displays, setDisplays] = useState<Display[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [settingPrimary, setSettingPrimary] = useState(false);
  const [layoutDraft, setLayoutDraft] = useState<Display[]>([]);
  const [draggedDisplayId, setDraggedDisplayId] = useState<number | null>(null);
  const [layoutMessage, setLayoutMessage] = useState("拖动屏幕卡片即可调整位置；保存后同步到 Windows。");
  const [pendingLayout, setPendingLayout] = useState<PendingLayoutConfirmation | null>(null);
  const [savingLayout, setSavingLayout] = useState(false);
  const layoutCanvasRef = useRef<HTMLDivElement | null>(null);

  const refreshDisplays = async () => {
    setLoading(true);
    setLoadError("");
    try {
      const result = await invoke<Display[]>("get_displays");
      setDisplays(result);
      setSelectedId(current => result.some(item => item.id === current) ? current : (result[0]?.id ?? 0));
    } catch (error) {
      setLoadError(String(error));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void refreshDisplays(); }, []);
  useEffect(() => {
    setLayoutDraft(displays);
  }, [displays]);

  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    setBrightnessSupported(false);
    setBrightnessMessage("正在检测硬件亮度接口…");
    invoke<{ current: number; minimum: number; maximum: number }>("get_display_brightness", { deviceName: selected.name })
      .then(info => {
        if (cancelled) return;
        const span = Math.max(info.maximum - info.minimum, 1);
        setBrightnessRange({ min: 0, max: 100 });
        setBrightness(Math.round((info.current - info.minimum) * 100 / span));
        setBrightnessSupported(true);
        setBrightnessMessage("已连接显示器硬件亮度控制");
      })
      .catch(error => {
        if (cancelled) return;
        setBrightnessSupported(false);
        setBrightnessMessage(String(error));
      });
    return () => { cancelled = true; };
  }, [selectedId, displays]);

  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    setContrastSupported(false);
    setContrastMessage("正在检测硬件对比度接口…");
    invoke<{ current: number; minimum: number; maximum: number }>("get_display_contrast", { deviceName: selected.name })
      .then(info => {
        if (cancelled) return;
        const span = Math.max(info.maximum - info.minimum, 1);
        setContrast(Math.round((info.current - info.minimum) * 100 / span));
        setContrastSupported(true);
        setContrastMessage("已连接显示器硬件对比度控制");
      })
      .catch(error => {
        if (cancelled) return;
        setContrastSupported(false);
        setContrastMessage(String(error));
      });
    return () => { cancelled = true; };
  }, [selectedId, displays]);

  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    setDisplayModes([]);
    setModeMessage("正在读取可用显示模式…");
    invoke<DisplayMode[]>("get_display_modes", { deviceName: selected.name })
      .then(items => {
        if (cancelled) return;
        setDisplayModes(items);
        const current = items.find(item => item.current) ?? items[0];
        setSelectedModeKey(current ? `${current.width}x${current.height}@${current.refresh}` : "");
        setModeMessage(`检测到 ${items.length} 种可用模式`);
      })
      .catch(error => {
        if (!cancelled) setModeMessage(String(error));
      });
    return () => { cancelled = true; };
  }, [selectedId, displays]);

  const applyDisplayMode = async () => {
    if (!selected || !selectedModeKey || applyingMode || pendingMode) return;
    const [resolution, rate] = selectedModeKey.split("@");
    const [width, height] = resolution.split("x").map(Number);
    const refresh = Number(rate);
    const current = displayModes.find(item => item.current);
    const previous = current ?? {
      width: selected.width,
      height: selected.height,
      refresh: Number(selected.refresh.match(/\d+/)?.[0] || 0),
      current: true,
    };
    if (!previous.width || !previous.height || previous.refresh < 24) {
      setModeMessage("无法可靠读取当前显示模式，已取消切换以避免无法自动恢复。");
      return;
    }
    if (previous.width === width && previous.height === height && previous.refresh === refresh) {
      setModeMessage("所选模式已经是当前模式。");
      return;
    }
    if (!window.confirm(`即将把「${selected.model}」切换为 ${width} × ${height}、${refresh} Hz。切换成功后会有 15 秒确认时间；未确认将自动恢复为 ${previous.width} × ${previous.height}、${previous.refresh} Hz。`)) return;
    setApplyingMode(true);
    setModeMessage("正在测试并应用显示模式…");
    try {
      await invoke("set_display_mode", { deviceName: selected.name, width, height, refresh });
      setPendingMode({
        token: Date.now(),
        deviceName: selected.name,
        model: selected.model,
        previous: { width: previous.width, height: previous.height, refresh: previous.refresh },
        target: { width, height, refresh },
        deadline: Date.now() + 15000,
      });
      setCountdownNow(Date.now());
      setModeMessage("请确认新显示模式是否正常。");
    } catch (error) {
      setModeMessage("切换失败，原显示模式未更改：" + String(error));
    } finally {
      setApplyingMode(false);
    }
  };

  const rollbackDisplayMode = async (pending: PendingModeConfirmation) => {
    setPendingMode(null);
    setApplyingMode(true);
    setModeMessage("正在恢复原显示模式…");
    try {
      await invoke("set_display_mode", {
        deviceName: pending.deviceName,
        width: pending.previous.width,
        height: pending.previous.height,
        refresh: pending.previous.refresh,
      });
      await refreshDisplays();
      setModeMessage("已恢复原显示模式。");
    } catch (error) {
      setModeMessage("自动恢复失败，请在 Windows 设置中手动恢复原模式：" + String(error));
    } finally {
      setApplyingMode(false);
    }
  };

  const confirmDisplayMode = async () => {
    if (!pendingMode) return;
    setPendingMode(null);
    setModeMessage("已确认新显示模式。");
    await refreshDisplays();
  };

  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    invoke<DisplayCapabilities>("get_display_capabilities", { deviceName: selected.name })
      .then(value => { if (!cancelled) setDisplayCapabilities(value); })
      .catch(() => { if (!cancelled) setDisplayCapabilities({ ddcCi: false, brightness: false, contrast: false, colorTemperature: false }); });
    return () => { cancelled = true; };
  }, [selectedId, displays]);

  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    setHdrInfo(null);
    setHdrMessage("正在检测 HDR…");
    invoke<HdrInfo>("get_display_hdr", { deviceName: selected.name })
      .then(info => {
        if (cancelled) return;
        setHdrInfo(info);
        setHdrMessage(info.supported ? (info.bitsPerColorChannel + " 位色深") : "当前显示器或连接链路不支持 HDR");
      })
      .catch(error => { if (!cancelled) setHdrMessage(String(error)); });
    return () => { cancelled = true; };
  }, [selectedId, displays]);

  const toggleHdr = async () => {
    if (!selected || !hdrInfo?.supported || settingHdr) return;
    setSettingHdr(true);
    try {
      await invoke("set_display_hdr", { deviceName: selected.name, enabled: !hdrInfo.enabled });
      const updated = await invoke<HdrInfo>("get_display_hdr", { deviceName: selected.name });
      setHdrInfo(updated);
      setHdrMessage(updated.enabled ? "HDR 已开启" : "HDR 已关闭");
    } catch (error) {
      setHdrMessage(String(error));
    } finally {
      setSettingHdr(false);
    }
  };

  const applyBrightness = async () => {
    if (!selected || !brightnessSupported || applyingBrightness) return;
    setApplyingBrightness(true);
    try {
      await invoke("set_display_brightness", { deviceName: selected.name, percent: brightness });
      setBrightnessMessage("亮度已应用到显示器");
    } catch (error) {
      setBrightnessMessage(String(error));
    } finally {
      setApplyingBrightness(false);
    }
  };

  const applyContrast = async () => {
    if (!selected || !contrastSupported || applyingContrast) return;
    setApplyingContrast(true);
    try {
      await invoke("set_display_contrast", { deviceName: selected.name, percent: contrast });
      setContrastMessage("对比度已应用到显示器");
    } catch (error) {
      setContrastMessage(String(error));
    } finally {
      setApplyingContrast(false);
    }
  };

  const makePrimary = async () => {
    if (!selected || selected.primary || settingPrimary) return;
    const confirmed = window.confirm(`确定将「${selected.model}」设为主显示器吗？Windows 可能会调整桌面排列。`);
    if (!confirmed) return;
    setSettingPrimary(true);
    setActionError("");
    try {
      await invoke("set_primary_display", { deviceName: selected.name });
      await refreshDisplays();
    } catch (error) {
      setActionError(String(error));
    } finally {
      setSettingPrimary(false);
    }
  };
  const [brightness, setBrightness] = useState(50);
  const [brightnessRange, setBrightnessRange] = useState({ min: 0, max: 100 });
  const [brightnessSupported, setBrightnessSupported] = useState(false);
  const [brightnessMessage, setBrightnessMessage] = useState("正在检测硬件亮度接口…");
  const [applyingBrightness, setApplyingBrightness] = useState(false);
  const [contrast, setContrast] = useState(50);
  const [contrastSupported, setContrastSupported] = useState(false);
  const [contrastMessage, setContrastMessage] = useState("正在检测硬件对比度接口…");
  const [applyingContrast, setApplyingContrast] = useState(false);
  const [displayModes, setDisplayModes] = useState<DisplayMode[]>([]);
  const [selectedModeKey, setSelectedModeKey] = useState("");
  const [modeMessage, setModeMessage] = useState("正在读取可用显示模式…");
  const [applyingMode, setApplyingMode] = useState(false);
  const [pendingMode, setPendingMode] = useState<PendingModeConfirmation | null>(null);
  const [countdownNow, setCountdownNow] = useState(Date.now());
  const [displayCapabilities, setDisplayCapabilities] = useState<DisplayCapabilities | null>(null);
  const [hdrInfo, setHdrInfo] = useState<HdrInfo | null>(null);
  const [hdrMessage, setHdrMessage] = useState("正在检测 HDR…");
  const [settingHdr, setSettingHdr] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    try {
      return localStorage.getItem("display-hub-theme") === "dark" ? "dark" : "light";
    } catch {
      return "light";
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem("display-hub-theme", theme);
    } catch {
      // Theme still works for this session when storage is unavailable.
    }
  }, [theme]);

  useEffect(() => {
    if (!pendingMode) return;
    const remaining = Math.max(0, pendingMode.deadline - Date.now());
    const timeout = window.setTimeout(() => {
      void rollbackDisplayMode(pendingMode);
    }, remaining);
    const ticker = window.setInterval(() => setCountdownNow(Date.now()), 250);
    return () => {
      window.clearTimeout(timeout);
      window.clearInterval(ticker);
    };
  }, [pendingMode]);

  useEffect(() => {
    if (!pendingLayout) return;
    const timeout = window.setTimeout(() => {
      void rollbackDisplayLayout(pendingLayout);
    }, Math.max(0, pendingLayout.deadline - Date.now()));
    const ticker = window.setInterval(() => setCountdownNow(Date.now()), 250);
    return () => {
      window.clearTimeout(timeout);
      window.clearInterval(ticker);
    };
  }, [pendingLayout]);

  const selected = displays.find(d => d.id === selectedId) ?? displays[0];
  const layoutBounds = layoutDraft.reduce((bounds, display) => ({
    minX: Math.min(bounds.minX, display.x),
    minY: Math.min(bounds.minY, display.y),
    maxX: Math.max(bounds.maxX, display.x + Math.max(display.width, 1)),
    maxY: Math.max(bounds.maxY, display.y + Math.max(display.height, 1)),
  }), { minX: 0, minY: 0, maxX: 1, maxY: 1 });
  const layoutScale = Math.min(700 / Math.max(layoutBounds.maxX - layoutBounds.minX, 1), 170 / Math.max(layoutBounds.maxY - layoutBounds.minY, 1));
  const layoutWidth = (layoutBounds.maxX - layoutBounds.minX) * layoutScale;
  const layoutHeight = (layoutBounds.maxY - layoutBounds.minY) * layoutScale;

  const dropDisplay = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (draggedDisplayId === null || !layoutCanvasRef.current) return;
    const dragged = layoutDraft.find(item => item.id === draggedDisplayId);
    if (!dragged) return;
    const rect = layoutCanvasRef.current.getBoundingClientRect();
    const offsetX = (rect.width - layoutWidth) / 2;
    const offsetY = (rect.height - layoutHeight) / 2;
    const left = event.clientX - rect.left - (dragged.width * layoutScale) / 2;
    const top = event.clientY - rect.top - (dragged.height * layoutScale) / 2;
    const x = Math.round(layoutBounds.minX + (left - offsetX) / layoutScale);
    const y = Math.round(layoutBounds.minY + (top - offsetY) / layoutScale);
    const candidate = { ...dragged, x, y };
    const overlaps = layoutDraft.some(other => {
      if (other.id === dragged.id) return false;
      return candidate.x < other.x + other.width
        && candidate.x + candidate.width > other.x
        && candidate.y < other.y + other.height
        && candidate.y + candidate.height > other.y;
    });
    if (overlaps) {
      setLayoutMessage("位置无效：显示器不能互相重叠。");
      setDraggedDisplayId(null);
      return;
    }
    setLayoutDraft(current => current.map(item => item.id === dragged.id ? candidate : item));
    setLayoutMessage("布局已调整，尚未写入 Windows。点击“保存布局”应用。");
    setDraggedDisplayId(null);
  };

  const rollbackDisplayLayout = async (pending: PendingLayoutConfirmation) => {
    setPendingLayout(null);
    setSavingLayout(true);
    setLayoutMessage("正在恢复保存前的显示器位置…");
    try {
      await invoke("set_display_layout", { positions: pending.previous });
      await refreshDisplays();
      setLayoutMessage("已恢复保存前的 Windows 显示器布局。");
    } catch (error) {
      setLayoutMessage("自动恢复布局失败，请在 Windows 显示设置中手动调整：" + String(error));
    } finally {
      setSavingLayout(false);
    }
  };

  const confirmDisplayLayout = () => {
    setPendingLayout(null);
    setLayoutMessage("已确认并保留当前显示器布局。");
  };

  const saveDisplayLayout = async () => {
    if (savingLayout || pendingLayout || layoutDraft.length === 0) return;
    const overlaps = layoutDraft.some((item, index) => layoutDraft.slice(index + 1).some(other =>
      item.x < other.x + other.width
      && item.x + item.width > other.x
      && item.y < other.y + other.height
      && item.y + item.height > other.y
    ));
    if (overlaps) {
      setLayoutMessage("布局存在重叠，请先调整显示器位置。");
      return;
    }
    setSavingLayout(true);
    setLayoutMessage("正在将布局写入 Windows 显示配置…");
    try {
      await invoke("set_display_layout", {
        positions: layoutDraft.map(item => ({ deviceName: item.name, x: item.x, y: item.y })),
      });
      setPendingLayout({
        previous: displays.map(item => ({ deviceName: item.name, x: item.x, y: item.y })),
        displayCount: layoutDraft.length,
        deadline: Date.now() + 15000,
      });
      setCountdownNow(Date.now());
      await refreshDisplays();
      setLayoutMessage("请检查所有屏幕的位置是否符合预期。");
    } catch (error) {
      setLayoutMessage("应用布局失败：" + String(error));
    } finally {
      setSavingLayout(false);
    }
  };

  return (
    <main className="app-shell" data-theme={theme}>
      {pendingMode && (
        <div className="mode-confirm-backdrop">
          <section className="mode-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="mode-confirm-title">
            <div className="mode-confirm-icon"><Monitor size={22}/></div>
            <h2 id="mode-confirm-title">确认显示模式</h2>
            <p>「{pendingMode.model}」已切换到新模式。请检查画面是否清晰、位置是否正常。</p>
            <div className="mode-confirm-modes">
              <div><span>新模式</span><strong>{pendingMode.target.width} × {pendingMode.target.height} · {pendingMode.target.refresh} Hz</strong></div>
              <div><span>恢复模式</span><strong>{pendingMode.previous.width} × {pendingMode.previous.height} · {pendingMode.previous.refresh} Hz</strong></div>
            </div>
            <div className="mode-confirm-countdown">若不确认，将在 <strong>{Math.max(0, Math.ceil((pendingMode.deadline - countdownNow) / 1000))}</strong> 秒后自动恢复。</div>
            <div className="mode-confirm-actions">
              <button className="secondary-action" onClick={() => void rollbackDisplayMode(pendingMode)}>恢复原模式</button>
              <button className="apply-button" onClick={() => void confirmDisplayMode()}>保留此显示模式</button>
            </div>
          </section>
        </div>
      )}
      {pendingLayout && (
        <div className="mode-confirm-backdrop">
          <section className="mode-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="layout-confirm-title">
            <div className="mode-confirm-icon"><Monitor size={22}/></div>
            <h2 id="layout-confirm-title">确认显示器布局</h2>
            <p>Windows 已应用新的显示器位置。请确认所有屏幕排列和鼠标移动方向是否正常。</p>
            <div className="mode-confirm-modes">
              <div><span>涉及设备</span><strong>{pendingLayout.displayCount} 台显示器</strong></div>
              <div><span>自动恢复</span><strong>恢复保存前的桌面坐标</strong></div>
            </div>
            <div className="mode-confirm-countdown">若不确认，将在 <strong>{Math.max(0, Math.ceil((pendingLayout.deadline - countdownNow) / 1000))}</strong> 秒后自动恢复。</div>
            <div className="mode-confirm-actions">
              <button className="secondary-action" onClick={() => void rollbackDisplayLayout(pendingLayout)}>恢复原布局</button>
              <button className="apply-button" onClick={confirmDisplayLayout}>保留此布局</button>
            </div>
          </section>
        </div>
      )}
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark"><Monitor size={19}/></div><span>Display<span className="brand-light">Hub</span></span><span className="version">0.1</span></div>
        <div className="side-caption">工作区</div>
        <nav>{navItems.map(item => <button key={item.label} className={activeNav === item.label ? "nav-item active" : "nav-item"} onClick={() => setActiveNav(item.label)}><item.icon size={17}/>{item.label}{item.label === "显示器总览" && <span className="nav-dot"/>}</button>)}</nav>
        <div className="side-caption device-caption">已连接的显示器 <span>{displays.length.toString().padStart(2, "0")}</span></div>
        <div className="device-list">{displays.length === 0 ? <div className="empty-state">{loading ? "正在检测显示器…" : "未检测到活动显示器"}</div> : displays.map((d, index) => <button key={d.id} className={selectedId === d.id ? "device-link selected" : "device-link"} onClick={() => setSelectedId(d.id)}><span className="device-indicator"/><span>{d.model}</span>{d.primary && <span className="mini-primary">主</span>}</button>)}</div>
        <div className="sidebar-bottom"><div className="status-line"><span className="online-dot"/>系统运行正常</div><button className="nav-item"><Settings2 size={17}/>应用设置</button><div className="profile"><div className="avatar">A</div><div><strong>Display Hub</strong><small>Windows 控制中心</small></div><MoreHorizontal size={18}/></div></div>
      </aside>

      <section className="main-panel">
        <header className="topbar"><div className="breadcrumb">工作台 <span>/</span> {activeNav}</div><div className="top-actions"><span className="connection"><span className="online-dot"/>本地设备</span><button className="icon-button theme-button" title={theme === "light" ? "切换到深色模式" : "切换到浅色模式"} aria-label="切换主题" onClick={() => setTheme(theme === "light" ? "dark" : "light")}>{theme === "light" ? <Moon size={17}/> : <Sun size={17}/>}</button><button className="icon-button" title="帮助"><CircleHelp size={18}/></button><button className="icon-button" title="刷新设备" onClick={() => void refreshDisplays()}><RefreshCw size={17}/></button></div></header>
        <div className="content">
          {activeNav === "场景预设" && <ScenePresets displays={displays}/>}
          <div className="overview-content" style={{ display: activeNav === "场景预设" ? "none" : "block" }}>
          <div className="page-heading"><div><h1>显示器总览</h1><p>管理你的显示设备、画面参数与显示场景。</p></div><button className="refresh-button" onClick={() => void refreshDisplays()} disabled={loading}><RefreshCw size={15}/>{loading ? "正在检测…" : "刷新设备"}</button></div>
          <div className="notice"><Zap size={16}/><span>{loadError ? `检测失败：${loadError}` : loading ? "正在读取 Windows 当前显示设备…" : `已从 Windows 检测到 ${displays.length} 台活动显示设备。显示信息以系统返回结果为准。`}</span></div>

          <section className="section-block">
            <div className="section-title layout-section-title"><div><h2>显示器布局</h2><p>拖动显示器卡片调整相对位置，保存后同步到 Windows 桌面</p></div><div className="layout-actions"><button className="secondary-action" onClick={() => { setLayoutDraft(displays); setLayoutMessage("已恢复 Windows 当前布局。"); }} disabled={savingLayout}>还原</button><button className="apply-button" onClick={() => void saveDisplayLayout()} disabled={savingLayout || !!pendingLayout || !displays.length}>{savingLayout ? "正在保存…" : "保存布局"}</button></div></div>
            <div className="display-stage">
              <div className="display-canvas" ref={layoutCanvasRef} onDragOver={event => event.preventDefault()} onDrop={dropDisplay}>
                {layoutDraft.map(d => <button key={d.id} draggable={!savingLayout} onDragStart={() => { setDraggedDisplayId(d.id); setSelectedId(d.id); }} onDragEnd={() => setDraggedDisplayId(null)} onClick={() => setSelectedId(d.id)} className={(selectedId === d.id ? "monitor-card chosen" : "monitor-card") + (draggedDisplayId === d.id ? " dragging" : "")} style={{ left: `calc(50% - ${layoutWidth / 2}px + ${(d.x - layoutBounds.minX) * layoutScale}px)`, top: `calc(50% - ${layoutHeight / 2}px + ${(d.y - layoutBounds.minY) * layoutScale}px)`, width: `${Math.max(d.width * layoutScale, 75)}px`, height: `${Math.max(d.height * layoutScale, 88)}px` }}>
                  <div className="monitor-screen"><div className="screen-glow"/><Monitor size={30}/><strong>{d.id}</strong><span>{d.primary ? "主显示器" : d.kind}</span><small>{d.refresh}</small></div><div className="monitor-stand"/></button>)}
              </div>
              <div className="stage-footer"><span><i className="legend-dot primary-legend"/>主显示器</span><span><i className="legend-dot"/>扩展显示器</span><span className="stage-resolution">桌面坐标 · {layoutDraft.length} 台设备</span></div>
            </div>
            <p className="layout-message">{layoutMessage}</p>
          </section>

          <section className="section-block detail-section">
            <div className="section-title"><div><h2>设备详情</h2><p>{selected ? `显示器 ${selected.id} · ${selected.model}` : "尚无可用设备"}</p></div><button className="more-button"><MoreHorizontal size={19}/></button></div>
            {selected ? <><div className="detail-grid">
              <div className="detail-card identity-card"><div className="detail-icon"><Monitor size={21}/></div><div><span className="muted-label">设备型号</span><h3>{selected.model}</h3><span className="subtext">{selected.kind} · 已连接</span></div>{selected.primary && <span className="primary-pill"><Check size={12}/>主屏幕</span>}</div>
              <div className="detail-card"><span className="muted-label">分辨率</span><strong>{selected.resolution}</strong><span className="subtext">桌面模式</span></div>
              <div className="detail-card"><span className="muted-label">刷新率</span><strong className="accent-value">{selected.refresh}</strong><span className="subtext">活动信号模式</span></div>
              <div className="detail-card"><span className="muted-label">显卡适配器</span><strong className="gpu-value"><GpuIcon />{selected.gpu}</strong><span className="subtext">图形输出设备</span></div>
            </div>
            <div className="control-grid">
              <div className="control-card"><div className="control-heading"><div><Sun size={17}/><strong>亮度</strong></div><span>{brightness}%</span></div><input aria-label="亮度" type="range" min={brightnessRange.min} max={brightnessRange.max} value={brightness} disabled={!brightnessSupported} onChange={e => setBrightness(Number(e.target.value))}/><div className="range-labels"><span>0%</span><span>100%</span></div><div className="brightness-actions"><p className="control-footnote">{brightnessMessage}</p><button className="apply-button" disabled={!brightnessSupported || applyingBrightness} onClick={() => void applyBrightness()}>{applyingBrightness ? "正在应用…" : "应用亮度"}</button></div></div>
              <div className="control-card"><div className="control-heading"><div><Aperture size={17}/><strong>对比度</strong></div><span>{contrast}%</span></div><input aria-label="对比度" type="range" min="0" max="100" value={contrast} disabled={!contrastSupported} onChange={e => setContrast(Number(e.target.value))}/><div className="range-labels"><span>0%</span><span>100%</span></div><div className="brightness-actions"><p className="control-footnote">{contrastMessage}</p><button className="apply-button" disabled={!contrastSupported || applyingContrast} onClick={() => void applyContrast()}>{applyingContrast ? "正在应用…" : "应用对比度"}</button></div></div>
            </div>
            <div className="mode-settings">
              <div><strong>分辨率与刷新率</strong><p>{modeMessage}</p></div>
              <select aria-label="显示模式" value={selectedModeKey} onChange={event => setSelectedModeKey(event.target.value)} disabled={displayModes.length === 0 || applyingMode}>
                {displayModes.map(item => <option key={`${item.width}x${item.height}@${item.refresh}`} value={`${item.width}x${item.height}@${item.refresh}`}>{item.width} × {item.height} · {item.refresh} Hz{item.current ? "（当前）" : ""}</option>)}
              </select>
              <button className="apply-button" disabled={!selectedModeKey || applyingMode} onClick={() => void applyDisplayMode()}>{applyingMode ? "正在应用…" : "应用显示模式"}</button>
            </div>
            <div className="action-row"><button className="secondary-action" disabled={selected.primary || settingPrimary} onClick={() => void makePrimary()}><Check size={15}/>{selected.primary ? "当前为主屏幕" : settingPrimary ? "正在设置…" : "设为主屏幕"}</button><button className="danger-action" disabled><Power size={15}/>停用此显示器（开发中）</button><span>{actionError || "设置主屏幕将调用 Windows 显示配置接口。"}</span></div></> : <div className="empty-state">选择一个已检测到的显示器以查看详情。</div>}
          </section>

          <section className="section-block lower-grid">
            <div className="section-title"><div><h2>显示能力</h2><p>当前设备支持的显示特性</p></div></div>
            <div className="capability-row hdr-row"><div><Activity size={17}/><span>HDR 高动态范围</span><small>{hdrMessage}</small></div><span className="capability-state">{hdrInfo?.supported ? (hdrInfo.enabled ? "已开启" : "已关闭") : "不支持 / 未知"}</span><button className="capability-action" disabled={!hdrInfo?.supported || settingHdr} onClick={() => void toggleHdr()}>{settingHdr ? "设置中…" : hdrInfo?.enabled ? "关闭 HDR" : "开启 HDR"}</button></div>
            <div className="capability-row"><div><Gauge size={17}/><span>可变刷新率 VRR</span></div><span className="capability-state">等待检测</span></div>
            <div className="capability-row"><div><AudioWaveform size={17}/><span>DDC/CI 硬件控制</span></div><span className="capability-state">{displayCapabilities === null ? "正在检测" : displayCapabilities.ddcCi ? `支持 · ${[displayCapabilities.brightness && "亮度", displayCapabilities.contrast && "对比度", displayCapabilities.colorTemperature && "色温"].filter(Boolean).join("、") || "基础控制"}` : "不支持或未开启"}</span></div>
          </section>
          <footer className="footer"><span>Display Hub · 版本 0.1.0</span><span>多显示器管理</span></footer>
          </div>
        </div>
      </section>
    </main>
  );
}

export default App;
