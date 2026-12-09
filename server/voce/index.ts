// La voce di Jarvis: genera frase per frase (in ordine) e suona mentre l'agente scrive ancora.
import type { Config } from "../config.ts";
import { installato } from "../modelli.ts";
import { interrompi as zittisci, suona } from "./altoparlante.ts";
import { allineaParole, stimaParole } from "./audio.ts";
import type { Clip } from "./audio.ts";
import { Frasi } from "./frasi.ts";
import { perLaVoce } from "./leggibile.ts";
import { motoreElevenLabs, motoreKokoro, motoreQwen, motoreSistema, motoreSupertonic, type Motore } from "./motori.ts";
import { qwenInstallato, voceCreata } from "./qwen.ts";

export class Voce {
  private coda: Promise<unknown> = Promise.resolve();
  private turno = 0;
  private cache = new Map<string, Clip>();
  /** Frasi dette di recente: servono a riconoscere l'eco della nostra voce nel microfono. */
  readonly dette: { testo: string; quando: number }[] = [];
  /** Frasi in coda o che stanno suonando, con quando finiscono (ms, performance.now) una volta scritte. */
  private inCoda: { testo: string; fine?: number }[] = [];
  /** In pausa perché l'utente parla: le frasi da dire alla ripresa, anche quelle arrivate intanto. */
  private sospese: string[] | null = null;

  /** La lingua delle regole di `perLaVoce` (ore, numeri, simboli detti a parole). */
  private lingua = "it";
  private constructor(private motore: Motore, readonly avviso?: string) {}

  get nome() { return this.motore.nome; }

  static async crea(c: Config, cartellaModelli: string): Promise<Voce> {
    const v = await Voce.scegli(c, cartellaModelli);
    v.lingua = c.lingua;
    return v;
  }

  private static async scegli(c: Config, cartellaModelli: string): Promise<Voce> {
    let avviso: string | undefined;
    try {
      if (c.voce === "kokoro") {
        if (installato("kokoro")) return new Voce(await motoreKokoro(c, cartellaModelli));
        avviso = "Kokoro non è scaricato: uso la voce di sistema.";
      }
      if (c.voce === "supertonic") {
        if (installato("supertonic")) return new Voce(await motoreSupertonic(c, cartellaModelli));
        avviso = "Supertonic non è scaricato: uso la voce di sistema.";
      }
      if (c.voce === "qwen") {
        if (qwenInstallato(cartellaModelli, voceCreata(c.qwen.voce) ? "create" : "voci")) return new Voce(await motoreQwen(c, cartellaModelli));
        avviso = "La voce Qwen non è installata: uso la voce di sistema.";
      }
      if (c.voce === "elevenlabs") return new Voce(await motoreElevenLabs(c));
    } catch (e) {
      avviso = `${c.voce}: ${e instanceof Error ? e.message : e}. Uso la voce di sistema.`;
    }
    return new Voce(await motoreSistema(c), avviso);
  }

  /** Genera in anticipo le frasi fisse (cortesia), così partono subito. */
  async prepara(frasi: string[]) {
    // in streaming la prima voce esce in pochi decimi di secondo: prepararle occuperebbe solo il modello
    if (this.motore.flusso) return;
    for (const f of frasi) if (!this.cache.has(f)) this.cache.set(f, await this.motore.genera(f));
  }

  /** L'audio di una frase senza suonarlo (il vocale per il telefono). */
  clip(testo: string): Promise<Clip> { return this.genera(testo); }

  private async genera(testo: string) {
    return this.cache.get(testo) ?? this.motore.genera(perLaVoce(testo, this.lingua));
  }

  /** Mette una frase in coda. La generazione parte subito; la riproduzione rispetta l'ordine. */
  dici(testo: string): Promise<void> {
    if (this.sospese) { this.sospese.push(testo); return Promise.resolve(); }
    const ora = performance.now();
    this.inCoda = this.inCoda.filter((e) => e.fine === undefined || e.fine > ora);
    const voce = { testo } as { testo: string; fine?: number };
    this.inCoda.push(voce);
    if (this.motore.flusso && !this.cache.has(testo)) return this.diciAPezzi(testo, voce);
    const mio = this.turno;
    const clip = this.genera(testo).catch((e) => { console.error("voce:", e); return null; });
    const fatto = this.coda.then(async () => {
      const c = await clip;
      if (!c || mio !== this.turno) return;
      this.dette.push({ testo, quando: Date.now() });
      if (this.dette.length > 20) this.dette.shift();
      voce.fine = await suona(c, testo);
    });
    this.coda = fatto;
    return fatto;
  }

  /** Motori in streaming: ogni pezzo suona appena esce; l'HUD ha subito la frase con le parole stimate. */
  private diciAPezzi(testo: string, voce: { fine?: number }): Promise<void> {
    const mio = this.turno;
    const pezzi = inAnticipo(this.motore.flusso!(perLaVoce(testo, this.lingua)));
    const fatto = this.coda.then(async () => {
      let primo = true;
      const tutti: Float32Array[] = [];
      let rate = 24000;
      try {
        for await (const c of pezzi) {
          if (mio !== this.turno) return;
          if (primo) {
            this.dette.push({ testo, quando: Date.now() });
            if (this.dette.length > 20) this.dette.shift();
            voce.fine = await suona(c, testo, { parole: stimaParole(testo, durataStimata(testo)) });
            primo = false;
          } else voce.fine = await suona(c, testo, { segue: true });
          tutti.push(c.samples); rate = c.rate;
        }
        // finita: le parole allineate all'audio intero, ora che c'è tutto
        if (!primo && mio === this.turno) {
          const intero = new Float32Array(tutti.reduce((n, x) => n + x.length, 0));
          let o = 0;
          for (const x of tutti) { intero.set(x, o); o += x.length; }
          await suona({ samples: new Float32Array(0), rate }, testo, { segue: true, parole: allineaParole(testo, intero, rate) });
        }
      } catch (e) { console.error("voce:", e); }
      finally { await pezzi.return?.(undefined); }
    });
    this.coda = fatto;
    return fatto;
  }

  chiudi() { this.motore.chiudi?.(); }

  /** Per lo streaming dell'agente: aggiungi pezzi di testo, poi fine(). */
  streaming() {
    const f = new Frasi();
    return {
      aggiungi: (pezzo: string) => { for (const fr of f.aggiungi(pezzo)) void this.dici(fr); },
      fine: () => { for (const fr of f.fine()) void this.dici(fr); return this.coda; },
    };
  }

  interrompi() {
    this.turno++;
    this.coda = Promise.resolve();
    this.inCoda = [];
    this.sospese = null;
    zittisci();
  }

  /**
   * L'utente parla sopra: silenzio subito, ma quello che restava da dire si tiene (la frase a metà
   * dall'inizio, le altre in coda, e quelle che arrivano intanto). Vero se c'era qualcosa da tenere.
   */
  sospendi(): boolean {
    if (this.sospese) return true;
    const ora = performance.now();
    const resto = this.inCoda.filter((e) => e.fine === undefined || e.fine > ora).map((e) => e.testo);
    this.interrompi();
    this.sospese = resto;
    return resto.length > 0;
  }

  get inPausa() { return this.sospese !== null; }

  /** Riprende da dove si era fermato: la frase interrotta da capo, poi le altre. */
  riprendi(): Promise<void> {
    const resto = this.sospese ?? [];
    this.sospese = null;
    let fatto: Promise<void> = Promise.resolve();
    for (const t of resto) fatto = this.dici(t);
    return fatto;
  }

  /** Quello che restava da dire non serve più (un comando nuovo, o lo stop). */
  lasciaSospese() { this.sospese = null; }
}

/** Circa 5,5 sillabe al secondo: basta per accendere le parole finché non si sa la durata vera. */
function durataStimata(testo: string) {
  return Math.max(0.5, (testo.match(/[aeiouàèéìòóùy]+/gi) ?? []).length / 5.5);
}

/** Comincia subito a consumare il generatore (la generazione non aspetta il suo turno di parlare). */
function inAnticipo<T>(g: AsyncGenerator<T>): AsyncGenerator<T> {
  const buf: T[] = [];
  let fine = false, errore: unknown = null, fermo = false;
  const s: { sveglia: (() => void) | null } = { sveglia: null };
  void (async () => {
    try { for await (const x of g) { if (fermo) break; buf.push(x); s.sveglia?.(); } }
    catch (e) { errore = e; }
    fine = true; s.sveglia?.();
  })();
  return (async function* () {
    try {
      while (true) {
        if (buf.length) { yield buf.shift()!; continue; }
        if (fine) { if (errore) throw errore; return; }
        await new Promise<void>((ok) => { s.sveglia = ok; });
        s.sveglia = null;
      }
    } finally { fermo = true; }
  })();
}
