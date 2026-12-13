# 浏览器可靠性

在 macOS ARM64 26.4 上，用实际 Chrome 158.0.8127.109 和本机 Safari 26.4，通过嵌套的回环站点执行同一套 QA 页面。Safari 直接在浏览器页面中以 DOM 和 File 对象驱动，Chrome 另用 Playwright 与 DevTools。测试服务在应用脚本运行前装入透明的 Worker 计数和延迟投递包装；正常构建无此包装。

| 检查 | 实际结果 |
| --- | --- |
| 快速交替播放和暂停 | 两浏览器各 12 对，暂停确认后没有额外事件 |
| 连续单步 | 各 22 次，事件数每次增加 1，ID 无重复 |
| 运行中修改参数 | 两浏览器均清空旧会话，按新周期和阈值复位 |
| 重置与延迟响应 | 延迟一个已经准备投递的旧 Worker 响应，再重置。两浏览器均未污染新时间线 |
| 导入、刷新、错误恢复 | 验证合法及非法导入、慢文件读与重置交错、预算错误后复位、刷新空会话；Chrome 另定向阻止 Worker 脚本，取消阻止后经重置恢复 |
| 大量重置 | 共创建 88 个、终止 87 个 Worker，会话保留 1 个活动 Worker，未观察到异常响应。在 Chrome 另做 100 次重置，每 25 次采一个 GC 后快照 |
| 无网络运行 | Chrome 将已加载的上下文切为离线，推进 6 个事件，并成功采样。首屏只从回环地址加载，禁止外部请求；未发现应用发起的外部请求 |
| 预测前信息 | 两浏览器检查初态真实观察块隐藏，模拟请求说明可见 |

Chrome 100 次重置样本中，GC 后保持 1 个 Document、457 个 DOM 节点，renderer JS 使用量约 2.48 → 2.55 MB（该次运行的四次采样）。这支持该压力范围内回收有效，仍不能排除更长会话或 Worker 进程独立堆的慢增长。Worker 创建和终止计数来自测试包装对生命周期 API 的观察，不是操作系统线程计数。

Safari 用本机浏览器实际执行上述 DOM 测试；File 输入由 DataTransfer 设置。原生文件选择器、下载对话框、键盘与辅助技术完整实机流程仍待验收。Safari WebDriver 的远程自动化限制沿用 Phase 1A 的记录，不需要改动用户系统设置。

[Chrome 原始记录](../../evidence/phase-01a-qa/chrome-results.json) · [Safari 原始记录](../../evidence/phase-01a-qa/safari-results.json) · [共用 QA 页面](../../prototypes/web-readiness/tests/qa-page.mjs)
