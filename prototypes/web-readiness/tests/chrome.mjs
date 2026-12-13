import { chromium } from "playwright-core";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { strict as assert } from "node:assert";
import { resolve } from "node:path";

const [base, target] = process.argv.slice(2);
assert(base && target, "usage: node tests/chrome.mjs http://127.0.0.1:PORT EVIDENCE_DIR");
await mkdir(target, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
});
const ui = [];
const errors = [];
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1040 }, acceptDownloads: true });
  const page = await context.newPage();
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(base + "/bench.html");
  await page.locator("#run-bench").click();
  await page.waitForFunction(() => ["完成", "失败"].includes(document.querySelector("#report-status").textContent),
    { timeout: 60000 });
  const benchmark = JSON.parse(await page.locator("#results").textContent());
  benchmark.browser_version = browser.version();
  benchmark.browser_mode = "headless local Google Chrome";
  await writeFile(resolve(target, "chrome-benchmark.json"), JSON.stringify(benchmark, null, 2) + "\n");
  assert.equal(benchmark.parity, true, benchmark.error);

  for (const engine of ["ts", "go"]) {
    await page.goto(base + "/?engine=" + engine);
    await page.getByRole("button", { name: "开始", exact: true }).waitFor();
    assert.equal(await page.locator("#observations").isVisible(), false);
    const sample = page.locator("#sample-service");
    const read = selector => page.locator(selector).textContent();
    const click = id => page.locator("#" + id).click();
    const waitText = (selector, expected) => page.waitForFunction(
      ([s, t]) => document.querySelector(s).textContent.includes(t), [selector, expected]);
    await click("sample");
    await waitText("#event-count", "1 条");
    await click("step");
    await waitText("#sample-service", "失败");
    await page.locator("#events button").first().click();
    await waitText("#detail", "初始状态来源");
    assert(!(await read("#detail")).includes("故障输入"));

    await page.locator("#predict select[name=running]").selectOption({ label: "会" });
    await page.locator("#predict select[name=restart]").selectOption({ label: "不会" });
    await page.locator("#predict select[name=pod]").selectOption({ label: "可访问" });
    await page.locator("#predict select[name=service]").selectOption({ label: "不可访问" });
    await page.locator("#predict textarea").fill("Ready 和路由会依次变化");
    await click("save-prediction");
    assert(await page.locator("#finish").isDisabled());

    for (let i = 0; i < 3; i++) await click("step");
    await waitText("#route", "存在可选路由");
    await click("fault");
    await click("step");
    await waitText("#probe", "失败 1/2");
    assert.equal(await read("#ready"), "Ready = true");
    await click("restore");
    await click("step");
    assert.equal(await read("#ready"), "Ready = true");

    await click("fault");
    for (let i = 0; i < 4; i++) await click("step");
    await waitText("#route", "暂无可选路由");
    await click("sample");
    await waitText("#sample-pod", "成功");
    assert.equal(await sample.textContent(), "失败");
    await page.locator("#events button").first().click();
    const chain = [];
    for (const level of ["Service 数据面同步", "EndpointSlice 协调", "Readiness 探针", "注入 Readiness 故障"]) {
      await page.locator("#detail button").filter({ hasText: level }).last().click();
      chain.push(await read("#detail h3"));
    }
    assert.equal(chain.length, 4);
    await page.locator("#events button").first().click();
    if (engine === "ts") await page.screenshot({ path: resolve(target, "chrome-prototype.png"), fullPage: true });

    await click("restore");
    for (let i = 0; i < 3; i++) await click("step");
    await click("sample");
    await waitText("#sample-service", "成功");
    await click("finish");
    await waitText("#prediction-feedback", "4 项");
    assert.equal(await page.locator("#observations").isVisible(), true);

    const download = page.waitForEvent("download");
    await click("export");
    const exported = await download;
    const data = await readFile(await exported.path());
    assert(JSON.parse(data).actions.length >= 6);
    await page.locator("#import").setInputFiles({ name: "replay.json", mimeType: "application/json", buffer: data });
    await waitText("#event-count", "等待");
    await page.locator("#speed").selectOption("4");
    await click("play");
    await waitText("#sample-service", "成功");
    await click("pause");
    await page.waitForTimeout(180);
    const paused = await read("#time");
    await page.waitForTimeout(260);
    assert.equal(await read("#time"), paused);
    await click("play");
    await click("reset");
    await page.waitForTimeout(300);
    assert.equal(await read("#time"), "0.000 s");
    await waitText("#event-count", "等待");

    await page.evaluate(() => {
      const original = File.prototype.text;
      File.prototype.text = function () {
        return this.name === "slow.json"
          ? new Promise(resolve => setTimeout(() => resolve(original.call(this)), 220))
          : original.call(this);
      };
    });
    await page.locator("#import").setInputFiles({ name: "slow.json", mimeType: "application/json", buffer: data });
    await click("reset");
    await page.waitForTimeout(320);
    const resetDownload = page.waitForEvent("download");
    await click("export");
    const resetFile = await resetDownload;
    assert.equal(JSON.parse(await readFile(await resetFile.path())).actions.length, 0, "late import overwrote reset");

    const invalid = Buffer.from(data.toString().replace("readiness/v2", "readiness/v99"));
    await page.locator("#import").setInputFiles({ name: "invalid.json", mimeType: "application/json", buffer: invalid });
    await waitText("#error", "不支持");
    await page.locator("#threshold").fill("1");
    await page.locator("#period").fill("900");
    await page.getByRole("button", { name: "应用并重置" }).click();
    for (let i = 0; i < 4; i++) await click("step");
    await click("fault");
    await click("step");
    await waitText("#probe", "失败 1/1");
    assert.equal(await read("#ready"), "Ready = false");
    const overBudget = Buffer.from(JSON.stringify({ ...JSON.parse(data.toString()), budget: 2, actions: [] }));
    await page.locator("#import").setInputFiles({ name: "budget.json", mimeType: "application/json", buffer: overBudget });
    await waitText("#event-count", "等待");
    await click("step");
    await click("step");
    await click("step");
    await waitText("#error", "事件预算耗尽");
    ui.push({ engine, staleImportRejected: true, budgetImport: true, evidenceUnlock: true, samples: "passed", initialCause: true, shortFault: true, pathChain: chain,
      predictionReveal: true, parameters: true, replay: true, pause: true, reset: true, invalidImport: true });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base + "/");
  await page.locator("#step").click();
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "mobile overflow");
  await page.screenshot({ path: resolve(target, "chrome-mobile.png"), fullPage: true });
  assert.deepEqual(errors, []);
  await writeFile(resolve(target, "chrome-ui.json"), JSON.stringify({ ui, mobileNoOverflow: true, pageErrors: errors }, null, 2) + "\n");
} finally {
  await browser.close();
}
