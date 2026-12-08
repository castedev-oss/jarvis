// Forme dell'entità: ogni forma è un insieme di n punti (x, y, z) in [-1, 1].
// Convenzione del mock: y verso il basso (come sullo schermo); lo shader la ribalta.
// Portate dal mock (Orb.dc.html): sfera di Fibonacci, globo, icone rasterizzate da Canvas 2D.

export type NomeForma = "sfera" | "globo" | "terminale" | "documento" | "lente" | "domanda" | "logo";

export function sfera(n: number) {
  const o = new Float32Array(n * 3), g = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - ((i + 0.5) / n) * 2, r = Math.sqrt(1 - y * y), th = g * i;
    o[i * 3] = Math.cos(th) * r * 0.78;
    o[i * 3 + 1] = y * 0.78;
    o[i * 3 + 2] = Math.sin(th) * r * 0.78;
  }
  return o;
}

/** Meridiani e paralleli ogni 30 gradi. */
export function globo(n: number) {
  const o = new Float32Array(n * 3);
  let i = 0, guardia = 0;
  while (i < n && guardia < n * 60) {
    guardia++;
    const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2;
    const lat = (Math.asin(u) * 180) / Math.PI, lon = (th * 180) / Math.PI;
    const suLat = Math.abs(((lat + 90) % 30) - 15) > 13.4;
    const suLon = Math.abs((lon % 30) - 15) > 13.6;
    if (!suLat && !suLon) continue;
    const r = Math.sqrt(1 - u * u);
    o[i * 3] = Math.cos(th) * r * 0.8;
    o[i * 3 + 1] = u * 0.8;
    o[i * 3 + 2] = Math.sin(th) * r * 0.8;
    i++;
  }
  return o;
}

type Disegno = (x: CanvasRenderingContext2D) => void;

function rr(x: CanvasRenderingContext2D, a: number, b: number, w: number, h: number, r: number) {
  x.beginPath();
  if (x.roundRect) x.roundRect(a, b, w, h, r); else x.rect(a, b, w, h);
}

/** Disegna su un canvas 160x160 e campiona n punti sui pixel accesi. Profondità finta in z. */
function raster(n: number, disegna: Disegno) {
  const S = 160, c = document.createElement("canvas");
  c.width = S; c.height = S;
  const x = c.getContext("2d")!;
  x.fillStyle = "#fff"; x.strokeStyle = "#fff"; x.lineCap = "round"; x.lineJoin = "round";
  disegna(x);
  const d = x.getImageData(0, 0, S, S).data, px: number[] = [];
  for (let i = 0; i < S * S; i++) if (d[i * 4 + 3]! > 120) px.push(i);
  if (!px.length) return sfera(n); // immagine vuota o tutta trasparente
  const o = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) {
    const p = px[(Math.random() * px.length) | 0]!;
    o[k * 3] = ((p % S) / S * 2 - 1) * 0.82 + (Math.random() - 0.5) * 0.012;
    o[k * 3 + 1] = ((((p / S) | 0) / S) * 2 - 1) * 0.82;
    o[k * 3 + 2] = (Math.random() - 0.5) * 0.18;
  }
  return o;
}

/**
 * Il logo dell'utente fatto di punti (forma a riposo): l'immagine, centrata e senza deformarla,
 * campionata sui pixel accesi come le icone. Un SVG senza parti trasparenti diventa un quadrato.
 */
export function daImmagine(n: number, img: CanvasImageSource & { width: number; height: number }) {
  return raster(n, (x) => {
    const k = Math.min(150 / (img.width || 1), 150 / (img.height || 1));
    const w = img.width * k, h = img.height * k;
    x.drawImage(img, (160 - w) / 2, (160 - h) / 2, w, h);
  });
}

export function creaForme(n: number): Record<NomeForma, Float32Array> {
  return {
    sfera: sfera(n),
    globo: globo(n),
    terminale: raster(n, (x) => { x.lineWidth = 9; rr(x, 18, 32, 124, 96, 14); x.stroke(); x.font = "bold 58px monospace"; x.fillText(">_", 36, 104); }),
    documento: raster(n, (x) => { x.lineWidth = 9; rr(x, 38, 18, 84, 124, 10); x.stroke(); for (let k = 0; k < 4; k++) x.fillRect(56, 48 + k * 22, k === 3 ? 30 : 48, 8); }),
    lente: raster(n, (x) => { x.lineWidth = 13; x.beginPath(); x.arc(66, 66, 38, 0, Math.PI * 2); x.stroke(); x.lineWidth = 18; x.beginPath(); x.moveTo(96, 96); x.lineTo(134, 134); x.stroke(); }),
    domanda: raster(n, (x) => { x.font = "bold 150px sans-serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText("?", 80, 86); }),
    logo: sfera(n), // finché l'utente non sceglie un logo
  };
}
