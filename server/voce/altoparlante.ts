// Altoparlante nel server (PvSpeaker): la voce suona anche senza finestre aperte,
// e il server sa sempre quando Jarvis sta parlando (eco, interruzioni).
// All'HUD manda, per ogni frase, il testo, i tempi delle parole e l'analisi (volume + 3 bande a 60 fps)
// con il ritardo a cui partirà davvero: la pagina la riproduce sul suo orologio.
import { EventEmitter } from "node:events";
import { caricaPvSpeaker } from "../nativo/pv.ts";
import { invia } from "../bus.ts";
import { aInt16, analizza, ricampiona, stimaParole, type Clip } from "./audio.ts";

const RATE = 24000;
const BUFFER_SECONDI = 30;

type Eventi = { inizio: []; fine: [] };
export const altoparlante = new EventEmitter<Eventi>();

let pv: ReturnType<typeof caricaPvSpeaker> | null = null;
let handle: unknown = null;
let fineLinea = 0;        // quando finisce (ms, orologio locale) l'ultimo audio scritto
let timerFine: ReturnType<typeof setTimeout> | null = null;
let attivo = false;
let generazione = 0;      // cambia a ogni interruzione: le scritture vecchie si fermano

function apri() {
  pv ??= caricaPvSpeaker();
  const r = pv.init(RATE, 16, BUFFER_SECONDI, -1);
  if (r.status !== 0) throw new Error(`altoparlante: init fallito (stato ${r.status})`);
  handle = r.handle;
  const st = pv.start(handle);
  if (st !== 0) throw new Error(`altoparlante: start fallito (stato ${st})`);
}

export function parlando() { return attivo; }

/** Mette in coda una clip; restituisce quando finirà di suonare (ms, orologio locale). */
export async function suona(clip: Clip, testo: string) {
  if (!handle) apri();
  const mia = generazione;
  const s = ricampiona(clip.samples, clip.rate, RATE);
  const durata = s.length / RATE;
  const ora = performance.now();
  const inizio = Math.max(ora + 30, fineLinea);
  fineLinea = inizio + durata * 1000;

  invia({
    t: "frase",
    testo,
    ritardo: Math.round(inizio - ora),
    durata: Math.round(durata * 1000),
    parole: (clip.parole ?? stimaParole(testo, durata)).map((p) => ({ w: p.w, t: Math.round(p.t * 1000) })),
    analisi: analizza(clip.samples, clip.rate),
  });
  if (!attivo) { attivo = true; altoparlante.emit("inizio"); }
  if (timerFine) clearTimeout(timerFine);
  timerFine = setTimeout(() => { attivo = false; altoparlante.emit("fine"); }, fineLinea - ora + 150);

  // scrive a pezzi quando c'è posto nel buffer
  const pcm = aInt16(s);
  let off = 0;
  while (off < pcm.length && mia === generazione) {
    const pezzo = pcm.slice(off, off + RATE);
    const r = pv!.write(handle, 16, pezzo.buffer);
    if (r.status !== 0) throw new Error(`altoparlante: scrittura fallita (stato ${r.status})`);
    off += r.written_length;
    if (r.written_length < pezzo.length) await Bun.sleep(100);
  }
  return fineLinea;
}

/** Zitto subito: svuota il buffer riaprendo il dispositivo. */
export function interrompi() {
  generazione++;
  if (handle && pv) { pv.stop(handle); pv.delete(handle); handle = null; }
  fineLinea = 0;
  if (timerFine) clearTimeout(timerFine);
  invia({ t: "zitto" });
  if (attivo) { attivo = false; altoparlante.emit("fine"); }
}
