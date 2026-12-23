# openMibBrowser — SNMP Companion (VS Code)

在 VS Code / Cursor 等兼容编辑器中内嵌 openMibBrowser 的离线 SNMP 工具箱与知识库，共享桌面版与浏览器扩展的同一套数据。

## 功能

- **SNMP 知识库**：23 篇离线协议速查，覆盖报文/PDU/错误码、OID/MIB/SMI、BER 编码、SNMPv3 USM/VACM、Trap/Inform、常用 OID、安全加固与 net-snmp 命令。
- **知识小测验**：32 题，支持按分类与题量组卷、即时解析、成绩统计、错题回顾与知识点跳转。
- **37 套主题**：参考 openTypora 的 36 套配色与经典暖白主题，每套含浅色 / 深色版本，支持搜索与实时预览。
- **工具箱**：SNMPv3 口令生成、IPv4 子网计算、SNMP 巡检清单（本机持久化）。
- **两种入口**：活动栏 **SNMP Companion** 侧边栏视图，或命令面板执行 **openMibBrowser: 在编辑器标签中打开 SNMP Companion** 打开宽屏标签页。

## 安装

从 [GitHub Releases](https://github.com/dby321/openMibBrowser/releases/latest) 下载 `openmibrowser-vscode.vsix`：

1. 打开 VS Code 扩展面板 → 右上角 `…` → **Install from VSIX…**
2. 选择 `openmibrowser-vscode.vsix`
3. 点击活动栏的 **SNMP Companion** 图标，或在命令面板运行 `OpenMibBrowser: 在编辑器标签中打开 SNMP Companion`

> 需要 VS Code 1.80 或更高版本。完全离线可用；实时 UDP SNMP 查询、MIB 解析与 Trap 接收仍由原生桌面版提供。

## 构建

```bash
npm run build:vscode
```

构建脚本会同步 `companion/` 的共享数据与资源，并在 `release-assets/` 生成 `openmibrowser-vscode.vsix`。
