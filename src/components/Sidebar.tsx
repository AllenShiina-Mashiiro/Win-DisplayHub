import { Aperture, LayoutDashboard, Monitor, Settings2, SlidersHorizontal } from "lucide-react";
import type { Display } from "../types";

export type NavKey = "overview" | "settings" | "scenes";

export const navItems: Array<{ key: NavKey; label: string; Icon: typeof Monitor }> = [
  { key: "overview", label: "显示器总览", Icon: LayoutDashboard },
  { key: "settings", label: "显示设置", Icon: SlidersHorizontal },
  { key: "scenes", label: "场景预设", Icon: Aperture },
];

type Props = {
  activeNav: NavKey;
  onNavigate: (key: NavKey) => void;
  displays: Display[];
  selectedId: number;
  onSelect: (id: number) => void;
  loading: boolean;
};

export function Sidebar({ activeNav, onNavigate, displays, selectedId, onSelect, loading }: Props) {
  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark">
          <Monitor size={19} />
        </div>
        <span>
          Display<span className="brand-light">Hub</span>
        </span>
        <span className="version">0.2</span>
      </div>

      <div className="side-caption">工作区</div>
      <nav>
        {navItems.map(({ key, label, Icon }) => (
          <button
            key={key}
            type="button"
            className={activeNav === key ? "nav-item active" : "nav-item"}
            onClick={() => onNavigate(key)}
          >
            <Icon size={17} />
            {label}
            {key === "overview" && <span className="nav-dot" />}
          </button>
        ))}
      </nav>

      <div className="side-caption device-caption">
        已连接的显示器 <span>{String(displays.length).padStart(2, "0")}</span>
      </div>
      <div className="device-list">
        {displays.length === 0 ? (
          <div className="empty-state">{loading ? "正在检测显示器…" : "未检测到活动显示器"}</div>
        ) : (
          displays.map((display) => (
            <button
              key={display.id}
              type="button"
              className={selectedId === display.id ? "device-link selected" : "device-link"}
              onClick={() => onSelect(display.id)}
              title={`${display.model} · ${display.resolution} · ${display.refresh}`}
            >
              <span className="device-indicator" />
              <span>{display.model}</span>
              {display.primary && <span className="mini-primary">主</span>}
            </button>
          ))
        )}
      </div>

      <div className="sidebar-bottom">
        <div className="status-line">
          <span className="online-dot" />
          系统运行正常
        </div>
        <button type="button" className="nav-item" onClick={() => onNavigate("settings")}>
          <Settings2 size={17} />
          应用设置
        </button>
        <div className="profile">
          <div className="avatar">A</div>
          <div>
            <strong>Display Hub</strong>
            <small>Windows 控制中心</small>
          </div>
        </div>
      </div>
    </aside>
  );
}
