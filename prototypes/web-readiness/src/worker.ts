import { validateCommand, type Command, type Result } from "./contract.js";

type Runtime = (command: Command) => Result;
type GoHost = { importObject: WebAssembly.Imports; run(instance: WebAssembly.Instance): Promise<void> };
const scope = self as unknown as DedicatedWorkerGlobalScope & {
  Go: new () => GoHost;
  cloudkumoDispatch?: (command: string) => string | { failure: string };
};
const candidate = new URL(scope.location.href).searchParams.get("engine");
const boot: Promise<Runtime> = candidate === "go" ? bootGo() :
  import("../../../spikes/runtime-typescript/engine.js").then(runtime => runtime.dispatch);
void boot.catch(() => {}); // First request reports boot failure.

async function bootGo(): Promise<Runtime> {
  const shim = "./wasm_exec.js";
  await import(shim);
  const go = new scope.Go();
  const response = await fetch("./runtime.wasm");
  if (!response.ok) throw Error(`WASM 文件不可用 (${response.status})`);
  const { instance } = await WebAssembly.instantiate(await response.arrayBuffer(), go.importObject);
  void go.run(instance);
  const dispatch = scope.cloudkumoDispatch;
  if (!dispatch) throw Error("Go WASM 未注册运行入口");
  return command => {
    const reply = dispatch(JSON.stringify(command));
    if (typeof reply !== "string") throw Error(reply.failure);
    return JSON.parse(reply) as Result;
  };
}

scope.addEventListener("message", async ({ data }: MessageEvent<{ id: number; command: unknown }>) => {
  try {
    const run = await boot;
    const command = validateCommand(data.command);
    const start = performance.now();
    const result = run(command);
    const computeMs = performance.now() - start;
    const payload = JSON.stringify(result);
    scope.postMessage({ id: data.id, payload, computeMs, bytes: new TextEncoder().encode(payload).length });
  } catch (error) {
    scope.postMessage({ id: data.id, failure: error instanceof Error ? error.message : String(error) });
  }
});
