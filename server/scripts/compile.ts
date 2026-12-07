// Compila il server in un unico eseguibile per il sidecar di Tauri.
// Nome richiesto da Tauri: binaries/jarvis-server-<target triple>.
import { $ } from "bun";

const triple = (await $`rustc --print host-tuple`.text()).trim();
const bunTarget: Record<string, string> = {
  "aarch64-apple-darwin": "bun-darwin-arm64",
  "x86_64-apple-darwin": "bun-darwin-x64",
  "x86_64-unknown-linux-gnu": "bun-linux-x64",
  "aarch64-unknown-linux-gnu": "bun-linux-arm64",
  "x86_64-pc-windows-msvc": "bun-windows-x64",
};
const target = bunTarget[triple];
if (!target) throw new Error(`target non supportato: ${triple}`);

const radice = new URL("../..", import.meta.url).pathname;
const ext = triple.includes("windows") ? ".exe" : "";
const out = `${radice}app/src-tauri/binaries/jarvis-server-${triple}${ext}`;

// il worker del microfono va passato come entrypoint per finire dentro l'eseguibile
await $`bun build ${radice}server/index.ts ${radice}server/orecchie/microfono-worker.ts --compile --minify --target=${target} --define process.env.NODE_ENV='"production"' --outfile ${out}`;
console.log(`sidecar: ${out}`);
