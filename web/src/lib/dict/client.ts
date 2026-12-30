import type { Dataset, WorkerOps, WorkerRequest, WorkerResponse } from "./types";

/** Aufrufe an den Wörterbuch-Worker. Beim Sprachwechsel wird er beendet – so ist der Speicher der alten Sprache sicher frei. */
let worker: Worker | null = null;
let language = "";
let seq = 0;
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

function drop(reason: string) {
  worker?.terminate();
  worker = null;
  pending.forEach((p) => p.reject(new Error(reason)));
  pending.clear();
}

export function stopWorker() {
  drop("stopped");
}

export function callWorker<K extends keyof WorkerOps>(ds: Dataset, op: K, args: WorkerOps[K]["args"]): Promise<WorkerOps[K]["result"]> {
  const next = `${ds.lang}:${ds.native}`;
  if (worker && language !== next && pending.size === 0) drop("switched");
  if (!worker) {
    worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const p = pending.get(e.data.id);
      if (!p) return;
      pending.delete(e.data.id);
      if ("error" in e.data) p.reject(new Error(e.data.error));
      else p.resolve(e.data.result);
    };
    worker.onerror = () => drop("worker-error");
  }
  language = next;
  const id = ++seq;
  return new Promise<WorkerOps[K]["result"]>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    worker!.postMessage({ id, ds, op, args } as WorkerRequest);
  });
}
