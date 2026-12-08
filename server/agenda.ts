// Agenda: abitudini (ogni giorno, o certi giorni, a un'ora) e promemoria (una volta).
// Le crea il capo quando l'utente le chiede ("ogni sera alle sette riassumimi la giornata",
// "ricordami alle cinque di chiamare il dentista"). Stanno in .jarvis/agenda.json.
//
// Due modi: "di" Jarvis dice solo il testo (un promemoria non ha bisogno dell'agente);
// "fai" lo passa al capo come un comando e dice il risultato.
// Se il computer dormiva, quello che è passato da più di 30 minuti non parte più.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

export interface Impegno {
  id: string;
  tipo: "abitudine" | "promemoria";
  azione: "di" | "fai";
  testo: string;
  /** abitudine: "HH:MM" */
  ora?: string;
  /** abitudine: giorni della settimana, 0 = domenica; vuoto = tutti */
  giorni?: number[];
  /** promemoria: data e ora locali "AAAA-MM-GGTHH:MM" */
  quando?: string;
  /** abitudine: l'ultimo giorno in cui è partita */
  ultimo?: string;
}

const RITARDO_MAX = 30 * 60_000;
const NOMI_GIORNI = ["domenica", "lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato"];

const g = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const hm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

function ora(v: unknown): string | null {
  const m = typeof v === "string" ? v.trim().match(/^(\d{1,2})[:.](\d{2})$/) : null;
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]);
  return h < 24 && min < 60 ? `${String(h).padStart(2, "0")}:${m[2]}` : null;
}

/** "2026-12-08T17:00" (anche con lo spazio o i secondi) in ora locale. */
function quando(v: unknown): Date | null {
  const m = typeof v === "string" ? v.trim().match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{1,2})[:.](\d{2})/) : null;
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  return Number.isNaN(d.getTime()) || d.getDate() !== Number(m[3]) ? null : d;
}

const leggibile = (d: Date) => `${NOMI_GIORNI[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1} alle ${hm(d)}`;

export function descrivi(i: Impegno): string {
  const cosa = i.azione === "di" ? `ti dico: "${i.testo}"` : `faccio: "${i.testo}"`;
  if (i.tipo === "promemoria") return `[${i.id}] ${leggibile(quando(i.quando)!)} ${cosa}`;
  const giorni = !i.giorni?.length || i.giorni.length === 7 ? "ogni giorno" : i.giorni.map((x) => NOMI_GIORNI[x]).join(", ");
  return `[${i.id}] ${giorni} alle ${i.ora} ${cosa}`;
}

export class Agenda {
  private lista: Impegno[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private file: string, private ora: () => Date = () => new Date()) {
    try { if (existsSync(file)) this.lista = (JSON.parse(readFileSync(file, "utf8")) as Impegno[]).filter((i) => i && i.id && i.testo); } catch { this.lista = []; }
  }

  private salva() { writeFileSync(this.file, JSON.stringify(this.lista, null, 2)); }

  elenco(): Impegno[] { return [...this.lista]; }

  testoElenco(): string {
    if (!this.lista.length) return "L'agenda è vuota.";
    return `Adesso è ${leggibile(this.ora())}.\n${this.lista.map(descrivi).join("\n")}`;
  }

  aggiungi(a: Record<string, unknown>): string {
    const testo = typeof a.testo === "string" ? a.testo.replace(/\s+/g, " ").trim().slice(0, 500) : "";
    if (!testo) throw new Error("serve il testo");
    const azione = a.azione === "fai" ? "fai" : "di";
    if (this.lista.length >= 50) throw new Error("l'agenda è piena (50): togli qualcosa prima");
    const id = Math.random().toString(36).slice(2, 7);
    let i: Impegno;
    if (a.tipo === "promemoria") {
      const d = quando(a.quando);
      if (!d) throw new Error("quando: data e ora locali come AAAA-MM-GGTHH:MM");
      if (d.getTime() < this.ora().getTime() - 60_000) throw new Error(`è già passato: adesso è ${leggibile(this.ora())}`);
      i = { id, tipo: "promemoria", azione, testo, quando: `${g(d)}T${hm(d)}` };
    } else {
      const o = ora(a.ora);
      if (!o) throw new Error("ora: HH:MM");
      const giorni = Array.isArray(a.giorni) ? [...new Set(a.giorni.map(Number).filter((x) => Number.isInteger(x) && x >= 0 && x <= 6))].sort() : [];
      // creata dopo l'ora di oggi: parte da domani
      const adesso = this.ora();
      i = { id, tipo: "abitudine", azione, testo, ora: o, giorni, ...(hm(adesso) >= o ? { ultimo: g(adesso) } : {}) };
    }
    this.lista.push(i);
    this.salva();
    return `Fatto: ${descrivi(i)}`;
  }

  togli(id: string): string {
    const i = this.lista.find((x) => x.id === id.replace(/[[\]]/g, "").trim());
    if (!i) throw new Error(`nessun impegno ${id}. ${this.testoElenco()}`);
    this.lista = this.lista.filter((x) => x !== i);
    this.salva();
    return `Tolto: ${descrivi(i)}`;
  }

  /**
   * Quello che deve partire adesso. `pronto()` falso (Jarvis sta parlando o lavorando):
   * si riprova al giro dopo, finché non sono passati 30 minuti.
   */
  scadute(pronto: boolean): Impegno[] {
    const adesso = this.ora();
    const oggi = g(adesso);
    const out: Impegno[] = [];
    let cambiato = false;
    for (const i of [...this.lista]) {
      let quandoParte: Date;
      if (i.tipo === "promemoria") quandoParte = quando(i.quando)!;
      else {
        if (i.ultimo === oggi || (i.giorni?.length && !i.giorni.includes(adesso.getDay()))) continue;
        const [h, m] = i.ora!.split(":").map(Number);
        quandoParte = new Date(adesso.getFullYear(), adesso.getMonth(), adesso.getDate(), h!, m!);
      }
      const ritardo = adesso.getTime() - quandoParte.getTime();
      if (ritardo < 0) continue;
      const troppoTardi = ritardo > RITARDO_MAX;
      if (!pronto && !troppoTardi) continue;
      if (!troppoTardi) out.push(i);
      if (i.tipo === "promemoria") this.lista = this.lista.filter((x) => x !== i);
      else i.ultimo = oggi;
      cambiato = true;
    }
    if (cambiato) this.salva();
    return out;
  }

  /** Controlla ogni 20 secondi. */
  avvia(pronto: () => boolean, parti: (i: Impegno) => void) {
    this.timer ??= setInterval(() => { for (const i of this.scadute(pronto())) parti(i); }, 20_000);
  }

  ferma() { if (this.timer) clearInterval(this.timer); this.timer = null; }
}

/** "lunedì 8 dicembre 2026, 19:06": per il contesto del capo, che deve sapere che ore sono. */
export function adesso(d = new Date()) {
  return `${NOMI_GIORNI[d.getDay()]} ${d.toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" })}, ${hm(d)} (${g(d)}T${hm(d)})`;
}
