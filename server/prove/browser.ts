// Prova del browser di Jarvis senza agente: apre, legge, clicca, scrive. Profilo temporaneo.
// Uso: bun server/prove/browser.ts
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Browser } from "../browser/index.ts";

const d = mkdtempSync(join(tmpdir(), "jarvis-browser-"));
let fotogrammi = 0;
const b = new Browser(join(d, "profilo"), join(d, "download"), () => "Jarvis", {
  azione: (t) => console.log("azione:", t),
  fotogramma: () => { fotogrammi++; },
  chiuso: () => console.log("chiuso"),
  mostra: () => console.log("mostra: schermo intero"),
  permesso: async (t) => { console.log("PERMESSO?", t, "-> no"); return false; },
});
await b.impostaDiretta(true);
const t0 = performance.now();
const pagina = await b.apri("example.com");
console.log(`apri: ${Math.round(performance.now() - t0)} ms\n${pagina.split("\n").filter((r) => r.startsWith("Pagina") || r.startsWith("[")).join("\n")}`);
console.log(await b.clicca(undefined, "Learn more"));
console.log((await b.leggi()).split("\n").slice(0, 2).join(" | "));
const g = await b.apri("https://duckduckgo.com");
const campo = g.split("\n").find((r) => /campo/.test(r));
console.log("campo:", campo);
const n = Number(campo?.match(/\[(\d+)\]/)?.[1]);
if (n) console.log(await b.scrivi(n, "pizzeria napoletana", true));
await Bun.sleep(1500);
console.log((await b.leggi()).split("\n").slice(0, 2).join(" | "));
console.log("fotogrammi della diretta:", fotogrammi);
console.log(await b.mostraFinestra(true));
await Bun.sleep(2500);
console.log(await b.mostraFinestra(false));
console.log((await b.leggi()).split("\n").slice(0, 2).join(" | "));
await b.chiudi();
process.exit(0);
