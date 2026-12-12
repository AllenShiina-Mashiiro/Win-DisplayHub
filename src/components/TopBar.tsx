import { CircleHelp, Moon, RefreshCw, Sun } from "lucide-react";

type Props = {
  title: string;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  onRefresh: () => void;
  refreshing: boolean;
  onShowHelp: () => void;
};

export function TopBar({ title, theme, onToggleTheme, onRefresh, refreshing, onShowHelp }: Props) {
  return (
    <header className="topbar">
      <div className="breadcrumb">
        工作台 <span>/</span> {title}
      </div>
      <div className="top-actions">
        <span className="connection">
          <span className="online-dot" />
          本地设备
        </span>
        <button
          type="button"
          className="icon-button theme-button"
          title={theme === "light" ? "切换到深色模式" : "切换到浅色模式"}
          aria-label="切换主题"
          onClick={onToggleTheme}
        >
          {theme === "light" ? <Moon size={17} /> : <Sun size={17} />}
        </button>
        <button type="button" className="icon-button" title="使用说明" aria-label="使用说明" onClick={onShowHelp}>
          <CircleHelp size={18} />
        </button>
        <button
          type="button"
          className="icon-button"
          title="刷新设备"
          aria-label="刷新设备"
          onClick={onRefresh}
          disabled={refreshing}
        >
          <RefreshCw size={17} />
        </button>
      </div>
    </header>
  );
}
