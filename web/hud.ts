// HUD: riceve stati, voce e attività dal server via WebSocket e li mostra.
// La pagina non chiede mai il microfono e non suona audio: orecchie e voce stanno nel server.
import { Entita, MODI } from "./scena/entita.ts";
import { disegnaLavagna } from "./lavagna.ts";
import { STATI, type InfoOperaio, type Messaggio, type Stato } from "./tipi.ts";

type Vista = "overlay" | "schermo" | "sviluppo";
const vista: Vista = location.pathname.startsWith("/overlay") ? "overlay"
  : location.pathname.startsWith("/schermo") ? "schermo" : "sviluppo";
document.body.classList.add(vista);

let NOME = "Jarvis";

function etichette(): Record<Stato, string> {
  return {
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
}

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

let statoOra: Stato = "riposo";
let pulisciSottotitoli: ReturnType<typeof setTimeout> | undefined;

function mostraStato(stato: Stato, etichetta?: string) {
  statoOra = stato;
  entita.imposta(stato);
  if (stato === "parla") entita.utente(false); // quando parla Jarvis la sfera è sua
  const [r, g, b] = MODI[stato].colore;
  document.documentElement.style.setProperty("--accento", `rgb(${r},${g},${b})`);
  $("testo-etichetta").textContent = etichetta ?? etichette()[stato];
  $("permesso").hidden = stato !== "permesso";
  document.querySelectorAll<HTMLButtonElement>("#comandi button[data-stato]")
    .forEach((b) => b.classList.toggle("attivo", b.dataset.stato === stato));
  clearTimeout(pulisciSottotitoli);
  if (stato === "riposo") pulisciSottotitoli = setTimeout(() => $("sottotitoli").replaceChildren(), 4000);
}
mostraStato("riposo");

// --- Voce: sottotitoli parola per parola e forma guidata dall'audio vero ---
type Frase = Extract<Messaggio, { t: "frase" }>;
// Le frasi arrivano prima di essere dette (il server le prepara in anticipo): aspettano in coda
// e ognuna prende i sottotitoli solo quando parte il suo audio.
let coda: { m: Frase; inizio: number }[] = [];
let frase: { m: Frase; inizio: number; parole: HTMLSpanElement[]; accese: number; pagina: number } | null = null;
let rafVoce = 0;
/** righe visibili dei sottotitoli: una frase più lunga va a pagine */
const RIGHE = 3;

function nuovaFrase(m: Frase) {
  coda.push({ m, inizio: performance.now() + m.ritardo });
  if (!rafVoce) rafVoce = requestAnimationFrame(tickVoce);
}

function mostraFrase(m: Frase, inizio: number) {
  const box = $("sottotitoli");
  const parole = m.parole.map((p) => {
    const s = document.createElement("span");
    s.textContent = `${p.w} `;
    return s;
  });
  box.replaceChildren(...parole);
  box.scrollTop = 0;
  frase = { m, inizio, parole, accese: 0, pagina: 0 };
}

/** Porta in vista la pagina di righe che contiene la parola appena detta. */
function sfoglia(span: HTMLSpanElement) {
  if (!frase) return;
  const box = $("sottotitoli");
  const primo = frase.parole[0]!;
  const riga = span.offsetHeight || 21;
  const pagina = Math.floor((span.offsetTop - primo.offsetTop + 2) / (riga * RIGHE));
  if (pagina !== frase.pagina) {
    frase.pagina = pagina;
    box.scrollTop = pagina * riga * RIGHE;
  }
}

function tickVoce(ora: number) {
  rafVoce = 0;
  while (coda.length && coda[0]!.inizio <= ora) {
    const x = coda.shift()!;
    mostraFrase(x.m, x.inizio);
  }
  if (frase) {
    const t = ora - frase.inizio; // ms
    const { analisi, parole, durata } = frase.m;
    const i = Math.floor((t / 1000) * analisi.fps);
    if (i < analisi.v.length) entita.voce(analisi.v[i]!, analisi.b[i]!);
    while (frase.accese < parole.length && parole[frase.accese]!.t <= t) {
      const span = frase.parole[frase.accese]!;
      span.classList.add("detta");
      sfoglia(span);
      frase.accese++;
      entita.onda();
    }
    if (t > durata + 200) { frase = null; entita.voce(0, [0, 0, 0]); }
  }
  if (frase || coda.length) rafVoce = requestAnimationFrame(tickVoce);
}

function zitto() {
  frase = null;
  coda = [];
  entita.voce(0, [0, 0, 0]);
}

// --- Pannelli dello schermo intero ---
const COLORI_OPERAI = ["#60A5FA", "#F472B6", "#34D399", "#FBBF24"];

function mostraOperai(lista: InfoOperaio[]) {
  const box = $("operai");
  if (!lista.length) { box.textContent = "nessuno al lavoro"; return; }
  box.replaceChildren(...lista.slice(-6).map((o) => {
    const div = document.createElement("div");
    div.className = `operaio ${o.stato}`;
    div.style.setProperty("--colore-op", COLORI_OPERAI[(o.id - 1) % COLORI_OPERAI.length]!);
    const riga = document.createElement("div");
    riga.className = "riga";
    const nome = document.createElement("span");
    nome.textContent = `#${o.id} ${o.nome}`;
    const stato = document.createElement("span");
    stato.textContent = o.stato === "lavora" ? (o.ultimo ?? "al lavoro").slice(0, 28) : o.stato;
    riga.append(nome, stato);
    const led = document.createElement("div");
    led.className = "led";
    const celle = 24;
    for (let i = 0; i < celle; i++) {
      const c = document.createElement("i");
      // ogni passo del piano occupa una porzione delle 24 celle
      const p = o.passi.length ? o.passi[Math.min(o.passi.length - 1, Math.floor((i * o.passi.length) / celle))] : (o.stato === "finito" ? "fatto" : i === 0 ? "in_corso" : "da_fare");
      if (p && p !== "da_fare") c.className = p;
      led.append(c);
    }
    div.append(riga, led);
    return div;
  }));
}
mostraOperai([]);

function aggiungiAttivita(ora: string, tipo: string, testo: string) {
  const li = document.createElement("li");
  const a = document.createElement("span"); a.textContent = ora;
  const b = document.createElement("span"); b.className = "tipo"; b.textContent = tipo;
  const c = document.createElement("span"); c.textContent = testo; c.title = testo;
  li.append(a, b, c);
  const lista = $("attivita");
  lista.prepend(li);
  while (lista.children.length > 14) lista.lastElementChild?.remove();
}

// --- Lavagna (solo schermo intero): i widget del capo prendono la scena, la sfera sale piccola ---
let lavagnaAperta = false;
function lavagna(widget: Parameters<typeof disegnaLavagna>[1]) {
  if (vista === "overlay") return;
  const aperta = disegnaLavagna($("lavagna"), widget);
  if (aperta === lavagnaAperta) return;
  lavagnaAperta = aperta;
  document.body.classList.toggle("con-lavagna", aperta);
  // piccola in alto al centro: meno punti accesi, se no a quella misura la sfera brucia
  if (aperta) entita.inquadra(0.44, [0, 0], 0.14); else entita.inquadra(0.3, [0, 0.08], 1);
}

function orologio() {
  $("ora").textContent = new Date().toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });
}
orologio();
setInterval(orologio, 10_000);

let nascondiAvviso: ReturnType<typeof setTimeout> | undefined;
function avviso(testo: string) {
  const el = $("avviso");
  el.textContent = testo;
  el.hidden = false;
  clearTimeout(nascondiAvviso);
  nascondiAvviso = setTimeout(() => { el.hidden = true; }, 12_000);
}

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
      case "utente": entita.utente(m.parla && statoOra !== "parla"); break;
      case "volume":
        if (statoOra !== "parla") entita.volume(m.v);
        $("vol")?.replaceChildren(`mic ${(m.v * 100).toFixed(0).padStart(3)}%`);
        break;
      case "mic": $("mic-spento").hidden = m.acceso; break;
      case "nome":
        NOME = m.nome;
        $("nome").textContent = m.nome;
        document.querySelectorAll(".nome-jarvis").forEach((e) => { e.textContent = m.nome; });
        document.title = m.nome;
        mostraStato(statoOra);
        break;
      case "frase": nuovaFrase(m); break;
      case "zitto": zitto(); break;
      case "sentito": {
        const el = $("sentito");
        el.textContent = `«${m.testo}»`;
        el.classList.toggle("comando", m.comando);
        break;
      }
      case "attivita": aggiungiAttivita(m.ora, m.tipo, m.testo); break;
      case "operai": mostraOperai(m.lista); break;
      case "lavagna": lavagna(m.widget); break;
      case "avviso": avviso(m.testo); break;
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

// Pagina di sviluppo (http://127.0.0.1:7777/): stati finti e comandi scritti.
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
  const form = document.createElement("form");
  const campo = document.createElement("input");
  campo.placeholder = "scrivi un comando…";
  form.append(campo);
  form.onsubmit = (e) => {
    e.preventDefault();
    if (campo.value.trim()) invia({ t: "scrivi", testo: campo.value.trim() });
    campo.value = "";
  };
  const vol = document.createElement("span");
  vol.id = "vol";
  vol.className = "vol";
  // finta voce dell'utente per 8 secondi, con un volume da parlato
  const prova = document.createElement("button");
  prova.textContent = "parlo io";
  prova.onclick = () => {
    entita.utente(true);
    const t0 = performance.now();
    const giro = setInterval(() => {
      const t = (performance.now() - t0) / 1000;
      entita.volume(Math.max(0, 0.15 + 0.45 * Math.abs(Math.sin(t * 7)) * (0.6 + 0.4 * Math.sin(t * 2.3)) + (Math.random() - 0.5) * 0.1));
      if (t > 8) { clearInterval(giro); entita.utente(false); entita.volume(0); }
    }, 32);
  };
  const lav = (quale: "una" | "tante" | "vuota", testo: string) => {
    const b = document.createElement("button");
    b.textContent = testo;
    b.onclick = () => invia({ t: "lavagna-demo", quale });
    return b;
  };
  nav.append(demo, prova, lav("una", "lavagna: uno"), lav("tante", "lavagna: tanti"), lav("vuota", "lavagna: via"), form, vol);
}
