import { Client, type Runtime } from "./client.js";
import { defaults, type ActionKind, type Record, type Scenario } from "./contract.js";

function assert(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message);
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") {
    const obj = value as { [key: string]: unknown };
    return "{" + Object.keys(obj).sort().map(key => JSON.stringify(key) + ":" + canonical(obj[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}

const timings = (entries: { metrics: { rtt: number; compute: number; bytes: number } }[]) =>
  entries.map(e => e.metrics);
const sleep = (ms: number) => new Promise<void>(resolve => window.setTimeout(resolve, ms));
const make = (partial: Partial<Scenario>) => ({ ...defaults, ...partial });

async function run(client: Client, input: Scenario, chunk: number) {
  await client.send({ op: "init", scenario: input });
  const records: Record[] = [];
  while (true) {
    const answer = await client.send({ op: "step", count: chunk });
    records.push(...answer.events);
    if (answer.done) return { records, state: answer.state, error: answer.error };
  }
}

function validate(records: Record[]) {
  const processed = new Set<number>();
  for (const [i, event] of records.entries()) {
    assert(event.index === i + 1 && !processed.has(event.id), "event order/index/id");
    assert(!i || records[i - 1].at_ms <= event.at_ms, "virtual time regressed");
    assert(event.causes.every(ref => processed.has(ref.id)), "causal edge to future/missing event");
    assert(!i || canonical(records[i - 1].after) === canonical(event.before), "state chain broken");
    assert(event.after.running && event.after.restarts === 0, "Pod/liveness boundary");
    processed.add(event.id);
  }
}

async function pulses(client: Client, pattern: string) {
  const cfg = make({ jitter_ms: 0, horizon_ms: 40000 });
  await client.send({ op: "init", scenario: cfg });
  const records: Record[] = [];
  const actions: Scenario["actions"] = [];
  async function until(match: (event: Record) => boolean) {
    for (let i = 0; i < 24; i++) {
      const r = await client.send({ op: "step", count: 1 });
      const event = r.events[0];
      assert(event && !r.error, "unexpected end while waiting for pulse");
      records.push(event);
      if (match(event)) return event;
    }
    throw Error("pulse expectation not reached");
  }
  async function act(kind: ActionKind) {
    actions.push({ after: records.length, kind });
    await client.send({ op: "act", kind });
    return until(e => e.kind === kind);
  }
  await until(e => e.kind === "service_sync" && e.after.service_route);
  let expected = true;
  let failureStreak = 0;
  for (const sample of pattern) {
    if (sample === "F" && expected) await act("readiness_fault");
    if (sample === "S" && !expected) await act("readiness_restored");
    expected = sample === "S";
    failureStreak = expected ? 0 : failureStreak + 1;
    const event = await until(e => e.kind === "readiness_probe");
    assert(event.reason === (expected ? "probe_success" : "probe_failure"), "injected probe observation mismatch");
    assert(event.after.pod_ready === (failureStreak < 2), "independent threshold expectation");
    if (event.before.pod_ready !== event.after.pod_ready) {
      const sync = await until(e => e.kind === "service_sync");
      assert(sync.after.service_route === event.after.pod_ready, "stable route expectation");
    }
    const request = await act("request_sample");
    assert(request.pod_http_ok && request.service_http_ok === (failureStreak < 2), "independent request projection");
  }
  validate(records);
  const replay = await run(client, { ...cfg, actions }, 9);
  assert(canonical(replay.records.slice(0, records.length)) === canonical(records), "live input replay diverged");
  return { transitions: records.slice(4).filter(e => e.before.pod_ready !== e.after.pod_ready)
    .map(e => e.after.pod_ready), probes: pattern, records };
}

async function scenarios(runtime: Runtime) {
  const client = new Client(runtime);
  const suite: { [key: string]: unknown } = {};
  try {
    const inputs = [
      make({ jitter_ms: 0, actions: [{ after: 0, kind: "request_sample" }, { after: 7, kind: "readiness_fault" },
        { after: 12, kind: "request_sample" }, { after: 15, kind: "readiness_restored" }, { after: 20, kind: "request_sample" }] }),
      make({ period_ms: 900, failure_threshold: 1, success_threshold: 2, slice_delay_ms: 1700,
        seed: 4294967295, actions: [{ after: 9, kind: "readiness_fault" }, { after: 11, kind: "readiness_restored" }] }),
      make({ seed: 0, budget: 5, period_ms: 2500 }),
      make({ horizon_ms: 5, period_ms: 5, jitter_ms: 0, slice_delay_ms: 2, route_delay_ms: 2,
        actions: [{ after: 300, kind: "request_sample" }] }),
      make({ jitter_ms: 0, failure_threshold: 1, slice_delay_ms: 2500,
        actions: [{ after: 5, kind: "readiness_fault" }, { after: 7, kind: "readiness_restored" }] }),
    ];
    for (const [i, input] of inputs.entries()) {
      const stepped = await run(client, input, 1);
      const continuous = await run(client, input, 128);
      const replay = await run(client, input, 17);
      assert(canonical(stepped) === canonical(continuous) && canonical(stepped) === canonical(replay), "batch/step/replay equivalence");
      validate(stepped.records);
      if (i === 0) {
        const first = stepped.records.find(e => e.kind === "request_sample")!;
        assert(first.reason === "initial_route_empty" && first.service_http_ok === false &&
          first.causes[0].role === "initial", "initial attribution without a fault");
      }
      if (i === 1) {
        const probes = stepped.records.filter(e => e.kind === "readiness_probe");
        assert(probes.length >= 2 && probes[1].at_ms - probes[0].at_ms === input.period_ms, "period input ignored");
        const firstLoss = probes.find(e => e.before.pod_ready && !e.after.pod_ready);
        assert(firstLoss?.after.failure_streak === 1, "changed failure threshold ignored");
      }
      if (i === 2) assert(stepped.error === "事件预算耗尽", "budget not enforced");
      if (i === 3) assert(stepped.error === "录制动作的游标超出场景终点", "unreachable cursor not rejected");
      if (i === 4) {
        const late = stepped.records.find(e => e.kind === "endpoint_reconcile" && e.at_ms === 6500);
        assert(late?.causes.length === 2 && late.causes[0].role === "trigger" &&
          late.causes[1].role === "read" && late.causes[0].id !== late.causes[1].id &&
          late.before.pod_ready && late.after.endpoint_ready, "late reconcile did not preserve trigger versus actual read");
      }
      suite[`vector-${i + 1}`] = continuous;
    }
    for (const pattern of ["FS", "FFS", "FFSSFFS"]) suite[pattern] = await pulses(client, pattern);
    for (const scenario of [
      { ...defaults, model: "future" }, { ...defaults, period_ms: 0 }, { ...defaults, budget: 9000 },
      { ...defaults, seed: -1 }, { ...defaults, typo: true },
      { ...defaults, actions: [{ after: 6, kind: "request_sample" }, { after: 5, kind: "readiness_fault" }] },
    ]) {
      const invalid = { op: "init", scenario } as Parameters<Client["send"]>[0];
      assert(await client.send(invalid).then(() => false, () => true), "invalid input not rejected");
    }
    await client.send({ op: "init", scenario: defaults });
    await client.send({ op: "step", count: 1 });
    await sleep(55);
    const stepAfterPause = await client.send({ op: "step", count: 1 });
    assert(stepAfterPause.count === 2, "Worker advanced during pause");
    const pending = client.send({ op: "step", count: 128 });
    const cancellation = pending.then(() => false, () => true);
    client.close();
    assert(await cancellation, "in-flight command survived cancellation");
    const replacement = new Client(runtime);
    try {
      const reset = await replacement.send({ op: "init", scenario: defaults });
      const first = await replacement.send({ op: "step", count: 1 });
      assert(reset.count === 0 && first.count === 1 && first.events[0].id === 1, "reset leaked old state");
    } finally { replacement.close(); }
    return suite;
  } finally { client.close(); }
}

async function startSample(engine: Runtime) {
  const start = performance.now();
  const worker = new Client(engine);
  try {
    await worker.send({ op: "init", scenario: defaults });
    await worker.send({ op: "step", count: 1 });
    return performance.now() - start;
  } finally { worker.close(); }
}

async function measure(engine: Runtime) {
  const client = new Client(engine);
  try {
    const scheduleGap: number[] = [];
    let last = performance.now();
    const heartbeat = window.setInterval(() => {
      const now = performance.now();
      scheduleGap.push(now - last);
      last = now;
    }, 16);
    let previousFrame = performance.now();
    const frameGaps: number[] = [];
    let frame = 0;
    const track = (now: number) => {
      frameGaps.push(now - previousFrame);
      previousFrame = now;
      frame = requestAnimationFrame(track);
    };
    frame = requestAnimationFrame(track);
    try {
      const scenario = make({ horizon_ms: 60000, period_ms: 15, jitter_ms: 1 });
      const reset = [];
      const step = [];
      const batch = [];
      const cancel = [];
      for (let i = 0; i < 7; i++) {
        reset.push(await client.send({ op: "init", scenario }));
        step.push(await client.send({ op: "step", count: 1 }));
        for (let j = 0; j < 8; j++) batch.push(await client.send({ op: "step", count: 64 }));
        await sleep(24);
        const temporary = new Client(engine);
        await temporary.send({ op: "init", scenario });
        const pending = temporary.send({ op: "step", count: 128 }).catch(() => undefined);
        const start = performance.now();
        temporary.close();
        await pending;
        cancel.push(performance.now() - start);
      }
      return { reset: timings(reset), step: timings(step), batch64: timings(batch),
        cancellation_ms: cancel, heartbeat_gaps_ms: scheduleGap, frame_gaps_ms: frameGaps };
    } finally {
      clearInterval(heartbeat);
      cancelAnimationFrame(frame);
    }
  } finally { client.close(); }
}

async function uiSmoke(engine: Runtime) {
  const frame = document.createElement("iframe");
  frame.title = "本机原型验证";
  frame.style.cssText = "position:absolute;width:1px;height:1px;left:-2000px";
  frame.src = `./?engine=${engine}`;
  const loaded = new Promise<void>(resolve => frame.addEventListener("load", () => resolve(), { once: true }));
  document.body.append(frame);
  try {
    await loaded;
    const dom = frame.contentDocument!;
    const button = (id: string) => dom.getElementById(id) as HTMLButtonElement;
    const read = (id: string) => dom.getElementById(id)?.textContent;
    async function until(ok: () => boolean) {
      for (let i = 0; i < 120; i++) {
        if (ok()) return;
        await sleep(20);
      }
      throw Error(`prototype smoke timed out (${engine})`);
    }
    await until(() => !button("play").disabled && read("phase") === "已暂停");
    button("play").click();
    await until(() => (read("events") ?? "").includes("容器启动"));
    const pausedAt = performance.now();
    button("pause").click();
    await until(() => read("phase") === "已暂停");
    const pauseMs = performance.now() - pausedAt;
    const paused = read("time");
    await sleep(480);
    assert(read("time") === paused, "prototype advanced after pause");
    const resetAt = performance.now();
    button("reset").click();
    await until(() => !button("play").disabled && read("time") === "0.000 s");
    const resetMs = performance.now() - resetAt;
    assert(read("events") === "", "old events after prototype reset");
    button("sample").click();
    await until(() => !button("step").disabled);
    button("step").click();
    await until(() => read("sample-service") === "失败");
    (dom.querySelector("#events button") as HTMLButtonElement).click();
    assert(read("detail")?.includes("初始状态来源"), "missing initial route explanation in prototype");
    return { paused: true, reset_empty: true, initial_cause: true, pause_observed_ms: pauseMs, reset_observed_ms: resetMs };
  } finally {
    frame.remove();
  }
}

const status = document.querySelector("#report-status")!;
async function runAll() {
  status.textContent = "正在运行";
  const startups: { ts: number[]; go: number[] } = { ts: [], go: [] };
  for (let i = 0; i < 7; i++) {
    // Alternate between runtimes so the first position is shared.
    for (const candidate of (i % 2 === 0 ? ["ts", "go"] : ["go", "ts"]) as Runtime[]) {
      startups[candidate].push(await startSample(candidate));
    }
  }
  const typescript = await scenarios("ts");
  const go = await scenarios("go");
  assert(canonical(typescript) === canonical(go), "cross-engine semantic projection diverged");
  const measured = { ts: await measure("ts"), go: await measure("go") };
  const ui_smoke = { ts: await uiSmoke("ts"), go: await uiSmoke("go") };
  return { timestamp: new Date().toISOString(), user_agent: navigator.userAgent,
    device_memory: (navigator as Navigator & { deviceMemory?: number }).deviceMemory,
    browser_visibility: document.visibilityState, logical_cpus: navigator.hardwareConcurrency,
    contract: defaults.model, ui_smoke, start_ms: startups, measurements: measured, parity: true,
    validated_cases: Object.keys(typescript),
    pulse_projection: Object.fromEntries(["FS", "FFS", "FFSSFFS"].map(pattern => {
      const { transitions, probes } = typescript[pattern] as Awaited<ReturnType<typeof pulses>>;
      return [pattern, { transitions, probes }];
    })),
    checks: ["causal DAG", "state continuity", "single vs batch", "replay", "live input", "initial attribution",
      "invalid input", "budget exhaust", "unreachable replay", "pause", "cancel in-flight", "reset isolation"],
  };
}

async function runPage() {
  const button = document.querySelector<HTMLButtonElement>("#run-bench")!;
  button.disabled = true;
  let result: object;
  try {
    result = await runAll();
    status.textContent = "完成";
  } catch (error) {
    result = { user_agent: navigator.userAgent, error: String(error) };
    status.textContent = "失败";
  } finally {
    button.disabled = false;
  }
  document.querySelector("#results")!.textContent = JSON.stringify(result, null, 2);
  const nonce = new URL(location.href).searchParams.get("record");
  if (nonce) {
    const response = await fetch(`/result/${encodeURIComponent(nonce)}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(result),
    });
    if (!response.ok) status.textContent += " · 报告保存失败";
  }
}
document.querySelector<HTMLButtonElement>("#run-bench")!.onclick = () => { void runPage(); };
if (new URL(location.href).searchParams.has("record")) void runPage();
