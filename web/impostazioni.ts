// Pagina delle Impostazioni: legge e salva config.yaml attraverso il server,
// scarica i modelli solo quando l'utente lo chiede.
import type { InfoConsumi, InfoModello, Messaggio } from "./tipi.ts";

type Info = Extract<Messaggio, { t: "impostazioni" }>;
interface ConfigVista {
  nome: string; voce: string; velocita: number; pausa: number; whisper: string; cervello: string; modello: string; aspetto: string; operai_max: number; meteo: string;
  hud: { densita: string; colori: Record<string, string>; forma_riposo: string; logo: string; pannelli: boolean };
  kokoro: { voce: string }; sistema: { voce: string }; elevenlabs: { voce: string };
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
let ws: WebSocket | null = null;
let info: Info | null = null;
const progressi = new Map<string, { stato: string; progresso?: number; errore?: string }>();

function invia(m: object) { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); }

/** I modelli che offre l'agente acceso, con il loro nome; quelli di OpenCode divisi per fornitore. */
function mostraModelliCervello(c: ConfigVista, m: Extract<Messaggio, { t: "impostazioni" }>["modelliCervello"]) {
  const sel = $<HTMLSelectElement>("modello");
  const mio = m && m.cervello === c.cervello ? m : null;
  const nome = (id: string) => (mio?.nomi[id] ?? id).replace(/^[^/]+\//, "");
  const parti: (HTMLOptionElement | HTMLOptGroupElement)[] = [new Option(`predefinito${mio?.corrente ? ` (${nome(mio.corrente)})` : ""}`, "")];
  const gruppi = new Map<string, HTMLOptionElement[]>();
  for (const id of mio?.valori ?? []) {
    if (id === "default") continue;
    const f = id.includes("/") ? id.split("/")[0]! : "";
    gruppi.set(f, [...(gruppi.get(f) ?? []), new Option(nome(id), id)]);
  }
  for (const [f, opzioni] of gruppi) {
    if (!f || gruppi.size === 1) { parti.push(...opzioni); continue; }
    const g = document.createElement("optgroup");
    g.label = f;
    g.append(...opzioni);
    parti.push(g);
  }
  // un modello salvato che l'agente non offre (o non ancora): resta visibile
  if (c.modello && !mio?.valori.includes(c.modello)) parti.push(new Option(c.modello, c.modello));
  sel.replaceChildren(...parti);
  sel.value = c.modello ?? "";
}

function salva(modifiche: Record<string, unknown>) {
  invia({ t: "salva", modifiche });
  $("salvato").textContent = "Salvato.";
  setTimeout(() => { $("salvato").textContent = ""; }, 2000);
}

const NOMI_KOKORO: Record<string, string> = { im_nicola: "Nicola", if_sara: "Sara" };
let campione: HTMLAudioElement | null = null;

function mostra(i: Info) {
  info = i;
  const c = i.config as ConfigVista;
  $("cartella").textContent = `Cartella di lavoro: ${i.cartella}`;
  document.querySelectorAll<HTMLInputElement>('input[name="voce"]').forEach((r) => { r.checked = r.value === c.voce; });
  for (const m of ["sistema", "kokoro", "elevenlabs"]) $(`blocco-${m}`).hidden = c.voce !== m;
  $("stato-elevenlabs").textContent = i.elevenlabs
    ? "chiave trovata"
    : "serve ELEVENLABS_API_KEY nel file .env dei dati dell'app";
  $("voce-attiva").textContent = i.voceAttiva;

  const sel = $<HTMLSelectElement>("voce-sistema");
  if (i.vociSistema.length) {
    sel.replaceChildren(new Option("automatica", ""), ...i.vociSistema.map((v) => new Option(v, v)));
    sel.value = c.sistema.voce ?? "";
  }

  const kokoroPronto = i.modelli.find((m) => m.id === "kokoro")?.installato;
  $("voci-kokoro").replaceChildren(...i.vociKokoro.map((v) => {
    const div = document.createElement("div");
    div.className = `voce${v === c.kokoro.voce ? " scelta" : ""}`;
    const nome = document.createElement("span");
    nome.textContent = NOMI_KOKORO[v] ?? v;
    nome.title = v;
    const ascolta = document.createElement("button");
    ascolta.textContent = "▶";
    ascolta.title = "Ascolta il campione";
    ascolta.onclick = () => {
      campione?.pause();
      campione = new Audio(`/campioni/kokoro-${v}.mp3`);
      campione.play().catch(() => { ascolta.disabled = true; ascolta.title = "Nessun campione per questa voce"; });
    };
    const usa = document.createElement("button");
    usa.textContent = v === c.kokoro.voce ? "scelta" : "usa";
    usa.disabled = v === c.kokoro.voce;
    usa.onclick = () => salva({ voceKokoro: v });
    div.append(nome, ascolta, usa);
    return div;
  }));
  if (!kokoroPronto && c.voce === "kokoro") {
    $("blocco-kokoro").querySelector(".nota")!.textContent = "Il modello Kokoro non è installato: scaricalo qui sotto. Intanto parla la voce di sistema.";
  }

  $<HTMLInputElement>("velocita").value = String(c.velocita);
  $("velocita-val").textContent = `${c.velocita.toFixed(2)}×`;
  $<HTMLInputElement>("voce-elevenlabs").value = c.elevenlabs.voce;
  $<HTMLSelectElement>("whisper").value = c.whisper;
  $<HTMLInputElement>("pausa").value = String(c.pausa);
  $("pausa-val").textContent = `${c.pausa.toFixed(1)} s`;
  $<HTMLSelectElement>("cervello").replaceChildren(...i.cervelli.map((x) => {
    const o = new Option(x.installato ? x.id : `${x.id} (non installato)`, x.id);
    o.disabled = !x.installato && x.id !== c.cervello;
    return o;
  }));
  $<HTMLInputElement>("nome").value = c.nome;
  mostraModelliCervello(c, i.modelliCervello);
  $<HTMLSelectElement>("cervello").value = c.cervello;
  $<HTMLSelectElement>("aspetto").value = c.aspetto;
  $<HTMLInputElement>("operai").value = String(c.operai_max);
  $<HTMLInputElement>("meteo").value = c.meteo ?? "";
  mostraAspetto(c.hud);
  mostraModelli(i.modelli);
}

// Gli stessi default di web/scena/entita.ts (piano, sezione 11.4).
const COLORI_STATI: [string, string, string][] = [
  ["ascolto", "ascolta", "#5EEAD4"], ["ragiona", "ragiona", "#A78BFA"], ["azione", "agisce", "#60A5FA"],
  ["permesso", "chiede", "#FBBF24"], ["parla", "parla", "#F1F3F7"], ["riposo", "a riposo", "#E2E8F0"],
];

function mostraAspetto(h: ConfigVista["hud"]) {
  $("colori").replaceChildren(...COLORI_STATI.map(([k, nome, base]) => {
    const l = document.createElement("label");
    const i = document.createElement("input");
    i.type = "color";
    i.value = (h.colori?.[k] ?? base).toLowerCase();
    i.onchange = () => salva({ hud: { colori: { [k]: i.value } } });
    l.append(i, ` ${nome}`);
    return l;
  }));
  $<HTMLSelectElement>("forma-riposo").value = h.forma_riposo;
  $<HTMLInputElement>("logo").value = h.logo ?? "";
  $("riga-logo").hidden = h.forma_riposo !== "logo";
  $<HTMLSelectElement>("densita").value = h.densita;
  $<HTMLInputElement>("pannelli").checked = h.pannelli !== false;
}

function mostraModelli(modelli: InfoModello[]) {
  $("modelli").replaceChildren(...modelli.map((m) => {
    const tr = document.createElement("tr");
    const nome = document.createElement("td");
    nome.innerHTML = "<b></b><div class='nota'></div>";
    nome.querySelector("b")!.textContent = m.nome;
    nome.querySelector("div")!.textContent = m.descrizione;
    const mb = document.createElement("td");
    mb.className = "mb";
    mb.textContent = m.mb >= 1000 ? `${(m.mb / 1000).toFixed(1)} GB` : `${m.mb} MB`;
    const azione = document.createElement("td");
    azione.className = "azione";
    const p = progressi.get(m.id);
    if (m.installato || p?.stato === "pronto") {
      azione.innerHTML = "<span class='ok'>installato</span>";
    } else if (m.inCorso || p?.stato === "scarico" || p?.stato === "estraggo") {
      const bar = document.createElement("progress");
      if (p?.progresso !== undefined) bar.value = p.progresso;
      const t = document.createElement("span");
      t.className = "nota";
      t.textContent = p?.stato === "estraggo" ? " estraggo…" : p?.progresso !== undefined ? ` ${Math.round(p.progresso * 100)}%` : "";
      azione.append(bar, t);
    } else {
      if (p?.stato === "errore") {
        const e = document.createElement("div");
        e.className = "errore nota";
        e.textContent = p.errore ?? "errore";
        azione.append(e);
      }
      const b = document.createElement("button");
      b.textContent = "Scarica";
      b.onclick = () => {
        progressi.set(m.id, { stato: "scarico", progresso: 0 });
        mostraModelli(modelli);
        invia({ t: "scarica", id: m.id });
      };
      azione.append(b);
    }
    tr.append(nome, mb, azione);
    return tr;
  }));
}

document.querySelectorAll<HTMLInputElement>('input[name="voce"]').forEach((r) => {
  r.onchange = () => salva({ voce: r.value });
});
$<HTMLSelectElement>("voce-sistema").onchange = (e) => salva({ voceSistema: (e.target as HTMLSelectElement).value });
$<HTMLInputElement>("voce-elevenlabs").onchange = (e) => salva({ voceElevenlabs: (e.target as HTMLInputElement).value.trim() });
$<HTMLInputElement>("velocita").oninput = (e) => { $("velocita-val").textContent = `${Number((e.target as HTMLInputElement).value).toFixed(2)}×`; };
$<HTMLInputElement>("velocita").onchange = (e) => salva({ velocita: Number((e.target as HTMLInputElement).value) });
$("prova").onclick = () => invia({ t: "prova-voce" });
$<HTMLInputElement>("pausa").oninput = (e) => { $("pausa-val").textContent = `${Number((e.target as HTMLInputElement).value).toFixed(1)} s`; };
$<HTMLInputElement>("pausa").onchange = (e) => salva({ pausa: Number((e.target as HTMLInputElement).value) });
$<HTMLSelectElement>("whisper").onchange = (e) => salva({ whisper: (e.target as HTMLSelectElement).value });
// un altro agente ha altri modelli: si riparte da quello predefinito, l'elenco arriva quando l'agente è partito
$<HTMLSelectElement>("cervello").onchange = (e) => {
  salva({ cervello: (e.target as HTMLSelectElement).value, modello: "" });
  $("modello").replaceChildren(new Option("predefinito (avvio l'agente…)", ""));
};
$<HTMLSelectElement>("aspetto").onchange = (e) => salva({ aspetto: (e.target as HTMLSelectElement).value });
$<HTMLInputElement>("operai").onchange = (e) => salva({ operai_max: Number((e.target as HTMLInputElement).value) });
$<HTMLInputElement>("nome").onchange = (e) => { const v = (e.target as HTMLInputElement).value.trim(); if (v) salva({ nome: v }); };
$<HTMLSelectElement>("modello").onchange = (e) => salva({ modello: (e.target as HTMLSelectElement).value });
$<HTMLSelectElement>("forma-riposo").onchange = (e) => {
  const v = (e.target as HTMLSelectElement).value;
  $("riga-logo").hidden = v !== "logo";
  salva({ hud: { forma_riposo: v } });
};
$<HTMLInputElement>("logo").onchange = (e) => salva({ hud: { logo: (e.target as HTMLInputElement).value.trim() } });
$<HTMLSelectElement>("densita").onchange = (e) => salva({ hud: { densita: (e.target as HTMLSelectElement).value } });
$<HTMLInputElement>("pannelli").onchange = (e) => salva({ hud: { pannelli: (e.target as HTMLInputElement).checked } });
$("colori-default").onclick = () => salva({ hud: { colori: Object.fromEntries(COLORI_STATI.map(([k]) => [k, ""])) } });
$<HTMLInputElement>("meteo").onchange = (e) => salva({ meteo: (e.target as HTMLInputElement).value.trim() });
// nell'app apre la finestra apposta; in un browser normale basta la pagina
$("apri-benvenuto").onclick = () => invia({ t: "apri-benvenuto" });
$("form-comando").onsubmit = (e) => {
  e.preventDefault();
  const campo = $<HTMLInputElement>("comando");
  if (campo.value.trim()) invia({ t: "scrivi", testo: campo.value.trim() });
  campo.value = "";
};

const migliaia = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} M` : n >= 1000 ? `${Math.round(n / 1000)} k` : String(n));
const dollari = (n: number) => (n ? `$${n.toFixed(2)}` : "-");

function mostraConsumi(c: InfoConsumi) {
  const box = $("limiti");
  if (!c.limiti.length) {
    box.replaceChildren(Object.assign(document.createElement("p"), { className: "nota", textContent: `${c.cervello}: la percentuale dell'abbonamento arriva dopo la prima risposta (solo Claude e Codex la mandano).` }));
  } else {
    box.replaceChildren(...c.limiti.map((l) => {
      const div = document.createElement("div");
      div.className = `limite${l.uso >= 0.9 ? " pieno" : l.uso >= 0.7 ? " alto" : ""}`;
      const barra = document.createElement("div");
      barra.className = "barra";
      for (let i = 0; i < 40; i++) barra.append(Object.assign(document.createElement("i"), { className: i < Math.round(l.uso * 40) ? "pieno" : "" }));
      const quando = l.azzera ? new Date(l.azzera).toLocaleString("it-IT", { weekday: "short", hour: "2-digit", minute: "2-digit" }) : "";
      div.append(
        Object.assign(document.createElement("span"), { textContent: `${c.cervello} ${l.finestra}` }),
        barra,
        Object.assign(document.createElement("span"), { className: "quando", textContent: `${Math.round(l.uso * 100)}%${quando ? ` · si azzera ${quando}` : ""}` }),
      );
      return div;
    }));
  }
  const riga = (celle: string[], th = false) => {
    const tr = document.createElement("tr");
    for (const x of celle) tr.append(Object.assign(document.createElement(th ? "th" : "td"), { textContent: x }));
    return tr;
  };
  $("tabella-consumi").replaceChildren(
    riga(["", "turni", "token", "costo API"], true),
    riga(["Oggi", String(c.oggi.turni), migliaia(c.oggi.token), dollari(c.oggi.costo)]),
    ...c.chi.map((x) => riga([`  ${x.nome}`, String(x.turni), migliaia(x.token), dollari(x.costo)])),
    riga(["Ultimi 7 giorni", String(c.settimana.turni), migliaia(c.settimana.token), dollari(c.settimana.costo)]),
  );
}

function connetti() {
  ws = new WebSocket(`ws://${location.host}/ws`);
  ws.onopen = () => invia({ t: "impostazioni" });
  ws.onmessage = (e) => {
    const m = JSON.parse(String(e.data)) as Messaggio;
    if (m.t === "impostazioni") mostra(m);
    if (m.t === "modello") {
      progressi.set(m.id, m);
      if (info) mostraModelli(info.modelli);
      if (m.stato === "pronto" || m.stato === "errore") invia({ t: "impostazioni" });
    }
    if (m.t === "avviso") { $("salvato").textContent = m.testo; }
    if (m.t === "consumi") mostraConsumi(m);
    if (m.t === "vai") location.href = m.dove;
  };
  ws.onclose = () => setTimeout(connetti, 800);
}
connetti();
