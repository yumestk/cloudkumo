export const model = "readiness/v2";
export const actionKinds = ["readiness_fault", "readiness_restored", "request_sample"] as const;
export type ActionKind = typeof actionKinds[number];
export type Kind = ActionKind | "pod_running" | "readiness_probe" | "endpoint_reconcile" | "service_sync";
export type Action = { after: number; kind: ActionKind };
export type Role = "trigger" | "read" | "health" | "previous_probe" | "initial";
export type State = {
  running: boolean; readiness_http_ok: boolean; pod_ready: boolean; endpoint_ready: boolean;
  service_route: boolean; success_streak: number; failure_streak: number; restarts: number;
};
export type Record = {
  id: number; index: number; at_ms: number; kind: Kind; reason: string;
  before: State; after: State; causes: { id: number; role: Role }[];
  pod_http_ok?: boolean; service_http_ok?: boolean;
};
export type Scenario = {
  format: 1; model: typeof model; seed: number; horizon_ms: number; period_ms: number; jitter_ms: number;
  failure_threshold: number; success_threshold: number; slice_delay_ms: number; route_delay_ms: number;
  budget: number; actions: Action[];
};
export type Command = { op: "init"; scenario: Scenario } | { op: "step"; count: number } |
  { op: "act"; kind: ActionKind };
export type Result = {
  events: Record[]; count: number; at_ms: number; done: boolean; state: State; error?: string;
};

export const initial: State = {
  running: false, readiness_http_ok: false, pod_ready: false, endpoint_ready: false,
  service_route: false, success_streak: 0, failure_streak: 0, restarts: 0,
};
export const defaults: Scenario = {
  format: 1, model, seed: 42, horizon_ms: 60000, period_ms: 2000, jitter_ms: 250,
  failure_threshold: 2, success_threshold: 1, slice_delay_ms: 100, route_delay_ms: 150, budget: 4096,
  actions: [],
};
type Dictionary = { [key: string]: unknown };
function object(input: unknown): Dictionary {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw Error("应为 JSON 对象");
  return input as Dictionary;
}
function keys(obj: Dictionary, expected: string[]) {
  if (Object.keys(obj).length !== expected.length || !expected.every(key => Object.hasOwn(obj, key))) {
    throw Error("输入有未知或缺失的字段");
  }
}
function integer(value: unknown, min: number, max: number, name: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw Error(`${name} 应为 ${min}–${max} 的整数`);
  }
  return value;
}
function actionKind(value: unknown): ActionKind {
  if (!actionKinds.some(kind => kind === value)) throw Error("未知实验动作");
  return value as ActionKind;
}
export function scenario(input: unknown): Scenario {
  const obj = object(input);
  keys(obj, Object.keys(defaults));
  if (obj.format !== 1 || obj.model !== model) throw Error("不支持的配置格式或模型版本");
  const horizon = integer(obj.horizon_ms, 1, 60000, "时限");
  const period = integer(obj.period_ms, 1, horizon, "探针周期");
  const budget = integer(obj.budget, 1, 4096, "事件预算");
  integer(obj.seed, 0, 4294967295, "种子");
  integer(obj.jitter_ms, 0, period - 1, "首探针相位上限");
  integer(obj.failure_threshold, 1, 20, "连续失败阈值");
  integer(obj.success_threshold, 1, 20, "连续成功阈值");
  integer(obj.slice_delay_ms, 1, horizon, "端点传播延迟");
  integer(obj.route_delay_ms, 1, horizon, "路由传播延迟");
  if (!Array.isArray(obj.actions) || obj.actions.length > 128) throw Error("最多支持 128 个实验动作");
  let previous = 0;
  for (const value of obj.actions) {
    const action = object(value);
    keys(action, ["after", "kind"]);
    previous = integer(action.after, previous, budget - 1, "动作游标");
    actionKind(action.kind);
  }
  return obj as Scenario;
}
export function validateCommand(input: unknown): Command {
  const obj = object(input);
  if (obj.op === "init") {
    keys(obj, ["op", "scenario"]);
    return { op: "init", scenario: scenario(obj.scenario) };
  }
  if (obj.op === "step") {
    keys(obj, ["op", "count"]);
    return { op: "step", count: integer(obj.count, 1, 128, "批次") };
  }
  if (obj.op === "act") {
    keys(obj, ["op", "kind"]);
    return { op: "act", kind: actionKind(obj.kind) };
  }
  throw Error("未知运行命令");
}
