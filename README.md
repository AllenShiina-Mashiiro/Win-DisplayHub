# Win-DisplayHub

A Windows-first multi-monitor control center built with Tauri 2, React, TypeScript and Rust.

## Development

Prerequisites: Node.js LTS, Rust stable, Microsoft C++ Build Tools and WebView2.

```powershell
npm install
npm run tauri dev
```

## Current milestone

- [x] Tauri + React + TypeScript application scaffold
- [x] Display Hub dark dashboard UI
- [ ] Native Windows display enumeration and topology
- [ ] Refresh-rate and HDR information
- [ ] Brightness and DDC/CI controls
- [ ] Per-monitor display modes and safe disable/restore

Hardware controls will be enabled only when the operating system or monitor reports support.
