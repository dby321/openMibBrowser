# openMibBrowser

轻量开源 SNMP MIB 浏览器，基于 [Tauri v2](https://v2.tauri.app/) 构建。加载 MIB 文件、浏览 OID 树、按名称或 OID 搜索，节点详情一目了然。原生桌面应用，离线可用，启动即用。

## 功能

- 加载本地 `.mib` 文件，或直接粘贴 ASN.1 MIB 文本解析
- 树形浏览 OID 层级，内置标准 OID 根节点
- 按节点名称（大小写不敏感）或数字 OID 快速搜索
- 查看节点 SYNTAX / ACCESS / STATUS / 父节点 / Sub-ID / 描述
- 跨平台：Windows、macOS（Intel & Apple Silicon）、Linux
- MIT 开源

## 官网

**https://dby321.github.io/openMibBrowser/**

## 下载

从 GitHub Releases 下载对应平台的安装包：

**https://github.com/dby321/openMibBrowser/releases/latest**

- Windows：`.msi` 安装器、`.exe`（NSIS）
- macOS：Universal `.dmg`
- Linux：`.deb`、`.AppImage`

> 安装包未做代码签名，首次运行可能被系统提示，请选择「仍要打开」。

## 从源码运行

需要 Node.js、Rust 工具链；Windows 另需 WebView2 与 MSVC C++ 生成工具。

```bash
npm install
npm run tauri dev
```

## 构建安装包

```bash
npm run tauri build
```

产物位于 `src-tauri/target/release/bundle/`（`.msi` / `.exe` / `.dmg` / `.deb` / `.AppImage`）。

三平台自动构建与发布由 `.github/workflows/release.yml` 处理：推送 `v*` tag 时，GitHub Actions 矩阵构建三平台并发布到 Releases。

## 项目结构

- `src/`：Tauri 前端（原生 HTML/CSS/JS）
- `src-tauri/`：Rust 后端与 MIB 解析器
- `website/`：官网静态落地页
- `.github/workflows/release.yml`：跨平台发布工作流

## License

MIT