# 模拟器调试输入通道

日期：2026-12-17

## 范围

只服务本机雷电模拟器，不包含真机：

- 允许 `emulator-<port>` 和 `127.0.0.1:<port>`；
- 拒绝局域网设备 serial，避免误触未授权手机；
- 当前只提供单次 `tap` 和直线 `swipe`，不提供文本输入、按键、多点触控或任意 shell 命令。

每次执行前先读取一帧画面，按实际帧尺寸校验坐标。坐标为像素整数，范围是 `0 .. width-1`、`0 .. height-1`；滑动时长为 `50–5000ms`。ADB 参数以数组传入，不经过 shell 拼接。

## 命令

```bash
node tools/bridge.js input tap --serial emulator-5554 --x 202 --y 156

node tools/bridge.js input swipe \
  --serial emulator-5554 \
  --x1 460 --y1 520 \
  --x2 80 --y2 520 \
  --duration 350
```

返回示例：

```json
{
  "ok": true,
  "accepted": true,
  "effective": "unconfirmed",
  "action": "tap",
  "transport": "adb-input",
  "frame": { "width": 540, "height": 960 },
  "x": 202,
  "y": 156
}
```

`accepted:true` 只表示 ADB 接受了输入命令，**不代表游戏界面已经响应**。需要操作后重新取帧或通过 UI/模板确认效果；不能把命令返回当成业务成功。

本机控制台同时提供固定动作 `input-tap`、`input-swipe`，参数与 CLI 对应，并继续使用随机 token、Origin 校验和动作白名单。输入命令使用 `_bridge/<instance>/input.lockd` 本地锁。不要与正在执行的配方或生产任务并行发送输入；目前设备端尚无跨通道原子互斥。

## 已知边界

- 2026-12-17 在 `emulator-5554` 的 AutoJs6 文件界面实测：ADB tap 可切换“文件/文档”tab，ADB swipe 可在 ViewPager 中切换页面。
- 尚未在游戏 Cocos 画面中验证。历史真机记录出现过 `adb input tap` 被游戏层吞掉、而 AutoJs6 无障碍 `click()` 有效的情况；若模拟器游戏内也无效，不得连续盲点重试，应另做 AutoJs6 输入传输探针。
- 该通道是人工调试/探路基础，不是配方的固定坐标点击兜底。自动步骤仍必须遵守模板/OCR 识别、禁止玉璧/充值和无识别不点击的项目红线。

## 测试

```bash
node tests/bridge-input-test.js
node tests/workbench-control-test.js
node tests/bridge-local-lock-test.js
```
