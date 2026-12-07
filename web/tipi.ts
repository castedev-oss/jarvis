// Tipi condivisi con il server (stessa forma dei messaggi WebSocket).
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
  | { t: "demo"; attiva: boolean }
  | { t: "pong" };
