import { useEffect, useState } from "react";
import { Activity, Check, Monitor, RefreshCw, Settings2, Zap } from "lucide-react";
import { api, errorText } from "../api";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { LayoutCanvas } from "../components/LayoutCanvas";
import { useDeadline } from "../hooks/useDeadline";
import type { Display, DisplayCapabilities, DisplayDetails, DisplayPosition } from "../types";

type PendingLayout = {
  previous: DisplayPosition[];
  displayCount: number;
  deadline: number;
};

type Props = {
  displays: Display[];
  loading: boolean;
  loadError: string;
  onRefresh: () => Promise<void>;
  selectedId: number;
  onSelect: (id: number) => void;
  onChanged: () => Promise<void>;
  onOpenSettings: () => void;
};

export function Overview({
  displays,
  loading,
  loadError,
  onRefresh,
  selectedId,
  onSelect,
  onChanged,
  onOpenSettings,
}: Props) {
  const [draft, setDraft] = useState<Display[]>(displays);
  const [message, setMessage] = useState("拖动屏幕卡片即可调整位置；保存后同步到 Windows。");
  const [pending, setPending] = useState<PendingLayout | null>(null);
  const [saving, setSaving] = useState(false);
  const [details, setDetails] = useState<DisplayDetails | null>(null);
  const [detailsError, setDetailsError] = useState("");
  const [capabilities, setCapabilities] = useState<DisplayCapabilities | null>(null);
  const [primaryBusy, setPrimaryBusy] = useState(false);

  const selected = displays.find((display) => display.id === selectedId) ?? displays[0];

  useEffect(() => {
    setDraft(displays);
  }, [displays]);

  useEffect(() => {
    if (!selected) {
      setDetails(null);
      setCapabilities(null);
      return;
    }
    let cancelled = false;
    setDetails(null);
    setDetailsError("");
    setCapabilities(null);

    api
      .getDisplayDetails(selected.name)
      .then((value) => {
        if (!cancelled) setDetails(value);
      })
      .catch((error) => {
        if (!cancelled) setDetailsError(errorText(error));
      });

    api
      .getDisplayCapabilities(selected.name)
      .then((value) => {
        if (!cancelled) setCapabilities(value);
      })
      .catch(() => {
        if (!cancelled) setCapabilities(null);
      });

    return () => {
      cancelled = true;
    };
  }, [selected?.name]);

  async function rollbackLayout(target: PendingLayout) {
    setPending(null);
    setSaving(true);
    setMessage("正在恢复保存前的显示器位置…");
    try {
      await api.setDisplayLayout(target.previous);
      await onChanged();
      setMessage("已恢复保存前的 Windows 显示器布局。");
    } catch (error) {
      setMessage("自动恢复布局失败，请在 Windows 显示设置中手动调整：" + errorText(error));
    } finally {
      setSaving(false);
    }
  }

  const secondsLeft = useDeadline(pending?.deadline ?? null, () => {
    if (pending) void rollbackLayout(pending);
  });

  const moveDisplay = (id: number, position: { x: number; y: number }) => {
    setDraft((current) =>
      current.map((display) => (display.id === id ? { ...display, ...position } : display)),
    );
    setMessage("布局已调整，尚未写入 Windows。点击“保存布局”应用。");
  };

  async function saveLayout() {
    if (saving || pending || draft.length === 0) {
      return;
    }
    setSaving(true);
    setMessage("正在将布局写入 Windows 显示配置…");
    try {
      await api.setDisplayLayout(
        draft.map((display) => ({ deviceName: display.name, x: display.x, y: display.y })),
      );
      setPending({
        previous: displays.map((display) => ({ deviceName: display.name, x: display.x, y: display.y })),
        displayCount: draft.length,
        deadline: Date.now() + 15_000,
      });
      setMessage("请检查所有屏幕的位置是否符合预期。");
      await onChanged();
    } catch (error) {
      setMessage("应用布局失败：" + errorText(error));
    } finally {
      setSaving(false);
    }
  }

  async function makePrimary() {
    if (!selected || selected.primary || primaryBusy) {
      return;
    }
    setPrimaryBusy(true);
    try {
      await api.setPrimaryDisplay(selected.name);
      await onChanged();
      setMessage(`已将「${selected.model}」设为主显示器。`);
    } catch (error) {
      setMessage("设置主显示器失败：" + errorText(error));
    } finally {
      setPrimaryBusy(false);
    }
  }

  return (
    <div className="overview-content">
      <div className="page-heading">
        <div>
          <h1>显示器总览</h1>
          <p>管理你的显示设备、桌面布局与显示能力。</p>
        </div>
        <button type="button" className="refresh-button" onClick={() => void onRefresh()} disabled={loading}>
          <RefreshCw size={15} />
          {loading ? "正在检测…" : "刷新设备"}
        </button>
      </div>

      <div className="notice">
        <Zap size={16} />
        <span>
          {loadError
            ? `检测失败：${loadError}`
            : loading
              ? "正在读取 Windows 当前显示设备…"
              : `已从 Windows 检测到 ${displays.length} 台活动显示设备。显示信息以系统返回结果为准。`}
        </span>
      </div>

      <section className="section-block">
        <div className="section-title layout-section-title">
          <div>
            <h2>显示器布局</h2>
            <p>拖动显示器卡片调整相对位置，保存后同步到 Windows 桌面</p>
          </div>
          <div className="layout-actions">
            <button
              type="button"
              className="secondary-action"
              onClick={() => {
                setDraft(displays);
                setMessage("已恢复 Windows 当前布局。");
              }}
              disabled={saving}
            >
              还原
            </button>
            <button
              type="button"
              className="apply-button"
              onClick={() => void saveLayout()}
              disabled={saving || pending !== null || displays.length === 0}
            >
              {saving ? "正在保存…" : "保存布局"}
            </button>
          </div>
        </div>
        {displays.length === 0 ? (
          <div className="empty-state">未检测到活动显示器，无法编辑布局。</div>
        ) : (
          <LayoutCanvas
            displays={draft}
            selectedId={selectedId}
            onSelect={onSelect}
            onMove={moveDisplay}
            onReject={setMessage}
            disabled={saving}
          />
        )}
        <p className="layout-message">{message}</p>
      </section>

      <section className="section-block detail-section">
        <div className="section-title">
          <div>
            <h2>设备详情</h2>
            <p>{selected ? `显示器 ${selected.id} · ${selected.model}` : "尚无可用设备"}</p>
          </div>
          <button type="button" className="secondary-action small" onClick={onOpenSettings}>
            <Settings2 size={15} />
            显示设置
          </button>
        </div>

        {selected ? (
          <>
            <div className="detail-grid">
              <div className="detail-card identity-card">
                <div className="detail-icon">
                  <Monitor size={21} />
                </div>
                <div>
                  <span className="muted-label">设备型号</span>
                  <h3>{details?.friendlyName || selected.model}</h3>
                  <span className="subtext">
                    {details ? details.connector : selected.kind} · 已连接
                  </span>
                </div>
                {selected.primary && (
                  <span className="primary-pill">
                    <Check size={12} />
                    主屏幕
                  </span>
                )}
              </div>
              <div className="detail-card">
                <span className="muted-label">分辨率</span>
                <strong>{selected.resolution}</strong>
                <span className="subtext">桌面模式</span>
              </div>
              <div className="detail-card">
                <span className="muted-label">刷新率</span>
                <strong className="accent-value">{selected.refresh}</strong>
                <span className="subtext">活动信号模式</span>
              </div>
              <div className="detail-card">
                <span className="muted-label">显卡适配器</span>
                <strong className="gpu-value">{selected.gpu}</strong>
                <span className="subtext">图形输出设备</span>
              </div>
            </div>

            <div className="detail-grid secondary">
              <div className="detail-card">
                <span className="muted-label">连接方式</span>
                <strong>{details?.connector ?? "读取中…"}</strong>
                <span className="subtext">{detailsError ? "系统未返回连接信息" : "Windows 显示拓扑"}</span>
              </div>
              <div className="detail-card">
                <span className="muted-label">首选模式</span>
                <strong>
                  {details && details.preferredWidth > 0
                    ? `${details.preferredWidth} × ${details.preferredHeight}`
                    : "未知"}
                </strong>
                <span className="subtext">
                  {details && details.preferredRefresh > 0 ? `${details.preferredRefresh} Hz` : "显示器 EDID"}
                </span>
              </div>
              <div className="detail-card">
                <span className="muted-label">桌面坐标</span>
                <strong>
                  X {selected.x} · Y {selected.y}
                </strong>
                <span className="subtext">Windows 虚拟桌面原点</span>
              </div>
            </div>

            <div className="action-row">
              <button
                type="button"
                className="secondary-action"
                disabled={selected.primary || primaryBusy}
                onClick={() => void makePrimary()}
              >
                <Check size={15} />
                {selected.primary ? "当前为主屏幕" : primaryBusy ? "正在设置…" : "设为主屏幕"}
              </button>
              <button type="button" className="capability-action" onClick={onOpenSettings}>
                <Activity size={15} />
                亮度 / HDR / 输入源
              </button>
            </div>
          </>
        ) : (
          <div className="empty-state">选择一个已检测到的显示器以查看详情。</div>
        )}
      </section>

      <section className="section-block lower-grid">
        <div className="section-title">
          <div>
            <h2>显示能力</h2>
            <p>当前设备支持的显示特性</p>
          </div>
        </div>
        <div className="capability-row">
          <div>
            <Activity size={17} />
            <span>HDR 高动态范围</span>
          </div>
          <span className="capability-state">
            {details === null
              ? "正在检测"
              : details.hdrSupported
                ? `${details.hdrEnabled ? "已开启" : "已关闭"} · ${details.bitsPerColorChannel} 位色深`
                : "不支持 / 未知"}
          </span>
        </div>
        <div className="capability-row">
          <div>
            <Monitor size={17} />
            <span>连线类型</span>
          </div>
          <span className="capability-state">{details?.connector ?? "正在检测"}</span>
        </div>
        <div className="capability-row">
          <div>
            <Settings2 size={17} />
            <span>DDC/CI 硬件控制</span>
          </div>
          <span className="capability-state">
            {capabilities === null
              ? "正在检测"
              : capabilities.ddcCi
                ? `支持 · ${
                    [
                      capabilities.brightness && "亮度",
                      capabilities.contrast && "对比度",
                      capabilities.colorTemperature && "色温",
                    ]
                      .filter(Boolean)
                      .join("、") || "基础控制"
                  }`
                : "不支持或未开启"}
          </span>
        </div>
      </section>

      {pending ? (
        <ConfirmDialog
          icon={<Monitor size={22} />}
          title="确认显示器布局"
          description="Windows 已应用新的显示器位置。请确认所有屏幕排列和鼠标移动方向是否正常。"
          rows={[
            { label: "涉及设备", value: `${pending.displayCount} 台显示器` },
            { label: "自动恢复", value: "恢复保存前的桌面坐标" },
          ]}
          countdown={secondsLeft}
          secondaryLabel="恢复原布局"
          primaryLabel="保留此布局"
          onSecondary={() => void rollbackLayout(pending)}
          onPrimary={() => {
            setPending(null);
            setMessage("已确认并保留当前显示器布局。");
          }}
          busy={saving}
        />
      ) : null}
    </div>
  );
}
