// Lavagna dello schermo intero: disegna i widget che manda il capo, nello stile di Jarvis
// (grafici a puntini, colori tenui, l'accento dell'ascolto su quello che conta).
// Griglia 12 colonne per 4 righe; un widget da solo, o quello "centro", sta al centro.
import type { Widget } from "./tipi.ts";

const ACCENTO = "#5EEAD4";
const TENUE = "#9AA0AA";
const SCURO = "#6B717C";
const RIGA = "#1a1d23";
const PUNTO = "#C9CDD4";
const MONO = getComputedStyle(document.documentElement).getPropertyValue("--mono").trim() || "ui-monospace, monospace";

type D = Record<string, unknown>;
const num = (v: unknown) => (Array.isArray(v) ? (v as number[]) : []);
const str = (v: unknown) => (Array.isArray(v) ? (v as string[]) : []);

/** Mostra la lavagna; restituisce true se c'è almeno un widget. */
export function disegnaLavagna(box: HTMLElement, widget: Widget[]): boolean {
  const vecchi = new Map([...box.children].map((c) => [(c as HTMLElement).dataset.id!, c as HTMLElement]));
  const centro = widget.length === 1 ? widget[0] : widget.find((w) => w.centro);
  const carte = widget.map((w) => {
    const firma = JSON.stringify(w);
    const v = vecchi.get(w.id);
    // non ridisegnare quello che non è cambiato (niente animazione d'entrata a vuoto)
    const carta = v && v.dataset.firma === firma ? v : creaCarta(w);
    carta.dataset.firma = firma;
    posiziona(carta, w, w === centro, widget.length === 1);
    return carta;
  });
  // quello al centro va per primo: la griglia densa sistema gli altri intorno
  carte.sort((a, b) => Number(b.classList.contains("centro")) - Number(a.classList.contains("centro")));
  box.replaceChildren(...carte);
  return widget.length > 0;
}

function posiziona(c: HTMLElement, w: Widget, alCentro: boolean, solo: boolean) {
  const larga = Math.min(12, w.larghezza), alta = Math.min(4, w.altezza);
  c.classList.toggle("centro", alCentro);
  if (alCentro) {
    const col = Math.floor((12 - larga) / 2) + 1;
    // da solo sta al centro anche in verticale; con altri, nella prima riga
    const riga = solo ? Math.floor((4 - alta) / 2) + 1 : 1;
    c.style.gridColumn = `${col} / span ${larga}`;
    c.style.gridRow = `${riga} / span ${alta}`;
  } else {
    c.style.gridColumn = `span ${larga}`;
    c.style.gridRow = `span ${alta}`;
  }
}

function creaCarta(w: Widget): HTMLElement {
  const c = document.createElement("article");
  c.className = `carta tipo-${w.tipo}`;
  c.dataset.id = w.id;
  const testa = document.createElement("header");
  const h = document.createElement("h3");
  h.textContent = w.titolo;
  testa.append(h);
  if (w.sottotitolo) {
    const s = document.createElement("span");
    s.className = "sub";
    s.textContent = w.sottotitolo;
    testa.append(s);
  }
  const corpo = document.createElement("div");
  corpo.className = "corpo";
  c.append(testa, corpo);
  const d = w.dati as D;
  switch (w.tipo) {
    case "barre": tela(corpo, (x, W, H) => barre(x, W, H, d)); break;
    case "linee": tela(corpo, (x, W, H) => linee(x, W, H, d)); break;
    case "torta": torta(corpo, d); break;
    case "numero": numero(corpo, d); break;
    case "tabella": tabella(corpo, d); break;
    case "nota": nota(corpo, d); break;
    case "immagine": immagine(corpo, d); break;
    case "file": file(corpo, d); break;
    case "html": html(corpo, d); break;
  }
  return c;
}

// ---------------- canvas ----------------

/** Canvas che segue la misura del contenitore e si ridisegna a ogni cambio. */
function tela(dove: HTMLElement, disegna: (x: CanvasRenderingContext2D, W: number, H: number) => void) {
  const c = document.createElement("canvas");
  dove.append(c);
  const ridisegna = () => {
    const W = dove.clientWidth, H = dove.clientHeight;
    if (!W || !H) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    c.width = W * dpr; c.height = H * dpr;
    c.style.width = `${W}px`; c.style.height = `${H}px`;
    const x = c.getContext("2d")!;
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.clearRect(0, 0, W, H);
    disegna(x, W, H);
  };
  new ResizeObserver(ridisegna).observe(dove);
  void document.fonts?.ready.then(ridisegna);
  return c;
}

function punto(x: CanvasRenderingContext2D, px: number, py: number, r: number, colore: string, alfa: number) {
  x.globalAlpha = alfa;
  x.fillStyle = colore;
  x.beginPath();
  x.arc(px, py, r, 0, Math.PI * 2);
  x.fill();
  x.globalAlpha = 1;
}

/** Numeri brevi per gli assi: 1200 -> 1,2k */
function breve(v: number) {
  const a = Math.abs(v);
  const f = (n: number) => n.toLocaleString("it-IT", { maximumFractionDigits: n < 10 ? 1 : 0 });
  if (a >= 1e6) return `${f(v / 1e6)}M`;
  if (a >= 1e3) return `${f(v / 1e3)}k`;
  return f(v);
}

function assi(x: CanvasRenderingContext2D, sx: number, base: number, alto: number, larg: number, max: number) {
  x.font = `11px ${MONO}`;
  x.textAlign = "right";
  for (let k = 0; k <= 4; k++) {
    const y = base - (k / 4) * alto;
    x.fillStyle = RIGA; x.fillRect(sx, y, larg, 1);
    x.fillStyle = SCURO; x.fillText(breve((max * k) / 4), sx - 6, y + 4);
  }
}

function barre(x: CanvasRenderingContext2D, W: number, H: number, d: D) {
  const valori = num(d.valori), etichette = str(d.etichette), unita = String(d.unita ?? "");
  const max = Math.max(...valori, 0) * 1.08 || 1;
  const forte = typeof d.evidenzia === "number" ? d.evidenzia : valori.indexOf(Math.max(...valori));
  const sx = 44, base = H - 30, alto = H - 60, larg = W - sx - 8;
  assi(x, sx, base, alto, larg, max);
  const slot = larg / valori.length;
  const passo = Math.max(5, Math.min(8, slot / 9));
  const colonne = Math.max(1, Math.floor((slot * 0.6) / passo));
  x.textAlign = "center";
  valori.forEach((v, i) => {
    const cx = sx + slot * (i + 0.5), h = (Math.max(0, v) / max) * alto, top = i === forte;
    for (let yy = 0; yy < h; yy += passo) {
      for (let k = 0; k < colonne; k++) {
        const px = cx + (k - (colonne - 1) / 2) * passo;
        punto(x, px, base - yy - passo / 2, passo * 0.24, top ? ACCENTO : PUNTO, (top ? 0.95 : 0.5) * (0.45 + 0.55 * (yy / Math.max(h, 1))));
      }
    }
    x.font = `11px ${MONO}`;
    x.fillStyle = top ? ACCENTO : TENUE;
    x.fillText(`${breve(v)}${unita ? ` ${unita}` : ""}`, cx, base - h - 8);
    x.fillStyle = SCURO;
    x.fillText((etichette[i] ?? "").slice(0, Math.max(4, Math.floor(slot / 7))), cx, base + 18);
  });
}

function linee(x: CanvasRenderingContext2D, W: number, H: number, d: D) {
  const serie = (d.serie as { nome: string; valori: number[] }[]) ?? [];
  const etichette = str(d.etichette), unita = String(d.unita ?? "");
  const tutti = serie.flatMap((s) => s.valori);
  const max = Math.max(...tutti, 0) * 1.1 || 1, min = Math.min(0, ...tutti);
  const n = Math.max(...serie.map((s) => s.valori.length), 2);
  // card bassa: solo la linea (niente assi né legenda), come una sparkline
  const bassa = H < 120;
  const sx = bassa ? 8 : 48, base = bassa ? H - 18 : H - 30, alto = bassa ? H - 30 : H - 56, larg = W - sx - (bassa ? 70 : 16);
  if (!bassa) assi(x, sx, base, alto, larg, max);
  const X = (i: number) => sx + (i / (n - 1)) * larg;
  const Y = (v: number) => base - ((v - min) / (max - min)) * alto;
  // etichette dell'asse x: al massimo 6
  x.textAlign = "center"; x.fillStyle = SCURO; x.font = `11px ${MONO}`;
  const ogni = Math.max(1, Math.ceil(n / 6));
  if (!bassa) for (let i = 0; i < n; i += ogni) x.fillText(etichette[i] ?? String(i + 1), X(i), base + 18);
  // le altre serie: tratteggio tenue
  serie.slice(1).forEach((s) => {
    x.setLineDash([3, 6]); x.strokeStyle = "#3a3f48"; x.lineWidth = 1.5; x.beginPath();
    s.valori.forEach((v, i) => (i ? x.lineTo(X(i), Y(v)) : x.moveTo(X(i), Y(v))));
    x.stroke(); x.setLineDash([]);
  });
  // la prima: puntini fitti lungo la linea, l'ultimo punto acceso
  const p = serie[0]!.valori;
  for (let i = 0; i < p.length - 1; i++) {
    const a = [X(i), Y(p[i]!)] as const, b = [X(i + 1), Y(p[i + 1]!)] as const;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let s = 0; s < l; s += 5) punto(x, a[0] + ((b[0] - a[0]) * s) / l, a[1] + ((b[1] - a[1]) * s) / l, 1.6, ACCENTO, 0.85);
  }
  const ux = X(p.length - 1), uy = Y(p[p.length - 1]!);
  punto(x, ux, uy, 11, ACCENTO, 0.18);
  punto(x, ux, uy, 4, ACCENTO, 1);
  const destra = !bassa && ux > W - 140;
  x.textAlign = destra ? "right" : "left";
  x.font = `500 13px system-ui, sans-serif`; x.fillStyle = "#E7E9EE";
  x.fillText(`${breve(p[p.length - 1]!)}${unita ? ` ${unita}` : ""}`, ux + (destra ? -16 : 14), bassa ? uy + 4 : uy - 8);
  if (bassa) return;
  // legenda
  x.textAlign = "right"; x.font = `11px ${MONO}`;
  serie.forEach((s, i) => { x.fillStyle = i ? SCURO : ACCENTO; x.fillText(`${i ? "- - " : "••• "}${s.nome}`, W - 8, 14 + i * 16); });
}

// ---------------- torta: anello a puntini ----------------

function torta(dove: HTMLElement, d: D) {
  const valori = num(d.valori), etichette = str(d.etichette), unita = String(d.unita ?? "");
  const tot = valori.reduce((a, b) => a + Math.max(0, b), 0) || 1;
  const forte = typeof d.evidenzia === "number" ? d.evidenzia : valori.indexOf(Math.max(...valori));
  const tonalita = (i: number) => (i === forte ? ACCENTO : `rgba(201,205,212,${0.85 - (i % 5) * 0.14})`);
  const riga = document.createElement("div");
  riga.className = "torta";
  const area = document.createElement("div");
  area.className = "anello";
  riga.append(area);
  tela(area, (x, W, H) => {
    const cx = W / 2, cy = H / 2, R = Math.min(W, H) / 2 - 6, r0 = R * 0.58;
    let inizio = -Math.PI / 2;
    valori.forEach((v, i) => {
      const ang = (Math.max(0, v) / tot) * Math.PI * 2;
      for (let rr = r0; rr <= R; rr += 6) {
        const passo = 6 / rr;
        for (let a = inizio + passo / 2; a < inizio + ang - passo / 3; a += passo) {
          punto(x, cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, 1.7, tonalita(i), i === forte ? 0.95 : 0.75);
        }
      }
      inizio += ang;
    });
    x.textAlign = "center"; x.fillStyle = "#E7E9EE"; x.font = `500 ${Math.round(R * 0.22)}px ${MONO}`;
    x.fillText(`${Math.round((Math.max(0, valori[forte] ?? 0) / tot) * 100)}%`, cx, cy + R * 0.08);
  });
  const leg = document.createElement("ul");
  leg.className = "legenda";
  valori.forEach((v, i) => {
    const li = document.createElement("li");
    li.innerHTML = "<i></i><span></span><b></b>";
    (li.querySelector("i") as HTMLElement).style.background = tonalita(i);
    li.querySelector("span")!.textContent = etichette[i] ?? `#${i + 1}`;
    li.querySelector("b")!.textContent = `${breve(v)}${unita ? ` ${unita}` : ""}`;
    if (i === forte) li.className = "forte";
    leg.append(li);
  });
  riga.append(leg);
  dove.append(riga);
}

// ---------------- html ----------------

function numero(dove: HTMLElement, d: D) {
  const v = document.createElement("div");
  v.className = "numero";
  v.innerHTML = "<span class='valore'></span><span class='unita'></span>";
  v.querySelector(".valore")!.textContent = String(d.valore ?? "");
  v.querySelector(".unita")!.textContent = String(d.unita ?? "");
  dove.append(v);
  if (d.variazione) {
    const s = document.createElement("div");
    const t = String(d.variazione);
    s.className = `variazione ${t.trim().startsWith("-") || t.trim().startsWith("−") ? "giu" : t.trim().startsWith("+") ? "su" : ""}`;
    s.textContent = t;
    dove.append(s);
  }
  if (d.nota) {
    const n = document.createElement("div");
    n.className = "piccola";
    n.textContent = String(d.nota);
    dove.append(n);
  }
}

function tabella(dove: HTMLElement, d: D) {
  const t = document.createElement("table");
  const colonne = str(d.colonne), righe = (d.righe as string[][]) ?? [];
  const numerica = colonne.map((_, j) => righe.length > 0 && righe.every((r) => /^[-+−]?[\d.,]+\s*[%€$kKmM]*$/.test((r[j] ?? "").trim())));
  const th = document.createElement("tr");
  colonne.forEach((c, j) => { const e = document.createElement("th"); e.textContent = c; if (numerica[j]) e.className = "n"; th.append(e); });
  t.append(th);
  righe.forEach((r, i) => {
    const tr = document.createElement("tr");
    if (i === d.evidenzia) tr.className = "forte";
    r.forEach((v, j) => { const e = document.createElement("td"); e.textContent = v; if (numerica[j]) e.className = "n"; tr.append(e); });
    t.append(tr);
  });
  dove.append(t);
}

function nota(dove: HTMLElement, d: D) {
  const n = document.createElement("div");
  n.className = "nota";
  // solo **grassetto** e a capo: il resto resta testo
  for (const [k, pezzo] of String(d.testo ?? "").split(/\*\*/).entries()) {
    const righe = pezzo.split("\n");
    righe.forEach((r, i) => {
      if (i) n.append(document.createElement("br"));
      if (k % 2) { const b = document.createElement("b"); b.textContent = r; n.append(b); } else n.append(r);
    });
  }
  dove.append(n);
}

function immagine(dove: HTMLElement, d: D) {
  const img = document.createElement("img");
  img.className = "immagine";
  img.alt = String(d.percorso ?? "");
  img.src = String(d.src ?? "");
  dove.append(img);
}

function file(dove: HTMLElement, d: D) {
  const pre = document.createElement("pre");
  pre.className = "file";
  const accese = str(d.evidenzia);
  for (const r of String(d.contenuto ?? "").split("\n")) {
    const s = document.createElement("span");
    s.textContent = `${r}\n`;
    if (accese.some((a) => a && r.includes(a))) s.className = "forte";
    pre.append(s);
  }
  dove.append(pre);
}

/**
 * Html libero del capo: iframe sandbox senza allow-same-origin (origine nulla: niente accesso
 * all'HUD, ai cookie o al WebSocket di Jarvis) e CSP senza rete.
 */
function html(dove: HTMLElement, d: D) {
  const f = document.createElement("iframe");
  f.className = "html";
  f.setAttribute("sandbox", "allow-scripts");
  f.setAttribute("referrerpolicy", "no-referrer");
  f.srcdoc = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:">
<style>html,body{margin:0;height:100%;background:transparent;color:#E7E9EE;font:14px/1.45 system-ui,-apple-system,sans-serif}
:root{--accento:${ACCENTO};--tenue:${TENUE};--mono:${MONO}}</style></head><body>${String(d.html ?? "")}</body></html>`;
  dove.append(f);
}
