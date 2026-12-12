import { useEffect, useState } from "react";
import { CircleHelp } from "lucide-react";
import { Sidebar, navItems, type NavKey } from "./components/Sidebar";
import { TopBar } from "./components/TopBar";
import { useDisplays } from "./hooks/useDisplays";
import { Overview } from "./pages/Overview";
import { Scenes } from "./pages/Scenes";
import { Settings } from "./pages/Settings";

type Theme = "light" | "dark";

const THEME_KEY = "display-hub-theme";

function readTheme(): Theme {
  try {
    return localStorage.getItem(THEME_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

function HelpDialog({ onClose }: { onClose: () => void }) {
  return (
    <div className="mode-confirm-backdrop">
      <section className="mode-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="help-title">
        <div className="mode-confirm-icon">
          <CircleHelp size={22} />
        </div>
        <h2 id="help-title">使用说明</h2>
        <p>Display Hub 直接调用 Windows 显示配置接口，所有设置都在本机生效。</p>
        <ul className="help-list">
          <li>拖动总览页的显示器卡片可以调整桌面相对位置，保存后写入 Windows。</li>
          <li>切换分辨率、刷新率或布局后会出现 15 秒确认窗口，超时会自动恢复原配置。</li>
          <li>亮度、对比度与输入源依赖显示器的 DDC/CI，需要在显示器 OSD 中开启。</li>
          <li>场景预设保存在本机应用数据目录，可在重装 WebView 数据后继续使用。</li>
          <li>停用显示器后可在「显示设置 → 显示器电源」中重新启用。</li>
        </ul>
        <div className="mode-confirm-actions">
          <button type="button" className="apply-button" onClick={onClose}>
            知道了
          </button>
        </div>
      </section>
    </div>
  );
}

export default function App() {
  const [theme, setTheme] = useState<Theme>(readTheme);
  const [activeNav, setActiveNav] = useState<NavKey>("overview");
  const [helpOpen, setHelpOpen] = useState(false);
  const { displays, loading, error, refresh, selectedId, setSelectedId } = useDisplays();

  useEffect(() => {
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Theme still applies for this session when storage is unavailable.
    }
  }, [theme]);

  const title = navItems.find((item) => item.key === activeNav)?.label ?? "显示器总览";

  return (
    <main className="app-shell" data-theme={theme}>
      <Sidebar
        activeNav={activeNav}
        onNavigate={setActiveNav}
        displays={displays}
        selectedId={selectedId}
        onSelect={setSelectedId}
        loading={loading}
      />

      <section className="main-panel">
        <TopBar
          title={title}
          theme={theme}
          onToggleTheme={() => setTheme((current) => (current === "light" ? "dark" : "light"))}
          onRefresh={() => void refresh()}
          refreshing={loading}
          onShowHelp={() => setHelpOpen(true)}
        />

        <div className="content">
          {activeNav === "overview" ? (
            <Overview
              displays={displays}
              loading={loading}
              loadError={error}
              onRefresh={refresh}
              selectedId={selectedId}
              onSelect={setSelectedId}
              onChanged={refresh}
              onOpenSettings={() => setActiveNav("settings")}
            />
          ) : null}

          {activeNav === "settings" ? (
            <Settings
              displays={displays}
              selectedId={selectedId}
              onSelect={setSelectedId}
              onChanged={refresh}
            />
          ) : null}

          {activeNav === "scenes" ? <Scenes displays={displays} onChanged={refresh} /> : null}

          <footer className="footer">
            <span>Display Hub · 版本 0.2.0</span>
            <span>多显示器管理 · Tauri + Rust</span>
          </footer>
        </div>
      </section>

      {helpOpen ? <HelpDialog onClose={() => setHelpOpen(false)} /> : null}
    </main>
  );
}
