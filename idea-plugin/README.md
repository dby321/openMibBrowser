# openMibBrowser IntelliJ IDEA Plugin

IntelliJ IDEA 工具窗口插件，使用 JCEF 内嵌 `companion/` 离线 Web 应用，提供 SNMP 知识库、32 题小测验、37 套主题与 SNMP 工具箱。

## 安装

从 GitHub Releases 下载 `openmibrowser-idea.zip`，在 IDEA 中通过 `Settings / Preferences → Plugins → ⚙ → Install Plugin from Disk…` 安装并重启；依赖内置的 **Web Browser (JCEF)** 插件。兼容 IDEA 2023.1–2026.3。

## 本地构建

无需联网或 Gradle，直接调用本机 IDEA 的 JBR 编译器将共享 Companion 资源打包进插件 jar：

```bash
# 自动查找本机 IDEA，或使用 IDEA_HOME / --idea 指定
npm run build:idea
# 或：node idea-plugin/build.mjs --idea "E:/IntelliJ IDEA 2026.3.1"
```

输出：`idea-plugin/build/openmibrowser-idea-<version>.jar` 与 `release-assets/openmibrowser-idea.zip`。
