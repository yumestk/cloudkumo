import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const root = new URL("../dist/", import.meta.url);
for (const page of ["index.html", "bench.html"]) {
  const html = await readFile(new URL(page, root), "utf8");
  for (const match of html.matchAll(/\b(?:src|href)="([^"]+)"/g)) {
    const target = match[1];
    if (target.startsWith("#")) continue;
    assert(target.startsWith("./"), `${page} has a non-relative reference: ${target}`);
    const resource = new URL(target, root);
    assert(resource.href.startsWith(root.href));
    assert((await stat(fileURLToPath(resource))).isFile(), `${page} missing ${target}`);
  }
}
for (const leaf of ["client.js", "contract.js", "worker.js", "runtime.wasm", "wasm_exec.js"]) {
  assert((await stat(new URL("prototypes/web-readiness/src/" + leaf, root))).size > 0);
}
assert((await stat(new URL("spikes/runtime-typescript/engine.js", root))).size > 0);
console.log("Static HTML assets, paired Worker entries and browser-mounted artifacts exist.");
