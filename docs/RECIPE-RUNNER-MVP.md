# 模拟器配方运行器 MVP

## 范围

独立 AutoJs6 入口读取已部署的当前配方包，只支持：

- `waitImage`：在模板绑定区域内等待模板出现；
- `tap`：仅当 `target.kind === "image"`，重新找图后点击模板中心；短暂遮挡可在 3 秒内重新识别，仍不匹配则中止；
- `waitMs`：限时等待，期间响应停止。

不执行固定坐标点击、滑动、OCR、分支或可选步骤。空步骤、未知引用、非模板元素、资源消耗声明、非法区域、模板尺寸不符、文件哈希不符、前台不是游戏、识别异常和停止请求都会中止。失败路径没有固定坐标兜底。

运行器不复用生产 `autotask.txt` 或采集 `capture-task.txt`，也不停止其他 AutoJs6 引擎。启动时建立一次持久 root shell，后续截图复用该进程，避免逐帧 `su` 触发超级用户授权 Toast。每次运行保留独立截图和 `result.json`。

## 构建和入口

```powershell
node tools\build-recipe.js
node --check build\recipe-bundle.js
```

设备入口：

```text
/storage/emulated/0/脚本/auto-sgs-recipe/_recipe.js
```

首次需要人工在 AutoJs6 运行一次。雷电 x86 的 OpenCV 插件必须选用官方 x86 变体，不能使用 armeabi-v7a 单架构包。插件关闭时 `images.findImage` 在该环境不可用。

## 配方准备

在工作台使用 `emu-ld-960x540`，为模板确认绑定，然后添加 `等待图片 -> 点击（模板）` 等步骤并导出工程包。`模拟运行` 仍只是前端预览，不是设备执行。

```powershell
node tools\bridge.js finalize --package <file.sgs-pkg.json> --out <empty-output-dir>
node tools\bridge.js deploy --serial emulator-5554 --package <package-dir>
```

部署会按既有契约校验、回读哈希并清理过期版本；旧暂存目录或清理残留要单独检查，不能把部署命令的全部警告当作成功。

## 只读检查与运行

```powershell
# 运行器心跳；online=false 时不要发 run
node tools\bridge.js recipe status --serial emulator-5554

# 校验包、加载模板、截图和找图；不点击
node tools\bridge.js recipe check --serial emulator-5554 --scene <scene-id>

# check 的 match 非空且中心位置经人工确认后，才执行配方
node tools\bridge.js recipe run --serial emulator-5554 --scene <scene-id>

# 独立停止标记；运行等待期间也可发布
node tools\bridge.js recipe stop --serial emulator-5554

# 查询历史结果，不自动重发命令
node tools\bridge.js recipe result --serial emulator-5554 --run <rid>
```

`check` 的 `state:"checked"` 只表示检查流程结束；必须继续看 `match` 是否非空。`match:null` 时不得运行点击。`run` 只有在全部步骤完成时才是 `state:"succeeded"`。

设备证据目录：

```text
/storage/emulated/0/Download/autosgs-logs/recipe-runs/<rid>/
```

## 主机测试

```powershell
node tests\recipe-runner-test.js
node tests\bridge-recipe-test.js
node tests\bridge-package-test.js
node workbench\check-export.js
node tests\regression.js
```

这些测试使用 mock，不等于 AutoJs6/OpenCV 的真实设备识别和点击验收。

## 2026-12-01 模拟器验收

- 实例 `emulator-5554`，场景 `scene_mx4qi8md_wgsx`，包 `pkg-20261201-220921`。
- 安装并启用官方 OpenCV 1.1.5 x86 变体后，`check` 在 `(344,413)` 命中模板，中心为 `(357,422)`。
- 持久 root shell 消除逐帧 `su` 授权 Toast 干扰后，运行 `r17961378510297398` 返回 `succeeded`。
- 用户确认游戏实际从主城进入邮件界面，最小“采集、标注、配置、部署、找图、点击”闭环通过。
- 当前成功只表示步骤完成且用户确认本次页面变化；配方尚未包含“邮件页面已打开”的自动后置判据。
