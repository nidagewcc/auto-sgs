# AutoSGS

三国杀日常任务的 AutoJs6 原生执行链、960×540 模拟器配方工作台和场景调查资料。

## 常用入口

| 入口 | 用途 |
|---|---|
| **`启动工作台.cmd`** | 打开新版 React 工作台，并启动/复用本机控制台。适合场景标注、线性流程编辑、工程包导出和模拟器设备操作。 |
| `project.json` + `build/bundle.js` | 手机端原生 AutoJs6 工程入口；日常队列、OCR、恢复、结果上报和悬浮球都在这条链路。 |

新版启动脚本调用 `tools/workbench-control.js`，服务仅监听 `127.0.0.1:17863`。重复双击通常只会复用已运行的服务并打开页面。新旧工作台使用不同的浏览器存储，**不会自动互相同步场景**。

新版启动器只在 `workbench-next/dist-offline/index.html` 不存在时自动安装/构建。拉取新版源码后，如需更新离线页面，手动执行：

```bash
npm --prefix workbench-next run build:offline
```

旧版 `workbench/` 仅作历史功能和数据格式参考，不再提供专用双击启动入口。需要临时核对旧资料时，可直接打开 `workbench/index.html`；如需旧版设备操作，可在项目根目录运行 `node tools/workbench-control.js --open` 启动共用服务并打开旧版页面。

## 目录

| 目录 / 文件 | 内容 |
|---|---|
| `src/` | 原生日常、视觉、恢复、UI 和任务模块；`*-emu.js` 是 960×540 模拟器实现。 |
| `tools/` | 构建、ADB bridge、本机控制台、调试归档和历史调查探针，详见 `tools/README.md`。 |
| `recipe/` | 工作台导出的单场景配方运行时，不是原生日常批量队列。 |
| `capture/` | AutoJs6 截图采集悬浮球与手机端采集协议。 |
| `scenes/` | 七个场景的原始帧、调查记录和实现状态；工作台内容不与此目录自动同步。 |
| `res/img/` | 原生任务与配方使用的模板图片。 |
| `tests/` | Node 宿主测试、虚拟时间测试和协议/安全边界测试。 |
| `workbench-next/` | 新版 React + TypeScript 工作台。 |
| `workbench/` | 旧版工作台及浏览器内检查脚本。 |
| `docs/` | 迁移、协议、设备调查和历史验收文档。 |
| `build/` | 生成的 `bundle.js`、`recipe-bundle.js` 和采集 bundle。 |
| `_bridge/` | 本机令牌、设备实例和桥接数据，不提交。 |
| `_shot/` | 本机截图、部署备份和验收资料，不提交，也不能当作可随意清空的临时目录。 |
| `_logs/`、`_dl/` | 运行日志和下载物料，不提交。 |

## 场景与任务状态

见 [`scenes/README.md`](scenes/README.md)。目前邮件、小乔、军情已有 960×540 原生实现；山河绘卷、神武锻造、商店小乔和召唤仍以资料帧/工作台草稿为主。

工作台里的可见场景或直线 recipe 不等于原生状态机，也不代表所有游戏分支已经过真机验收。

## 构建与检查

修改 `src/` 或运行器后：

```bash
node tools/build.js
node --check build/bundle.js
node tests/regression.js
```

按改动范围运行 `tests/` 中的专项测试。工作台检查见 `workbench-next/README.md` 和 `workbench/README.md`。

## 安全边界

- 禁止玉璧消费、充值和其他真钱购买；不得为绕过配方校验而把真实消耗改成 `false`。
- 消费点击必须来自模板/OCR 等已识别目标，不允许无识别兜底的固定坐标点击。
- 部署前备份并比对手机上的实际脚本，只操作明确授权的设备。
- 调试图和历史截图清理必须遵守 `AGENTS.md` 的归档、manifest 和逐文件验证流程。
