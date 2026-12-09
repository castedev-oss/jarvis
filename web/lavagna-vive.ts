// Widget vivi della lavagna: il grafo (la memoria come rete di nuvole di punti) e l'arena
// (il quartier generale: Jarvis al centro, i membri delle squadre intorno).
// Canvas 2D a 30 fotogrammi al secondo al massimo; si fermano quando la carta esce dalla
// pagina, e con il movimento ridotto restano fermi.

type D = Record<string, unknown>;

const ACCENTO = "#5EEAD4";
const TENUE = "#9AA0AA";
const SCURO = "#6B717C";
const PUNTO = "#C9CDD4";
const AMBRA = "#F5B971";
const ROSSO = "#F87171";
const GRUPPI = [ACCENTO, PUNTO, AMBRA, "#A5B4FC", "#F9A8D4"];
const MONO = getComputedStyle(document.documentElement).getPropertyValue("--mono").trim() || "ui-monospace, monospace";
const FERMO = matchMedia("(prefers-reduced-motion: reduce)");
const facile = (t: number) => 1 - (1 - t) ** 3;
const limita = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));

/** Numeri casuali ripetibili: lo stesso widget si ridisegna uguale. */
function caso(seme: string) {
  let h = 2166136261;
  for (let i = 0; i < seme.length; i++) h = Math.imul(h ^ seme.charCodeAt(i), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const taglia = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

/** Il testo che entra in `larghezza` pixel col font di adesso, con i puntini se non entra. */
function entra(x: CanvasRenderingContext2D, t: string, larghezza: number) {
  if (x.measureText(t).width <= larghezza) return t;
  let n = t.length;
  while (n > 1 && x.measureText(`${t.slice(0, n)}…`).width > larghezza) n--;
  return `${t.slice(0, n).trimEnd()}…`;
}

/**
 * Canvas che si ridisegna da solo: `disegna(x, W, H, t, p)` con t in secondi e p da 0 a 1
 * all'entrata. Parte dopo `ritardo` ms; si ferma quando la carta lascia la pagina.
 */
function vivo(dove: HTMLElement, disegna: (x: CanvasRenderingContext2D, W: number, H: number, t: number, p: number) => void, ritardo: number, entrata: number, subito: boolean) {
  const c = document.createElement("canvas");
  dove.append(c);
  let W = 0, H = 0;
  const x = c.getContext("2d")!;
  const misura = () => {
    W = dove.clientWidth; H = dove.clientHeight;
    if (!W || !H) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    c.width = W * dpr; c.height = H * dpr;
    c.style.width = `${W}px`; c.style.height = `${H}px`;
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  const t0 = performance.now() + (subito ? -entrata : ritardo);
  const fotogramma = (ora: number) => {
    if (!W || !H) return;
    const t = (ora - t0) / 1000;
    x.clearRect(0, 0, W, H);
    disegna(x, W, H, FERMO.matches ? 0 : Math.max(0, t), FERMO.matches ? 1 : facile(limita((ora - t0) / entrata)));
  };
  new ResizeObserver(() => { misura(); fotogramma(performance.now()); }).observe(dove);
  if (FERMO.matches) return;
  let montato = false, ultimo = 0;
  const nato = performance.now();
  const giro = (ora: number) => {
    if (c.isConnected) montato = true;
    else if (montato || ora - nato > 3000) return; // tolta dalla lavagna: si ferma
    if (ora - ultimo >= 33) { ultimo = ora; fotogramma(ora); }
    requestAnimationFrame(giro);
  };
  requestAnimationFrame(giro);
}

// ---------------- grafo ----------------

interface Nodo { id: string; etichetta: string; gruppo?: string; peso: number }

/** Posizioni in [-1, 1]: forze semplici (i nodi si respingono, gli archi tirano), sempre uguali. */
function disponi(n: number, archi: number[][]): [number, number][] {
  const p: [number, number][] = Array.from({ length: n }, (_, i) => {
    const a = i * 2.39996, r = Math.sqrt((i + 0.5) / n) * 0.8;
    return [Math.cos(a) * r, Math.sin(a) * r];
  });
  if (n < 2) return p.map(() => [0, 0]);
  const maxP = Math.max(1, ...archi.map((a) => a[2] ?? 1));
  const giri = 320;
  for (let g = 0; g < giri; g++) {
    const temp = 0.06 * (1 - g / giri) + 0.004;
    const f: [number, number][] = p.map(([x, y]) => [-x * 0.04, -y * 0.04]);
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const dx = p[i]![0] - p[j]![0], dy = p[i]![1] - p[j]![1];
        const d2 = Math.max(0.002, dx * dx + dy * dy);
        const k = 0.012 / d2 / Math.sqrt(d2);
        f[i]![0] += dx * k; f[i]![1] += dy * k;
        f[j]![0] -= dx * k; f[j]![1] -= dy * k;
      }
    }
    for (const [a, b, w = 1] of archi) {
      const dx = p[b!]![0] - p[a!]![0], dy = p[b!]![1] - p[a!]![1];
      const d = Math.sqrt(dx * dx + dy * dy) || 0.001;
      const k = ((d - 0.4) / d) * 0.06 * (0.5 + w / maxP);
      f[a!]![0] += dx * k; f[a!]![1] += dy * k;
      f[b!]![0] -= dx * k; f[b!]![1] -= dy * k;
    }
    for (let i = 0; i < n; i++) {
      const [fx, fy] = f[i]!;
      const l = Math.sqrt(fx * fx + fy * fy);
      const s = l > temp ? temp / l : 1;
      p[i]![0] += fx * s; p[i]![1] += fy * s;
    }
  }
  // riempie il riquadro
  const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return p.map(([x, y]) => [x1 > x0 ? ((x - x0) / (x1 - x0)) * 2 - 1 : 0, y1 > y0 ? ((y - y0) / (y1 - y0)) * 2 - 1 : 0]);
}

export function grafo(dove: HTMLElement, d: D, ritardo: number, subito: boolean) {
  const nodi = (Array.isArray(d.nodi) ? d.nodi : []) as Nodo[];
  const archi = (Array.isArray(d.archi) ? d.archi : []) as number[][];
  const n = nodi.length;
  const pos = disponi(n, archi);
  const maxPeso = Math.max(1, ...nodi.map((x) => x.peso));
  // il gruppo più numeroso prende l'accento
  const conta = (g: string) => nodi.filter((q) => (q.gruppo ?? "") === g).length;
  const gruppi = [...new Set(nodi.map((x) => x.gruppo ?? ""))].sort((a, b) => conta(b) - conta(a));
  const colore = (x: Nodo) => GRUPPI[gruppi.indexOf(x.gruppo ?? "") % GRUPPI.length]!;
  const maxArco = Math.max(1, ...archi.map((a) => a[2] ?? 1));
  // le etichette solo dei 30 nodi più grandi: oltre si accavallano
  const conNome = new Set([...nodi.keys()].sort((a, b) => nodi[b]!.peso - nodi[a]!.peso).slice(0, 30));
  const nuvole = nodi.map((x) => {
    const r = caso(x.id);
    const quanti = Math.round(22 + 46 * Math.sqrt(x.peso / maxPeso));
    return Array.from({ length: quanti }, () => ({ a: r() * Math.PI * 2, d: Math.sqrt(r()), v: 0.25 + r() * 0.5, f: r() * 6 }));
  });
  const legami = nodi.map(() => 0);
  for (const [a, b] of archi) { legami[a!]!++; legami[b!]!++; }

  vivo(dove, (x, W, H, t, p) => {
    const lato = Math.min(W, H);
    const padX = Math.min(90, W * 0.12), padTop = 18, padBot = gruppi.length > 1 ? 40 : 26;
    const px = (i: number) => padX + ((pos[i]![0] + 1) / 2) * (W - padX * 2);
    const py = (i: number) => padTop + ((pos[i]![1] + 1) / 2) * (H - padTop - padBot);
    const raggio = (i: number) => Math.min(34, (lato / 260) * (8 + 16 * Math.sqrt(nodi[i]!.peso / maxPeso)));
    const quanto = (i: number) => facile(limita(p * 1.6 - (i / Math.max(1, n)) * 0.6));

    // archi: punti in fila, e un punto più acceso che corre
    archi.forEach(([a, b, w = 1], k) => {
      const v = Math.min(quanto(a!), quanto(b!));
      if (v <= 0) return;
      const ax = px(a!), ay = py(a!), bx = px(b!), by = py(b!);
      const lung = Math.hypot(bx - ax, by - ay);
      const passi = Math.floor(lung / 7);
      x.fillStyle = PUNTO;
      x.globalAlpha = (0.12 + 0.3 * (w / maxArco)) * v;
      for (let s = 1; s < passi; s++) {
        const f = s / passi;
        if (f > v) break;
        x.beginPath(); x.arc(ax + (bx - ax) * f, ay + (by - ay) * f, 0.8, 0, Math.PI * 2); x.fill();
      }
      const f = (t * (0.18 + 0.1 * (w / maxArco)) + k * 0.37) % 1;
      x.globalAlpha = 0.75 * v * Math.sin(f * Math.PI);
      x.fillStyle = ACCENTO;
      x.beginPath(); x.arc(ax + (bx - ax) * f, ay + (by - ay) * f, 1.6, 0, Math.PI * 2); x.fill();
    });

    // nodi: nuvole di punti che girano piano
    nodi.forEach((nodo, i) => {
      const v = quanto(i);
      if (v <= 0) return;
      const cx = px(i), cy = py(i), r = raggio(i) * v;
      x.fillStyle = colore(nodo);
      for (const q of nuvole[i]!) {
        const a = q.a + t * q.v;
        const rr = r * q.d * (1 + 0.08 * Math.sin(t * 1.3 + q.f));
        x.globalAlpha = (0.35 + 0.55 * (1 - q.d)) * v;
        x.beginPath(); x.arc(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.9, 1.1, 0, Math.PI * 2); x.fill();
      }
      x.globalAlpha = v;
      x.beginPath(); x.arc(cx, cy, 1.8, 0, Math.PI * 2); x.fill();
      if (conNome.has(i)) {
        x.font = `${legami[i]! >= 3 ? 12 : 11}px ${MONO}`;
        x.textAlign = "center";
        x.fillStyle = legami[i] ? PUNTO : TENUE;
        x.globalAlpha = 0.9 * v;
        x.fillText(taglia(nodo.etichetta, 22), cx, cy + raggio(i) + 13);
      }
    });

    // legenda dei gruppi, se ce n'è più di uno
    if (gruppi.length > 1) {
      x.font = `11px ${MONO}`;
      x.textAlign = "left";
      let lx = 4;
      for (const [k, g] of gruppi.entries()) {
        const quanti = nodi.filter((q) => (q.gruppo ?? "") === g).length;
        x.globalAlpha = p;
        x.fillStyle = GRUPPI[k % GRUPPI.length]!;
        x.beginPath(); x.arc(lx + 4, H - 8, 3, 0, Math.PI * 2); x.fill();
        x.fillStyle = TENUE;
        const testo = `${g || "altro"} ${quanti}`;
        x.fillText(testo, lx + 12, H - 4);
        lx += 24 + x.measureText(testo).width;
      }
    }
    x.globalAlpha = 1;
  }, ritardo, 1400, subito);
}

// ---------------- arena ----------------

interface Membro { nome: string; ruolo: string; stato: string; colore?: string; compito?: string; coda?: number }
interface Gruppo { nome: string; membri: Membro[] }

const GIRO: Record<string, number> = { lavora: 1.8, permesso: 0.7, aspetta: 0.45, in_coda: 0.35, fermo: 0.12, errore: 0 };
const DETTO: Record<string, string> = { lavora: "al lavoro", permesso: "aspetta un permesso", aspetta: "aspetta un collega", in_coda: "in coda", fermo: "libero", errore: "si è fermato" };

export function arena(dove: HTMLElement, d: D, ritardo: number, subito: boolean) {
  const gruppi = (Array.isArray(d.gruppi) ? d.gruppi : []) as Gruppo[];
  const centro = String(d.centro ?? "Jarvis");
  const membri = gruppi.flatMap((g, gi) => g.membri.map((m) => ({ ...m, gi })));
  const m = membri.length;
  // angoli: ogni squadra un arco, con uno stacco tra una squadra e l'altra
  const stacco = gruppi.length > 1 ? 0.5 : 0;
  const passo = (Math.PI * 2 - stacco * gruppi.length) / Math.max(1, m);
  const angoli: number[] = [];
  const archiGruppo: [number, number][] = [];
  // il primo membro in cima, gli altri in senso orario
  let a = -Math.PI / 2 - passo / 2;
  for (const g of gruppi) {
    const inizio = a;
    for (let k = 0; k < g.membri.length; k++) { angoli.push(a + passo / 2); a += passo; }
    archiGruppo.push([inizio, a]);
    a += stacco;
  }
  // la sfera di Jarvis: punti su una sfera che gira
  const sfera = Array.from({ length: 260 }, (_, i) => {
    const y = 1 - ((i + 0.5) / 260) * 2, r = Math.sqrt(1 - y * y), phi = i * 2.39996;
    return [Math.cos(phi) * r, y, Math.sin(phi) * r] as const;
  });
  const nuvole = membri.map((mm) => {
    const r = caso(mm.nome);
    return Array.from({ length: 72 }, () => ({ a: r() * Math.PI * 2, d: Math.sqrt(r()), v: 0.6 + r() * 0.8, f: r() * 6, z: r() }));
  });

  vivo(dove, (x, W, H, t, p) => {
    const cx = W / 2, cy = H / 2;
    const lato = Math.min(W, H);
    const rx = Math.max(60, Math.min(W * 0.34, W / 2 - 190)), ry = Math.max(30, H / 2 - 40);
    const R0 = Math.max(22, lato * 0.13);
    const rm = limita(lato * 0.085, 12, 30);

    // ogni squadra ha il suo tratto d'orbita, con il nome verso il centro
    x.font = `11px ${MONO}`;
    x.textAlign = "center";
    archiGruppo.forEach(([a0, a1], gi) => {
      if (gruppi.length < 2) return;
      x.strokeStyle = SCURO; x.globalAlpha = 0.55 * p; x.lineWidth = 1;
      x.setLineDash([2, 5]);
      x.beginPath(); x.ellipse(cx, cy, rx, ry, 0, a0 + 0.05, a0 + 0.05 + (a1 - a0 - 0.1) * p); x.stroke();
      x.setLineDash([]);
      const am = (a0 + a1) / 2;
      x.fillStyle = TENUE; x.globalAlpha = 0.9 * p;
      x.fillText(taglia(gruppi[gi]!.nome, 24), cx + Math.cos(am) * rx * 0.68, cy + Math.sin(am) * ry * 0.68 + 4);
    });

    // Jarvis al centro
    const giro = t * 0.35;
    x.fillStyle = ACCENTO;
    for (const [sx, sy, sz] of sfera) {
      const X = sx * Math.cos(giro) + sz * Math.sin(giro), Z = -sx * Math.sin(giro) + sz * Math.cos(giro);
      x.globalAlpha = (0.2 + 0.7 * ((Z + 1) / 2)) * p;
      x.beginPath(); x.arc(cx + X * R0 * p, cy + sy * R0 * p, 1.1, 0, Math.PI * 2); x.fill();
    }
    x.globalAlpha = p;
    x.fillStyle = PUNTO;
    x.font = `12px ${MONO}`;
    x.fillText(taglia(centro, 20), cx, cy + R0 + 16);

    membri.forEach((mm, i) => {
      const v = facile(limita(p * 1.5 - (i / Math.max(1, m)) * 0.5));
      if (v <= 0) return;
      const ang = angoli[i]!;
      const tx = cx + Math.cos(ang) * rx, ty = cy + Math.sin(ang) * ry;
      const mx = cx + (tx - cx) * v, my = cy + (ty - cy) * v;
      const lavora = mm.stato === "lavora";
      const col = mm.stato === "errore" ? ROSSO : mm.stato === "permesso" ? AMBRA : mm.colore || PUNTO;
      const acceso = mm.stato === "fermo" ? 0.45 : mm.stato === "permesso" ? 0.55 + 0.45 * Math.sin(t * 5) ** 2 : 1;

      // il legame con Jarvis: punti in fila; chi lavora riceve il lavoro che scorre
      const lung = Math.hypot(mx - cx, my - cy);
      const da = R0 + 6, a = lung - rm - 6;
      const ux = (mx - cx) / (lung || 1), uy = (my - cy) / (lung || 1);
      x.fillStyle = PUNTO;
      x.globalAlpha = 0.16 * v;
      for (let s = da; s < a; s += 8) { x.beginPath(); x.arc(cx + ux * s, cy + uy * s, 0.8, 0, Math.PI * 2); x.fill(); }
      if (lavora) {
        x.fillStyle = col;
        for (let k = 0; k < 3; k++) {
          const f = (t * 0.45 + k / 3 + i * 0.13) % 1;
          const s = da + (a - da) * f;
          x.globalAlpha = 0.85 * Math.sin(f * Math.PI) * v;
          x.beginPath(); x.arc(cx + ux * s, cy + uy * s, 1.6, 0, Math.PI * 2); x.fill();
        }
      }

      // la nuvola del membro
      const vel = GIRO[mm.stato] ?? 0.3;
      const respiro = lavora ? 1 + 0.12 * Math.sin(t * 4) : 1;
      x.fillStyle = col;
      for (const q of nuvole[i]!) {
        const ang2 = q.a + t * vel * q.v;
        let rr = rm * q.d * respiro * v;
        if (mm.stato === "errore") rr *= 1.25;
        const jx = mm.stato === "errore" ? Math.sin(t * 9 + q.f) * 1.2 : 0;
        x.globalAlpha = (0.3 + 0.6 * (1 - q.d)) * acceso * v;
        x.beginPath(); x.arc(mx + Math.cos(ang2) * rr + jx, my + Math.sin(ang2) * rr * 0.9, 1.15, 0, Math.PI * 2); x.fill();
      }

      // nome, ruolo e cosa fa: verso l'esterno
      // a sinistra del centro il testo va a sinistra della nuvola, altrimenti a destra
      const lato2: CanvasTextAlign = Math.cos(ang) < -0.2 ? "right" : "left";
      const ox = lato2 === "left" ? rm + 10 : -rm - 10;
      const oy = -4;
      const spazio = lato2 === "left" ? W - (mx + ox) - 6 : mx + ox - 6;
      x.textAlign = lato2;
      x.globalAlpha = v;
      x.font = `12px ${MONO}`;
      x.fillStyle = PUNTO;
      x.fillText(entra(x, mm.nome, spazio), mx + ox, my + oy);
      x.font = `10px ${MONO}`;
      x.fillStyle = TENUE;
      const riga2 = `${taglia(mm.ruolo, 26)}${mm.ruolo ? ", " : ""}${DETTO[mm.stato] ?? mm.stato}${mm.coda ? ` (+${mm.coda})` : ""}`;
      x.fillText(entra(x, riga2, spazio), mx + ox, my + oy + 13);
      if (mm.compito && mm.stato !== "fermo") {
        x.fillStyle = col;
        x.globalAlpha = 0.85 * v;
        x.fillText(entra(x, taglia(mm.compito.replace(/^[^:]+: /, ""), 48), spazio), mx + ox, my + oy + 26);
      }
    });
    x.globalAlpha = 1;
  }, ritardo, 1600, subito);
}
