import { Client, type Runtime } from "./client.js";
import { defaults, initial, scenario, type ActionKind, type Command, type Record, type Scenario, type State } from "./contract.js";

const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const btn = (id: string) => get<HTMLButtonElement>(id);
const text = (id: string, value: string) => { get(id).textContent = value; };
const el = (name: string, content: string) => {
  const element = document.createElement(name);
  element.textContent = content;
  return element;
};
const selectedEngine: Runtime = new URL(location.href).searchParams.get("engine") === "go" ? "go" : "ts";
let client: Client;
let loaded: Scenario = structuredClone(defaults);
let events: Record[] = [];
let state = initial;
let time = 0;
let playing = false;
let busy = false;
let ended = false;
let timer = 0;
let generation = 0;
let selected: number | undefined;
let visibleLimit = 120;
let finished = false;
let prediction: FormData | undefined;
let importSequence = 0;

const names: RecordKindNames = {
  pod_running: "容器启动", readiness_fault: "注入 Readiness 故障", readiness_restored: "恢复探针",
  readiness_probe: "Readiness 探针", endpoint_reconcile: "EndpointSlice 协调",
  service_sync: "Service 数据面同步", request_sample: "新请求采样",
};
type RecordKindNames = { [kind in Record["kind"]]: string };
const reasons: { [key: string]: string } = {
  pod_running: "容器已启动，Service 尚无可选路由。",
  readiness_fault: "将 /ready 的模拟响应设为失败，直连可达性仍由容器运行状态决定。",
  readiness_restored: "将 /ready 的模拟响应设为成功，等待下一次探针观测。",
  probe_success: "探针成功，连续失败计数归零。达到成功阈值时发布 Pod Ready。",
  probe_failure: "探针失败，连续成功计数归零。达到失败阈值时撤销 Pod Ready。",
  endpoint_reconcile: "控制器读取此刻最新的 Pod Ready，并协调 EndpointSlice 条件。",
  service_sync: "数据面读取此刻最新的 EndpointSlice 条件，并同步路由资格。",
  request_sample: "按当时的容器状态和 Service 路由资格，分别采样两条新请求路径。",
  initial_route_empty: "初始数据面尚无同步过的可选端点。容器启动只表示进程开始运行。",
};
const roles = {
  trigger: "调度触发", read: "实际读取来源", health: "探针读取的健康来源",
  previous_probe: "上次探针", initial: "初始状态来源",
};
const fields: { [key in keyof State]: string } = {
  running: "Pod Running", readiness_http_ok: "/ready 响应", pod_ready: "Pod Ready",
  endpoint_ready: "EndpointSlice ready", service_route: "Service 路由",
  success_streak: "连续成功", failure_streak: "连续失败", restarts: "容器重启",
};
const ms = (value: number) => `${(value / 1000).toFixed(3)} s`;
const differences = (event: Record) => (Object.keys(fields) as (keyof State)[])
  .filter(key => event.before[key] !== event.after[key])
  .map(key => `${fields[key]}  ${event.before[key]} → ${event.after[key]}`);

function signal(id: string, value: boolean | undefined, descriptions: [string, string, string]) {
  const node = get(id);
  node.dataset.state = value === undefined ? "idle" : value ? "good" : "bad";
  node.textContent = descriptions[value === undefined ? 0 : value ? 1 : 2];
}

function lastSample() {
  return events.findLast(e => e.kind === "request_sample");
}

function renderState() {
  text("time", ms(time));
  text("phase", ended ? "本轮结束" : playing ? "播放中" : busy ? "处理中" : "已暂停");
  text("play", events.length ? "继续" : "开始");
  signal("running", events.length ? state.running : undefined, ["未启动", "Running", "未运行"]);
  signal("ready", state.running ? state.pod_ready : undefined, ["Ready 未观测", "Ready = true", "Ready = false"]);
  signal("slice", state.running ? state.endpoint_ready : undefined, ["ready 未观测", "ready = true", "ready = false"]);
  signal("route", state.running ? state.service_route : undefined, ["未启动", "存在可选路由", "暂无可选路由"]);
  signal("service-path", state.running ? state.service_route : undefined, ["→", "→", "×"]);
  const probe = events.findLast(event => event.kind === "readiness_probe");
  signal("probe", probe?.reason ? probe.reason === "probe_success" : undefined, ["等待探针", "上次探针成功", "上次探针失败"]);
  if (probe) get("probe").append(document.createTextNode(` · 失败 ${state.failure_streak}/${loaded.failure_threshold}`));
  const sample = lastSample();
  signal("sample-pod", sample?.pod_http_ok, ["未采样", "成功", "失败"]);
  signal("sample-service", sample?.service_http_ok, ["未采样", "成功", "失败"]);
  text("sample-time", sample ? `样本 #${sample.id} @ ${ms(sample.at_ms)}` : "");
  for (const id of ["play", "step", "fault", "restore", "sample"]) btn(id).disabled = busy || playing || ended;
  btn("pause").disabled = !playing;
  btn("export").disabled = busy;
  const failed = events.findIndex(e => e.kind === "request_sample" && e.service_http_ok === false &&
    e.causes.some(c => c.role === "read"));
  const recovered = failed >= 0 && events.slice(failed + 1).some(e => e.service_http_ok === true);
  btn("finish").disabled = !prediction || !recovered || finished;
  get("observations").hidden = !recovered;
  get("observation-locked").hidden = recovered;
}

function renderTimeline() {
  const all = get<HTMLInputElement>("key-only").checked ? events.filter(e =>
    differences(e).some(line => !line.startsWith("连续")) || e.kind === "request_sample") : events;
  const visible = all.slice(-visibleLimit).reverse();
  text("event-count", events.length ? `${visible.length}/${all.length} 条可见 · 共 ${events.length} 条` : "等待第一条模拟事件");
  btn("older").hidden = visible.length === all.length;
  const eventList = get("events");
  const focused = eventList.contains(document.activeElement)
    ? (document.activeElement as HTMLElement).dataset.event : undefined;
  eventList.replaceChildren(...visible.map(e => {
    const row = document.createElement("li");
    const action = document.createElement("button");
    action.type = "button";
    action.dataset.event = String(e.id);
    action.setAttribute("aria-pressed", String(e.id === selected));
    action.append(el("span", names[e.kind]), el("small", `#${e.id} · ${ms(e.at_ms)}`),
      el("span", differences(e).join(" · ") || (e.kind === "request_sample" ? `Service ${e.service_http_ok ? "成功" : "失败"}` : reasons[e.reason])));
    row.append(action);
    return row;
  }));
  if (focused) eventList.querySelector<HTMLButtonElement>(`button[data-event="${focused}"]`)?.focus({ preventScroll: true });
}

function choose(id: number, moveFocus = false) {
  selected = id;
  const event = events.find(item => item.id === id);
  if (!event) return;
  const heading = el("h3", `#${event.id} ${names[event.kind]}`);
  heading.tabIndex = -1;
  const differencesList = el("ul", "");
  differencesList.append(...differences(event).map(diff => el("li", diff)));
  const causes = el("ul", "");
  for (const ref of event.causes) {
    const parent = events.find(e => e.id === ref.id)!;
    const item = el("li", "");
    const button = el("button", `#${parent.id} ${names[parent.kind]}`);
    button.dataset.cause = String(ref.id);
    button.addEventListener("click", () => choose(ref.id, true));
    item.append(el("span", `${roles[ref.role]} `), button);
    causes.append(item);
  }
  const object = {
    pod_running: "Pod", readiness_fault: "Readiness Probe", readiness_restored: "Readiness Probe",
    readiness_probe: "Readiness Probe / Pod", endpoint_reconcile: "EndpointSlice",
    service_sync: "Service", request_sample: "Client / Service / Pod",
  }[event.kind];
  get("detail").replaceChildren(heading, el("p", `模拟时间 ${ms(event.at_ms)} · ${object}`), el("p", reasons[event.reason]),
    differencesList, event.kind === "request_sample"
      ? el("p", `采样结果 · Pod IP ${event.pod_http_ok ? "成功" : "失败"} · Service ${event.service_http_ok ? "成功" : "失败"}`) : el("span", ""),
    causes.childElementCount ? causes : el("p", "这是输入动作或初始状态。"));
  get("events").querySelectorAll<HTMLButtonElement>("button").forEach(button =>
    button.setAttribute("aria-pressed", String(button.dataset.event === String(id))));
  if (moveFocus) heading.focus();
}

function pause() {
  playing = false;
  clearTimeout(timer);
  renderState();
}

async function send(command: Command) {
  const active = generation;
  busy = true;
  renderState();
  try {
    const answer = await client.send(command);
    if (active !== generation) return false;
    state = answer.state;
    time = answer.at_ms;
    ended = answer.done;
    events.push(...answer.events);
    if (answer.error) {
      text("error", answer.error);
      pause();
    }
    renderTimeline();
    return !answer.error;
  } catch (error) {
    if (active !== generation) return false;
    if (command.op === "init") ended = true;
    text("error", error instanceof Error ? error.message : String(error));
    pause();
    return false;
  } finally {
    if (active === generation) {
      busy = false;
      renderState();
    }
  }
}

async function reset(config: Scenario) {
  pause();
  generation++;
  client?.close();
  client = new Client(selectedEngine);
  loaded = structuredClone(config);
  events = [];
  state = initial;
  time = 0;
  selected = undefined;
  visibleLimit = 120;
  ended = false;
  finished = false;
  get<HTMLInputElement>("period").value = String(loaded.period_ms);
  get<HTMLInputElement>("period").min = String(loaded.jitter_ms + 1);
  get<HTMLInputElement>("period").max = String(loaded.horizon_ms);
  get<HTMLInputElement>("threshold").value = String(loaded.failure_threshold);
  text("event-count", "等待第一条模拟事件");
  text("error", "");
  text("prediction-feedback", prediction ? "预测已记录。完成故障及恢复采样后可对照。" : "");
  get("events").replaceChildren();
  get("detail").replaceChildren(el("p", "选取一条事件查看状态差异与因果来源。"));
  await send({ op: "init", scenario: loaded });
}

async function tick() {
  const active = generation;
  const ok = await send({ op: "step", count: 1 });
  if (active !== generation || !playing) return;
  if (!ok || ended) { pause(); return; }
  timer = window.setTimeout(tick, 440 / Number(get<HTMLSelectElement>("speed").value));
}

btn("play").onclick = () => {
  if (busy || ended || playing) return;
  text("error", "");
  playing = true;
  void tick();
};
btn("pause").onclick = pause;
btn("step").onclick = () => { if (!busy && !playing && !ended) void send({ op: "step", count: 1 }); };
btn("reset").onclick = () => { void reset({ ...loaded, actions: [] }); };
for (const [id, kind] of [["fault", "readiness_fault"], ["restore", "readiness_restored"], ["sample", "request_sample"]] as const) {
  btn(id).onclick = async () => {
    if (busy || playing || ended) return;
    const after = events.length;
    const active = generation;
    text("error", "");
    if (!(await send({ op: "act", kind }))) return;
    if (active !== generation) return;
    loaded.actions.push({ after, kind: kind satisfies ActionKind });
    // An input or sample becomes visible through the same queue as replayed actions.
    await send({ op: "step", count: 1 });
  };
}
get("configuration").addEventListener("submit", event => {
  event.preventDefault();
  try {
    void reset(scenario({ ...loaded, actions: [],
      period_ms: get<HTMLInputElement>("period").valueAsNumber,
      failure_threshold: get<HTMLInputElement>("threshold").valueAsNumber,
    }));
  } catch (error) { text("error", String(error)); }
});
get("predict").addEventListener("submit", event => {
  event.preventDefault();
  prediction = new FormData(event.currentTarget as HTMLFormElement);
  finished = false;
  text("prediction-feedback", "预测已记录。完成故障及恢复采样后可对照。");
  renderState();
});
btn("finish").onclick = () => {
  const fault = events.find(e => e.kind === "request_sample" && e.service_http_ok === false &&
    e.causes.some(c => c.role === "read"));
  if (!fault || !prediction) return;
  finished = true;
  const observations = [fault.after.running ? "会" : "不会", fault.after.restarts ? "会" : "不会",
    fault.pod_http_ok ? "可访问" : "不可访问", fault.service_http_ok ? "可访问" : "不可访问"];
  const answers = ["running", "restart", "pod", "service"].map(key => prediction?.get(key));
  const matched = answers.filter((answer, i) => answer === observations[i]).length;
  text("prediction-feedback", `四项预测中 ${matched} 项与故障样本一致。依次观测为 ${observations.join("、")}。现在可沿失败样本核对你写下的状态变化。`);
  choose(fault.id);
  renderState();
};
get("key-only").onchange = renderTimeline;
btn("older").onclick = () => { visibleLimit += 120; renderTimeline(); };
get("events").addEventListener("click", event => {
  const id = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-event]")?.dataset.event;
  if (id) choose(Number(id));
});
btn("export").onclick = () => {
  const blob = new Blob([JSON.stringify(loaded, null, 2)], { type: "application/json" });
  const anchor = document.createElement("a");
  anchor.href = URL.createObjectURL(blob);
  anchor.download = "cloudkumo-readiness.json";
  anchor.click();
  const url = anchor.href;
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};
get<HTMLInputElement>("import").onchange = async event => {
  const input = event.currentTarget as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  const request = ++importSequence;
  const active = generation;
  const stillCurrent = () => request === importSequence && active === generation;
  try {
    if (file.size > 65536) throw Error("场景文件不能超过 64 KiB");
    const source = await file.text();
    if (stillCurrent()) await reset(scenario(JSON.parse(source)));
  } catch (error) {
    if (stillCurrent()) text("error", error instanceof Error ? error.message : String(error));
  } finally {
    if (request === importSequence) input.value = "";
  }
};
void fetch("./evidence/phase-01a/kind/summary.json").then(response => {
  if (response.ok) {
    text("extended", "Phase 1A 另按实际探针响应序列采集了单次失败、快速恢复与交替故障。");
    get("kind-link").hidden = false;
  }
}).catch(() => {});
void reset(structuredClone(defaults));
