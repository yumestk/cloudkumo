import type { Command, Result } from "./contract.js";

export type Runtime = "ts" | "go";
export type Measurement = Result & { metrics: { rtt: number; compute: number; bytes: number } };

export class Client {
  #worker: Worker;
  #id = 0;
  #pending?: { id: number; start: number; timer: number; resolve: (result: Measurement) => void;
    reject: (error: Error) => void };
  #closed = false;

  constructor(engine: Runtime) {
    this.#worker = new Worker(new URL(`./worker.js?engine=${engine}`, import.meta.url), { type: "module" });
    this.#worker.onmessage = ({ data }) => {
      const pending = this.#pending;
      if (this.#closed || !pending || pending.id !== data.id) return;
      this.#pending = undefined;
      clearTimeout(pending.timer);
      if (data.failure) pending.reject(Error(data.failure));
      else {
        try {
          pending.resolve({ ...JSON.parse(data.payload), metrics: {
            rtt: performance.now() - pending.start, compute: data.computeMs, bytes: data.bytes,
          } });
        } catch (error) {
          pending.reject(error instanceof Error ? error : Error(String(error)));
        }
      }
    };
    this.#worker.onerror = (event) => {
      this.close(event.message || "Worker 无法加载");
    };
  }

  send(command: Command): Promise<Measurement> {
    if (this.#closed || this.#pending) return Promise.reject(Error("Worker 已关闭或仍在处理上一条命令"));
    return new Promise((resolve, reject) => {
      const id = ++this.#id;
      this.#pending = { id, start: performance.now(), resolve, reject,
        timer: window.setTimeout(() => this.close("Worker 响应超时"), 20000) };
      try {
        this.#worker.postMessage({ id, command });
      } catch (error) {
        clearTimeout(this.#pending.timer);
        this.#pending = undefined;
        reject(error);
      }
    });
  }

  close(reason = "Worker 会话已取消") {
    this.#closed = true;
    this.#worker.terminate();
    if (this.#pending) {
      const pending = this.#pending;
      this.#pending = undefined;
      clearTimeout(pending.timer);
      pending.reject(Error(reason));
    }
  }
}
