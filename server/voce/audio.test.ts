// Tempi delle parole allineati all'audio: silenzio prima, pause alla punteggiatura, sillabe nel parlato.
import { expect, test } from "bun:test";
import { allineaParole, stimaParole } from "./audio.ts";

const RATE = 16000;
/** Una "parola" finta: un tono lungo 0,15 s per sillaba; il resto silenzio. */
function clip(pezzi: ({ tono: number } | { zitto: number })[]) {
  const n = pezzi.reduce((t, p) => t + Math.round(("tono" in p ? p.tono : p.zitto) * RATE), 0);
  const s = new Float32Array(n);
  let o = 0;
  for (const p of pezzi) {
    const k = Math.round(("tono" in p ? p.tono : p.zitto) * RATE);
    if ("tono" in p) for (let i = 0; i < k; i++) s[o + i] = 0.3 * Math.sin((2 * Math.PI * 220 * i) / RATE);
    o += k;
  }
  return s;
}

test("allinea le parole alla voce: silenzio iniziale e pause alla punteggiatura", () => {
  // "uno due, tre quattro." = 2 + 1 + 1 + 2 sillabe
  const s = clip([{ zitto: 0.4 }, { tono: 0.3 }, { tono: 0.15 }, { zitto: 0.5 }, { tono: 0.15 }, { tono: 0.3 }, { zitto: 0.6 }]);
  const veri = [0.4, 0.7, 1.35, 1.5];
  const allineate = allineaParole("uno due, tre quattro.", s, RATE);
  allineate.forEach((p, i) => expect(Math.abs(p.t - veri[i]!)).toBeLessThan(0.03));
  // la stima sulle sole sillabe ignora il silenzio iniziale e la pausa
  const stima = stimaParole("uno due, tre quattro.", s.length / RATE);
  expect(Math.abs(stima[0]!.t - veri[0]!)).toBeGreaterThan(0.3);
});

test("una virgola senza pausa non sposta le parole dopo", () => {
  const s = clip([{ zitto: 0.2 }, { tono: 0.3 }, { tono: 0.15 }, { tono: 0.15 }, { zitto: 0.3 }]);
  const p = allineaParole("uno, tre due", s, RATE);
  expect(p.map((x) => Math.round(x.t * 100) / 100)).toEqual([0.2, 0.5, 0.65]);
});

test("senza voce torna alla stima", () => {
  expect(allineaParole("ciao a tutti", new Float32Array(RATE), RATE)).toEqual(stimaParole("ciao a tutti", 1));
});
