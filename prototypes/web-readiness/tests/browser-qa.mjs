import { chromium } from "playwright-core";
import { strict as assert } from "node:assert";
import { writeFile } from "node:fs/promises";

const [root, target] = process.argv.slice(2);
assert(root?.endsWith("/") && target, "usage: node tests/browser-qa.mjs http://127.0.0.1:PORT/qa/ output.json");
const executablePath = process.env.CHROME_BIN ??
  (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : undefined);
const browser = await chromium.launch({ executablePath, headless: true });
const context = await browser.newContext();
const origin = new URL(root).origin;
const denied = [];
await context.route("**/*", route => {
  const url = new URL(route.request().url());
  if (url.origin === origin) return route.continue();
  denied.push(url.origin);
  return route.abort();
});
const page = await context.newPage();
try {
  await page.goto(root + "qa.html" + (process.env.QA_PERF === "1" ? "?performance" : ""));
  await page.locator("#report[data-complete=true]").waitFor({ timeout: 120000 });
  const report = JSON.parse(await page.locator("#report").textContent());
  report.browser = browser.version();
  await writeFile(target, JSON.stringify(report, null, 2) + "\n");
  assert.equal(report.passed, true, report.error);

  await page.goto(root + "?instrument=1");
  const phase = page.locator("#phase");
  const modelTime = page.locator("#time");
  await page.waitForFunction(() => document.querySelector("#phase").textContent === "已暂停");
  const session = await context.newCDPSession(page);
  await session.send("Performance.enable");
  async function heap() {
    await session.send("HeapProfiler.collectGarbage");
    const { metrics } = await session.send("Performance.getMetrics");
    return Object.fromEntries(metrics.filter(m => ["JSHeapUsedSize", "JSHeapTotalSize", "Documents", "Nodes"].includes(m.name))
      .map(m => [m.name, m.value]));
  }
  const samples = [];
  for (let set = 0; set < 4; set++) {
    for (let i = 0; i < 25; i++) {
      await page.locator("#reset").click();
      await page.locator("#step:enabled").waitFor();
      await page.locator("#step").click();
      await page.locator("#step:enabled").waitFor();
    }
    samples.push(await heap());
  }
  const ownership = await page.evaluate(() => window.qaWorkers);
  assert.equal(ownership.created - ownership.terminated, 1);
  assert.equal(ownership.unexpected, 0);

  await context.setOffline(true);
  for (let i = 0; i < 6; i++) {
    await page.locator("#step").click();
    await page.locator("#step:enabled").waitFor();
  }
  await page.locator("#sample").click();
  await page.locator("#sample:enabled").waitFor();
  assert.equal(await page.locator("#sample-service").textContent(), "成功");
  assert.equal(await phase.textContent(), "已暂停");
  report.offlineAfterLoad = { stepCount: 6, virtualTime: await modelTime.textContent(),
    sample: await page.locator("#sample-service").textContent(), deniedExternalRequests: denied };
  report.rendererAfterForcedGC = { resetCycles: 100, samples, liveWorkerOwnership: ownership };
  await context.setOffline(false);

  const failWorker = /\/worker\.js\?engine=ts$/;
  await page.route(failWorker, route => route.abort());
  await page.goto(root + "?instrument=1");
  await page.waitForFunction(() => document.getElementById("error").textContent.length > 0);
  assert.equal(await page.locator("#step").isDisabled(), true);
  await page.unroute(failWorker);
  await page.locator("#reset").click();
  await page.locator("#step:enabled").waitFor();
  await page.locator("#step").click();
  await page.locator("#step:enabled").waitFor();
  assert.match(await page.locator("#event-count").textContent(), /共 1 条/);
  report.workerBootRecovery = true;

  if (process.env.QA_PERF === "1") {
    await page.goto(root + "?instrument=1");
    await page.locator("#step:enabled").waitFor();
    const idle = await heap();
    await page.evaluate(async () => {
      const { defaults } = await import("./prototypes/web-readiness/src/contract.js");
      const input = { ...defaults, horizon_ms: 4092, period_ms: 1, jitter_ms: 0, slice_delay_ms: 1, route_delay_ms: 1 };
      const dt = new DataTransfer();
      dt.items.add(new File([JSON.stringify(input)], "qa-memory.json"));
      const file = document.getElementById("import");
      window.qaFast = true;
      file.files = dt.files;
      file.dispatchEvent(new Event("change"));
    });
    await page.waitForFunction(() => document.getElementById("period").value === "1");
    await page.locator("#play").click();
    await page.waitForFunction(() => document.getElementById("phase").textContent === "本轮结束", undefined,
      { timeout: 60000 });
    const collapsed = await heap();
    await page.evaluate(() => {
      const older = document.getElementById("older");
      for (let i = 0; i < 36 && !older.hidden; i++) older.click();
    });
    assert.equal(await page.locator("#events li").count(), 4096);
    const expanded = await heap();
    await page.locator("#reset").click();
    await page.locator("#step:enabled").waitFor();
    const reset = await heap();
    report.longTimelineHeapAfterForcedGC = { idle, collapsed, expanded, reset };
  }
  await writeFile(target, JSON.stringify(report, null, 2) + "\n");
} finally {
  await browser.close();
}
