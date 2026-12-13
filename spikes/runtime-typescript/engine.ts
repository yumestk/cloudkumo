import { initial, type Command, type Kind, type Scenario, type State, type Record, type Result, type Role } from "../../prototypes/web-readiness/src/contract.js";

type Event = { at: number; id: number; kind: Kind; trigger: number; recorded: boolean };
const priority: { [key in Kind]: number } = {
  pod_running: 0, readiness_fault: 1, readiness_restored: 1,
  readiness_probe: 2, endpoint_reconcile: 2, service_sync: 2, request_sample: 3,
};

class Run {
  state: State = { ...initial };
  queue: Event[] = [];
  time = 0;
  count = 0;
  error?: string;
  done = false;
  recordedRemaining: number;
  #id = 0;
  #nextAction = 0;
  #executed = new Set<number>();
  #start = 0;
  #health = 0;
  #probe = 0;
  #pod = 0;
  #slice = 0;
  #route = 0;

  constructor(readonly cfg: Scenario) {
    this.recordedRemaining = cfg.actions.length;
    this.schedule(0, "pod_running");
  }

  schedule(at: number, kind: Kind, trigger = 0, recorded = false) {
    const event = { at, id: ++this.#id, kind, trigger, recorded };
    const precedes = (other: Event) => at < other.at ||
      (at === other.at && priority[kind] < priority[other.kind]);
    const i = this.queue.findIndex(precedes);
    this.queue.splice(i < 0 ? this.queue.length : i, 0, event);
  }

  take(): Record {
    const event = this.queue.shift()!;
    this.time = event.at;
    const state = this.state;
    const before = { ...state };
    const causes: Record["causes"] = [];
    const cause = (id: number, role: Role) => { if (id) causes.push({ id, role }); };
    cause(event.trigger, "trigger");
    const record: Record = { id: event.id, index: ++this.count, kind: event.kind, at_ms: event.at,
      reason: event.kind, before, after: state, causes };
    switch (event.kind) {
      case "pod_running": {
        state.running = state.readiness_http_ok = true;
        this.#health = this.#start = event.id;
        let x = this.cfg.seed || 0x6d2b79f5;
        x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
        this.schedule((x >>> 0) % (this.cfg.jitter_ms + 1), "readiness_probe", event.id);
        break;
      }
      case "readiness_fault":
      case "readiness_restored":
        state.readiness_http_ok = event.kind === "readiness_restored";
        this.#health = event.id;
        break;
      case "readiness_probe":
        cause(this.#health, "health");
        cause(this.#probe, "previous_probe");
        this.#probe = event.id;
        if (state.readiness_http_ok) {
          record.reason = "probe_success";
          state.success_streak = Math.min(state.success_streak + 1, this.cfg.success_threshold);
          state.failure_streak = 0;
          if (state.success_streak >= this.cfg.success_threshold) state.pod_ready = true;
        } else {
          record.reason = "probe_failure";
          state.success_streak = 0;
          state.failure_streak = Math.min(state.failure_streak + 1, this.cfg.failure_threshold);
          if (state.failure_streak >= this.cfg.failure_threshold) state.pod_ready = false;
        }
        if (state.pod_ready !== before.pod_ready) {
          this.#pod = event.id;
          this.schedule(this.time + this.cfg.slice_delay_ms, "endpoint_reconcile", event.id);
        }
        this.schedule(this.time + this.cfg.period_ms, "readiness_probe", event.id);
        break;
      case "endpoint_reconcile":
        cause(this.#pod, "read");
        state.endpoint_ready = state.pod_ready;
        if (state.endpoint_ready !== before.endpoint_ready) {
          this.#slice = event.id;
          this.schedule(this.time + this.cfg.route_delay_ms, "service_sync", event.id);
        }
        break;
      case "service_sync":
        cause(this.#slice, "read");
        state.service_route = state.endpoint_ready;
        this.#route = event.id;
        break;
      case "request_sample":
        cause(this.#route || this.#start, this.#route ? "read" : "initial");
        record.reason = this.#route ? "request_sample" : "initial_route_empty";
        record.pod_http_ok = state.running;
        record.service_http_ok = state.running && state.service_route;
        break;
    }
    if (!state.running || state.restarts || (state.success_streak && state.failure_streak) ||
      causes.some(ref => !this.#executed.has(ref.id))) throw Error("模型状态或因果引用不满足不变量");
    this.#executed.add(event.id);
    if (event.recorded) this.recordedRemaining--;
    record.after = { ...state };
    return record;
  }

  stopAtBoundary(): boolean {
    if (!this.queue.length || this.queue[0].at > this.cfg.horizon_ms) {
      this.done = true;
      if (this.#nextAction < this.cfg.actions.length) this.error = "录制动作的游标超出场景终点";
    } else if (this.count >= this.cfg.budget) {
      this.done = true;
      this.error = "事件预算耗尽";
    }
    return this.done;
  }

  advance(count: number): Record[] {
    const out: Record[] = [];
    for (let i = 0; i < count && !this.done; i++) {
      let action = this.cfg.actions[this.#nextAction];
      while (action && action.after === this.count) {
        this.schedule(this.time, action.kind, 0, this.recordedRemaining > 0);
        action = this.cfg.actions[++this.#nextAction];
      }
      if (this.stopAtBoundary()) break;
      out.push(this.take());
    }
    // A recorded action at this cursor may still add an event at the current time.
    if (!this.done && this.cfg.actions[this.#nextAction]?.after !== this.count) this.stopAtBoundary();
    return out;
  }

  result(events: Record[] = []): Result {
    return { state: this.state, events, at_ms: this.time, count: this.count, done: this.done,
      ...(this.error ? { error: this.error } : {}) };
  }
}

let run: Run | undefined;
export function dispatch(command: Command): Result {
  if (command.op === "init") run = new Run(structuredClone(command.scenario));
  if (!run) throw Error("请先开启实验");
  if (command.op === "act") {
    if (run.done || run.count >= run.cfg.budget) throw Error("本轮已经结束，请重置");
    if (run.recordedRemaining) throw Error("请先重放已录制的动作");
    if (run.cfg.actions.length >= 128) throw Error("本轮动作已达上限");
    run.cfg.actions.push({ after: run.count, kind: command.kind });
  }
  return run.result(command.op === "step" ? run.advance(command.count) : []);
}
