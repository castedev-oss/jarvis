// Prova del browser di Jarvis senza agente: apre, legge, clicca, scrive; poi due "agenti" insieme,
// ognuno nella sua finestra. Profilo temporaneo.
// Uso: bun server/prove/browser.ts
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Browser, CAPO } from "../browser/index.ts";

const d = mkdtempSync(join(tmpdir(), "jarvis-browser-"));
const b = new Browser(join(d, "profilo"), join(d, "download"), (chi) => (chi === CAPO ? { nome: "Jarvis", colore: "#3B82F6" } : { nome: "Ada", colore: "#F472B6" }), {
  azione: (chi, t) => console.log(`azione (${chi}):`, t),
  chiuso: () => console.log("chiuso"),
  mostra: () => console.log("mostra: overlay"),
  permesso: async (t) => { console.log("PERMESSO?", t, "-> no"); return false; },
});
const t0 = performance.now();
const pagina = await b.apri(CAPO, "example.com");
console.log(`apri: ${Math.round(performance.now() - t0)} ms\n${pagina.split("\n").filter((r) => r.startsWith("Pagina") || r.startsWith("[")).join("\n")}`);
console.log(await b.clicca(CAPO, undefined, "Learn more"));
console.log((await b.leggi(CAPO)).split("\n").slice(0, 2).join(" | "));

// due insieme: il capo cerca, Ada apre un'altra pagina nella sua finestra
const ADA = "vendite/ada";
const [g, a] = await Promise.all([b.apri(CAPO, "https://duckduckgo.com"), b.apri(ADA, "example.org")]);
console.log("finestre:", b.finestre().join(", "));
console.log("ada:", a.split("\n")[0]);
const campo = g.split("\n").find((r) => /campo/.test(r));
const n = Number(campo?.match(/\[(\d+)\]/)?.[1]);
if (n) console.log(await b.scrivi(CAPO, n, "pizzeria napoletana", true));
console.log("capo:", (await b.leggi(CAPO)).split("\n")[0], "| ada:", (await b.leggi(ADA)).split("\n")[0]);
await Bun.sleep(1500);
await b.chiudi(ADA);
console.log("dopo aver chiuso Ada:", b.finestre().join(", "), "| aperto:", b.aperto());
await Bun.sleep(1000);
await b.chiudi();
process.exit(0);
