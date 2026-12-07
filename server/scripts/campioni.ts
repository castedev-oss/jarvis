// Genera i campioni delle voci Kokoro da includere nel repo (web/campioni/), così l'utente
// le ascolta prima di decidere se scaricare il modello. Serve ffmpeg, solo per chi sviluppa.
// Uso: bun server/scripts/campioni.ts <cartella modelli> [lingua]
import { $ } from "bun";
import { Kokoro, vociKokoroPer } from "../nativo/sherpa.ts";
import { aInt16 } from "../voce/audio.ts";

const FRASI: Record<string, string> = {
  it: "Buonasera, signore. Ho finito il lavoro sul sito della pizzeria: vuole che lo apra?",
  en: "Good evening, sir. I've finished the pizzeria website. Shall I open it?",
};
const M = process.argv[2], lingua = process.argv[3] ?? "it";
if (!M) { console.error("uso: bun server/scripts/campioni.ts <cartella modelli> [lingua]"); process.exit(2); }
const k = await Kokoro.crea(M, lingua);
const out = new URL("../../web/campioni/", import.meta.url).pathname;
for (const v of vociKokoroPer(lingua)) {
  const a = await k.genera(FRASI[lingua] ?? FRASI.it!, v, 1.0);
  const pcm = aInt16(a.samples);
  const f = `${out}kokoro-${v}.mp3`;
  await $`ffmpeg -loglevel error -y -f s16le -ar ${a.rate} -ac 1 -i - -b:a 48k ${f} < ${new Response(pcm.buffer)}`;
  console.log(f);
}
