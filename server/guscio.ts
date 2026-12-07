// Comandi dal guscio Tauri. Arrivano come righe JSON sullo stdin del sidecar:
// è un canale locale tra i due processi, non passa dalla rete.
import { invia } from "./bus.ts";
import { eventi } from "./eventi.ts";

export type ComandoGuscio =
  | { t: "mic"; acceso: boolean }
  | { t: "scorciatoia" }
  | { t: "vista"; overlay: boolean; schermo: boolean };

export function ascoltaGuscio() {
  if (process.env.JARVIS_SIDECAR !== "1") return;
  (async () => {
    for await (const riga of console) {
      let c: ComandoGuscio;
      try { c = JSON.parse(riga); } catch { continue; }
      eventi.emit("guscio", c);
      if (c.t === "vista") invia({ t: "vista", overlay: c.overlay, schermo: c.schermo });
    }
    // stdin chiuso: il guscio è morto, usciamo anche noi.
    process.exit(0);
  })();
}
