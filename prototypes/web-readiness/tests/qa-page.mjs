import { Client } from "./prototypes/web-readiness/src/client.js";
import { defaults } from "./prototypes/web-readiness/src/contract.js";

const query = new URL(location.href).searchParams;
const output = document.querySelector("#report");
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
function check(condition, message) {
  if (!condition) throw Error(message);
}
async function until(predicate, message, timeout = 8000) {
  const start = performance.now();
  while (!predicate()) {
    if (performance.now() - start > timeout) throw Error(message);
    await wait(8);
  }
}

const base = { ...defaults };
const exact = { ...base, horizon_ms: 4092, period_ms: 1, jitter_ms: 0, slice_delay_ms: 1, route_delay_ms: 1 };
const over = { ...exact, horizon_ms: 4093 };

async function app() {
  const frame = document.createElement("iframe");
  frame.title = "CloudKumo QA fixture";
  frame.style.cssText = "width:950px;height:720px;border:0";
  const site = new URL("./?instrument=1", location.href);
  document.body.append(frame);

  const navigate = async () => {
    const loaded = new Promise(resolve => frame.addEventListener("load", resolve, { once: true }));
    frame.src = site.href;
    await loaded;
    await until(() => frame.contentDocument?.getElementById("phase")?.textContent === "已暂停", "app startup");
  };
  await navigate();

  const doc = () => frame.contentDocument;
  const win = () => frame.contentWindow;
  const get = id => doc().getElementById(id);
  const text = id => get(id).textContent;
  const click = id => get(id).click();
  const able = () => !get("step").disabled;
  const ready = () => until(able, "controls never became ready");
  const clear = async () => {
    click("reset");
    await ready();
    check(text("time") === "0.000 s" && get("events").childElementCount === 0, "reset leaked old events");
  };
  const changeFile = (scenario, name = "scenario.json") => {
    const dt = new (win().DataTransfer)();
    dt.items.add(new (win().File)([JSON.stringify(scenario)], name, { type: "application/json" }));
    const input = get("import");
    input.files = dt.files;
    input.dispatchEvent(new (win().Event)("change", { bubbles: true }));
  };
  const count = () => /共 (\d+) 条/.exec(text("event-count"))?.[1] ?? "0";
  return { frame, navigate, doc, win, get, text, click, able, ready, clear, changeFile, count };
}

async function appChecks(a) {
  const { get, text, click, ready, clear, changeFile, doc, win, count } = a;
  check(get("observations").hidden, "answers visible before the round");
  const styles = doc().defaultView.getComputedStyle(get("events"));
  check(styles.maxHeight !== "none", "relative stylesheet did not load");
  check(text("evidence").includes("浏览器不会向 Kubernetes 发出 HTTP 请求"), "synthetic request caveat is not visible");
  for (let i = 0; i < 12; i++) {
    click("play");
    click("pause");
    await ready();
    const paused = count();
    await wait(25);
    check(count() === paused, "new step after pause acknowledgement");
  }
  await clear();
  for (let i = 1; i <= 22; i++) {
    click("step");
    await ready();
    check(Number(count()) === i, "single step duplicated or lost an event");
  }
  const ids = [...get("events").querySelectorAll("button")].map(el => el.dataset.event);
  check(new Set(ids).size === 22, "duplicate event ID on timeline");
  click("play");
  get("period").value = "900";
  get("threshold").value = "3";
  get("configuration").requestSubmit();
  await ready();
  check(count() === "0" && get("period").value === "900" && text("time") === "0.000 s", "changing parameters leaked state");

  const beforeInvalid = count();
  changeFile({ ...base, model: "unrecognized" });
  await until(() => text("error").includes("不支持"), "invalid import was accepted");
  check(count() === beforeInvalid, "invalid import changed simulation state");
  const proto = win().File.prototype;
  const originalText = proto.text;
  proto.text = function () {
    return this.name === "slow.json" ? new Promise(resolve => setTimeout(() => resolve(originalText.call(this)), 130)) :
      originalText.call(this);
  };
  changeFile({ ...base, period_ms: 500 }, "slow.json");
  await clear();
  await wait(175);
  check(get("period").value === "900" && count() === "0", "stale file import overwrote reset");
  proto.text = originalText;

  changeFile({ ...base, budget: 3 });
  await until(() => get("period").value === "2000" && a.able(), "legitimate import failed");
  for (let i = 0; i < 3; i++) {
    click("step");
    if (i < 2) await ready();
  }
  await until(() => text("error").includes("预算耗尽"), "budget boundary did not report on final batch");
  await clear();
  click("step");
  await ready();
  check(count() === "1" && !text("error"), "reset did not recover from model error");

  await clear();
  win().qaDelayNext = 150;
  click("step");
  await until(() => win().qaDelayNext === 0, "worker response was not captured");
  await clear();
  await wait(200);
  check(count() === "0", "delivery queued before termination polluted new session");

  for (let i = 0; i < 80; i++) {
    click("reset");
    if (i % 4 === 0) {
      await ready();
      click("step");
    }
  }
  await ready();
  const churn = { ...win().qaWorkers };
  check(churn.created - churn.terminated === 1 && churn.unexpected === 0, "worker ownership lost");
  const oldWindow = win();
  const reloaded = new Promise(resolve => a.frame.addEventListener("load", resolve, { once: true }));
  oldWindow.location.reload();
  await reloaded;
  await ready();
  check(count() === "0" && win().qaWorkers.created === 1, "reload retained stale app state");

  const client = new Client("ts");
  try {
    await client.send({ op: "init", scenario: base });
    const nonCloneable = await client.send({ op: "step", count: () => 1 }).then(() => "", e => e.name);
    check(nonCloneable === "DataCloneError", "bad fixture for structured clone");
    const recovered = await client.send({ op: "step", count: 1 });
    check(recovered.count === 1, "message slot remained latched after DataCloneError");
    const unexpected = client.send({ op: "step", count: 128 }).then(() => "", e => e.message);
    client.close();
    check((await unexpected).includes("取消"), "terminated command did not reject");
  } finally { client.close(); }

  return { rapidPausePairs: 12, singleSteps: 22, mixedReloadAndChurn: churn, reload: true, parameterEditDuringRun: true,
    offline: "see Chrome driver", nestedStaticMount: true, delayedDeliveryRejected: true, cloneErrorRecovery: true,
    importDuringReset: true, invalidImport: true, validImportAndBudgetRecovery: true, evidenceBeforePrediction: "hidden" };
}

const bytes = value => new TextEncoder().encode(JSON.stringify(value)).length;
async function measure(input, batch) {
  const client = new Client("ts");
  try {
    await client.send({ op: "init", scenario: input });
    const events = [];
    const started = performance.now();
    const compute = [];
    const rtt = [];
    const payload = [];
    let answer;
    do {
      answer = await client.send({ op: "step", count: batch });
      events.push(...answer.events);
      compute.push(answer.metrics.compute);
      rtt.push(answer.metrics.rtt);
      payload.push(answer.metrics.bytes);
    } while (!answer.done);
    const elapsed = performance.now() - started;
    // Use the same Set membership predicate on the actual trace, separately from the runtime measurement.
    const referencePass = [];
    let edgeCount = 0;
    for (let rep = 0; rep < 7; rep++) {
      const seen = new Set();
      const start = performance.now();
      edgeCount = 0;
      for (const event of events) {
        check(!event.causes.some(ref => !seen.has(ref.id)), "causal edge points outside processed history");
        seen.add(event.id);
        edgeCount += event.causes.length;
      }
      referencePass.push(performance.now() - start);
    }
    return { count: events.length, error: answer.error ?? null, elapsed, compute, rtt, payload, edgeCount,
      referencePass, traceBytes: bytes(events), snapshotsBytes: bytes(events.map(e => [e.before, e.after])) };
  } finally { client.close(); }
}

async function timing(a) {
  const results = {};
  for (const [label, input] of [["typical", base], ["nearBudget", exact]]) {
    results[label] = {};
    for (const batch of [1, 16, 128]) {
      results[label][batch] = [];
      for (let rep = 0; rep < 3; rep++) results[label][batch].push(await measure(input, batch));
    }
  }
  results.budgetProtection = await measure(over, 128);
  check(results.nearBudget[128].every(rep => rep.count === 4096 && rep.error === null), "invalid upper-bound successful fixture");
  check(results.budgetProtection.count === 4096 && results.budgetProtection.error === "事件预算耗尽", "budget bypassed");
  const started = performance.now();
  a.win().qaFast = true;
  a.changeFile(exact);
  await until(() => a.get("period").value === "1" && a.able(), "near-budget configuration not loaded");
  a.click("play");
  await until(() => a.text("phase") === "本轮结束", "long UI timeline did not finish", 60000);
  check(a.count() === "4096", "long UI event count differs from engine");
  results.fastUITotalMs = performance.now() - started;
  results.expand = [];
  for (let i = 0; i < 36 && !a.get("older").hidden; i++) {
    const start = performance.now();
    a.click("older");
    a.get("events").getBoundingClientRect();
    results.expand.push({ rows: a.get("events").childElementCount, synchronousMs: performance.now() - start });
  }
  check(a.get("events").childElementCount === 4096, "ending DOM count differs from event count");
  return results;
}

async function audit() {
  const report = { userAgent: navigator.userAgent, timestamp: new Date().toISOString(), flags: [...query.keys()] };
  window.qaReport = report;
  let a;
  try {
    a = await app();
    report.reliability = await appChecks(a);
    if (query.has("performance")) report.performance = await timing(a);
    report.passed = true;
  } catch (error) {
    report.passed = false;
    report.error = error.message;
  } finally { a?.frame.remove(); }
  output.textContent = JSON.stringify(report, null, 2);
  if (query.has("save")) {
    const response = await fetch("./results", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(report),
    });
    if (!response.ok) output.textContent += `\nResult persistence failed (${response.status})`;
  }
  output.dataset.complete = "true";
}
void audit();
