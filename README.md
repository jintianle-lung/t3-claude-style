# ✦ T3 Claude Style

> **零侵入、零第三方依赖、全平台兼容（Windows / macOS / Linux）** 的 [T3 Code](https://t3.codes) 实时前端美化插件（CDP 热注入，随时一键无痕还原）。
>
> *Zero-mod, zero-dependency, cross-platform (Windows / macOS Apple Silicon & Intel / Linux) live UI customization plugin for T3 Code (Beta) — Warm-Linen Claude palette, Arc 3D folders & curved tree sidebar, 32×7 Studio usage heatmap, split model/effort pill, Codex starry reasoning slider, and 19-state pixel crab mascot.*

![Home & Arc Sidebar Preview](docs/preview-home.png)

---

## ✨ 核心特性 / Features

- **🎨 Claude 暖亚麻高对比色板（深/浅双色 + macOS 原生视网膜字体）**：通透暖亚麻侧边栏（`#f3f0ea`）、柔白主画布（`#fcfaf6`）、纯白微浮激活卡与赤陶橙视觉锚点，兼容深色模式并可在 T3 设置页实时切换（Claude / Obsidian / 跟随原生）；macOS 自动切换原生 `SF Pro Text` / `PingFang SC` / `SF Mono` 字体栈，Windows 保持 `Inter Variable` / `Microsoft YaHei UI` / `Cascadia Mono`。
- **📁 Arc 立体彩绘文件夹 + 圆角 L 弯管树 + 液态气泡**：
  - 搜索框放大镜与输入区一体化胶囊，顶栏配 Arc 四色项目按钮与暖橙立体 `+` 新建按钮；
  - 每个项目按名称自动分配高质感 3D 渐变立体文件夹（展开/折叠双态），「无项目」配柔和板岩灰 3D 收件箱，底部功能栏统一升级为 Arc 玻璃彩绘图标；
  - 子会话自动缩进并配圆角 L 形树线连接，附带液态渐变对话气泡（运行中蓝紫三点脉冲、当前选中暖橙高亮、历史柔灰气泡），父子所属关系一目了然。
- **📊 新建会话 Studio 用量仪表盘 & ASCII 水波纹**：
  - 紧凑 3×2 横向键值 KPI 条（会话数 / 消息调用 / 总 Token / 活跃天数 / 高频时段 / 常用模型）；
  - 全宽 **32×7 等比正方形** 活跃热力图、书籍类比彩蛋与「模型」堆叠柱状图；
  - 新会话背景附带可交互的 ASCII 字符矩阵水波纹（点击空白处扩散）。
- **🌌 模型胶囊左右热区拆分 + 5 款可选「推理等级」滑块**：
  - 原样保留 T3 Code 原生 Provider 图标；点击**左区（图标 + 模型名）**打开完整 Provider & 模型弹窗，点击**右区（如 `High` / `Extra`）**秒开紧贴正上方的 296px 独立滑块（零左侧遮挡、零毛玻璃残影）；
  - **5 种滑块样式一键随心切换**（前往 T3 Code「**设置 → 外观**」底部实时切换，或修改本地 `config.json` 的 `effortSliderStyle` 字段）：
    - `chatgpt`（默认）：**Codex 星空** — 22 颗动态星粒漂移 + 蓝紫星云流光 + 弹簧物理白球握把；
    - `galaxy`：**银河星云** — 60fps Canvas 94 颗三层视差星尘 + 双层动态极光星云带；
    - `comet`：**彗尾光带** — 拖曳彗尾光束 + 随档位变色的能量流光；
    - `claude`：**Claude 像素** — 经典紫色像素矩阵滑块（满档激活跳动像素点阵）；
    - `native`：**原生列表** — 还原 T3 Code 原生单选列表。
  - 切换档位实时同步，支持键盘、`Esc`、外部点击与二次点击收起。

![Split Model Pill & Starry Effort Slider](docs/preview-effort.png)

- **🦀 19 态像素小螃蟹桌宠（Clawd）+ 丝滑滑动光标**：输入框右上角互动小螃蟹（戳一戳、连点挠痒痒、拖拽摇晃、打字/运行联动）与中文输入法兼容的缓动光标。
- **⚙️ 实时可视化控制面板**：自动在 T3 Code「设置 → 外观」底部挂载开关，所有模块均可单独实时启停。

---

## 🚀 快速安装 / Quick Start

> **前置条件 / Prerequisites**：已安装 **Node.js >= 18**（兼容 Node 18 / 20 / 22+，macOS 推荐 `brew install node`）与 **T3 Code (Beta)**（零第三方 npm 依赖）。

### 方式一：一行命令安装（推荐 · Windows / macOS / Linux）

**Windows (PowerShell)：**
```powershell
irm https://raw.githubusercontent.com/jintianle-lung/t3-claude-style/main/scripts/install.ps1 | iex
```

**macOS / Linux：**
```bash
curl -fsSL https://raw.githubusercontent.com/jintianle-lung/t3-claude-style/main/scripts/install.sh | bash
```
安装完成后即可一键带 CDP 启动并后台守护：
```bash
node ~/.t3-claude-style/bin/cli.js launch --detach
# 开启 macOS 开机自启（LaunchAgent）：
node ~/.t3-claude-style/bin/cli.js autostart on
```

### 方式二：直接 `npx` 运行（免手动下载）

```bash
# 带 CDP 端口自动启动/重启 T3 Code 并开启热更新守护
npx github:jintianle-lung/t3-claude-style launch
```

### 方式三：下载绿色免安装包（Windows & macOS 双击即用）

1. 前往本仓库右侧 [**Releases**](https://github.com/jintianle-lung/t3-claude-style/releases) 下载最新 `t3-claude-style-v1.2.3.zip` 并解压；
2. **Windows**：双击 `launch.bat` 启动并后台守护；双击 `autostart-on.bat` 开启开机自启；双击 `remove.bat` 无痕还原；
3. **macOS（Apple Silicon & Intel）**：打开 `macos/` 目录，双击 `launch.command` 启动并后台守护；双击 `autostart-on.command` 开启 LaunchAgent 自启；双击 `diagnose.command` 可一键输出诊断报告；双击 `remove.command` 无痕还原。

> **macOS 首次双击提示**：若 macOS 提示“无法打开未验证开发者的 `.command` 文件”，可在 Finder 中**右键 → 打开**，或在终端执行一次：
> ```bash
> xattr -dr com.apple.quarantine ~/.t3-claude-style/macos && chmod +x ~/.t3-claude-style/macos/*.command
> ```

---

## 🛠️ CLI 命令速查 / CLI Commands

安装或克隆后，可通过 `node bin/cli.js <command>`（或 `~/.local/bin/t3-claude-style <command>`）操作：

| 命令 | 说明 |
|---|---|
| `t3-claude-style launch` | 带 CDP 启动/重启 T3 Code 并前台守护（加 `--detach` 为后台守护） |
| `t3-claude-style watch` | 仅启动热更新守护（每 2 秒自动检测并注入新窗口，支持 `--detach`） |
| `t3-claude-style inject` | 单次热注入当前已打开的 T3 Code 窗口 |
| `t3-claude-style status` | 查看当前系统、T3 应用路径、CDP 端口、守护进程与自启状态 |
| `t3-claude-style doctor` | 输出完整排错诊断报告（含进程、端口文件探测与最近日志） |
| `t3-claude-style autostart on` | 开启开机自启（Windows 启动项 / macOS `LaunchAgent`） |
| `t3-claude-style autostart off` | 关闭开机自启 |
| `t3-claude-style remove` | 一键无痕移除注入，立即恢复 T3 Code 原生界面 |

### 跨平台自定义环境变量（可选）

若你的 T3 Code 安装在自定义目录，可通过环境变量覆盖自动探测：

```bash
# macOS 示例
T3_APP_PATH="/Applications/T3 Code (Beta).app" node ~/.t3-claude-style/bin/cli.js launch --detach

# 也可手动指定数据目录或调试端口
T3_USER_DATA_DIR="$HOME/Library/Application Support/t3code-v2"
T3_CDP_PORT=9222
```

---

## 🔒 安全与原理说明 / How It Works

- 本插件**不修改 T3 Code 的任何安装包、二进制、签名或 Electron 源码**，仅通过本机回环地址 `127.0.0.1` 的 Chrome DevTools Protocol (CDP) 向渲染页面注入样式表与交互脚本。
- 用量仪表盘仅在本地读取 T3 Code 自身的 `~/.t3/userdata/usage-scan-cache-*.json`，**无任何网络上报或遥测**。
- 个人偏好保存在本地 `config.json`（首次运行自动从 `config.example.json` 复制生成）。

---

## 📄 License

[MIT](./LICENSE) © 2026 [jintianle-lung](https://github.com/jintianle-lung)
