# Win-DisplayHub

Windows 多显示器管理工具，基于 Tauri 2、React、TypeScript 与 Rust。

界面使用 Windows 11 风格的中性配色，所有操作直接调用 Windows 显示配置接口（`ChangeDisplaySettingsEx` / `QueryDisplayConfig`）与显示器 DDC/CI 接口，不需要后台常驻服务。

## 已实现功能

- [x] Windows 活动显示器枚举（GDI 设备名、型号、分辨率、刷新率、显卡适配器、桌面坐标）
- [x] 显示器连线类型、EDID 型号与首选模式读取（`QueryDisplayConfig`）
- [x] 拖动显示器卡片调整桌面相对位置，保存后写入 Windows 桌面
- [x] 布局重叠检查、坐标范围校验、整批暂存后一次提交，失败自动回滚
- [x] 可用分辨率与刷新率枚举、显示模式切换
- [x] 主显示器切换
- [x] **显示器停用 / 恢复**：停用前保存模式，应用内可随时重新启用（自动放到桌面右侧空位）
- [x] DDC/CI 亮度、对比度读取与设置
- [x] **DDC/CI 输入源切换**：解析显示器能力字符串，列出真实支持的输入源
- [x] HDR 状态读取与切换、色深显示
- [x] 本机场景预设：保存显示模式、桌面布局与亮度，应用后确认或回滚
- [x] 浅色 / 深色主题、内置使用说明

## 安全机制

显示配置写错会导致黑屏或桌面错位，因此所有破坏性操作都有保护：

- 切换模式、应用布局、停用显示器、应用场景后都会弹出 **15 秒确认窗口**，超时自动恢复原配置。
- 停用显示器前先把恢复所需模式写入本机文件，即使途中崩溃也能重新启用。
- 布局在应用前用真实分辨率做重叠与范围校验，校验不通过时一台显示器都不会移动。
- Rust 侧用互斥锁串行化所有修改桌面状态的命令，避免两个操作交叉执行。
- 不允停用最后一台活动显示器。

## 目录结构

```text
src/
  App.tsx            应用外壳：侧栏、顶栏、主题、页面路由
  api.ts             Tauri 命令的类型化封装
  types.ts           与 Rust 载荷一致的类型定义
  lib/geometry.ts    布局预览的纯几何计算（含单元测试）
  hooks/             显示器列表与倒计时钩子
  components/        侧栏、顶栏、布局画布、确认对话框
  pages/             显示器总览 / 显示设置 / 场景预设

src-tauri/src/
  lib.rs             应用入口与命令注册
  display.rs         枚举、模式、布局、主屏、停用/启用
  topology.rs        QueryDisplayConfig：连线类型、HDR、首选模式
  ddc.rs             DDC/CI：亮度、对比度、输入源、能力字符串解析
  scenes.rs          场景预设校验与持久化
  store.rs           应用数据目录的 JSON 读写（原子写入）
  geometry.rs        布局校验与几何计算的纯 Rust 实现（含单元测试）
  util.rs            Win32 字符串与返回值转换
```

## 数据文件

场景预设与已停用显示器记录保存在 Tauri 应用数据目录：

```text
%APPDATA%\com.allenshiina.displayhub\scenes.json
%APPDATA%\com.allenshiina.displayhub\disabled-displays.json
```

旧版本保存在 WebView `localStorage` 的场景预设会在首次启动时自动迁移。

## 开发环境

需要 Node.js LTS、Rust stable、Microsoft C++ Build Tools 和 WebView2。

```powershell
npm install
npm run build
npm run tauri dev
```

## 测试

```powershell
npm test                                        # 前端几何计算测试（node:test）
cargo test --manifest-path src-tauri/Cargo.toml # Rust 单元测试
npm run build                                   # TypeScript 类型检查 + 前端构建
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets
```

## Windows 构建检查

GitHub Actions 会依次执行前端类型检查、前端测试、前端构建、Rust 格式检查、Clippy、Rust 测试与 Tauri 后端检查。通过 CI 不代表已完成实际显示器硬件验证。

## 当前限制

- DDC/CI 功能取决于显示器 OSD 设置、线缆、转接器和显卡驱动；不支持时会显示具体错误。
- 输入源切换后，如果新输入没有信号，应用无法自动切回，需要用显示器 OSD 菜单恢复。
- 亮度、对比度、输入源依赖 MCCS 标准 VCP 码；厂商自定义实现可能不可用。
- 布局应用使用 Windows 显示配置接口，实际结果仍需在不同显卡、多屏组合和 DPI 缩放环境下验证。
- 系统托盘、开机启动、VRR 检测、色温与厂商专有 OSD 模式仍在开发计划中。
