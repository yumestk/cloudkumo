# Go/WASM 与 TypeScript 浏览器对照

**推荐 TypeScript + Dedicated Worker。** 两候选均在 Apple Silicon 的实际 Chrome 和 Safari 满足首场景的正确性、确定性、解释性与 Worker 隔离要求。选择 TypeScript 的依据是当前场景下共享语言和调试链路、较少桥接开销，以及更小的候选资产和更快的 Worker 初始化。正式选型待负责人批准。

## 实测

下表时间单位为毫秒，除第一样本和页面重置外均为中位数。每候选冷启、热启及单步各 7 次，批量共 56 组。两候选每批 64 事件的响应体中位数均为 32,723 B，Chrome 的候选 RTT — dispatch 差值均约 0.1 ms；Safari 的量化粒度限制了这部分分辨力。

| 浏览器 | 候选 | 新 Worker 到首事件 | 第一次新建 | 热启 | 单步 RTT | 64 事件 RTT | 页面重置观测 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Chrome 158 | TypeScript | 5.0 | 31.2 | 0.1 | 0.0 | 0.1 | 23.2 |
| Chrome 158 | Go/WASM | 25.0 | 34.1 | 0.2 | 0.1 | 0.5 | 84.9 |
| Safari 26.4 | TypeScript | 6.0 | 19.0 | 0.0 | 0.0 | 0.0 | 23.0 |
| Safari 26.4 | Go/WASM | 29.0 | 48.0 | 0.0 | 0.0 | 1.0 | 62.0 |

Safari 的 0.0 ms 表示小于计时分辨力。页面重置包含等待轮询时间，只采一次，不提供统计推断。两浏览器均通过暂停后的时间不推进、终止拒收在途、重置无旧事件。16 ms 定时心跳最大间隔为 Chrome 17.5 ms、Safari 21 ms；在该基准中未观察到明显主线程阻塞。无跨硬件或更大事件密度结论。

| 产物 | 原始字节 | gzip 字节 |
| --- | ---: | ---: |
| 共享 Worker / 客户端 / 契约 | 6,596 | 2,848 |
| TypeScript 候选编译脚本 | 6,446 | 1,974 |
| Go/WASM 候选（WASM + Go JS 桥） | 4,521,455 | 1,241,981 |

## 工程判断

- 两实现对同一完整事件投影的比较通过，包括入队 ID、处理序号、前后状态、因果引用角色和请求结果。Chrome 与 Safari 的首个请求初始无路由归因、事件预算、重放及非法输入均通过。Kind 的首场景是独立语义参照。
- Go/WASM 复用了 Phase 0 的 Go 状态转换和 heap 思路。前端经 JS 桥和 JSON 读完整事件。它能保留已有 Go 测试与工具经验，构建需要同版本 Go runtime 桥和 WASM 产物。步进调用跨边界调试需要同时查看 JS 和 Go。
- TypeScript 的小队列保持稳定顺序，共用类型并可从浏览器 DevTools 直接定位状态转换与 Worker 消息。生产时应移除双引擎交付，维护一个引擎与独立 fixtures。数组队列的线性插入在本场景未构成瓶颈，若后续高并发组件确需大队列再测量。
- Go/WASM 的可行性已证。当前范围内，它没有提供准确性、可观察性或响应上的优势来抵消新增构建边界和启动体积，故保留作对照。

[方法与试验口径](benchmark-methodology.md) · [汇总 JSON](../../evidence/phase-01a/benchmark-summary.json) · [Chrome 原始数据](../../evidence/phase-01a/chrome-benchmark.json) · [Safari 原始数据](../../evidence/phase-01a/safari-benchmark.json)
