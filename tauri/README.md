# Irio Windows · Tauri

React、TypeScript 和 Vite 前端位于 `src/`，Tauri 2 和 Rust 后端位于 `src-tauri/`。

## Windows 开发环境

- Node.js 22.12 或更高版本，附带 npm。
- Rust stable，使用 MSVC 工具链。x64 Windows 的目标为 `x86_64-pc-windows-msvc`。
- Visual Studio Build Tools 的 C++ 桌面开发工作负载，包含 MSVC 编译器和 Windows SDK。
- Microsoft Edge WebView2 Runtime。

## 从仓库根目录运行

```powershell
Set-Location ./tauri
npm ci
npm run tauri dev
```

桌面窗口显示 Rust 后端的连接状态和版本。运行 `npm run dev` 可在浏览器中预览 React 前端。运行 `npm run build` 可检查 TypeScript 并构建前端。
