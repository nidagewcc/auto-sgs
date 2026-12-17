# 场景工作台 2.0（React 迁移版）

该目录是工作台的渐进式重构版本，旧版 `workbench/` 暂时保留，直到旧功能迁移完成。新版使用独立的本机存储 key 和 IndexedDB，**不会读取或迁移旧版场景数据**；需要旧资料或尚未迁移的功能时仍打开旧版工作台。

## 启动与开发

Windows 可直接双击仓库根目录的 **`启动工作台-新版.cmd`**。脚本会启动本机控制服务并打开离线页面；如果 `dist-offline/index.html` 不存在，会先安装依赖并构建。

手动开发命令：

```bash
npm --prefix workbench-next install
npm --prefix workbench-next run dev
npm --prefix workbench-next run build
npm --prefix workbench-next run build:offline
```

- 开发地址：`http://127.0.0.1:5174`。
- 普通构建：`workbench-next/dist/`。
- 离线单文件：`workbench-next/dist-offline/index.html`，JS、CSS 全部内联，可直接双击打开，不需要 Node 或网络。
- 技术栈：React 19、TypeScript、Vite、Ant Design、Zustand/Immer、React Flow。

## 检查

```bash
npm --prefix workbench-next test
npm --prefix workbench-next run test:e2e
```

E2E 使用本机 Microsoft Edge，覆盖截图导入、框选识别物、生成等待/点击节点、刷新恢复、工程包导出和 `file://` 离线打开。测试产物位于被忽略的 `test-results/`，不代替真实 AutoJs6/OpenCV 设备验收。

## 当前边界

已迁移：场景与截图管理、IndexedDB 图片保存、模板/区域/取点/文字标注、参考图选择、右侧动作列表直接编辑、顺序节点画布、连线插入、排序、参数检查、工程包导出和设备操作面板。画布保留为可视化与拖拽排序入口，简单线性流程可直接在右侧列表维护。

暂未完成或与旧版的差异：

- 已有标注只能重新创建，暂不支持直接拖动或缩放标注框。
- 旧版分支、快照、高级 JSON 编辑和旧步骤类型不在新版主界面中。
- 设备面板已在雷电模拟器完成一次真实场景部署、找图和点击运行验收。运行前仍需在 AutoJs6 启动独立的 `auto-sgs-recipe/_recipe.js`，截图采集需先启动采集悬浮球。
- 真机 `device-real-2772x1280` 的截帧归一化、部署和运行尚未适配；当前 bridge 部署仍只接受 960×540 模拟器画面，真机日常任务继续使用原 AutoJs6 链路。
- 配方不支持固定坐标点击、滑动、OCR、条件分支、循环或 AI 自动生成。独立的模拟器调试输入通道见 `docs/EMULATOR-INPUT-CHANNEL.md`，它不是配方的坐标点击兜底。

工程包仍使用 `sgs-workbench/engineer-package` / `sgs-workbench/recipe-package` 契约，导出的步骤仍只包含当前配方运行器支持的 `waitImage`、模板 `tap` 和 `waitMs`。玉璧/充值继续保持永久禁止。
