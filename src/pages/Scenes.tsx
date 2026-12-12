import { useEffect, useState } from "react";
import { Aperture, Monitor, Play, Save, Trash2 } from "lucide-react";
import { api, errorText } from "../api";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { useDeadline } from "../hooks/useDeadline";
import type { Display, DisplayPosition, SceneDisplay, ScenePreset } from "../types";

const LEGACY_KEY = "display-hub-scenes";

type PreviousMode = {
  deviceName: string;
  model: string;
  width: number;
  height: number;
  refresh: number;
};

type PendingPreset = {
  name: string;
  previousModes: PreviousMode[];
  previousLayout: DisplayPosition[] | null;
  deadline: number;
};

type Props = {
  displays: Display[];
  onChanged: () => Promise<void>;
};

function parseResolution(resolution: string): [number, number] {
  const match = resolution.match(/(\d+)\s*[×x]\s*(\d+)/);
  return [Number(match?.[1] ?? 0), Number(match?.[2] ?? 0)];
}

function newId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function readLegacyPresets(): ScenePreset[] {
  try {
    const raw = localStorage.getItem(LEGACY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ScenePreset[];
    return Array.isArray(parsed) ? parsed.filter((item) => item && item.id && item.name) : [];
  } catch {
    return [];
  }
}

export function Scenes({ displays, onChanged }: Props) {
  const [presets, setPresets] = useState<ScenePreset[]>([]);
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState("");
  const [applying, setApplying] = useState(false);
  const [pending, setPending] = useState<PendingPreset | null>(null);
  const [naming, setNaming] = useState(false);
  const [draftName, setDraftName] = useState("我的显示方案");

  // Load from the app data store once, migrating presets that only exist in
  // the WebView's localStorage from earlier versions.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const stored = await api.loadScenes();
        if (cancelled) return;
        if (stored.length === 0) {
          const migrated = readLegacyPresets();
          if (migrated.length > 0) {
            setPresets(migrated);
            await api.saveScenes(migrated);
            localStorage.removeItem(LEGACY_KEY);
            setMessage(`已从旧版本迁移 ${migrated.length} 个场景预设。`);
          }
        } else {
          setPresets(stored);
        }
      } catch (error) {
        if (!cancelled) setMessage("读取本机场景失败：" + errorText(error));
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function persist(next: ScenePreset[]) {
    setPresets(next);
    try {
      await api.saveScenes(next);
      return true;
    } catch (error) {
      setMessage("保存场景失败：" + errorText(error));
      return false;
    }
  }

  async function saveCurrent() {
    if (displays.length === 0 || applying) {
      return;
    }
    const name = draftName.trim();
    if (!name) {
      setMessage("请先填写场景名称。");
      return;
    }

    const snapshot: SceneDisplay[] = [];
    for (const display of displays) {
      const [width, height] = parseResolution(display.resolution);
      const refresh = Number(display.refresh.match(/\d+/)?.[0] ?? 0);
      if (!width || !height || refresh < 24) {
        setMessage(`无法读取「${display.model}」的当前模式，已取消保存。`);
        return;
      }
      let brightness: number | undefined;
      try {
        const info = await api.getDisplayBrightness(display.name);
        const span = Math.max(info.maximum - info.minimum, 1);
        brightness = Math.round(((info.current - info.minimum) * 100) / span);
      } catch {
        brightness = undefined;
      }
      snapshot.push({
        deviceName: display.name,
        model: display.model,
        width,
        height,
        refresh,
        primary: display.primary,
        x: display.x,
        y: display.y,
        brightness,
      });
    }

    const preset: ScenePreset = {
      id: newId(),
      name,
      createdAt: Date.now(),
      displays: snapshot,
    };
    if (await persist([...presets, preset])) {
      setNaming(false);
      setDraftName("我的显示方案");
      setMessage(`已保存「${name}」：显示器模式、桌面布局与亮度。`);
    }
  }

  async function rollbackPreset(target: PendingPreset) {
    setPending(null);
    setApplying(true);
    setMessage("正在恢复场景应用前的显示配置…");
    const failures: string[] = [];
    for (const item of [...target.previousModes].reverse()) {
      try {
        await api.setDisplayMode(item.deviceName, item.width, item.height, item.refresh);
      } catch (error) {
        failures.push(`${item.model}：${errorText(error)}`);
      }
    }
    if (target.previousLayout) {
      try {
        await api.setDisplayLayout(target.previousLayout);
      } catch (error) {
        failures.push(`桌面布局：${errorText(error)}`);
      }
    }
    await onChanged();
    setApplying(false);
    setMessage(
      failures.length > 0
        ? "部分显示器自动恢复失败，请在 Windows 显示设置中检查：" + failures.join("；")
        : `已恢复「${target.name}」应用前的显示配置。`,
    );
  }

  const seconds = useDeadline(pending?.deadline ?? null, () => {
    if (pending) void rollbackPreset(pending);
  });

  async function applyPreset(preset: ScenePreset) {
    if (applying || pending) {
      return;
    }
    if (preset.displays.length === 0) {
      setMessage("这个场景没有可应用的显示器配置。");
      return;
    }

    const previousModes: PreviousMode[] = [];
    const missing: string[] = [];
    for (const item of preset.displays) {
      const current = displays.find((display) => display.name === item.deviceName);
      if (!current) {
        missing.push(item.model);
        continue;
      }
      const [width, height] = parseResolution(current.resolution);
      const refresh = Number(current.refresh.match(/\d+/)?.[0] ?? 0);
      if (!width || !height || refresh < 24) {
        setMessage(`无法可靠读取「${current.model}」的当前模式，已取消场景应用。`);
        return;
      }
      previousModes.push({ deviceName: current.name, model: current.model, width, height, refresh });
    }
    if (missing.length > 0) {
      setMessage(`无法应用：未检测到场景中的显示器「${missing.join("、")}」。`);
      return;
    }

    const previousLayout: DisplayPosition[] | null = displays.length
      ? displays.map((display) => ({ deviceName: display.name, x: display.x, y: display.y }))
      : null;

    setApplying(true);
    setMessage(`正在应用「${preset.name}」…`);
    try {
      for (const item of preset.displays) {
        await api.setDisplayMode(item.deviceName, item.width, item.height, item.refresh);
      }

      if (preset.displays.every((item) => item.x !== undefined && item.y !== undefined)) {
        await api.setDisplayLayout(
          preset.displays.map((item) => ({
            deviceName: item.deviceName,
            x: item.x as number,
            y: item.y as number,
          })),
        );
      }

      const primary = preset.displays.find((item) => item.primary);
      if (primary) {
        await api.setPrimaryDisplay(primary.deviceName);
      }

      for (const item of preset.displays) {
        if (item.brightness !== undefined) {
          try {
            await api.setDisplayBrightness(item.deviceName, item.brightness);
          } catch {
            // Brightness is best effort: a display without DDC/CI must not
            // abort the rest of the preset.
          }
        }
      }

      setPending({
        name: preset.name,
        previousModes,
        previousLayout,
        deadline: Date.now() + 15_000,
      });
      setMessage("请检查所有显示器画面是否正常。");
      await onChanged();
    } catch (error) {
      const failures: string[] = [];
      for (const item of [...previousModes].reverse()) {
        try {
          await api.setDisplayMode(item.deviceName, item.width, item.height, item.refresh);
        } catch (rollbackError) {
          failures.push(`${item.model}：${errorText(rollbackError)}`);
        }
      }
      setMessage(
        failures.length > 0
          ? "场景应用失败，且部分显示器恢复失败：" + failures.join("；")
          : "场景应用失败，已恢复原显示模式：" + errorText(error),
      );
      await onChanged();
    } finally {
      setApplying(false);
    }
  }

  return (
    <div className="scene-page">
      <div className="page-heading">
        <div>
          <h1>场景预设</h1>
          <p>保存和恢复常用的多显示器配置，包括桌面布局与亮度。</p>
        </div>
        <button
          type="button"
          className="refresh-button"
          onClick={() => setNaming(true)}
          disabled={displays.length === 0 || applying || naming}
        >
          <Save size={15} />
          保存当前配置
        </button>
      </div>

      <div className="notice">
        <Aperture size={16} />
        <span>
          预设保存在本机应用数据目录。应用后面板会显示 15 秒确认窗口，超时自动恢复显示模式与布局。
        </span>
      </div>

      {naming ? (
        <div className="scene-naming">
          <label>
            场景名称
            <input
              value={draftName}
              autoFocus
              maxLength={60}
              onChange={(event) => setDraftName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void saveCurrent();
                if (event.key === "Escape") setNaming(false);
              }}
            />
          </label>
          <button type="button" className="apply-button" onClick={() => void saveCurrent()}>
            保存
          </button>
          <button type="button" className="capability-action" onClick={() => setNaming(false)}>
            取消
          </button>
        </div>
      ) : null}

      {message ? <p className="scene-message">{message}</p> : null}

      {!ready ? (
        <div className="scene-empty">
          <Monitor size={30} />
          <strong>正在读取场景…</strong>
        </div>
      ) : presets.length === 0 ? (
        <div className="scene-empty">
          <Monitor size={30} />
          <strong>还没有场景预设</strong>
          <span>先调整显示器配置，再保存当前配置。</span>
        </div>
      ) : (
        <div className="scene-list">
          {presets.map((preset) => (
            <article className="scene-card" key={preset.id}>
              <div className="scene-card-top">
                <div className="scene-icon">
                  <Aperture size={20} />
                </div>
                <strong>{preset.name}</strong>
              </div>
              <div className="scene-device-list">
                {preset.displays.map((item) => (
                  <div key={item.deviceName}>
                    <span>
                      {item.model}
                      {item.primary ? " · 主屏幕" : ""}
                    </span>
                    <small>
                      {item.width} × {item.height} · {item.refresh} Hz
                      {item.brightness !== undefined ? ` · 亮度 ${item.brightness}%` : ""}
                    </small>
                  </div>
                ))}
              </div>
              <p className="scene-meta">
                {preset.displays.every((item) => item.x !== undefined && item.y !== undefined)
                  ? "包含桌面布局"
                  : "仅显示模式"}
                {preset.createdAt ? ` · ${new Date(preset.createdAt).toLocaleDateString()}` : ""}
              </p>
              <div className="scene-card-actions">
                <button
                  type="button"
                  className="secondary-action"
                  onClick={() => void applyPreset(preset)}
                  disabled={applying || pending !== null}
                >
                  <Play size={14} />
                  {applying ? "正在应用…" : "应用方案"}
                </button>
                <button
                  type="button"
                  className="scene-delete"
                  title="删除预设"
                  aria-label={`删除${preset.name}`}
                  disabled={applying}
                  onClick={() => void persist(presets.filter((item) => item.id !== preset.id))}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {pending ? (
        <ConfirmDialog
          icon={<Aperture size={22} />}
          title="确认场景配置"
          description={`「${pending.name}」的显示模式与布局已应用。请检查所有显示器画面是否正常。`}
          rows={[
            { label: "涉及设备", value: `${pending.previousModes.length} 台显示器` },
            {
              label: "恢复方式",
              value: pending.previousLayout ? "恢复原分辨率、刷新率与桌面位置" : "恢复各设备原分辨率与刷新率",
            },
          ]}
          countdown={seconds}
          secondaryLabel="恢复原配置"
          primaryLabel="保留此场景"
          onSecondary={() => void rollbackPreset(pending)}
          onPrimary={() => {
            setPending(null);
            setMessage(`已确认并保留「${pending.name}」场景配置。`);
          }}
          busy={applying}
        />
      ) : null}
    </div>
  );
}
