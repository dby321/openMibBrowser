# openMibBrowser

轻量开源 SNMP MIB 浏览器与查询工具，基于 [Tauri v2](https://v2.tauri.app/) 构建。加载 MIB 文件、浏览 OID 树、按名称或 OID 搜索，执行 SNMP v1/v2c/v3 查询并接收 Trap。原生桌面应用，离线可用，启动即用。

## 功能

- **MIB 管理**：加载本地 `.mib` 文件或整个目录，支持拖拽文件/文件夹到窗口、最近路径快速重载（最多 8 条）、一键加载内置示例 MIB，也可以直接粘贴 ASN.1 MIB 文本解析；支持多模块管理、移除模块、清空与解析警告提示
- **快捷操作**：`Ctrl+O` 选择 MIB 文件、`Ctrl+Shift+O` 选择 MIB 目录、`Ctrl+F` 聚焦搜索、`Ctrl+Enter` 执行 SNMP 查询、`Ctrl+1/2/3` 切换工作区
- **OID 树浏览**：树形展示 OID 层级，内置标准 OID 根节点，支持全部展开 / 折叠
- **搜索与节点详情**：按节点名称（大小写不敏感）或数字 OID 搜索；查看 SYNTAX / ACCESS / STATUS / UNITS / INDEX / AUGMENTS / DEFVAL / OBJECTS / REFERENCE / 描述等完整信息
- **SNMP 查询**：支持 SNMP v1 / v2c / v3（USM：MD5 / SHA-1 / SHA-256 / SHA-512 认证，DES / AES-128 / AES-256 加密，Context 配置），提供 GET / GETNEXT / GETBULK / SET / WALK（可取消），结果可导出为 JSON / CSV
- **Trap 接收**：内置 SNMP v1 / v2c / v3 Trap 监听器，实时接收事件，支持社区过滤、详情查看、关键字过滤与 JSON 导出
- **个性化与更新**：浅色 / 深色 / 跟随系统主题；关于页面展示版本信息；支持从 GitHub Releases 检查更新；常用键盘快捷键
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

- `src/`：Tauri 前端（原生 HTML/CSS/JS，无构建步骤），`src/js/` 按功能拆分模块
- `src-tauri/`：Rust 后端，包含 ASN.1 MIB 解析器、BER 编解码、SNMP v1/v2c/v3 客户端与 Trap 接收器
- `src-tauri/capabilities/`：Tauri v2 权限配置
- `website/`：官网静态落地页
- `.github/workflows/release.yml`：跨平台发布工作流

## License

MIT
