# openMibBrowser Companion

浏览器扩展（Chrome / Edge Manifest V3）、IntelliJ IDEA 插件与 VS Code 插件共用的离线 Web 应用，包含：

- **SNMP 知识库**：23 篇协议速查，分类筛选、全文搜索、点击复制 OID/代码
- **知识小测验**：32 题按分类与题量组卷，即时解析、成绩统计、错题回顾并可跳回知识点
- **37 套主题**：参考 openTypora 的 36 套主题配色与经典暖白主题，每套含浅色/深色版本
- **工具箱**：SNMPv3 口令生成、IPv4 子网计算、SNMP 巡检清单（本机保存）

浏览器/IDE 沙箱不能直接发送 UDP SNMP 报文，因此实时 MIB 解析、SNMP v1/v2c/v3 查询与 Trap 接收请使用原生桌面版。

## 浏览器扩展安装

1. 下载 `openmib-browser-extension.zip` 并解压。
2. 打开 `chrome://extensions`（或 `edge://extensions`），开启「开发者模式」。
3. 点击「加载已解压的扩展程序」，选择解压目录。
4. 点击工具栏中的 openMibBrowser 图标，在新标签页打开离线 Companion。

## IDEA 插件安装

1. 下载 `openmibrowser-idea.zip`（无需解压）。
2. IntelliJ IDEA：`Settings / Preferences → Plugins → ⚙ → Install Plugin from Disk…`，选择 zip 并重启。
3. 确保内置插件 **Web Browser (JCEF)** 已启用；点击右侧工具窗口栏的 **SNMP Guide**。
4. 支持 IDEA 2023.1–2026.3（since-build 231，until-build 263.*）。

## VS Code 插件安装

1. 下载 `openmibrowser-vscode.vsix`。
2. VS Code 扩展面板右上角 `…` → **Install from VSIX…**，选择该文件。
3. 点击活动栏 **SNMP Companion** 图标，或命令面板运行 `OpenMibBrowser: 在编辑器标签中打开 SNMP Companion`。
4. 支持 VS Code 1.80+。

## 本地开发

```bash
npm run build:companion   # 同步共享数据并打包 release-assets/openmib-browser-extension.zip
npm run build:vscode      # 打包 release-assets/openmibrowser-vscode.vsix
python3 -m http.server 8080 --directory companion   # 或直接打开 companion/app.html
```
