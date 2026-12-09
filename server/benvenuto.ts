// Configurazione guidata al primo avvio: cosa c'è sul computer, quali agenti rispondono,
// i profili già pronti (ascolto + voce) e quello consigliato.
import { statfsSync } from "node:fs";
import { cpus, platform, totalmem } from "node:os";
import { Agente } from "./acp.ts";
import { CERVELLI, installato, type Cervello } from "./agenti.ts";
import type { Config } from "./config.ts";
import { CATALOGO, installato as modelloInstallato, mbDi, type IdModello } from "./modelli.ts";
import type { InfoMacchina, InfoProfilo, InfoVoceBenvenuto, StatoCervello } from "./protocollo.ts";
import { VOCI_CREATE_QWEN, VOCI_QWEN } from "./voce/qwen.ts";

/** Il computer: processore, memoria, spazio libero dove finiscono i modelli. */
export function macchina(cartella: string): InfoMacchina {
  const cpu = cpus()[0]?.model?.trim() ?? "";
  const appleSilicon = platform() === "darwin" && process.arch === "arm64";
  let liberoGb: number | undefined;
  try {
    const s = statfsSync(cartella);
    liberoGb = Math.round((Number(s.bavail) * Number(s.bsize)) / 1e9);
  } catch { /* non tutti i sistemi lo dicono */ }
  return {
    sistema: platform() === "darwin" ? "Mac" : platform() === "win32" ? "Windows" : "Linux",
    processore: cpu.replace(/\(R\)|\(TM\)|CPU|@.*$/g, "").replace(/\s+/g, " ").trim() || process.arch,
    appleSilicon,
    memoriaGb: Math.round(totalmem() / 2 ** 30),
    liberoGb,
    ollama: !!Bun.which("ollama"),
    nvidia: !!Bun.which("nvidia-smi"),
  };
}

/** Qwen va in tempo reale solo su un Mac Apple Silicon (MLX) o con una scheda NVIDIA. */
export const qwenVeloce = (m: InfoMacchina) => m.appleSilicon || m.nvidia;

/** Il modello che serve a ogni voce. Qwen nella configurazione guidata parte con il maggiordomo (voci create). */
const MODELLO_VOCE: Partial<Record<Config["voce"], IdModello>> = { kokoro: "kokoro", supertonic: "supertonic", qwen: "qwen-create" };
const NOME_VOCE: Partial<Record<Config["voce"], string>> = { sistema: "Voce del sistema", kokoro: "Voce Kokoro", supertonic: "Voce Supertonic", qwen: "Voce Qwen" };

/**
 * Le voci della configurazione guidata: solo quelle scelte a orecchio tra i campioni (le altre restano
 * nelle Impostazioni). Supertonic ha una voce sola, Donna 2; di Qwen le due descritte e cinque pronte.
 */
const SCELTE_QWEN = ["Aiden", "Dylan", "Eric", "Serena", "Uncle_Fu"] as const satisfies readonly (typeof VOCI_QWEN)[number][];

/** I motori di voce con le voci da ascoltare (i campioni stanno in web/campioni). Qwen solo dove va veloce. */
export function vociBenvenuto(m: InfoMacchina): InfoVoceBenvenuto[] {
  const veloce = qwenVeloce(m);
  return [
    { id: "kokoro", nome: "Kokoro", frase: "Naturale e veloce.", modello: "kokoro", mb: mbDi("kokoro"), disponibile: true,
      voci: [{ id: "im_nicola", nome: "Nicola", campione: "kokoro-im_nicola.mp3", modello: "kokoro" }] },
    { id: "supertonic", nome: "Supertonic", frase: "Leggera e rapidissima, anche su computer meno recenti.", modello: "supertonic", mb: mbDi("supertonic"), disponibile: true,
      voci: [{ id: "F2", nome: "Donna", campione: "supertonic-F2.mp3", modello: "supertonic" }] },
    { id: "qwen", nome: "Qwen", frase: "La più espressiva. Pesa di più e installa un suo Python.", modello: "qwen-create", mb: mbDi("qwen-create"),
      disponibile: veloce, motivo: veloce ? undefined : "serve una scheda NVIDIA",
      voci: [
        ...Object.entries(VOCI_CREATE_QWEN).map(([id, nome]) => ({ id, nome, campione: `qwen-${id}.mp3`, modello: "qwen-create" })),
        ...SCELTE_QWEN.map((v) => ({ id: v, nome: v.replace("_", " "), campione: `qwen-${v}.mp3`, modello: "qwen-voci" })),
      ] },
  ];
}

interface DefProfilo {
  id: InfoProfilo["id"];
  nome: string;
  frase: string;
  /** l'ascolto, o una funzione del computer (turbo dove va veloce) */
  whisper: Config["whisper"] | ((m: InfoMacchina) => Config["whisper"]);
  /** la voce, o una funzione del computer (Qwen dove va veloce) */
  voce: Config["voce"] | ((m: InfoMacchina) => Config["voce"]);
  cervello?: Cervello;
  misure: InfoProfilo["misure"];
  colore: string;
}

/**
 * Whisper small sbaglia chi parla di corsa ("Jarvis, che ore sono" diventava "Jarvischio e sono"):
 * dove turbo sta sotto il secondo per frase (Apple Silicon con 16 GB) l'Equilibrato usa turbo.
 * Altrove la CPU è un'incognita (sherpa-onnx non usa la scheda video) e resta small.
 */
export function ascoltoEquilibrato(m: InfoMacchina): Config["whisper"] {
  return m.appleSilicon && m.memoriaGb >= 16 ? "turbo" : "small";
}

const PROFILI: DefProfilo[] = [
  { id: "equilibrato", nome: "Equilibrato", frase: "Capisce bene l'italiano. Tutto in locale, risponde svelto.",
    whisper: ascoltoEquilibrato, voce: "kokoro", misure: { capisce: 4, voce: 5, veloce: 4 }, colore: "#5EEAD4" },
  { id: "migliore", nome: "Il migliore", frase: "Capisce anche con il rumore e chi parla veloce. Pesa di più.",
    whisper: "turbo", voce: (m) => (qwenVeloce(m) ? "qwen" : "kokoro"), misure: { capisce: 5, voce: 5, veloce: 3 }, colore: "#A78BFA" },
  { id: "leggero", nome: "Leggero", frase: "Per computer meno recenti. Ascolto più leggero, voce leggera.",
    whisper: "base", voce: "supertonic", misure: { capisce: 3, voce: 4, veloce: 5 }, colore: "#60A5FA" },
  { id: "locale", nome: "Tutto in locale", frase: "Niente esce dal computer, nemmeno il cervello. Più lento e meno bravo.",
    whisper: "small", voce: "kokoro", cervello: "opencode", misure: { capisce: 4, voce: 5, veloce: 2 }, colore: "#E2E8F0" },
];

/** I modelli che servono per un ascolto e una voce, e quelli ancora da scaricare. */
export function modelliPer(whisper: Config["whisper"], voce: Config["voce"]) {
  const v = MODELLO_VOCE[voce];
  const servono: IdModello[] = ["vad", `whisper-${whisper}` as IdModello, ...(v ? [v] : [])];
  const mancano = servono.filter((id) => !modelloInstallato(id));
  const mb = mancano.reduce((s, id) => s + mbDi(id), 0);
  return { servono, mancano, mb };
}

export function profili(m: InfoMacchina): InfoProfilo[] {
  return PROFILI.map((def) => {
    const p = { ...def, whisper: typeof def.whisper === "function" ? def.whisper(m) : def.whisper, voce: typeof def.voce === "function" ? def.voce(m) : def.voce };
    const { servono, mancano, mb } = modelliPer(p.whisper, p.voce);
    const mv = MODELLO_VOCE[p.voce];
    const pezzi = [
      { nome: `Ascolto Whisper ${p.whisper}`, mb: CATALOGO.find((x) => x.id === `whisper-${p.whisper}`)!.mb },
      { nome: NOME_VOCE[p.voce] ?? p.voce, mb: mv ? mbDi(mv) : 0 },
    ];
    if (p.cervello === "opencode") pezzi.unshift({ nome: "OpenCode + Ollama", mb: -1 });
    const disponibile = p.id !== "locale" || (m.ollama && installato("opencode"));
    return {
      id: p.id, nome: p.nome, frase: p.frase, whisper: p.whisper, voce: p.voce, cervello: p.cervello,
      misure: p.misure, colore: p.colore, pezzi, servono, mancano, mb, disponibile,
      motivo: disponibile ? undefined : p.id === "locale" ? (m.ollama ? "serve OpenCode" : "serve Ollama") : undefined,
    };
  });
}

/** Il profilo adatto al computer: Leggero sulle macchine piccole, altrimenti Equilibrato. */
export function consigliato(m: InfoMacchina): InfoProfilo["id"] {
  if (m.memoriaGb < 8) return "leggero";
  if (m.sistema === "Mac" && !m.appleSilicon) return "leggero";
  return "equilibrato";
}

/** Cosa fare quando manca un agente o il login: comandi ufficiali, da scrivere nel Terminale. */
export const AIUTO: Record<Cervello, { installa: string; login: string; nota: string }> = {
  claude: { installa: "npm install -g @anthropic-ai/claude-code", login: "claude", nota: "Claude Code · abbonamento Pro o Max · il più provato" },
  codex: { installa: "npm install -g @openai/codex", login: "codex login", nota: "ChatGPT Plus o Pro · lavora in un recinto sicuro" },
  grok: { installa: "", login: "grok login", nota: "SuperGrok · in beta, serve il CLI grok di xAI" },
  opencode: { installa: "curl -fsSL https://opencode.ai/install | bash", login: "opencode auth login", nota: "modelli gratuiti di OpenCode Zen, o Ollama in locale" },
};

/**
 * Un agente risponde? Lo avvia come farebbe Jarvis (CLI ufficiale, ambiente ripulito) e apre una
 * sessione senza mandare messaggi: niente token consumati. Se chiede l'autenticazione, manca il login.
 * Non legge mai file di credenziali.
 */
export async function provaCervello(cervello: Cervello, cartella: string, attesa = 90_000): Promise<StatoCervello> {
  if (!installato(cervello)) return { id: cervello, stato: "manca" };
  const log: string[] = [];
  const agente = new Agente({ cervello, cartella, permesso: async () => ({ outcome: { outcome: "cancelled" } }), log: (r) => { log.push(r); if (log.length > 30) log.shift(); } });
  const tempo = new Promise<never>((_, no) => setTimeout(() => no(new Error("non risponde")), attesa));
  try {
    await Promise.race([(async () => { await agente.avvia(); await agente.nuovaSessione(cartella); })(), tempo]);
    const m = agente.modelli;
    return {
      id: cervello, stato: "pronto",
      modelli: m?.valori.length ? { corrente: m.corrente, opzioni: m.valori.map((id) => ({ id, nome: m.nomi[id] ?? id })) } : undefined,
    };
  } catch (e) {
    const testo = `${e instanceof Error ? e.message : String(e)} ${JSON.stringify((e as { data?: unknown })?.data ?? "")} ${log.join(" ")}`;
    const codice = (e as { code?: number })?.code;
    if (codice === -32000 || /auth|login|log in|credential|api key|unauthor|not logged/i.test(testo)) return { id: cervello, stato: "login" };
    if (/ENOENT|not found|command not found|executable/i.test(testo)) return { id: cervello, stato: "manca" };
    return { id: cervello, stato: "errore", dettaglio: (e instanceof Error ? e.message : String(e)).slice(0, 160) };
  } finally {
    await agente.chiudi().catch(() => {});
  }
}

export const tuttiICervelli = () => [...CERVELLI];
