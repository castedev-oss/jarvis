// Messaggi verso l'HUD. Tutti i client WebSocket sono iscritti al canale "hud".
import type { Server } from "bun";

export type Stato =
  | "riposo" | "ascolto" | "ragiona" | "cerca" | "terminale"
  | "file" | "web" | "permesso" | "parla" | "errore";

export const STATI: readonly Stato[] = [
  "riposo", "ascolto", "ragiona", "cerca", "terminale",
  "file", "web", "permesso", "parla", "errore",
];

export type Messaggio =
  | { t: "stato"; stato: Stato; etichetta?: string }
  | { t: "volume"; v: number }
  | { t: "mic"; acceso: boolean; motore?: string; errore?: string }
  | { t: "vista"; overlay: boolean; schermo: boolean }
  | { t: "demo"; attiva: boolean };

let server: Server<unknown> | null = null;
let ultimoStato: Messaggio = { t: "stato", stato: "riposo" };
let ultimoMic: Messaggio = { t: "mic", acceso: false };

export function collega(s: Server<unknown>) { server = s; }

export function invia(m: Messaggio) {
  if (m.t === "stato") ultimoStato = m;
  if (m.t === "mic") ultimoMic = m;
  server?.publish("hud", JSON.stringify(m));
}

export function statoAttuale(): Stato { return (ultimoStato as { stato: Stato }).stato; }

/** Quello che un client appena connesso deve sapere subito. */
export function istantanea(): Messaggio[] { return [ultimoStato, ultimoMic]; }
