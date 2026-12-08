// Modelli locali (VAD, Whisper, Kokoro, Supertonic, Qwen). Non si scarica mai niente da solo:
// è l'utente a scegliere dalle Impostazioni, che mostrano cosa serve e quanto pesa.
import { existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { $ } from "bun";
import { invia } from "./bus.ts";
import { CARTELLA_SUPERTONIC } from "./nativo/sherpa.ts";
import { installaQwen, MB_QWEN, motoreQwen, pythonQwen, qwenInstallato, type TipoQwen } from "./voce/qwen.ts";

const NOTA_QWEN = motoreQwen() === "mlx"
  ? "Su questo Mac va con MLX: risponde in circa 0,3 s."
  : Bun.which("nvidia-smi")
    ? "Su questo computer va con PyTorch sulla scheda NVIDIA."
    : "Attenzione: qui non c'è una scheda NVIDIA, e sul solo processore Qwen impiega circa 6 secondi per ogni secondo di voce. Meglio Supertonic.";
const HF = "https://huggingface.co/csukuangfj";
const GH = "https://github.com/k2-fsa/sherpa-onnx/releases/download";

export type IdModello = "vad" | "whisper-tiny" | "whisper-base" | "whisper-small" | "whisper-turbo" | "kokoro" | "supertonic" | "qwen-voci" | "qwen-create";

interface Voce {
  id: IdModello;
  nome: string;
  descrizione: string;
  mb: number; // download approssimativo
  file?: { url: string; dest: string }[];
  archivio?: { url: string; cartella: string; controllo?: string }; // tar.bz2 che contiene `cartella`; `controllo` dice se è completo
  qwen?: TipoQwen; // si installa con il suo Python (voce/qwen.ts)
}

const whisper = (m: string, mb: number, descrizione: string): Voce => ({
  id: `whisper-${m}` as IdModello,
  nome: `Whisper ${m}`,
  descrizione,
  mb,
  file: ["encoder.int8.onnx", "decoder.int8.onnx", "tokens.txt"].map((f) => ({
    url: `${HF}/sherpa-onnx-whisper-${m}/resolve/main/${m}-${f}`,
    dest: `whisper-${m}/${m}-${f}`,
  })),
});

export const CATALOGO: Voce[] = [
  { id: "vad", nome: "Rilevatore di voce (Silero VAD)", descrizione: "Capisce quando qualcuno parla. Serve sempre.", mb: 2,
    file: [{ url: `${GH}/asr-models/silero_vad_v5.onnx`, dest: "silero_vad_v5.onnx" }] },
  whisper("tiny", 105, "Velocissimo, sbaglia di più. Per PC lenti."),
  whisper("base", 160, "Veloce, discreto."),
  whisper("small", 370, "Consigliato: ~1 s per frase su un Mac recente, preciso in italiano."),
  whisper("turbo", 1000, "Più preciso, circa il doppio più lento di small."),
  { id: "kokoro", nome: "Voce Kokoro", descrizione: "Voce locale di qualità, molte voci (ascoltale prima). ~0,5 s per secondo di audio.", mb: 333,
    archivio: { url: `${GH}/tts-models/kokoro-multi-lang-v1_0.tar.bz2`, cartella: "kokoro-multi-lang-v1_0" } },
  { id: "supertonic", nome: "Voce Supertonic", descrizione: "Voce locale, 10 voci (5 maschili, 5 femminili), 31 lingue. Veloce anche sui PC senza scheda video.", mb: 129,
    archivio: { url: `${GH}/tts-models/${CARTELLA_SUPERTONIC}.tar.bz2`, cartella: CARTELLA_SUPERTONIC, controllo: "vocoder.int8.onnx" } },
  { id: "qwen-voci", nome: "Voce Qwen: voci pronte", qwen: "voci", mb: MB_QWEN.modello,
    descrizione: `Nove voci (Aiden, Serena, Uncle Fu...), in streaming. ${NOTA_QWEN} La prima volta installa anche il suo Python (~${MB_QWEN.python} MB).` },
  { id: "qwen-create", nome: "Voce Qwen: maggiordomo e assistente", qwen: "create", mb: MB_QWEN.modello,
    descrizione: `Due voci inventate per Jarvis, sempre uguali da una frase all'altra, in streaming. ${NOTA_QWEN} La prima volta installa anche il suo Python (~${MB_QWEN.python} MB).` },
];

let cartellaModelli = "";
export function impostaCartellaModelli(c: string) { cartellaModelli = c; }
export function percorsoModello(rel: string) { return join(cartellaModelli, rel); }

export function installato(id: IdModello) {
  const v = CATALOGO.find((m) => m.id === id)!;
  if (v.qwen) return qwenInstallato(cartellaModelli, v.qwen);
  if (v.file) return v.file.every((f) => existsSync(join(cartellaModelli, f.dest)));
  return existsSync(join(cartellaModelli, v.archivio!.cartella, v.archivio!.controllo ?? "model.onnx"));
}

/** MB da scaricare adesso: per Qwen, la prima volta, anche il suo Python. */
export function mbDi(id: IdModello) {
  const v = CATALOGO.find((m) => m.id === id)!;
  return v.qwen && !pythonQwen(cartellaModelli) ? v.mb + MB_QWEN.python : v.mb;
}

export function elenco() {
  return CATALOGO.map(({ id, nome, descrizione }) => ({ id, nome, descrizione, mb: mbDi(id), installato: installato(id), inCorso: inCorso === id }));
}

let inCorso: IdModello | null = null;

async function scaricaFile(url: string, dest: string, avanzamento: (byte: number) => void) {
  mkdirSync(dirname(dest), { recursive: true });
  const parte = dest + ".part";
  const r = await fetch(url, { redirect: "follow" });
  if (!r.ok || !r.body) throw new Error(`download fallito (${r.status}): ${url}`);
  const scrittore = Bun.file(parte).writer();
  let n = 0;
  for await (const pezzo of r.body) {
    scrittore.write(pezzo);
    n += pezzo.length;
    avanzamento(n);
  }
  await scrittore.end();
  renameSync(parte, dest);
}

/** Scarica un modello su richiesta esplicita dell'utente. */
export async function scarica(id: IdModello) {
  if (inCorso) throw new Error(`sto già scaricando ${inCorso}`);
  const v = CATALOGO.find((m) => m.id === id);
  if (!v) throw new Error(`modello sconosciuto: ${id}`);
  inCorso = id;
  const totale = mbDi(id) * 1024 * 1024;
  let fatti = 0, ultimo = 0;
  const segnala = (n: number) => {
    const ora = Date.now();
    if (ora - ultimo < 250) return;
    ultimo = ora;
    invia({ t: "modello", id, stato: "scarico", progresso: Math.min(0.99, (fatti + n) / totale) });
  };
  try {
    invia({ t: "modello", id, stato: "scarico", progresso: 0 });
    if (v.qwen) {
      await installaQwen(cartellaModelli, v.qwen, (progresso) => invia({ t: "modello", id, stato: "scarico", progresso }));
    } else if (v.file) {
      for (const f of v.file) {
        const dest = join(cartellaModelli, f.dest);
        if (existsSync(dest)) continue;
        await scaricaFile(f.url, dest, segnala);
        fatti += statSync(dest).size;
      }
    } else {
      const a = v.archivio!;
      const tmp = join(cartellaModelli, `${id}.tar.bz2`);
      await scaricaFile(a.url, tmp, segnala);
      invia({ t: "modello", id, stato: "estraggo", progresso: 0.99 });
      // tar c'è su macOS, Linux e Windows 10+ (bsdtar)
      await $`tar -xjf ${tmp} -C ${cartellaModelli}`;
      rmSync(tmp, { force: true });
    }
    invia({ t: "modello", id, stato: "pronto", progresso: 1 });
  } catch (e) {
    invia({ t: "modello", id, stato: "errore", errore: String(e) });
    throw e;
  } finally {
    inCorso = null;
  }
}
