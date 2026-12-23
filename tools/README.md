# tools 目录说明

这里同时放着日常构建/部署工具和一次性调查脚本。**探针多为历史证据或离线分析工具，不是产品运行入口。**

## 控制台与设备桥接

| 文件 | 用途 |
|---|---|
| `workbench-control.js` | 新旧工作台共用的本机 HTTP 控制台，仅监听 `127.0.0.1`，负责令牌、动作白名单和调用 bridge。 |
| `bridge.js` | ADB 命令行入口：设备枚举、截图、采集、部署、配方运行/停止和 finalize。 |
| `bridge-device.js`、`bridge-serial.js` | 设备信息、序列号与实例 ID 校验。 |
| `bridge-capture*.js` | 手机截图采集会话、重试、停止和拉取。 |
| `bridge-package.js`、`bridge-recipe.js`、`bridge-finalize.js` | 工程包、单场景配方和部署物化。 |
| `bridge-input.js` | 明确授权的模拟器调试输入通道；不是无识别消费点击兜底。 |
| `bridge-local-lock.js` | 本机桥接锁，避免并发部署/运行互相覆盖。 |

根目录 `启动工作台.cmd` 打开新版 React 页面，调用 `workbench-control.js --open --open-next`。

旧版没有专用双击入口；确需打开旧版设备页时，可手动运行 `node tools/workbench-control.js --open`。

## 构建

- `build.py`：原生模块顺序以及手机端头部、日志和运行器片段的来源。
- `build.js`：从 `build.py` 读取模块清单并生成 `build/bundle.js`，不依赖 Python。
- `build-recipe.js`：生成单场景配方 bundle。
- `build-capture.js`：生成截图采集 bundle。

## 运维与历史开发服务

- `archive-phone-debug.js`：按固定名单和 manifest 归档、校验并清理项目自己的历史调试图。先 `--archive`，审阅后再 `--clean`。
- `log_server.py`：早期 AutoX 局域网开发服务，配合根目录 `bootstrap.js` 的硬编码 PC 地址使用；不是当前工作台的 `127.0.0.1` 控制台。当前主链以 ADB + AutoJs6 原生 bundle 为主。

## 调查探针

### `probes/emulator-960/`

2026-12 整理时归入的 32 个 `probe_*.py`，主要分析 960×540 模拟器截图中的入口、按钮、奖励、网格和 OCR 区域。它们没有被文档或产品代码引用，部分脚本含 `D:\develops\auto-sgs\_shot\...` 绝对路径，依赖当时的本机截图；移动位置不会改变这些输入路径，但它们不是可直接复现的通用 CLI。

### 根目录下的 `probe-*-20261127.py`

2026-11-27 真机调查脚本。多份 `docs/PROBE-*.md` 记录了它们的原始路径和复现命令，少数脚本还通过 `__file__` 推导项目根目录，因此暂时保持原路径，避免破坏历史文档和复现方式。

### 根目录下的 `probe.js`、`probe2.js`、`s2.js`、`s3.js`、`t.js`

这些是直接在 AutoJs6/AutoX 中运行的能力探测脚本，不是 Node 工具，也不属于日常任务。包含早期截图方向、前台包名、无障碍和 OCR 试验；其中 `probe2.js` 会拉起游戏，`s3.js` 含早期授权框试验，不应作为日常维护脚本随意运行。

新增可复用工具时，应在本文件补充用途、输入、输出和安全边界；纯一次性脚本可放入 `probes/` 对应日期或设备目录，并在调查文档中写明实际路径。
