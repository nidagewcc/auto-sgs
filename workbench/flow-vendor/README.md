# 离线 X6 依赖

工作台实际加载的是 `../vendor/x6.bundle.js` 和 `../vendor/x6.css`，不需要 npm、网络或构建工具。

只有升级或重新生成第三方脚本时才需要在此目录执行：

```sh
npm ci
npm run build
```

当前固定 `@antv/x6@2.18.1`，通过 esbuild 生成普通浏览器 IIFE，暴露 `globalThis.AutoSGSX6`。生成文件和第三方许可证一并保存在 `../vendor/`。不要手工编辑压缩后的 bundle。
