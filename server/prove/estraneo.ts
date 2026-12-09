// Parlato che non è per Jarvis (gente nella stanza, un video): quante volte parte Whisper, con e
// senza il taglio dei parlati senza nome, e che il nome detto alla fine si senta ancora.
// Frasi dette da say (voce Alice) e passate alle orecchie a tempo reale. Solo macOS.
// Uso: bun server/prove/estraneo.ts <cartella modelli> [turbo]
import { $ } from "bun";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { impostaCartellaModelli } from "../modelli.ts";
import { Orecchie } from "../orecchie/index.ts";
import { trovaNome } from "../orecchie/nome.ts";
import { leggiWav, ricampiona } from "../voce/audio.ts";

const [M, modello = "turbo"] = process.argv.slice(2);
if (!M) { console.error("uso: bun server/prove/estraneo.ts <cartella modelli> [turbo]"); process.exit(2); }
impostaCartellaModelli(M);
const RATE = 16000, PASSO = 512;

async function dici(t: string) {
  const f = join(tmpdir(), "jarvis-estraneo.wav");
  await $`say -v Alice -o ${f} --data-format=LEI16@16000 ${t}`.quiet();
  const c = leggiWav(await Bun.file(f).arrayBuffer());
  return ricampiona(c.samples, c.rate, RATE);
}
const silenzio = (s: number) => new Float32Array(Math.round(s * RATE));
function unisci(...p: Float32Array[]) {
  const out = new Float32Array(p.reduce((n, x) => n + x.length, 0));
  let i = 0; for (const x of p) { out.set(x, i); i += x.length; }
  for (let k = 0; k < out.length; k++) out[k] = out[k]! + (Math.random() - 0.5) * 0.002;
  return out;
}

// pause brevi (0,5 s): per il VAD è una voce sola, ma l'anticipo partirebbe a ogni pausa
const CHIACCHIERE = ["Ieri sono andata al mercato", "c'era un sacco di gente", "e ho comprato le arance", "poi ho incontrato Paola", "che mi ha raccontato del suo viaggio", "in Portogallo con i bambini",
  "abbiamo parlato anche di lavoro", "lei adesso fa la grafica", "per una ditta di Bologna", "e dice che si trova bene", "anche se il capo è un po' strano", "poi siamo andate a prendere un caffè"];
const pezzi: Float32Array[] = [];
for (const f of CHIACCHIERE) pezzi.push(await dici(f), silenzio(0.5));
const chiacchiere = pezzi;

const CASI: { nome: string; audio: Float32Array; atteso: RegExp | null }[] = [
  { nome: "chiacchiere", audio: unisci(silenzio(0.5), ...chiacchiere, silenzio(4)), atteso: null },
  { nome: "chiacchiere + nome", audio: unisci(silenzio(0.5), ...chiacchiere, await dici("Jarvis, apri la posta."), silenzio(4)), atteso: /posta/i },
  { nome: "comando", audio: unisci(silenzio(0.5), await dici("Jarvis, schermo intero."), silenzio(4)), atteso: /schermo intero/i },
];

for (const taglia of [false, true]) {
  const o = new Orecchie(modello, "it", 1.2);
  o.serveNome = (t) => !trovaNome(t, "Jarvis").trovato;
  o.nomeIn = (t) => (trovaNome(t, "Jarvis").trovato ? "Jarvis" : null);
  o.tagliaEstranei = taglia;
  await o.avvia();
  console.log(taglia ? "con il taglio:" : "senza il taglio:");
  for (const c of CASI) {
    const sentiti: string[] = [];
    o.on("sentito", (x) => sentiti.push(x.testo));
    const prima = o.trascrizioni;
    const t0 = performance.now();
    for (let i = 0; i < c.audio.length; i += PASSO) {
      const aspetta = t0 + (i / RATE) * 1000 - performance.now();
      if (aspetta > 0) await Bun.sleep(aspetta);
      o.ascolta(c.audio.subarray(i, i + PASSO));
    }
    // finché Whisper lavora o ha frasi in coda
    const occupato = () => { const x = o as unknown as { lavoro: boolean; coda: unknown[] }; return x.lavoro || x.coda.length > 0; };
    for (let calmo = 0, k = 0; calmo < 10 && k < 150; k++) { await Bun.sleep(100); calmo = occupato() ? 0 : calmo + 1; }
    o.removeAllListeners("sentito");
    const conNome = sentiti.filter((t) => trovaNome(t, "Jarvis").trovato);
    const ok = c.atteso ? conNome.some((t) => c.atteso!.test(t)) : !conNome.length;
    console.log(`  ${c.nome.padEnd(20)} ${String(o.trascrizioni - prima).padStart(2)} trascrizioni  ${ok ? "ok" : "SBAGLIATO"}  ${sentiti.map((t) => `«${t}»`).join(" ")}`);
  }
  o.ferma();
}
process.exit(0);
