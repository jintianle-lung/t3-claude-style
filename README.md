# ✦ T3 Claude Style

> **零侵入、零第三方依赖**的 [T3 Code](https://t3.codes) 实时前端美化插件（CDP 热注入，随时一键无痕还原）。
>
> *Zero-mod, zero-dependency live UI customization plugin for T3 Code (Beta) — Warm-Linen Claude palette, Arc 3D folders & curved tree sidebar, 32×7 Studio usage heatmap, split model/effort pill, Codex starry reasoning slider, and 19-state pixel crab mascot.*

![Home & Arc Sidebar Preview](docs/preview-home.png)

---

## ✨ 核心特性 / Features

- **🎨 Claude 暖亚麻高对比色板（深/浅双色）**：通透暖亚麻侧边栏（`#f3f0ea`）、柔白主画布（`#fcfaf6`）、纯白微浮激活卡与赤陶橙视觉锚点，兼容深色模式并可在 T3 设置页实时切换（Claude / Obsidian / 跟随原生）。
- **📁 Arc 立体彩绘文件夹 + 圆角 L 弯管树 + 液态气泡**：
  - 搜索框放大镜与输入区一体化胶囊，顶栏配 Arc 四色项目按钮与暖橙立体 `+` 新建按钮；
  - 每个项目按名称自动分配高质感 3D 渐变立体文件夹（展开/折叠双态），「无项目」配柔和板岩灰 3D 收件箱；
  - 子会话自动缩进并配圆角 L 形树线连接，附带液态渐变对话气泡（运行中蓝紫三点脉冲、当前选中暖橙高亮、历史柔灰气泡），父子所属关系一目了然。
- **📊 新建会话 Studio 用量仪表盘 & ASCII 水波纹**：
  - 紧凑 3×2 横向键值 KPI 条（会话数 / 消息调用 / 总 Token / 活跃天数 / 高频时段 / 常用模型）；
  - 全宽 **32×7 等比正方形** 活跃热力图、书籍类比彩蛋与「模型」堆叠柱状图；
  - 新会话背景附带可交互的 ASCII 字符矩阵水波纹（点击空白处扩散）。
- **🌌 模型胶囊左右热区拆分 + 独立「推理等级」星空滑块**：
  - 原样保留 T3 Code 原生 Provider 图标；点击**左区（图标 + 模型名）**打开完整 Provider & 模型弹窗，点击**右区（如 `High`）**秒开紧贴正上方的 318px 独立星空滑块；
  - 22 颗动态星粒漂移 + 蓝紫星云流光扫过 + 弹簧物理大白球握把，切换档位实时同步，支持键盘、`Esc`、外部点击与二次点击收起。

![Split Model Pill & Starry Effort Slider](docs/preview-effort.png)

- **🦀 19 态像素小螃蟹桌宠（Clawd）+ 丝滑滑动光标**：输入框右上角互动小螃蟹（戳一戳、连点挠痒痒、拖拽摇晃、打字/运行联动）与中文输入法兼容的缓动光标。
- **⚙️ 实时可视化控制面板**：自动在 T3 Code「设置 → 外观」底部挂载开关，所有模块均可单独实时启停。

---

## 🚀 快速安装 / Quick Start

> **前置条件 / Prerequisites**：已安装 **Node.js >= 22** 与 **T3 Code (Beta)**（零第三方 npm 依赖）。

### 方式一：一行命令安装（推荐 · Windows / macOS / Linux）

**Windows (PowerShell)：**
```powershell
irm https://raw.githubusercontent.com/jintianle-lung/t3-claude-style/main/scripts/install.ps1 | iex
```

**macOS / Linux：**
```bash
curl -fsSL https://raw.githubusercontent.com/jintianle-lung/t3-claude-style/main/scripts/install.sh | bash
```

### 方式二：直接 `npx` 运行（免手动下载）

```bash
# 带 CDP 端口自动启动/重启 T3 Code 并开启热更新守护
npx github:jintianle-lung/t3-claude-style launch
```

### 方式三：下载绿色免安装包（Windows 双击即用，不懂命令行也能用）

1. 前往本仓库右侧 [**Releases**](https://github.com/jintianle-lung/t3-claude-style/releases) 下载最新 `t3-claude-style-v1.0.0.zip` 并解压；
2. 双击 `launch.bat` 即可自动带调试端口启动 T3 Code 并注入美化；
3. 需要开机自动生效：双击 `autostart-on.bat`；需要无痕还原原生界面：双击 `remove.bat`。

---

## 🛠️ CLI 命令速查 / CLI Commands

安装或克隆后，可通过 `node bin/cli.js <command>`（或全局 `npm i -g` 后直接 `t3-claude-style <command>`）操作：

| 命令 | 说明 |
|---|---|
| `t3-claude-style launch` | 带 CDP 启动/重启 T3 Code 并开启后台热更新守护 |
| `t3-claude-style watch` | 仅启动后台守护（每 2 秒自动检测并注入新窗口） |
| `t3-claude-style inject` | 单次热注入当前已打开的 T3 Code 窗口 |
| `t3-claude-style status` | 查看当前安装路径、CDP 端口、守护进程与配色状态 |
| `t3-claude-style autostart on` | 开启开机自启（Windows 启动项 / macOS LaunchAgent） |
| `t3-claude-style autostart off` | 关闭开机自启 |
| `t3-claude-style remove` | 一键无痕移除注入，立即恢复 T3 Code 原生界面 |

---

## 🔒 安全与原理说明 / How It Works

- 本插件**不修改 T3 Code 的任何安装包、二进制或 Electron 源码**，仅通过本机回环地址 `127.0.0.1` 的 Chrome DevTools Protocol (CDP) 向渲染页面注入样式表与交互脚本。
- 用量仪表盘仅在本地读取 T3 Code 自身的 `~/.t3/userdata/usage-scan-cache-*.json`，**无任何网络上报或遥测**。
- 个人偏好保存在本地 `config.json`（首次运行自动从 `config.example.json` 复制生成）。

---

## 📄 License

[MIT](./LICENSE) © 2026 [jintianle-lung](https://github.com/jintianle-lung)
