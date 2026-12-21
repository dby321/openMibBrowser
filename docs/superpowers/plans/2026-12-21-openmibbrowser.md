# openMibBrowser Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将现有 Tauri v2 的 `mib-browser` 打造为对外发布的产品 openMibBrowser——统一品牌命名与新图标、产出本机 Windows 安装包与三平台 CI 发布工作流、并制作 dbx/motty 风格的静态官网。

**Architecture:** 三项工作彼此独立但都围绕同一品牌重命名：先改源码/配置中的品牌字符串（前端+后端），再生成新图标并接入 `tauri.conf.json`；CI 工作流与官网各自独立成文件，不改动应用运行逻辑。解析器 `mib.rs` 的命令接口保持原样。

**Tech Stack:** Tauri v2（Rust 后端 + 原生 HTML/CSS/JS 前端）、GitHub Actions、`tauri-apps/tauri-action@v0`、AI 图像生成（品牌图标）、静态站点（无框架）。

**Spec:** `docs/superpowers/specs/2026-12-21-openmibbrowser-design.md`

## Global Constraints

- 版本统一为 `0.1.0`（与设计文档、现有 `package.json`/`tauri.conf.json`/`Cargo.toml` 一致）。
- 产品名：`openMibBrowser`；bundle identifier：`com.openmibbrowser.desktop`；npm 包名：`openmibbrowser`；Rust crate：`open_mib_browser`，lib：`open_mib_browser_lib`。
- 仓库：`dby321/openMibBrowser`；下载链接统一指向 `https://github.com/dby321/openMibBrowser/releases/latest`（稳定地址，不写死带版本号的资产名）。
- 视觉：浅色为默认、奶油白 `#f7f5f2` 底 + 深墨 `#1e1919` 文字 + 单一蓝 `#0061FE` 仅用于 CTA/链接、大留白、几乎无阴影、圆角 12–16px、真实 UI 预览放大展示。
- 官网纯静态 HTML/CSS/JS，无构建步骤、无外部重型依赖；放在 `website/`，不干扰 Tauri 的 `frontendDist: "../src"`。
- macOS 构建 universal（Intel + Apple Silicon）；签名/公证与自动更新不在本次范围。
- 不改变 MIB 解析逻辑、Tauri 命令名与前端调用（解析器 `mib.rs` 不改动）。
- 当前目录不是 Git 仓库；如需提交由使用者自行初始化，plan 中 commit 步骤仅在有仓库时执行。

## Review Focus

- 品牌字符串残留：改名后任何 `MIB Browser` / `mib-browser` / `com.example.mib-browser` 的用户可见文案或标识符残留（含窗口标题、安装包、页面标题）。→ Task 2 用 grep 验证无残留。
- 图标引用失效：`bundle.icon` 数组指向的图标文件不存在，或新 Logo 未覆盖旧的占位 PNG/ICO，导致打包失败或品牌不一致。→ Task 3 验证图标文件存在且尺寸正确。
- 下载链接断链：官网下载按钮写成带版本号的固定文件名，升级后 404；或指向不存在的仓库。→ Task 3 验证链接为 `releases/latest` 稳定地址且仓库为 `dby321/openMibBrowser`。
- CI 三平台覆盖不全：macOS 只产 arm64、Linux 缺 `webkit2gtk-4.1` 依赖导致构建失败。→ Task 4 检查 matrix 与 macOS universal target、Linux 依赖安装步骤。
- tag 与版本错配：推送 `v1.2.0` tag 却产出 `0.1.0` 资产，官网链接与 Release 不一致。→ Task 4 加入版本一致性校验步骤。
- 官网在浏览器直接打开（非 Tauri 环境）时的表现：JS 不应依赖 Tauri IPC、所有链接可点击、响应式不破版。→ Task 3 用静态服务器打开人工核验。

---

### Task 1: 品牌重命名（前端 + 后端配置）

**Files:**
- Modify: `package.json`
- Modify: `src-tauri/tauri.conf.json`
- Modify: `src-tauri/Cargo.toml`
- Modify: `src-tauri/src/main.rs`
- Modify: `src/index.html`

**Interfaces:**
- Consumes: 现有源码中的品牌字符串。
- Produces: 全项目统一为 openMibBrowser 命名；Tauri 命令名（`load_mib_file`/`load_mib_text`/`get_tree`/`search_nodes`/`get_node_details`）保持不变，供前端 `@tauri-apps/api` 调用。

- [ ] **Step 1: 修改 `package.json` 的 `name`**

将 `"name": "mib-browser"` 改为 `"name": "openmibbrowser"`。保持 `scripts` 与 `devDependencies` 不变。

- [ ] **Step 2: 修改 `src-tauri/tauri.conf.json`**

将 `productName` 改为 `openMibBrowser`，`identifier` 改为 `com.openmibbrowser.desktop`。`build.frontendDist`、`app.windows`、`bundle.active/targets` 保持不变。`bundle.icon` 暂不改，留到 Task 3 图标替换后同步。

- [ ] **Step 3: 修改 `src-tauri/Cargo.toml`**

将 `[package].name` 改为 `open_mib_browser`，`[lib].name` 改为 `open_mib_browser_lib`。`version`/`edition`/`dependencies` 保持不变。

- [ ] **Step 4: 修改 `src-tauri/src/main.rs`**

将调用 `mib_browser_lib::run()` 改为 `open_mib_browser_lib::run()`。

- [ ] **Step 5: 修改 `src/index.html` 的用户可见文案**

将 `<title>MIB Browser</title>` 改为 `<title>openMibBrowser</title>`，`<h1>MIB Browser</h1>` 改为 `<h1>openMibBrowser</h1>`，副标题改为 `Lightweight open-source SNMP MIB explorer`。

- [ ] **Step 6: 验证无品牌字符串残留**

Run:
```bash
grep -rn -E "MIB Browser|mib-browser|com\.example\.mib-browser|mib_browser_lib" src src-tauri/src src-tauri/Cargo.toml src-tauri/tauri.conf.json package.json
```
Expected: 无输出（README、docs、node_modules、package-lock 不在检查范围）。

- [ ] **Step 7: 提交（仅当处于 Git 仓库时）**

```bash
git add package.json src-tauri/tauri.conf.json src-tauri/Cargo.toml src-tauri/src/main.rs src/index.html
git commit -m "chore: rebrand to openMibBrowser"
```

---

### Task 2: 生成品牌图标并接入配置

**Files:**
- Create: `src-tauri/icons/` 下的新尺寸 PNG、ICO、ICNS（覆盖原有占位图）
- Create: `website/favicon.svg`（或 PNG，供官网 favicon）
- Modify: `src-tauri/tauri.conf.json`（`bundle.icon` 数组）

**Interfaces:**
- Consumes: 设计文档「视觉方向」——简洁、单色/双色、线条克制、与 MIB/树形结构相关、适配浅色背景。
- Produces: 一套尺寸齐全的 openMibBrowser 图标；`tauri.conf.json` 的 `bundle.icon` 指向存在的文件。

- [ ] **Step 1: 生成品牌 Logo 主图**

用图像生成工具生成一张 1024×1024 的品牌图标：主题为「MIB / OID 树形结构 / 网络节点」，简洁线条、单色（深墨 `#1e1919`）或双色（深墨 + 蓝 `#0061FE`），浅色背景，无文字，适合桌面应用图标。保存为 `src-tauri/icons/app-icon.png`。

- [ ] **Step 2: 用 Tauri CLI 生成各平台所需尺寸**

Run:
```bash
npm run tauri icon src-tauri/icons/app-icon.png
```
Expected: `src-tauri/icons/` 下生成 32x32.png、128x128.png、128x128@2x.png、icon.ico、icon.icns 等全套图标，无报错。

- [ ] **Step 3: 生成官网 favicon**

将主图或简化版导出为 `website/favicon.svg`（矢量、小尺寸清晰），供官网 `<link rel="icon">` 使用。

- [ ] **Step 4: 同步 `bundle.icon` 配置**

确认 `src-tauri/tauri.conf.json` 的 `bundle.icon` 数组包含 Tauri CLI 生成的所有图标文件（含 `icons/icon.icns`），且每个文件真实存在。

Run:
```bash
cd src-tauri && for f in icons/32x32.png icons/128x128.png icons/128x128@2x.png icons/icon.ico icons/icon.icns; do test -f "$f" && echo "OK $f" || echo "MISSING $f"; done
```
Expected: 全部 `OK`。

- [ ] **Step 5: 提交（仅当处于 Git 仓库时）**

```bash
git add src-tauri/icons website/favicon.svg src-tauri/tauri.conf.json
git commit -m "feat: add openMibBrowser brand icons"
```

---

### Task 3: 制作官网静态落地页

**Files:**
- Create: `website/index.html`
- Create: `website/style.css`
- Create: `website/main.js`

**Interfaces:**
- Consumes: 设计文档「官网内容大纲」与「视觉方向」；仓库地址 `dby321/openMibBrowser`。
- Produces: 可直接用静态服务器打开的单页官网，含 Hero、功能、应用预览、下载、快速开始、页脚。

- [ ] **Step 1: 编写 `website/index.html` 结构**

单页包含以下 section，语义化标签：
- `<header>`：Logo + 产品名 + 导航锚点（功能 / 下载 / 快速开始）+ GitHub 链接。
- `<section id="hero">`：产品名、一句话价值主张（「轻量开源 SNMP MIB 浏览器」）、主 CTA「下载 openMibBrowser」指向 `https://github.com/dby321/openMibBrowser/releases/latest`，右侧放应用预览 mockup。
- `<section id="features">`：功能卡片（加载本地 .mib / 粘贴 ASN.1、OID 树形浏览、按名称或 OID 搜索、节点详情、内置标准 OID 根、离线轻量）。
- `<section id="preview">`：应用预览 mockup（用 CSS/HTML 绘制窗口、工具栏、树、详情面板），仿照真实 `src/index.html` 的布局。
- `<section id="download">`：三张平台卡片（Windows `.msi`/`.exe`、macOS universal `.dmg`、Linux `.deb`/`.AppImage`），均链接到 `releases/latest`。
- `<section id="quickstart">`：加载示例 MIB / 粘贴文本的步骤 + 源码运行命令（`npm install` → `npm run tauri dev`）。
- `<footer>`：GitHub、MIT License、版权。

在 `<head>` 引入 `favicon.svg`、`style.css`，末尾引入 `main.js`。

- [ ] **Step 2: 编写 `website/style.css` 实现 dbx/motty 风格**

- CSS 变量定义：`--coconut: #f7f5f2`、`--coconut-200: #eee9e2`、`--ink: #1e1919`、`--blue: #0061FE`、`--radius: 12px`。
- 浅色主题为默认；正文 16px/1.5，标题中等字重；系统字体栈 `Inter, system-ui, sans-serif`。
- 内容最大宽度约 1150px 居中，section 间大留白（≥72px），靠背景色差分区，几乎无 `box-shadow`。
- 主 CTA 用蓝色药丸/圆角按钮；响应式（移动端单列、导航折叠）。
- 应用预览 mockup 用 CSS 绘制，窗口带浅色边框与圆角，内部工具栏/树/详情面板分区清晰。
- 可选深色切换（若实现，用 JS 切换 `data-theme` 属性并持久化到 localStorage，默认浅色）。

- [ ] **Step 3: 编写 `website/main.js`（轻量交互）**

- 平滑滚动锚点导航。
- 可选：深色/浅色切换按钮逻辑（默认浅色，状态存 localStorage）。
- 可选：快速开始命令块的「复制」按钮（用 `navigator.clipboard.writeText`）。
- 不引用任何 Tauri IPC；文件可直接在浏览器打开。

- [ ] **Step 4: 本地静态服务器打开核验**

Run:
```bash
cd website && python -m http.server 8080
```
在浏览器打开 `http://localhost:8080`，人工核验：首屏显示正常、三个下载按钮链接为 `releases/latest`、导航可用、移动端视口不破版、无 JS 报错（尤其非 Tauri 环境）。核验后停止服务器。

- [ ] **Step 5: 提交（仅当处于 Git 仓库时）**

```bash
git add website
git commit -m "feat: add openMibBrowser landing page"
```

---

### Task 4: 编写三平台 CI 发布工作流

**Files:**
- Create: `.github/workflows/release.yml`

**Interfaces:**
- Consumes: 仓库 `dby321/openMibBrowser`、版本 `0.1.0`、Tauri 项目结构 `src-tauri/`。
- Produces: 打 `v*` tag 时自动构建并发布 Windows/macOS(universal)/Linux 三平台安装包到 GitHub Releases。

- [ ] **Step 1: 编写 `release.yml` 基础结构与触发条件**

- `name: Release`
- `on`: `push.tags: ['v*']` 与 `workflow_dispatch`。
- `permissions.contents: write`。
- job `release`，`strategy.matrix.os: [windows-latest, macos-latest, ubuntu-22.04]`，`fail-fast: false`。
- `runs-on: ${{ matrix.os }}`。

- [ ] **Step 2: 加入版本一致性校验步骤**

在构建前加一步（bash，三平台通用）：读取 `src-tauri/tauri.conf.json` 的 `version`，与 `github.ref_name` 去掉前导 `v` 后的值比较，不一致则 `exit 1`。`workflow_dispatch` 手动触发时跳过校验。

- [ ] **Step 3: 加入环境准备步骤**

顺序：
1. `actions/checkout@v4`
2. `actions/setup-node@v4`（`node-version: 20`，`cache: npm`）
3. `dtolnay/rust-toolchain@stable`
4. Linux 专属步骤：`sudo apt-get update && sudo apt-get install -y webkit2gtk-4.1 libayatana-appindicator3-dev librsvg2-dev`
5. macOS universal 专属步骤：安装 `x86_64-apple-darwin` 与 `aarch64-apple-darwin` target（`rustup target add ...`），设置 `MACOSX_DEPLOYMENT_TARGET`。
6. `npm ci`

- [ ] **Step 4: 加入 Tauri 构建与发布步骤**

使用 `tauri-apps/tauri-action@v0`，`env.GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}`，`with`:
- `projectPath: src-tauri`
- `tagName: ${{ github.ref_name }}`
- `releaseName: openMibBrowser v__VERSION__`
- `releaseBody: 轻量开源 SNMP MIB 浏览器。从下方 Assets 选择对应平台安装包。`
- `releaseDraft: true`
- `prerelease: false`
- macOS 额外传 `args: --target aarch64-apple-darwin, x86_64-apple-darwin, universal-apple-darwin`（按 tauri-action 文档确认 universal 的正确写法）。

- [ ] **Step 5: 校验工作流 YAML 语法**

用本地 YAML 解析器检查语法（如 `python -c "import yaml,sys; yaml.safe_load(open('.github/workflows/release.yml'))"`；若未安装 PyYAML 则用 `npx --yes js-yaml .github/workflows/release.yml`）。Expected: 无解析错误。

- [ ] **Step 6: 提交（仅当处于 Git 仓库时）**

```bash
git add .github/workflows/release.yml
git commit -m "ci: add cross-platform release workflow"
```

---

### Task 5: 本机构建 Windows 安装包

**Files:**
- 产出: `src-tauri/target/release/bundle/msi/*.msi` 与 `src-tauri/target/release/bundle/nsis/*.exe`（构建生成，不提交）

**Interfaces:**
- Consumes: Task 1（重命名后 crate 名）、Task 2（新图标）、Task 3（官网）、Task 4（CI 配置）——本机构建验证整条链路可用。
- Produces: 可安装的 Windows `.msi` 与 `.exe`。

- [ ] **Step 1: 确认前置依赖就绪**

Run:
```bash
rustc --version && cargo --version && where cl.exe
```
Expected: 输出 Rust/cargo 版本与 `cl.exe` 路径。若 Rust 工具链仍未装好，等待 `rustup default stable` 完成；若 `cl.exe` 不存在，确认 VS Build Tools 已装（`C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools`）。

- [ ] **Step 2: 清理旧构建产物并重新构建**

Run:
```bash
cd /e/idea_workspace/mib-browser && npm run tauri build
```
Expected: 构建成功，`src-tauri/target/release/bundle/msi/` 下出现 `.msi`，`nsis/` 下出现 `.exe`。

- [ ] **Step 3: 验证安装包产物**

Run:
```bash
ls -lh src-tauri/target/release/bundle/msi/ src-tauri/target/release/bundle/nsis/
```
Expected: 列出非空安装包文件，文件名含 `openMibBrowser` 与 `0.1.0`。

- [ ] **Step 4: 冒烟测试（可选）**

双击安装 `.msi` 或用 NSIS `.exe` 安装后启动 openMibBrowser，确认窗口标题为 `openMibBrowser`、加载 `sample-mib.txt` 可解析出节点。若环境不允许 GUI 安装，跳过并记录。

---

### Task 6: 更新 README 与最终核验

**Files:**
- Create（若不存在）或 Modify: `README.md`

**Interfaces:**
- Consumes: 全项目已完成的重命名、图标、官网、CI、构建产物。
- Produces: 面向使用者的简短说明；最终一致性核验。

- [ ] **Step 1: 编写简短 README**

内容包含：项目简介（轻量开源 SNMP MIB 浏览器，Tauri 构建）、功能要点、下载入口（指向 `releases/latest`）、源码运行命令（`npm install` → `npm run tauri dev`）、构建命令（`npm run tauri build`）、License（MIT）。保持简短。

- [ ] **Step 2: 全项目品牌一致性核验**

Run:
```bash
grep -rn -E "MIB Browser|mib-browser|com\.example" README.md src src-tauri website .github package.json 2>/dev/null
```
Expected: 无输出（docs/ 设计文档中的历史描述除外）。

- [ ] **Step 3: 核验交付物清单**

Run:
```bash
ls -d README.md website .github/workflows/release.yml src-tauri/icons/icon.icns src-tauri/target/release/bundle/msi/*.msi 2>&1
```
Expected: 全部存在。

- [ ] **Step 4: 提交（仅当处于 Git 仓库时）**

```bash
git add README.md
git commit -m "docs: add openMibBrowser README"
```
