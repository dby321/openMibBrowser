# openMibBrowser — 品牌重命名、跨平台打包与官网设计

日期：2026-12-21

## 意图与动机

现有项目 `mib-browser` 是一个基于 Tauri v2 的轻量 SNMP MIB 浏览器：加载 `.mib` 文件或粘贴 ASN.1 文本，解析为 OID 树，支持按名称/OID 搜索与节点详情查看。用户希望将其打造为对外发布的产品 **openMibBrowser**，包含三件事：

1. 全项目统一改名为 openMibBrowser；
2. 产出跨平台可分发安装包（本机 Windows + CI 生成 macOS/Linux）；
3. 制作项目官网（下载落地页）。

## 目标

- 所有用户可见名称与内部标识符统一为 openMibBrowser。
- 本机成功构建 Windows 安装包（`.msi` 与 `.exe`/NSIS）。
- 提供 GitHub Actions 工作流，在打 `v*` tag 时自动构建 Windows/macOS/Linux 三平台安装包并发布到 GitHub Releases。
- 在 `website/` 下产出一个静态单页官网：Hero、功能介绍、应用预览、三平台下载入口、快速开始、页脚。
- 官网下载链接指向 `https://github.com/dby321/openMibBrowser/releases/latest`（稳定地址，发新版不断链），而非带版本号的固定文件名。
- 用 AI 生成 openMibBrowser 品牌图标（Logo），替换应用默认图标并作为官网 favicon。

## 非目标

- 不改变 MIB 解析逻辑、命令接口或应用功能（解析器 `mib.rs` 保持原样）。
- 不做代码签名/公证（Apple Developer 账号、EV 证书需用户自备）。
- 不做自动更新系统。
- 不托管官网到真实域名/服务器（仅产出静态文件，部署方式留给使用者）。
- 不在本机生成 macOS/Linux 安装包（Tauri 的平台限制，交给 CI）。
- 不接入第三方统计、评论、账号系统。

## 约束

- Tauri v2；前端为纯静态 `src/`（无构建步骤，`frontendDist: "../src"`），官网放在独立目录，不干扰 Tauri 构建。
- 本机为 Windows + WebView2；Rust 工具链与 MSVC 生成工具正在安装中。
- macOS 构建需 macOS runner + Xcode；Linux 构建需 `webkit2gtk-4.1` 等系统库——均由 CI matrix 处理。
- 当前目录尚不是 Git 仓库；CI 与下载链接依赖用户后续推送到 GitHub。
- 仓库地址已确定：`dby321/openMibBrowser`（下载链接与 CI 均按此写入）。

## 方案（已与用户确认）

- **打包**：本机构建 Windows 安装包；同时提供 GitHub Actions 矩阵，云端产出三平台包并发布 Release。
- **官网**：静态单页「下载落地页」，纯 HTML/CSS/JS，无框架、无构建步骤。
- **视觉方向**：参考 dbx（Dropbox）与 motty，主打「克制、干净、轻快」。具体见下节。

## 视觉方向（用户指定参考：dbx + motty）

用户希望「尽量轻便好用」，视觉与交互都往轻量、克制靠拢，不做花哨堆砌。

- **主题**：浅色为主（参考 Dropbox 奶油白 `#f7f5f2` 页面底 + 白色卡片），文字用深墨 `#1e1919`；可选提供深色切换（motty 式浅/深切换），但浅色为默认。
- **强调色**：单一饱和蓝（参考 `#0061FE`）只用于主 CTA 与链接，不做装饰性滥用。
- **排版**：系统无衬线字体栈（Inter / system-ui 兜底），标题中等字重、递进清晰；正文 16px，行高 1.5+，大留白。
- **层次**：靠背景色差分区（奶油白 / 白 / 浅灰带），几乎不用阴影；圆角 12–16px。
- **真实感**：Hero 放大幅真实应用界面预览（CSS/SVG mockup），像 dbx 那样用产品本身说话。
- **轻快**：首屏即下载入口与一句话价值主张；少量、克制的滚动微动效；无外部重型依赖，加载快。
- **图标/Logo**：与上述风格一致——简洁、单色/双色、线条克制，适配浅色背景。

## 改名的具体内容（builder 按此执行）

| 位置 | 当前 | 改为 |
| --- | --- | --- |
| `package.json` `name` | `mib-browser` | `openmibbrowser` |
| `src-tauri/tauri.conf.json` `productName` | `mib-browser` | `openMibBrowser` |
| `src-tauri/tauri.conf.json` `identifier` | `com.example.mib-browser` | `com.openmibbrowser.desktop` |
| `src-tauri/Cargo.toml` `[package].name` | `mib-browser` | `open_mib_browser` |
| `src-tauri/Cargo.toml` `[lib].name` | `mib_browser_lib` | `open_mib_browser_lib` |
| `src-tauri/src/main.rs` | `mib_browser_lib::run()` | `open_mib_browser_lib::run()` |
| `src/index.html` `<title>`、`<h1>` | `MIB Browser` | `openMibBrowser` |
| 前端可见文案 | `MIB Browser` / `Lightweight SNMP MIB explorer` | `openMibBrowser` / `Lightweight open-source SNMP MIB explorer` |
| `src-tauri/icons/` | 默认占位图标 | 生成的 openMibBrowser 品牌图标（多尺寸 PNG + ICO + `.icns`） |
| `src-tauri/tauri.conf.json` `bundle.icon` | 现有图标列表 | 同步到新图标文件 |

`src-tauri/src/lib.rs`、`mib.rs` 内部逻辑不含品牌字符串，无需改动。`productName` 决定安装包与窗口标题。

## 交付物结构

```
openmibbrowser/                     (仓库根，当前工作目录)
├── src/                            (Tauri 前端，改名文案)
├── src-tauri/                      (Rust 后端，改名)
├── website/
│   ├── index.html                  (官网单页)
│   ├── style.css
│   └── main.js                     (交互：复制命令、平滑滚动等轻量脚本)
├── .github/workflows/release.yml   (三平台 CI 发布)
├── docs/superpowers/specs/...      (本文档)
├── package.json
└── README.md                       (可选：更新为 openMibBrowser 说明)
```

## 官网内容大纲

- **Hero**：产品名 openMibBrowser、副标题「轻量开源 SNMP MIB 浏览器」、主下载按钮、GitHub 链接。
- **功能**：加载本地 `.mib` 文件 / 粘贴 ASN.1 文本、OID 树形浏览、按名称或 OID 搜索、节点详情（SYNTAX / ACCESS / STATUS / 描述）、内置标准 OID 根、离线轻量。
- **应用预览**：用 CSS/SVG 绘制的应用窗口 mockup（当前无真实截图；真实截图需 GUI 运行并加载 MIB，故采用等比例界面示意）。
- **下载**：三张平台卡片（Windows `.msi`/`.exe`、macOS universal `.dmg`、Linux `.deb`/`.AppImage`），统一链接到 `https://github.com/dby321/openMibBrowser/releases/latest`（稳定地址，用户从 Release 资产页选对应平台；避免硬编码带版本号的资产名导致升级后断链）。
- **快速开始**：加载示例 MIB / 粘贴文本的步骤 + 源码运行命令。
- **页脚**：GitHub、License（默认 MIT）、版权。

## CI 发布工作流大纲

- 文件：`.github/workflows/release.yml`
- 触发：`push` 到 `v*` tag，以及 `workflow_dispatch` 手动触发。
- 权限：`contents: write`（创建 Release、上传资产）。
- 矩阵 `os`: `windows-latest`、`macos-latest`、`ubuntu-22.04`。
- 步骤：checkout → setup-node → `dtolnay/rust-toolchain@stable` → Linux 安装 `webkit2gtk-4.1`/`libayatana-appindicator3-dev`/`librsvg2-dev` → `npm ci` → `tauri-apps/tauri-action@v0`（`projectPath: src-tauri`，自动构建并上传三平台资产到 Release）。
- macOS 构建 universal 二进制（同时安装 `x86_64-apple-darwin` 与 `aarch64-apple-darwin` target，单个 `.dmg` 覆盖 Intel 与 Apple Silicon）；Windows/Linux 按各自 runner 默认架构。
- 在触发时校验 tag 版本与 `tauri.conf.json` 的 `version` 一致，不一致则失败，避免资产名与 tag 错配。
- macOS/Windows 无需额外系统依赖；签名与公证列为非目标，未签名包会有系统提示。

## 已确认的决定（无需再问）

- **GitHub 仓库**：`dby321/openMibBrowser`，下载链接与 CI 均按此写入。
- **下载链接策略**：指向稳定的 `releases/latest` 页面，而非带版本号的固定资产名。
- **macOS 架构**：构建 universal 二进制，Intel 与 Apple Silicon 均支持。
- **图标**：生成新品牌 Logo/图标，替换应用图标并作官网 favicon。
- **License**：默认按开源项目用 MIT。

## 留给使用者决定

- **官网部署**：仅产出静态文件，部署到 GitHub Pages 或自有服务器由使用者决定。
- **代码签名**：如后续需要，再单独配置证书与公证流程。

## builder 可自主拍板的事项

- 官网视觉风格：在上方「视觉方向」框架内自行设计具体配色、字体、布局（浅色克制、单一蓝强调、真实 UI 预览）。
- 是否提供深色切换：可选，做则参考 motty 的浅/深一键切换；默认浅色。
- 应用预览用 CSS/SVG mockup 而非真实截图。
- 下载平台资产的具体文件名按 Tauri 默认输出命名（如 `openMibBrowser_0.1.0_x64.msi`）。
- README 是否更新：若更新，保持简短。
- 图标的具体风格与配色：自行设计，简洁克制（建议与 MIB/网络/树形结构相关的图形），适配浅色背景。
