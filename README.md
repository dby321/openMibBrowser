# openMibBrowser

轻量开源 SNMP MIB 浏览器与查询工具，基于 [Tauri v2](https://v2.tauri.app/) 构建。加载 MIB 文件、浏览 OID 树、按名称或 OID 搜索，执行 SNMP v1/v2c/v3 查询并接收 Trap。原生桌面应用，离线可用，启动即用。

## 功能

- **MIB 管理**：加载本地 `.mib` 文件或整个目录，支持拖拽文件/文件夹到窗口、最近路径快速重载（最多 8 条）、一键加载内置示例 MIB，也可以直接粘贴 ASN.1 MIB 文本解析；支持多模块管理、移除模块、清空与解析警告提示
- **快捷操作**：`Ctrl+O` 选择 MIB 文件、`Ctrl+Shift+O` 选择 MIB 目录、`Ctrl+F` 聚焦搜索、`Enter` / `Ctrl+Enter` 直接执行当前 SNMP 操作（GET/GETNEXT/GETBULK/WALK/SET；OID 输入框中 `Shift+Enter` 换行）、`Ctrl+1/2/3/4` 切换工作区
- **SNMP 知识库与小测验**：内置 23 篇离线速查，覆盖协议模型与版本、报文/PDU/错误码、OID/MIB/SMI 与 BER 编码、SNMPv3 USM/VACM 与排障、Trap/Inform、常用 OID、安全加固与 net-snmp 命令；支持分类筛选、全文搜索、展开折叠与点击复制。附带 32 题知识小测验：可按分类与题量组卷，即时解析、成绩统计、错题回顾，并可一键跳回对应知识点
- **OID 树浏览**：树形展示 OID 层级，内置标准 OID 根节点，支持全部展开 / 折叠
- **搜索与节点详情**：按节点名称（大小写不敏感）或数字 OID 搜索；查看 SYNTAX / ACCESS / STATUS / UNITS / INDEX / AUGMENTS / DEFVAL / OBJECTS / REFERENCE / 描述等完整信息
- **SNMP 查询**：支持 SNMP v1 / v2c / v3（USM：MD5 / SHA-1 / SHA-256 / SHA-512 认证，DES / AES-128 / AES-256 加密，Context 配置），提供 GET / GETNEXT / GETBULK / SET / WALK（可取消），结果可导出为 JSON / CSV
- **Trap 接收**：内置 SNMP v1 / v2c / v3 Trap 监听器，实时接收事件，支持社区过滤、详情查看、关键字过滤；每条上报均保留原始报文十六进制，支持一键复制 JSON / CSV 与导出 JSON / CSV
- **37 套主题**：参考 openTypora 的 36 套主题配色（默认、GitHub、羊皮纸、北欧、日光、樱花、海洋、森林、德古拉、东京夜、猫布奇诺、复古暖色、赛博朋克、蒸汽波等）并保留经典暖白主题，共 37 套；每套均含浅色 / 深色版本，支持浅色 / 深色 / 跟随系统模式、按名称搜索与实时预览
- **插件中心**：参考 openTypora 的插件市场设计，内置 SNMP 知识测验、SNMPv3 口令生成、IPv4 子网计算、SNMP 巡检清单以及 Trap / SUBTREE 多语言编码生成 6 个离线插件，支持搜索、分类筛选、安装启用 / 停用与独立工作区；编码插件可生成 Java / Python / Go / C# / Node.js / PHP 的网络管理端与对端模拟端代码
- **多端插件形态**：提供 Chrome / Edge Manifest V3 浏览器扩展、IntelliJ IDEA 插件（工具窗口内嵌 JCEF）与 VS Code 插件（活动栏视图 + 编辑器标签页），共享同一套离线 SNMP 知识库、32 题测验、37 套主题与工具箱；实时 UDP SNMP 查询、MIB 解析与 Trap 接收仍由原生桌面版提供
- **个性化与更新**：关于页面展示版本信息；支持从 GitHub Releases 检查更新；常用键盘快捷键
- **跨平台与响应式**：Windows、macOS（Intel & Apple Silicon）、Linux；应用窗口缩窄至移动端宽度时自动切换为单列滚动布局，官网同样适配手机屏幕
- **MIT 开源**

## 官网

**https://dby321.github.io/openMibBrowser/**

## 下载

从 GitHub Releases 下载对应平台的安装包：

**https://github.com/dby321/openMibBrowser/releases/latest**

- Windows：`.msi` 安装器、`.exe`（NSIS）
- macOS：Universal `.dmg`
- Linux：`.deb`、`.AppImage`
- 浏览器扩展（Chrome / Edge）：[`openmib-browser-extension.zip`](https://github.com/dby321/openMibBrowser/releases/latest/download/openmib-browser-extension.zip)
- IntelliJ IDEA 插件：[`openmibrowser-idea.zip`](https://github.com/dby321/openMibBrowser/releases/latest/download/openmibrowser-idea.zip)
- VS Code 插件：[`openmibrowser-vscode.vsix`](https://github.com/dby321/openMibBrowser/releases/latest/download/openmibrowser-vscode.vsix)

> 安装包未做代码签名，首次运行可能被系统提示，请选择「仍要打开」。

### 插件安装

- **浏览器扩展**：解压 `openmib-browser-extension.zip`，在 Chrome / Edge 打开 `chrome://extensions`（或 `edge://extensions`），开启「开发者模式」→「加载已解压的扩展程序」，点击工具栏图标即可打开离线 SNMP Companion。
- **IntelliJ IDEA 插件**：`Settings / Preferences → Plugins → ⚙ → Install Plugin from Disk…`，选择 `openmibrowser-idea.zip`，重启后点击右侧工具窗口栏的 **SNMP Guide**。需要启用内置的 Web Browser (JCEF) 插件，支持 IDEA 2023.1–2026.3。
- **VS Code 插件**：扩展面板右上角 `…` → **Install from VSIX…**，选择 `openmibrowser-vscode.vsix`；点击活动栏 **SNMP Companion** 图标，或在命令面板运行 `OpenMibBrowser: 在编辑器标签中打开 SNMP Companion`。支持 VS Code 1.80+。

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

三平台自动构建与发布由 `.github/workflows/release.yml` 处理：推送 `v*` tag 时，GitHub Actions 矩阵构建三平台并发布到 Releases，同时上传浏览器扩展、IDEA 插件与 VS Code 插件。

构建多端插件：

```bash
npm run build:companion   # 同步共享数据并打包浏览器扩展 zip 到 release-assets/
npm run build:idea        # 需要本机 IDEA 安装（可用 IDEA_HOME 指定），打包 IDEA 插件 zip
npm run build:vscode      # 打包 VS Code 插件 vsix 到 release-assets/
```

## 项目结构

- `src/`：Tauri 前端（原生 HTML/CSS/JS，无构建步骤），`src/js/` 按功能拆分模块
- `src-tauri/`：Rust 后端，包含 ASN.1 MIB 解析器、BER 编解码、SNMP v1/v2c/v3 客户端与 Trap 接收器
- `src-tauri/capabilities/`：Tauri v2 权限配置
- `companion/`：浏览器扩展与 IDEA / VS Code 插件共享的离线 Web 应用（Manifest V3）
- `idea-plugin/`：IntelliJ IDEA 插件源码与离线构建脚本
- `vscode-plugin/`：VS Code 插件源码与离线构建脚本
- `release-assets/`：随 Release 发布的浏览器扩展 zip、IDEA 插件 zip 与 VS Code 插件 vsix
- `scripts/`：构建辅助脚本
- `website/`：官网静态落地页
- `.github/workflows/release.yml`：跨平台发布工作流

## License

MIT
