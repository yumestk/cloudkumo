# 工程基础设施与复现

在 macOS ARM64 的干净 Git 快照目录中，用 Node 22.22.2、仓库 package-lock 和已有 npm 缓存执行离线依赖安装，完成类型检查、正式静态输出构建和测试。输出包含 TypeScript Worker 入口、既有 Go/WASM 对照资产和版本化证据。已有启动命令保持可用。

```bash
cd prototypes/web-readiness
npm ci
npm run typecheck
npm run build
npm run test:model
npm run test:static
```

浏览器测试通过本机嵌套静态路径。另开终端运行测试，输出放在指定目录。Chrome 在 macOS 默认使用实际安装版，在 Linux 由安装的 Playwright Chromium 启动。

```bash
python3 tests/qa-server.py 4187 dist
npm run test:browser -- http://127.0.0.1:4187/qa/ /tmp/cloudkumo-browser-qa.json
QA_PERF=1 npm run test:browser -- http://127.0.0.1:4187/qa/ /tmp/cloudkumo-performance-qa.json
```

Safari 用带输出参数的同一回环服务器，打开上面的 QA 根路径下 qa.html 并加上 save 查询参数。服务器只在一次性本地结果文件不存在时写入。完整测试已在原生 Safari 页面执行，原生选择器和下载对话框仍保留手工验收。

CI 候选限定 QA 分支推送及手动触发，使用 GitHub 公共 Linux runner、只读仓库权限、锁定 Node 与 Go，执行 npm ci、类型检查、现有双候选静态构建、独立模型测试、静态引用扫描和 Chromium 生命周期/离线测试。无 Kind、部署步骤或私密配置依赖。浏览器下载与操作系统包安装按 Playwright 官方 CI 指引。浏览器断网验收覆盖页面与模块已加载后继续模拟；未实现 Service Worker 或从空缓存直接离线打开。

[干净构建记录](../../evidence/phase-01a-qa/build-results.log) · [候选工作流](../../.github/workflows/phase-01a-qa.yml) · [Playwright 官方 CI 指引](https://playwright.dev/docs/ci)
