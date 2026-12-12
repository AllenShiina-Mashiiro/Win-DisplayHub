import { useEffect, useState } from "react";
import {
  Aperture,
  Cable,
  Check,
  Monitor,
  MonitorOff,
  MonitorUp,
  RefreshCw,
  SlidersHorizontal,
  Sun,
} from "lucide-react";
import { api, errorText } from "../api";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { useDeadline } from "../hooks/useDeadline";
import type {
  DisabledDisplay,
  Display,
  DisplayMode,
  HdrInfo,
  InputSourceInfo,
  Mode,
} from "../types";

type PendingMode = {
  deviceName: string;
  model: string;
  previous: Mode;
  target: Mode;
  deadline: number;
};

type PendingPower = {
  deviceName: string;
  model: string;
  deadline: number;
};

type Props = {
  displays: Display[];
  selectedId: number;
  onSelect: (id: number) => void;
  onChanged: () => Promise<void>;
};

function percentOf(value: number, minimum: number, maximum: number) {
  const span = Math.max(maximum - minimum, 1);
  return Math.round(((value - minimum) * 100) / span);
}

export function Settings({ displays, selectedId, onSelect, onChanged }: Props) {
  const selected = displays.find((display) => display.id === selectedId) ?? displays[0];

  const [modes, setModes] = useState<DisplayMode[]>([]);
  const [modeKey, setModeKey] = useState("");
  const [modeMessage, setModeMessage] = useState("正在读取可用显示模式…");
  const [applyingMode, setApplyingMode] = useState(false);
  const [pendingMode, setPendingMode] = useState<PendingMode | null>(null);

  const [brightness, setBrightness] = useState(50);
  const [brightnessSupported, setBrightnessSupported] = useState(false);
  const [brightnessMessage, setBrightnessMessage] = useState("正在检测硬件亮度接口…");
  const [applyingBrightness, setApplyingBrightness] = useState(false);

  const [contrast, setContrast] = useState(50);
  const [contrastSupported, setContrastSupported] = useState(false);
  const [contrastMessage, setContrastMessage] = useState("正在检测硬件对比度接口…");
  const [applyingContrast, setApplyingContrast] = useState(false);

  const [hdr, setHdr] = useState<HdrInfo | null>(null);
  const [hdrMessage, setHdrMessage] = useState("正在检测 HDR…");
  const [hdrBusy, setHdrBusy] = useState(false);

  const [input, setInput] = useState<InputSourceInfo | null>(null);
  const [inputMessage, setInputMessage] = useState("正在读取输入源…");
  const [inputBusy, setInputBusy] = useState(false);
  const [pendingInput, setPendingInput] = useState<{ label: string; value: number } | null>(null);

  const [disabled, setDisabled] = useState<DisabledDisplay[]>([]);
  const [powerMessage, setPowerMessage] = useState("");
  const [powerBusy, setPowerBusy] = useState(false);
  const [pendingPower, setPendingPower] = useState<PendingPower | null>(null);

  const refreshDisabled = async () => {
    try {
      setDisabled(await api.getDisabledDisplays());
    } catch {
      setDisabled([]);
    }
  };

  useEffect(() => {
    void refreshDisabled();
  }, []);

  useEffect(() => {
    if (!selected) {
      setModes([]);
      setHdr(null);
      setInput(null);
      return;
    }
    let cancelled = false;
    const deviceName = selected.name;

    setModes([]);
    setModeMessage("正在读取可用显示模式…");
    api
      .getDisplayModes(deviceName)
      .then((items) => {
        if (cancelled) return;
        setModes(items);
        const current = items.find((item) => item.current) ?? items[0];
        setModeKey(current ? `${current.width}x${current.height}@${current.refresh}` : "");
        setModeMessage(`检测到 ${items.length} 种可用模式`);
      })
      .catch((error) => {
        if (!cancelled) setModeMessage(errorText(error));
      });

    setBrightnessSupported(false);
    setBrightnessMessage("正在检测硬件亮度接口…");
    api
      .getDisplayBrightness(deviceName)
      .then((info) => {
        if (cancelled) return;
        setBrightness(percentOf(info.current, info.minimum, info.maximum));
        setBrightnessSupported(true);
        setBrightnessMessage("已连接显示器硬件亮度控制");
      })
      .catch((error) => {
        if (!cancelled) {
          setBrightnessSupported(false);
          setBrightnessMessage(errorText(error));
        }
      });

    setContrastSupported(false);
    setContrastMessage("正在检测硬件对比度接口…");
    api
      .getDisplayContrast(deviceName)
      .then((info) => {
        if (cancelled) return;
        setContrast(percentOf(info.current, info.minimum, info.maximum));
        setContrastSupported(true);
        setContrastMessage("已连接显示器硬件对比度控制");
      })
      .catch((error) => {
        if (!cancelled) {
          setContrastSupported(false);
          setContrastMessage(errorText(error));
        }
      });

    setHdr(null);
    setHdrMessage("正在检测 HDR…");
    api
      .getDisplayHdr(deviceName)
      .then((info) => {
        if (cancelled) return;
        setHdr(info);
        setHdrMessage(
          info.supported ? `${info.bitsPerColorChannel} 位色深` : "当前显示器或连接链路不支持 HDR",
        );
      })
      .catch((error) => {
        if (!cancelled) setHdrMessage(errorText(error));
      });

    setInput(null);
    setInputMessage("正在读取输入源…");
    api
      .getDisplayInputSource(deviceName)
      .then((info) => {
        if (cancelled) return;
        setInput(info);
        setInputMessage(
          info.listSource === "capabilities"
            ? "输入源列表来自显示器 DDC/CI 能力"
            : "显示器未上报能力，按通用 MCCS 取值列出",
        );
      })
      .catch((error) => {
        if (!cancelled) setInputMessage(errorText(error));
      });

    return () => {
      cancelled = true;
    };
  }, [selected?.name]);

  async function rollbackMode(target: PendingMode) {
    setPendingMode(null);
    setApplyingMode(true);
    setModeMessage("正在恢复原显示模式…");
    try {
      await api.setDisplayMode(
        target.deviceName,
        target.previous.width,
        target.previous.height,
        target.previous.refresh,
      );
      await onChanged();
      setModeMessage("已恢复原显示模式。");
    } catch (error) {
      setModeMessage("自动恢复失败，请在 Windows 设置中手动恢复原模式：" + errorText(error));
    } finally {
      setApplyingMode(false);
    }
  }

  const modeSeconds = useDeadline(pendingMode?.deadline ?? null, () => {
    if (pendingMode) void rollbackMode(pendingMode);
  });

  async function applyMode() {
    if (!selected || !modeKey || applyingMode || pendingMode) {
      return;
    }
    const [resolution, rate] = modeKey.split("@");
    const [width, height] = resolution.split("x").map(Number);
    const refresh = Number(rate);
    const current = modes.find((item) => item.current) ?? {
      width: selected.width,
      height: selected.height,
      refresh: Number(selected.refresh.match(/\d+/)?.[0] ?? 0),
      current: true,
    };
    if (!current.width || !current.height || current.refresh < 24) {
      setModeMessage("无法可靠读取当前显示模式，已取消切换以避免无法自动恢复。");
      return;
    }
    if (current.width === width && current.height === height && current.refresh === refresh) {
      setModeMessage("所选模式已经是当前模式。");
      return;
    }

    setApplyingMode(true);
    setModeMessage("正在测试并应用显示模式…");
    try {
      await api.setDisplayMode(selected.name, width, height, refresh);
      setPendingMode({
        deviceName: selected.name,
        model: selected.model,
        previous: { width: current.width, height: current.height, refresh: current.refresh },
        target: { width, height, refresh },
        deadline: Date.now() + 15_000,
      });
      setModeMessage("请确认新显示模式是否正常。");
    } catch (error) {
      setModeMessage("切换失败，原显示模式未更改：" + errorText(error));
    } finally {
      setApplyingMode(false);
    }
  }

  async function toggleHdr() {
    if (!selected || !hdr?.supported || hdrBusy) {
      return;
    }
    setHdrBusy(true);
    try {
      await api.setDisplayHdr(selected.name, !hdr.enabled);
      const updated = await api.getDisplayHdr(selected.name);
      setHdr(updated);
      setHdrMessage(updated.enabled ? "HDR 已开启" : "HDR 已关闭");
    } catch (error) {
      setHdrMessage(errorText(error));
    } finally {
      setHdrBusy(false);
    }
  }

  async function applyBrightness() {
    if (!selected || !brightnessSupported || applyingBrightness) {
      return;
    }
    setApplyingBrightness(true);
    try {
      await api.setDisplayBrightness(selected.name, brightness);
      setBrightnessMessage("亮度已应用到显示器");
    } catch (error) {
      setBrightnessMessage(errorText(error));
    } finally {
      setApplyingBrightness(false);
    }
  }

  async function applyContrast() {
    if (!selected || !contrastSupported || applyingContrast) {
      return;
    }
    setApplyingContrast(true);
    try {
      await api.setDisplayContrast(selected.name, contrast);
      setContrastMessage("对比度已应用到显示器");
    } catch (error) {
      setContrastMessage(errorText(error));
    } finally {
      setApplyingContrast(false);
    }
  }

  async function switchInput(value: number) {
    if (!selected || inputBusy) {
      return;
    }
    setPendingInput(null);
    setInputBusy(true);
    setInputMessage("正在切换输入源…");
    try {
      await api.setDisplayInputSource(selected.name, value);
      const updated = await api.getDisplayInputSource(selected.name);
      setInput(updated);
      setInputMessage("已发送输入源切换指令；若画面未出现，请在显示器 OSD 中确认。");
    } catch (error) {
      setInputMessage(errorText(error));
    } finally {
      setInputBusy(false);
    }
  }

  async function rollbackPower(target: PendingPower) {
    setPendingPower(null);
    setPowerBusy(true);
    setPowerMessage(`正在重新启用「${target.model}」…`);
    try {
      await api.setDisplayEnabled(target.deviceName, true);
      await onChanged();
      await refreshDisabled();
      setPowerMessage(`已重新启用「${target.model}」。`);
    } catch (error) {
      setPowerMessage("自动恢复失败，请使用 Windows 显示设置重新启用：" + errorText(error));
    } finally {
      setPowerBusy(false);
    }
  }

  const powerSeconds = useDeadline(pendingPower?.deadline ?? null, () => {
    if (pendingPower) void rollbackPower(pendingPower);
  });

  async function disableDisplay() {
    if (!selected || powerBusy || pendingPower) {
      return;
    }
    if (displays.length <= 1) {
      setPowerMessage("不能停用最后一台活动显示器。");
      return;
    }
    setPowerBusy(true);
    setPowerMessage("正在停用显示器…");
    try {
      await api.setDisplayEnabled(selected.name, false);
      await onChanged();
      await refreshDisabled();
      setPendingPower({
        deviceName: selected.name,
        model: selected.model,
        deadline: Date.now() + 15_000,
      });
      setPowerMessage(`已停用「${selected.model}」。`);
    } catch (error) {
      setPowerMessage("停用失败：" + errorText(error));
    } finally {
      setPowerBusy(false);
    }
  }

  async function enableDisplay(item: DisabledDisplay) {
    if (powerBusy) {
      return;
    }
    setPowerBusy(true);
    setPowerMessage(`正在启用「${item.model}」…`);
    try {
      await api.setDisplayEnabled(item.deviceName, true);
      await onChanged();
      await refreshDisabled();
      setPowerMessage(`已启用「${item.model}」。`);
    } catch (error) {
      setPowerMessage("启用失败：" + errorText(error));
    } finally {
      setPowerBusy(false);
    }
  }

  if (!selected) {
    return (
      <div className="settings-page">
        <div className="page-heading">
          <div>
            <h1>显示设置</h1>
            <p>调整分辨率、刷新率、亮度与连接方式。</p>
          </div>
        </div>
        <div className="empty-state">尚未检测到可用显示器。</div>
      </div>
    );
  }

  const pendingInputLabel = pendingInput?.label ?? "";

  return (
    <div className="settings-page">
      <div className="page-heading">
        <div>
          <h1>显示设置</h1>
          <p>调整分辨率、刷新率、亮度、HDR 与输入源。所有变更都会在本机生效。</p>
        </div>
        <button type="button" className="refresh-button" onClick={() => void onChanged()}>
          <RefreshCw size={15} />
          重新读取
        </button>
      </div>

      <div className="display-picker">
        {displays.map((display) => (
          <button
            key={display.id}
            type="button"
            className={display.id === selected.id ? "picker-chip active" : "picker-chip"}
            onClick={() => onSelect(display.id)}
          >
            <Monitor size={15} />
            <span>{display.model}</span>
            <small>{display.resolution}</small>
            {display.primary && <em>主</em>}
          </button>
        ))}
      </div>

      <p className="scene-message">{modeMessage}</p>

      <section className="section-block settings-card">
        <div className="section-title">
          <div>
            <h2>分辨率与刷新率</h2>
            <p>{selected.model} · 当前 {selected.resolution} · {selected.refresh}</p>
          </div>
        </div>
        <div className="mode-settings">
          <div>
            <strong>可用显示模式</strong>
            <p>切换后需在 15 秒内确认，否则自动恢复。</p>
          </div>
          <select
            aria-label="显示模式"
            value={modeKey}
            onChange={(event) => setModeKey(event.target.value)}
            disabled={modes.length === 0 || applyingMode}
          >
            {modes.map((item) => (
              <option key={`${item.width}x${item.height}@${item.refresh}`} value={`${item.width}x${item.height}@${item.refresh}`}>
                {item.width} × {item.height} · {item.refresh} Hz{item.current ? "（当前）" : ""}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="apply-button"
            disabled={!modeKey || applyingMode || pendingMode !== null}
            onClick={() => void applyMode()}
          >
            {applyingMode ? "正在应用…" : "应用显示模式"}
          </button>
        </div>
      </section>

      <section className="settings-grid">
        <div className="control-card">
          <div className="control-heading">
            <div>
              <Sun size={17} />
              <strong>亮度</strong>
            </div>
            <span>{brightness}%</span>
          </div>
          <input
            aria-label="亮度"
            type="range"
            min={0}
            max={100}
            value={brightness}
            disabled={!brightnessSupported}
            onChange={(event) => setBrightness(Number(event.target.value))}
          />
          <div className="range-labels">
            <span>0%</span>
            <span>100%</span>
          </div>
          <div className="brightness-actions">
            <p className="control-footnote">{brightnessMessage}</p>
            <button
              type="button"
              className="apply-button"
              disabled={!brightnessSupported || applyingBrightness}
              onClick={() => void applyBrightness()}
            >
              {applyingBrightness ? "正在应用…" : "应用亮度"}
            </button>
          </div>
        </div>

        <div className="control-card">
          <div className="control-heading">
            <div>
              <SlidersHorizontal size={17} />
              <strong>对比度</strong>
            </div>
            <span>{contrast}%</span>
          </div>
          <input
            aria-label="对比度"
            type="range"
            min={0}
            max={100}
            value={contrast}
            disabled={!contrastSupported}
            onChange={(event) => setContrast(Number(event.target.value))}
          />
          <div className="range-labels">
            <span>0%</span>
            <span>100%</span>
          </div>
          <div className="brightness-actions">
            <p className="control-footnote">{contrastMessage}</p>
            <button
              type="button"
              className="apply-button"
              disabled={!contrastSupported || applyingContrast}
              onClick={() => void applyContrast()}
            >
              {applyingContrast ? "正在应用…" : "应用对比度"}
            </button>
          </div>
        </div>
      </section>

      <section className="section-block lower-grid">
        <div className="capability-row">
          <div className="capability-label">
            <Aperture size={17} />
            <div>
              <span>HDR 高动态范围</span>
              <small>{hdrMessage}</small>
            </div>
          </div>
          <span className="capability-state">
            {hdr === null ? "检测中" : hdr.supported ? (hdr.enabled ? "已开启" : "已关闭") : "不支持"}
          </span>
          <button
            type="button"
            className="capability-action"
            disabled={!hdr?.supported || hdrBusy}
            onClick={() => void toggleHdr()}
          >
            {hdrBusy ? "设置中…" : hdr?.enabled ? "关闭 HDR" : "开启 HDR"}
          </button>
        </div>

        <div className="capability-row">
          <div className="capability-label">
            <Cable size={17} />
            <div>
              <span>输入源</span>
              <small>{inputMessage}</small>
            </div>
          </div>
          <select
            aria-label="输入源"
            value={input?.current ?? ""}
            disabled={!input || inputBusy}
            onChange={(event) => {
              const value = Number(event.target.value);
              const option = input?.supported.find((item) => item.value === value);
              if (option) setPendingInput({ label: option.label, value: option.value });
            }}
          >
            {input === null ? (
              <option value="">正在读取…</option>
            ) : (
              input.supported.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                  {option.value === input.current ? "（当前）" : ""}
                </option>
              ))
            )}
          </select>
        </div>
      </section>

      <section className="section-block lower-grid">
        <div className="section-title">
          <div>
            <h2>显示器电源</h2>
            <p>停用后 Windows 会把该显示器从桌面移除，应用内可随时恢复。</p>
          </div>
        </div>
        <div className="power-row">
          <button
            type="button"
            className="danger-action"
            disabled={powerBusy || pendingPower !== null || displays.length <= 1}
            onClick={() => void disableDisplay()}
          >
            <MonitorOff size={15} />
            停用「{selected.model}」
          </button>
          <span className="control-footnote">{powerMessage || "停用适合临时关闭副屏，恢复时会自动放到桌面右侧。"}</span>
        </div>

        {disabled.length > 0 ? (
          <div className="disabled-list">
            <span className="muted-label">已停用的显示器</span>
            {disabled.map((item) => (
              <div className="disabled-item" key={item.deviceName}>
                <div>
                  <strong>{item.model}</strong>
                  <small>
                    {item.width} × {item.height} · {item.refresh} Hz
                  </small>
                </div>
                <button
                  type="button"
                  className="capability-action"
                  disabled={powerBusy}
                  onClick={() => void enableDisplay(item)}
                >
                  <MonitorUp size={15} />
                  重新启用
                </button>
              </div>
            ))}
          </div>
        ) : null}
      </section>

      {pendingMode ? (
        <ConfirmDialog
          icon={<Monitor size={22} />}
          title="确认显示模式"
          description={`「${pendingMode.model}」已切换到新模式。请检查画面是否清晰、位置是否正常。`}
          rows={[
            {
              label: "新模式",
              value: `${pendingMode.target.width} × ${pendingMode.target.height} · ${pendingMode.target.refresh} Hz`,
            },
            {
              label: "恢复模式",
              value: `${pendingMode.previous.width} × ${pendingMode.previous.height} · ${pendingMode.previous.refresh} Hz`,
            },
          ]}
          countdown={modeSeconds}
          secondaryLabel="恢复原模式"
          primaryLabel="保留此显示模式"
          onSecondary={() => void rollbackMode(pendingMode)}
          onPrimary={() => {
            setPendingMode(null);
            setModeMessage("已确认新显示模式。");
            void onChanged();
          }}
          busy={applyingMode}
        />
      ) : null}

      {pendingPower ? (
        <ConfirmDialog
          icon={<MonitorOff size={22} />}
          title="确认停用显示器"
          description={`「${pendingPower.model}」已从 Windows 桌面移除。请确认剩余屏幕工作正常。`}
          rows={[
            { label: "已停用", value: pendingPower.model },
            { label: "自动恢复", value: "15 秒后重新启用该显示器" },
          ]}
          countdown={powerSeconds}
          secondaryLabel="继续停用"
          primaryLabel="立即恢复"
          onSecondary={() => {
            setPendingPower(null);
            setPowerMessage("已确认停用该显示器，可在本页重新启用。");
          }}
          onPrimary={() => void rollbackPower(pendingPower)}
          busy={powerBusy}
        />
      ) : null}

      {pendingInput ? (
        <ConfirmDialog
          icon={<Cable size={22} />}
          title="切换输入源"
          description={`即将把「${selected.model}」切换到 ${pendingInputLabel}。切换后如果画面没有出现，请用显示器 OSD 菜单切回。`}
          rows={[{ label: "目标输入", value: pendingInputLabel }]}
          secondaryLabel="取消"
          primaryLabel="确认切换"
          onSecondary={() => setPendingInput(null)}
          onPrimary={() => void switchInput(pendingInput.value)}
          busy={inputBusy}
        />
      ) : null}

      <div className="settings-footer-note">
        <Check size={14} />
        显示设置通过 Windows 显示配置接口写入；亮度、对比度与输入源使用 DDC/CI，需要显示器 OSD 中开启对应选项。
      </div>
    </div>
  );
}
