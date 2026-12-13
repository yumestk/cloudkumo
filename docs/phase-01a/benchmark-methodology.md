# 基准方法与复跑

## 测量口径

在同一台 Mac17,3（ARM64、16 GiB）、macOS 26.4（25E246）上，用本机 Google Chrome 158.0.8127.109 无头模式和原生 Safari 26.4（21624.1.16.11.4）运行。构建用 Go 1.27.1、TypeScript 5.9.3，Chrome 测试用 Node 22.22.2 和 Playwright Core 1.63.0。候选使用相同 JS Worker 外层、配置、结构化结果和测量入口。

| 指标 | 采集方法 |
| --- | --- |
| 产物大小 | 分开统计共享脚本与候选资产。gzip 逐文件、固定 mtime，代表压缩体积估算；本机测试服务器以原始文件传输 |
| 新建 Worker 到首事件 | 每候选 7 次，轮流改变启动顺序。创建新 Worker，发送 init 和单步，到主线程拿到第一条事件。HTTP 使用 no-store，浏览器进程仍可保留内部缓存。记录每候选第一样本 |
| 热启动与单步 | 同一 Worker 重置并单步，各 7 次。init 与 step 的往返和为热启动；单步 RTT 单独列出 |
| 批量事件 | 周期 15 ms 的合成密集探针基准。每候选 56 次、每批 64 事件。两套实现返回完整快照和因果轨迹 |
| 消息与开销 | 同一 JSON 负载计算 UTF-8 响应体字节。记录 Worker 内 dispatch 时间和端到端 RTT；差值含消息传输、队列、解析、外层序列化及计时粒度。Go↔JS 桥接计入 Go dispatch。负差归零，无法单独识别 IPC |
| 暂停与重置 | Worker 在途操作终止 7 次；原型在两个浏览器中逐候选执行暂停、等待、重置，另测按钮触发后的可观察应答 |
| 主线程 | 记录 16 ms 心跳和 animation frame 间隔。只判断本场景、本设置有无明显阻塞；Safari 计时量化会出现 0 ms。跨设备和高事件量待测 |

## 复跑

在仓库根目录安装项目依赖并构建：

```bash
npm --prefix prototypes/web-readiness ci
npm --prefix prototypes/web-readiness run build
mkdir -p .phase00-local
python3 prototypes/web-readiness/tests/record-server.py 4181 prototypes/web-readiness/dist \
  cloudkumo-local-run .phase00-local/safari-rerun.json
```

另开终端运行。Node 20+；本阶段用 22。运行前创建本地证据目录（`.phase00-local` 已被 Git 忽略）。

```bash
mkdir -p .phase00-local/phase01a-rerun
node prototypes/web-readiness/tests/chrome.mjs http://127.0.0.1:4181 .phase00-local/phase01a-rerun
open -a Safari 'http://127.0.0.1:4181/bench.html?record=cloudkumo-local-run'
```

两个浏览器分开执行。测试服务只绑定回环地址，记录接口只接受该次本机页面向指定文件提交一次。Safari WebDriver 远程自动化未开启，因此由真实 Safari 页面直接执行 Worker 并保存数据。Safari 已执行契约测试和原型暂停、重置及初始归因冒烟，完整交互测试在 Chrome 执行。

[Chrome 原始测量](../../evidence/phase-01a/chrome-benchmark.json) · [Safari 原始测量](../../evidence/phase-01a/safari-benchmark.json) · [统计脚本](../../prototypes/web-readiness/tests/metrics.py)
