// La voce di Jarvis: genera frase per frase (in ordine) e suona mentre l'agente scrive ancora.
import type { Config } from "../config.ts";
import { installato } from "../modelli.ts";
import { interrompi as zittisci, suona } from "./altoparlante.ts";
import type { Clip } from "./audio.ts";
import { Frasi } from "./frasi.ts";
import { motoreElevenLabs, motoreKokoro, motoreSistema, motoreSupertonic, type Motore } from "./motori.ts";

export class Voce {
  private coda: Promise<unknown> = Promise.resolve();
  private turno = 0;
  private cache = new Map<string, Clip>();
  /** Frasi dette di recente: servono a riconoscere l'eco della nostra voce nel microfono. */
  readonly dette: { testo: string; quando: number }[] = [];

  private constructor(private motore: Motore, readonly avviso?: string) {}

  get nome() { return this.motore.nome; }

  static async crea(c: Config, cartellaModelli: string): Promise<Voce> {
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
      if (c.voce === "elevenlabs") return new Voce(await motoreElevenLabs(c));
    } catch (e) {
      avviso = `${c.voce}: ${e instanceof Error ? e.message : e}. Uso la voce di sistema.`;
    }
    return new Voce(await motoreSistema(c), avviso);
  }

  /** Genera in anticipo le frasi fisse (cortesia), così partono subito. */
  async prepara(frasi: string[]) {
    for (const f of frasi) if (!this.cache.has(f)) this.cache.set(f, await this.motore.genera(f));
  }

  private async genera(testo: string) {
    return this.cache.get(testo) ?? this.motore.genera(testo);
  }

  /** Mette una frase in coda. La generazione parte subito; la riproduzione rispetta l'ordine. */
  dici(testo: string): Promise<void> {
    const mio = this.turno;
    const clip = this.genera(testo).catch((e) => { console.error("voce:", e); return null; });
    const fatto = this.coda.then(async () => {
      const c = await clip;
      if (!c || mio !== this.turno) return;
      this.dette.push({ testo, quando: Date.now() });
      if (this.dette.length > 20) this.dette.shift();
      await suona(c, testo);
    });
    this.coda = fatto;
    return fatto;
  }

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
    zittisci();
  }
}
