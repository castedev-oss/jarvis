// HUD: riceve stati e volume dal server via WebSocket e li mostra.
// La pagina non chiede mai il microfono: le orecchie stanno nel server.
import { Entita, MODI } from "./scena/entita.ts";
import { STATI, type Messaggio, type Stato } from "./tipi.ts";

type Vista = "overlay" | "schermo" | "sviluppo";
const vista: Vista = location.pathname.startsWith("/overlay") ? "overlay"
  : location.pathname.startsWith("/schermo") ? "schermo" : "sviluppo";
document.body.classList.add(vista);

const NOME = "Jarvis"; // diventerà un'impostazione (piano, sezione 5)

const ETICHETTE: Record<Stato, string> = {
  riposo: `${NOME} è in attesa`,
  ascolto: `${NOME} ti ascolta…`,
  ragiona: `${NOME} sta ragionando…`,
  cerca: `${NOME} sta cercando…`,
  terminale: `${NOME} sta eseguendo un comando…`,
  file: `${NOME} sta modificando un file…`,
  web: `${NOME} sta navigando sul web…`,
  permesso: `${NOME} chiede un permesso`,
  parla: `${NOME} sta parlando`,
  errore: "Qualcosa è andato storto",
};

const parametri = new URLSearchParams(location.search);
const punti = Number(parametri.get("punti")) || (vista === "overlay" ? 3000 : 30000);

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const entita = new Entita($("entita"), {
  punti,
  raggio: vista === "overlay" ? 0.4 : 0.3,
  centro: vista === "overlay" ? [0, 0] : [0, 0.08],
  piccola: vista === "overlay",
});
entita.avvia();

function mostraStato(stato: Stato, etichetta?: string) {
  entita.imposta(stato);
  const [r, g, b] = MODI[stato].colore;
  document.documentElement.style.setProperty("--accento", `rgb(${r},${g},${b})`);
  $("testo-etichetta").textContent = etichetta ?? ETICHETTE[stato];
  $("permesso").hidden = stato !== "permesso";
  document.querySelectorAll<HTMLButtonElement>("#comandi button[data-stato]")
    .forEach((b) => b.classList.toggle("attivo", b.dataset.stato === stato));
}
mostraStato("riposo");

// Grafica ferma quando la finestra non si vede.
let visibile = true;
function aggiornaRendering() {
  if (visibile && document.visibilityState === "visible") entita.avvia(); else entita.ferma();
}
document.addEventListener("visibilitychange", aggiornaRendering);

let ws: WebSocket | null = null;
function invia(m: object) { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); }
/** Errori della pagina nel log del server (nel WebView non c'è una console a portata di mano). */
function log(testo: string) { invia({ t: "log", testo: `${vista}: ${testo}` }); }
window.addEventListener("error", (e) => log(`errore: ${e.message}`));

function connetti() {
  ws = new WebSocket(`ws://${location.host}/ws`);
  ws.onmessage = (e) => {
    const m = JSON.parse(String(e.data)) as Messaggio;
    switch (m.t) {
      case "stato": mostraStato(m.stato, m.etichetta); break;
      case "volume": entita.volume(m.v); $("vol")?.replaceChildren(`mic ${(m.v * 100).toFixed(0).padStart(3)}%`); break;
      case "mic": $("mic-spento").hidden = m.acceso; break;
      case "vista":
        if (vista !== "sviluppo") { visibile = vista === "overlay" ? m.overlay : m.schermo; aggiornaRendering(); }
        break;
      case "demo": $("demo")?.classList.toggle("attivo", m.attiva); break;
    }
  };
  ws.onclose = () => setTimeout(connetti, 800);
}
connetti();

// Esc chiude lo schermo intero (comando del guscio Tauri). Il guscio registra anche
// Esc come scorciatoia finché lo schermo è aperto, perché il WebView non ha il fuoco
// della tastiera finché l'utente non clicca.
type Tauri = { core: { invoke: (cmd: string) => Promise<unknown> } };
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || vista !== "schermo") return;
  const tauri = (window as unknown as { __TAURI__?: Tauri }).__TAURI__;
  if (!tauri) return log("Esc: __TAURI__ non disponibile");
  tauri.core.invoke("chiudi_schermo").catch((err) => log(`chiudi_schermo: ${err}`));
});

// Pagina di sviluppo (http://127.0.0.1:7777/): pulsanti che chiedono al server di cambiare stato.
if (vista === "sviluppo") {
  const nav = $("comandi");
  nav.hidden = false;
  for (const s of STATI) {
    const b = document.createElement("button");
    b.textContent = s;
    b.dataset.stato = s;
    b.onclick = () => invia({ t: "imposta-stato", stato: s });
    nav.append(b);
  }
  const demo = document.createElement("button");
  demo.id = "demo";
  demo.textContent = "demo";
  demo.onclick = () => invia({ t: "demo" });
  const vol = document.createElement("span");
  vol.id = "vol";
  vol.className = "vol";
  nav.append(demo, vol);
}
