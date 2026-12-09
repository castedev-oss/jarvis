// Orecchie: frame del microfono -> VAD (Silero) -> Whisper solo quando c'è voce -> testo.
// Tutto in locale: l'audio non esce mai dal computer.
import { EventEmitter } from "node:events";
import { Vad, Whisper } from "../nativo/sherpa.ts";
import { installato, percorsoModello, type IdModello } from "../modelli.ts";
import { audio } from "./microfono.ts";
import { inventata, senzaRipetizioni } from "./nome.ts";

const RATE = 16000;
/** Il VAD si accorge della voce un attimo dopo che è iniziata: recuperiamo 300 ms prima. */
const PRIMA = Math.round(RATE * 0.3);
const STORIA = RATE * 40;
/** Il primo pezzo di voce dove cercare il nome perso, e fino a quanto dura un comando corto (s). */
const TESTA = Math.round(RATE * 0.9);
const MAX_COMANDO_CORTO = 6;

/** inizio/fine: quando è stato registrato l'audio (ms, performance.now), per riconoscere l'eco. */
export interface Sentito { testo: string; durata: number; ms: number; inizio?: number; fine?: number }
type Eventi = { sentito: [Sentito]; voce: [boolean]; pronte: [] };

/**
 * Se il testo di un comando corto non ha il nome ma servirebbe, trascrive di nuovo solo il
 * primo secondo (dopo i 0,3 s recuperati prima del VAD): se lì c'è il nome, lo rimette davanti.
 */
export async function ritrovaNome(whisper: { trascrivi(s: Float32Array, rate: number): Promise<string> }, s: Float32Array, testo: string,
  serveNome: (t: string) => boolean, nomeIn: (t: string) => string | null): Promise<string> {
  if (s.length > RATE * MAX_COMANDO_CORTO || testo.split(/\s+/).length > 8 || !serveNome(testo)) return testo;
  const testa = await whisper.trascrivi(s.subarray(0, Math.min(s.length, PRIMA + TESTA)), RATE);
  const nome = nomeIn(testa);
  if (!nome) return testo;
  console.log(`orecchie: nome ritrovato all'inizio ("${testa}"): "${testo}"`);
  return `${nome}, ${testo}`;
}

export class Orecchie extends EventEmitter<Eventi> {
  private vad: Vad | null = null;
  private whisper: Whisper | null = null;
  private coda: { s: Float32Array; inizio: number; fine: number }[] = [];
  private lavoro = false;
  private inVoce = false;
  private attive = false;
  // ultimi 40 s di audio, per recuperare l'attacco delle frasi
  private storia = new Float32Array(STORIA);
  private totale = 0;
  /** Vero quando si aspetta un sì o un no: allora valgono anche i pezzi brevi (un "sì" dura 0.2 s). */
  breve: () => boolean = () => false;
  /**
   * Il nome perso. In un comando corto Whisper a volte non scrive il nome detto all'inizio
   * ("Jarvis, schermo intero" diventa "Schermo intero."): una volta su tre con Whisper turbo
   * e un po' di rumore. Trascrivendo di nuovo solo il primo secondo il nome torna (prove in
   * server/prove/nome-perso.ts). `serveNome` dice se il testo senza nome andrebbe perso
   * (fuori dalla conversazione); `nomeIn` restituisce il nome se c'è nel pezzo iniziale.
   */
  serveNome: (testo: string) => boolean = () => false;
  nomeIn: (testo: string) => string | null = () => null;

  /** pausa: secondi di silenzio che chiudono la frase (config.pausa). */
  constructor(private modello: string, private lingua: string, private pausa = 1.2) { super(); }

  /** Mancano modelli? Restituisce gli id da scaricare. */
  mancanti(): IdModello[] {
    return (["vad", `whisper-${this.modello}`] as IdModello[]).filter((id) => !installato(id));
  }

  async avvia() {
    if (this.mancanti().length) return false;
    this.vad = new Vad(percorsoModello("silero_vad_v5.onnx"), { sogliaSilenzio: this.pausa, minParlato: 0.15, maxParlato: 20 });
    this.whisper = await Whisper.crea(percorsoModello(""), this.modello, this.lingua);
    if (!this.attive) audio.on("pcm", this.frame);
    this.attive = true;
    this.emit("pronte");
    return true;
  }

  get pronte() { return this.whisper !== null; }

  /** Stacca dal microfono e dagli ascoltatori (quando si cambia modello o pausa). */
  ferma() {
    audio.off("pcm", this.frame);
    this.attive = false;
    this.coda = [];
    this.removeAllListeners();
  }

  private frame = (pcm: Int16Array) => {
    const f = new Float32Array(pcm.length);
    for (let i = 0; i < pcm.length; i++) f[i] = pcm[i]! / 32768;
    this.ascolta(f);
  };

  /** Audio a 16 kHz (anche da file, per le prove). */
  ascolta(f: Float32Array) {
    if (!this.vad) return;
    for (let i = 0; i < f.length; i++) this.storia[(this.totale + i) % STORIA] = f[i]!;
    this.totale += f.length;
    this.vad.accetta(f);
    const voce = this.vad.parla();
    if (voce !== this.inVoce) { this.inVoce = voce; this.emit("voce", voce); }
    for (const { samples, inizio } of this.vad.segmenti()) {
      if (samples.length < RATE * (this.breve() ? 0.15 : 0.3)) continue;
      const da = Math.max(0, inizio - PRIMA, this.totale - STORIA);
      const prima = inizio - da;
      const s = new Float32Array(prima + samples.length);
      for (let i = 0; i < prima; i++) s[i] = this.storia[(da + i) % STORIA]!;
      s.set(samples, prima);
      // l'ultimo campione ricevuto è "adesso": da lì si risale all'ora di ogni campione
      const ora = performance.now();
      const quando = (k: number) => ora - ((this.totale - k) / RATE) * 1000;
      this.coda.push({ s, inizio: quando(da), fine: quando(inizio + samples.length) });
    }
    void this.trascriviCoda();
  }

  /** Trascrive un audio intero (un vocale dal telefono), a pezzi da 25 secondi, aspettando che Whisper sia libero. */
  async trascriviAudio(s: Float32Array): Promise<string> {
    if (!this.whisper) throw new Error("i modelli dell'ascolto non sono pronti");
    while (this.lavoro) await new Promise((r) => setTimeout(r, 100));
    this.lavoro = true;
    try {
      const passo = RATE * 25;
      const out: string[] = [];
      for (let i = 0; i < s.length; i += passo) {
        const t = await this.whisper.trascrivi(s.subarray(i, i + passo), RATE);
        if (t && !inventata(t)) out.push(t);
      }
      return out.join(" ").replace(/\s+/g, " ").trim();
    } finally {
      this.lavoro = false;
      void this.trascriviCoda();
    }
  }

  /** Dimentica l'audio in attesa (es. mentre Jarvis parla e sentiamo la sua eco). */
  svuota() { this.coda = []; }

  private async trascriviCoda() {
    if (this.lavoro || !this.whisper) return;
    this.lavoro = true;
    try {
      while (this.coda.length) {
        const { s, inizio, fine } = this.coda.shift()!;
        const t0 = performance.now();
        let testo = senzaRipetizioni(await this.whisper.trascrivi(s, RATE));
        if (!testo || inventata(testo)) continue;
        testo = await ritrovaNome(this.whisper, s, testo, this.serveNome, this.nomeIn);
        const ms = Math.round(performance.now() - t0);
        this.emit("sentito", { testo, durata: s.length / RATE, ms, inizio, fine });
      }
    } finally {
      this.lavoro = false;
    }
  }
}
