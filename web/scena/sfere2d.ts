// Sfere di punti leggere (Canvas 2D) per la configurazione guidata: stesse regole dell'HUD
// (colore sommato, rotazione lenta, punti di Fibonacci) senza WebGL, così ce ne stanno tante.
// Si disegnano solo quando la loro schermata è visibile.

type Modo = "nasce" | "pulita" | "densa" | "rada" | "riempie" | "onda" | "parla";
const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).join(",");

/** Quello che arriva da fuori: livello del download, volume del microfono, voce di Jarvis. */
export const ingressi = { livello: 0, volume: 0, parlaUtente: false, parla: false };

interface Sfera { c: HTMLCanvasElement; x: CanvasRenderingContext2D; modo: Modo; col: string; p: number[][]; sparsi: number[][]; dpr: number }

function punti(n: number) {
  const o: number[][] = [], g = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - ((i + 0.5) / n) * 2, r = Math.sqrt(1 - y * y), th = g * i;
    o.push([Math.cos(th) * r, y, Math.sin(th) * r, Math.random()]);
  }
  return o;
}

const sfere: Sfera[] = [];
const NUMERO: Record<Modo, number> = { densa: 2600, rada: 700, pulita: 1500, riempie: 2400, onda: 1400, parla: 2600, nasce: 2400 };

/** Prende in carico un canvas con data-modo (e data-colore). Si può chiamare di nuovo per i canvas nuovi. */
export function aggancia(c: HTMLCanvasElement) {
  if (sfere.some((s) => s.c === c)) return;
  const modo = (c.dataset.modo ?? "pulita") as Modo, n = NUMERO[modo] ?? 1500;
  const dpr = Math.min(2, devicePixelRatio || 1);
  c.width = Math.round(c.clientWidth * dpr) || 300; c.height = Math.round(c.clientHeight * dpr) || 300;
  sfere.push({ c, x: c.getContext("2d")!, modo, col: hex(c.dataset.colore ?? "#E2E8F0"), p: punti(n), dpr,
    sparsi: punti(n).map(() => [(Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3]) });
}

export function colore(c: HTMLCanvasElement, h: string) {
  const s = sfere.find((x) => x.c === c);
  if (s) s.col = hex(h);
}

let volumeLisciato = 0;
let nascitaDa = 0;
/** La sfera iniziale riparte dai punti sparsi (quando si torna alla prima schermata). */
export function rinasci() { nascitaDa = performance.now(); }

function disegna(t: number) {
  volumeLisciato += (ingressi.volume - volumeLisciato) * 0.25;
  for (const s of sfere) {
    if (!s.c.closest(".passo.attivo")) continue;
    const { x, c, p, dpr } = s, W = c.width, H = c.height, cx = W / 2, cy = H / 2;
    x.clearRect(0, 0, W, H);
    x.globalCompositeOperation = "lighter";
    if (s.modo === "onda") {
      // la voce dell'utente: una forma d'onda a puntini, piatta quando c'è silenzio
      const amp = 0.08 + Math.min(1, volumeLisciato * 1.6) * 0.92;
      for (let i = 0; i < p.length; i++) {
        const u = p[i]![3]!, xx = (i / p.length) * 2 - 1;
        const env = Math.exp(-xx * xx * 3) * amp * (0.35 + 0.65 * Math.abs(Math.sin(t * 0.004 + xx * 9) * Math.sin(t * 0.0021 + xx * 4)));
        const yy = (u - 0.5) * 2 * env;
        x.fillStyle = `rgba(${s.col},${0.35 + 0.5 * (1 - Math.abs(yy))})`;
        x.fillRect(cx + xx * W * 0.45, cy + yy * H * 0.42, 1.6 * dpr, 1.6 * dpr);
      }
      continue;
    }
    const R = Math.min(W, H) * 0.4, rot = t * 0.00018;
    let sparsi = 0, puls = 0;
    if (s.modo === "nasce") sparsi = Math.max(0, 1 - (t - nascitaDa) / 2200) ** 2;
    if (s.modo === "parla" && ingressi.parla) puls = 0.06 * Math.abs(Math.sin(t * 0.006) * Math.sin(t * 0.0023));
    const ca = Math.cos(rot), sa = Math.sin(rot), ct = Math.cos(0.32), st = Math.sin(0.32);
    const vis = ingressi.livello;
    for (let i = 0; i < p.length; i++) {
      const [px, py, pz, u] = p[i] as [number, number, number, number];
      // download: la sfera si riempie dal basso, la superficie è più accesa
      const liv = (1 - py) / 2;
      if (s.modo === "riempie" && liv > vis) continue;
      let X = px, Y = py, Z = pz;
      if (sparsi) { const q = s.sparsi[i]!; X += (q[0]! - X) * sparsi; Y += (q[1]! - Y) * sparsi; Z += (q[2]! - Z) * sparsi; }
      const k = 1 + puls * Math.sin(u * 40 + t * 0.01);
      const x1 = X * ca + Z * sa, z1 = -X * sa + Z * ca, y1 = Y * ct - z1 * st, z2 = Y * st + z1 * ct;
      const a = 0.18 + 0.55 * (z2 + 1) / 2;
      const nuovo = s.modo === "riempie" && vis < 1 && liv > vis - 0.035;
      x.fillStyle = nuovo ? `rgba(94,234,212,${a + 0.3})` : `rgba(${s.col},${a})`;
      const sz = (s.modo === "rada" ? 1.6 : 1.1) * dpr * (nuovo ? 1.6 : 1);
      x.fillRect(cx + x1 * R * k - sz / 2, cy + y1 * R * k - sz / 2, sz, sz);
    }
  }
  requestAnimationFrame(disegna);
}
requestAnimationFrame(disegna);
