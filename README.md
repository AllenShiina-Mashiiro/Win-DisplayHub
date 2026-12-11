# Win-DisplayHub

Windows 多显示器管理工具，基于 Tauri 2、React、TypeScript 与 Rust。

## 已实现功能

- [x] Windows 活动显示器枚举
- [x] 显示器型号、分辨率、刷新率、显卡适配器与桌面坐标读取
- [x] 主显示器识别与切换
- [x] 拖动显示器卡片调整桌面相对位置，并写入 Windows 显示配置
- [x] 布局重叠检查、Windows 原生位置测试与失败回滚
- [x] 可用分辨率和刷新率枚举
- [x] 显示模式切换及 15 秒确认 / 超时恢复
- [x] DDC/CI 亮度和对比度读取、设置（以显示器和连接链路支持情况为准）
- [x] HDR 状态读取与切换
- [x] 本机场景预设：保存显示模式和主显示器，应用时支持确认与回滚
- [x] 浅色 / 深色主题

## 当前限制

- DDC/CI 功能取决于显示器 OSD 设置、线缆、转接器和显卡驱动；不支持时会显示具体错误。
- 布局应用使用 Windows 显示配置接口，实际结果仍需在不同显卡、多屏组合和 DPI 缩放环境下验证。
- 对比度和亮度暂不保证适用于内置笔记本屏幕。
- 显示器停用 / 恢复、系统托盘、开机启动、VRR 检测、色温和厂商专有 OSD 模式仍在开发计划中。

## 开发环境

需要 Node.js LTS、Rust stable、Microsoft C++ Build Tools 和 WebView2。

```powershell
npm install
npm run build
npm run tauri dev
```

## Windows 构建检查

GitHub Actions 会执行前端构建与 Tauri / Rust 后端检查。通过 CI 不代表已完成实际显示器硬件验证。
