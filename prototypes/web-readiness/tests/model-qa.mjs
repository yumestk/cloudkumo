// Independent reference: an unsorted agenda and state derived from committed history.
import assert from "node:assert/strict";
import { defaults, scenario, validateCommand } from "../dist/prototypes/web-readiness/src/contract.js";
import { dispatch } from "../dist/spikes/runtime-typescript/engine.js";

const kinds = ["readiness_fault", "readiness_restored", "request_sample"];
const state0 = { running: false, readiness_http_ok: false, pod_ready: false, endpoint_ready: false,
  service_route: false, success_streak: 0, failure_streak: 0, restarts: 0 };
const priority = ["pod_running", kinds.slice(0, 2), ["readiness_probe", "endpoint_reconcile", "service_sync"], "request_sample"];
const rank = kind => priority.findIndex(group => Array.isArray(group) ? group.includes(kind) : group === kind);
const command = message => structuredClone(dispatch(validateCommand(message)));
const cfg = overrides => ({ ...defaults, ...overrides });

function reference(input) {
  const ledger = [];
  let id = 0;
  const agenda = [];
  let cursor = 0;
  let error;
  const push = (kind, at_ms, trigger) => agenda.push({ kind, at_ms, trigger, id: ++id });
  const state = key => ledger.findLast(e => e.before[key] !== e.after[key]);
  push("pod_running", 0);
  while (true) {
    const now = ledger.at(-1)?.at_ms ?? 0;
    while (input.actions[cursor]?.after === ledger.length) push(input.actions[cursor++].kind, now);
    agenda.sort((a, b) => a.at_ms - b.at_ms || rank(a.kind) - rank(b.kind) || a.id - b.id);
    const e = agenda.shift();
    if (!e || e.at_ms > input.horizon_ms) {
      if (cursor < input.actions.length) error = "录制动作的游标超出场景终点";
      break;
    }
    if (ledger.length >= input.budget) {
      error = "事件预算耗尽";
      break;
    }
    const { kind, at_ms, id } = e;
    const before = ledger.at(-1)?.after ?? state0;
    const after = { ...before };
    const r = { id, index: ledger.length + 1, at_ms, kind, reason: kind, before, after, causes: [] };
    const edge = (role, id) => { if (id !== undefined) r.causes.push({ id, role }); };
    edge("trigger", e.trigger);
    if (kind === "pod_running") {
      after.running = true;
      after.readiness_http_ok = true;
      const unsigned32 = (1n << 32n) - 1n;
      let word = BigInt(input.seed || 0x6d2b79f5);
      for (const k of [13n, -17n, 5n]) word = (word ^ (k > 0 ? word << k : word >> -k)) & unsigned32;
      push("readiness_probe", Number(word % BigInt(input.jitter_ms + 1)), id);
    } else if (kind === "readiness_fault" || kind === "readiness_restored") {
      after.readiness_http_ok = kind === "readiness_restored";
    } else if (kind === "readiness_probe") {
      edge("health", ledger.findLast(x => ["pod_running", ...kinds.slice(0, 2)].includes(x.kind))?.id);
      const history = ledger.filter(x => x.kind === kind);
      edge("previous_probe", history.at(-1)?.id);
      const success = before.readiness_http_ok;
      r.reason = success ? "probe_success" : "probe_failure";
      const firstOpposite = history.findLastIndex(x => x.reason !== r.reason);
      const streak = history.length - firstOpposite;
      after.success_streak = success ? Math.min(streak, input.success_threshold) : 0;
      after.failure_streak = success ? 0 : Math.min(streak, input.failure_threshold);
      const threshold = success ? input.success_threshold : input.failure_threshold;
      if (streak >= threshold) after.pod_ready = success;
      if (after.pod_ready !== before.pod_ready) push("endpoint_reconcile", at_ms + input.slice_delay_ms, id);
      push("readiness_probe", at_ms + input.period_ms, id);
    } else if (kind === "endpoint_reconcile") {
      edge("read", state("pod_ready")?.id);
      after.endpoint_ready = before.pod_ready;
      if (after.endpoint_ready !== before.endpoint_ready) push("service_sync", at_ms + input.route_delay_ms, id);
    } else if (kind === "service_sync") {
      edge("read", state("endpoint_ready")?.id);
      after.service_route = before.endpoint_ready;
    } else {
      const previousSync = ledger.findLast(x => x.kind === "service_sync");
      edge(previousSync ? "read" : "initial", previousSync?.id ?? ledger[0]?.id);
      if (!previousSync) r.reason = "initial_route_empty";
      r.pod_http_ok = before.running;
      r.service_http_ok = before.running && before.service_route;
    }
    ledger.push(r);
  }
  return { events: ledger, state: ledger.at(-1)?.after ?? state0, count: ledger.length,
    at_ms: ledger.at(-1)?.at_ms ?? 0, done: true, ...(error ? { error } : {}) };
}

function run(input, batch, live = false) {
  command({ op: "init", scenario: live ? { ...input, actions: [] } : input });
  const events = [];
  let cursor = 0;
  while (true) {
    if (live) {
      while (input.actions[cursor]?.after === events.length) command({ op: "act", kind: input.actions[cursor++].kind });
    }
    const result = command({ op: "step", count: live ? 1 : batch });
    events.push(...result.events);
    if (result.done) return { ...result, events };
  }
}

function checkGraph(result) {
  const byId = new Map();
  for (const event of result.events) {
    assert(!byId.has(event.id));
    assert(event.at_ms >= (result.events[event.index - 2]?.at_ms ?? 0));
    event.causes.forEach(ref => assert(byId.has(ref.id), "dangling or forward causal edge"));
    byId.set(event.id, event);
    if (event.kind !== "request_sample" || event.service_http_ok) continue;
    const link = event.causes[0];
    const source = byId.get(link.id);
    if (link.role === "initial") {
      assert.equal(source.kind, "pod_running");
      continue;
    }
    assert.equal(source.kind, "service_sync");
    assert.equal(source.after.service_route, false);
    const endpoint = byId.get(source.causes.find(x => x.role === "read").id);
    const probe = byId.get(endpoint.causes.find(x => x.role === "read").id);
    const fault = byId.get(probe.causes.find(x => x.role === "health").id);
    assert.equal(endpoint.kind, "endpoint_reconcile");
    assert.equal(probe.after.pod_ready, false);
    assert.equal(fault.kind, "readiness_fault");
  }
}

const seedList = [0, 1, 42, 0x1a5e2026, 0x6d2b79f5, 0xc0ffee, 0x80000000, 0xffffffff];
function generated(seed, caseNumber) {
  let word = (seed + Math.imul(caseNumber, 0x9e3779b9)) >>> 0;
  const rand = (limit) => {
    word = (Math.imul(word, 1664525) + 1013904223) >>> 0;
    return (word >>> 8) % limit;
  };
  const horizon = 5 + rand(225);
  const period = 1 + rand(Math.min(35, horizon));
  const budget = 1 + rand(160);
  const actions = Array.from({ length: rand(26) }, () => ({ after: rand(Math.min(65, budget)), kind: kinds[rand(3)] }));
  return cfg({ seed, horizon_ms: horizon, period_ms: period, jitter_ms: rand(period), failure_threshold: 1 + rand(4),
    success_threshold: 1 + rand(4), slice_delay_ms: 1 + rand(horizon), route_delay_ms: 1 + rand(horizon), budget,
    actions: actions.sort((a, b) => a.after - b.after) });
}

let compared = 0;
let eventCount = 0;
const coverage = { abort: 0, unreachable: 0, delayedRead: 0, blockedService: 0, blockedAfterSync: 0, liveReplay: 0, recordedAfterLastAutomaticEvent: 0 };
const selections = process.argv.length > 2 ? [[Number(process.argv[2]), Number(process.argv[3])]] :
  seedList.flatMap(seed => Array.from({ length: 180 }, (_, caseNumber) => [seed, caseNumber]));
for (const [seed, caseNumber] of selections) {
  // Bias every fifth case towards rapid readiness transitions with overlapping delayed reconciles.
  const generatedCase = generated(seed, caseNumber);
  const input = caseNumber % 5 === 0 ? { ...generatedCase, period_ms: 1, jitter_ms: 0, failure_threshold: 1,
    success_threshold: 1, budget: Math.max(generatedCase.budget, 100),
    slice_delay_ms: Math.min(generatedCase.horizon_ms, 5), route_delay_ms: Math.min(generatedCase.horizon_ms, 4),
    actions: Array.from({ length: 32 }, (_, i) => ({ after: Math.floor(i / 2) * 4 + 3, kind: i % 2
      ? "request_sample" : i % 4 === 0 ? "readiness_fault" : "readiness_restored" })) } : generatedCase;
  try {
    const ordered = JSON.parse(JSON.stringify(input));
    const expected = reference(ordered);
    assert.deepEqual(run(ordered, 1), expected);
    assert.deepEqual(run(ordered, 1 + caseNumber % 128), expected);
    checkGraph(expected);
    if (!expected.error && ordered.actions.length > 0) {
      // A scheduled recording can extend the final cursor, but a live action cannot reopen a completed session.
      const liveReachable = ordered.actions.every(({ after }, i, actions) => i > 0 && actions[i - 1].after === after ||
        reference({ ...ordered, actions: actions.slice(0, i) }).count > after);
      if (liveReachable) {
        assert.deepEqual(run(ordered, 1, true), expected);
        coverage.liveReplay++;
      } else {
        coverage.recordedAfterLastAutomaticEvent++;
      }
    }
    coverage.abort += Number(expected.error === "事件预算耗尽");
    coverage.unreachable += Number(expected.error === "录制动作的游标超出场景终点");
    coverage.delayedRead += expected.events.filter(e => ["endpoint_reconcile", "service_sync"].includes(e.kind) &&
      e.causes.length === 2 && e.causes[0].id !== e.causes[1].id).length;
    coverage.blockedService += expected.events.filter(e => e.service_http_ok === false).length;
    coverage.blockedAfterSync += expected.events.filter(e => e.service_http_ok === false && e.causes[0].role === "read").length;
    eventCount += expected.count;
    compared++;
  } catch (error) {
    console.error(JSON.stringify({ seed, caseNumber, input }, null, 2));
    throw error;
  }
}

const edge = cfg({ horizon_ms: 1, period_ms: 1, jitter_ms: 0, slice_delay_ms: 1, route_delay_ms: 1, budget: 4 });
assert.deepEqual(run(edge, 1).events.map(e => [e.at_ms, e.kind]),
  [[0, "pod_running"], [0, "readiness_probe"], [1, "endpoint_reconcile"], [1, "readiness_probe"]]);
assert.equal(run({ ...edge, budget: 3 }, 128).error, "事件预算耗尽");
assert.equal(run(edge, 128).error, undefined);
const same = run({ ...edge, budget: 7, actions: [kinds[0], kinds[1], kinds[2]].map(kind => ({ after: 0, kind })) }, 7);
assert.deepEqual(same.events.slice(0, 5).map(e => e.kind), ["pod_running", ...kinds.slice(0, 2), "readiness_probe", kinds[2]]);
for (const [key, value] of [
  ["seed", 2 ** 32], ["seed", -1], ["seed", 0.5], ["budget", 4097], ["budget", NaN], ["horizon_ms", Infinity],
  ["period_ms", "1"], ["slice_delay_ms", 0], ["route_delay_ms", 60001], ["failure_threshold", 21],
  ["success_threshold", 0], ["actions", [{ after: 4096, kind: "request_sample" }]],
  ["actions", Array.from({ length: 129 }, () => ({ after: 0, kind: "request_sample" }))],
]) assert.throws(() => scenario({ ...defaults, [key]: value }));
for (const count of [0, 129, 1.1, NaN, Infinity, Number.MAX_SAFE_INTEGER]) assert.throws(() => command({ op: "step", count }));

if (selections.length > 1) {
  for (const [key, count] of Object.entries(coverage)) assert(count > 0, `missing generated coverage: ${key}`);
}

// Imported actions are immutable until their prefix has been consumed.
command({ op: "init", scenario: cfg({ actions: [{ after: 0, kind: "readiness_fault" }] }) });
assert.throws(() => command({ op: "act", kind: "readiness_restored" }), /先重放/);
command({ op: "step", count: 1 }); // the recorded action has entered the queue
assert.throws(() => command({ op: "act", kind: "readiness_restored" }), /先重放/);
command({ op: "step", count: 1 }); // now the recorded action has executed
assert.doesNotThrow(() => command({ op: "act", kind: "readiness_restored" }));

const terminal = { ...edge, budget: 10 };
for (const count of [4, 128]) {
  command({ op: "init", scenario: terminal });
  assert.equal(command({ op: "step", count }).done, true);
  assert.throws(() => command({ op: "act", kind: "request_sample" }), /已经结束/);
}
const lastCursor = { ...terminal, actions: [{ after: 4, kind: "request_sample" }] };
assert.equal(run(lastCursor, 4).events.at(-1).kind, "request_sample");
assert.deepEqual(run(lastCursor, 4), run(lastCursor, 128));

console.log(JSON.stringify({ engine: "TypeScript", seeds: [...new Set(selections.map(x => x[0]))], compared,
  referenceEvents: eventCount, coverage, boundaryChecks: true, replayGuard: true, terminalStatus: true }, null, 2));
