// Utilità audio: WAV PCM16, ricampionamento, analisi per l'HUD.

export interface Clip {
  samples: Float32Array; // mono, -1..1
  rate: number;
  /** inizio di ogni parola in secondi, se il motore lo sa (ElevenLabs) */
  parole?: { w: string; t: number }[];
}

export function leggiWav(buf: ArrayBuffer): Clip {
  const dv = new DataView(buf);
  let p = 12, rate = 22050, canali = 1, bit = 16;
  while (p + 8 <= dv.byteLength) {
    const id = String.fromCharCode(dv.getUint8(p), dv.getUint8(p + 1), dv.getUint8(p + 2), dv.getUint8(p + 3));
    const len = dv.getUint32(p + 4, true);
    if (id === "fmt ") {
      canali = dv.getUint16(p + 10, true);
      rate = dv.getUint32(p + 12, true);
      bit = dv.getUint16(p + 22, true);
    } else if (id === "data") {
      if (bit !== 16) throw new Error(`WAV a ${bit} bit non supportato`);
      const n = Math.floor(Math.min(len, dv.byteLength - p - 8) / 2 / canali);
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) out[i] = dv.getInt16(p + 8 + i * 2 * canali, true) / 32768;
      return { samples: out, rate };
    }
    p += 8 + len + (len % 2);
  }
  throw new Error("WAV senza dati");
}

export function ricampiona(s: Float32Array, da: number, a: number) {
  if (da === a) return s;
  const n = Math.round((s.length * a) / da), out = new Float32Array(n), k = da / a;
  for (let i = 0; i < n; i++) {
    const x = i * k, i0 = Math.floor(x), f = x - i0;
    out[i] = (s[i0] ?? 0) * (1 - f) + (s[i0 + 1] ?? s[i0] ?? 0) * f;
  }
  return out;
}

export function aInt16(s: Float32Array) {
  const out = new Int16Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = Math.max(-32768, Math.min(32767, Math.round(s[i]! * 32767)));
  return out;
}

/**
 * Per l'HUD: 60 valori al secondo di volume e tre bande (bassi, medi, acuti).
 * Niente FFT: due filtri passa-basso a un polo bastano per separare le bande a occhio.
 */
export function analizza(s: Float32Array, rate: number) {
  const passo = Math.round(rate / 60), n = Math.ceil(s.length / passo);
  const v = new Array<number>(n), b = new Array<[number, number, number]>(n);
  const aBassi = 1 - Math.exp((-2 * Math.PI * 300) / rate), aMedi = 1 - Math.exp((-2 * Math.PI * 2000) / rate);
  let lp1 = 0, lp2 = 0;
  for (let f = 0; f < n; f++) {
    let e = 0, eb = 0, em = 0, ea = 0, c = 0;
    for (let i = f * passo; i < Math.min(s.length, (f + 1) * passo); i++) {
      const x = s[i]!;
      lp1 += aBassi * (x - lp1);
      lp2 += aMedi * (x - lp2);
      e += x * x; eb += lp1 * lp1; em += (lp2 - lp1) ** 2; ea += (x - lp2) ** 2; c++;
    }
    const rms = Math.sqrt(e / Math.max(1, c));
    const db = 20 * Math.log10(Math.max(rms, 1e-5));
    v[f] = Math.max(0, Math.min(1, (db + 45) / 35));
    const tot = eb + em + ea || 1;
    b[f] = [eb / tot, em / tot, ea / tot].map((x) => Math.round(x * 100) / 100) as [number, number, number];
    v[f] = Math.round(v[f]! * 100) / 100;
  }
  return { fps: 60, v, b };
}

/** Tempi delle parole stimati dalle sillabe (gruppi di vocali), per i motori senza tempi. */
export function stimaParole(testo: string, durata: number) {
  const parole = testo.split(/\s+/).filter(Boolean);
  const peso = parole.map((w) => Math.max(1, (w.match(/[aeiouàèéìòóùy]+/gi) ?? []).length) + (/[,.;:!?]$/.test(w) ? 1.2 : 0));
  const tot = peso.reduce((a, b) => a + b, 0) || 1;
  let t = 0;
  return parole.map((w, i) => { const r = { w, t: (t / tot) * durata }; t += peso[i]!; return r; });
}

/**
 * Tempi delle parole allineati all'audio vero, per i motori senza tempi (Kokoro, Supertonic, il
 * sistema). La stima sulle sole sillabe spalmava le parole su tutta la clip: il silenzio prima e dopo
 * e le pause lunghe o corte alla punteggiatura la facevano andare avanti o restare indietro.
 *
 * Qui si trova dove c'è voce (energia ogni 10 ms) e le pause dentro (almeno 120 ms). Tutto si misura
 * in "tempo parlato", cioè senza le pause: lì le sillabe dicono dove cade ogni parola. La punteggiatura
 * si abbina alle pause con un allineamento in ordine (programmazione dinamica): una virgola può non
 * avere pausa, una pausa può non avere punteggiatura. Tra due pause abbinate le parole si dividono
 * per sillabe; per tornare al tempo vero si saltano tutte le pause. Senza voce, la stima di prima.
 */
export function allineaParole(testo: string, s: Float32Array, rate: number) {
  const parole = testo.split(/\s+/).filter(Boolean);
  const durata = s.length / rate;
  if (!parole.length || durata < 0.2) return stimaParole(testo, durata);
  const passo = Math.round(rate / 100), n = Math.floor(s.length / passo);
  const db: number[] = [];
  for (let f = 0; f < n; f++) {
    let e = 0;
    for (let i = f * passo; i < (f + 1) * passo; i++) e += s[i]! * s[i]!;
    db.push(10 * Math.log10(e / passo + 1e-10));
  }
  const picco = [...db].sort((a, b) => a - b)[Math.floor(db.length * 0.95)]!;
  const soglia = Math.max(-50, picco - 30);
  const voce = db.map((x) => x > soglia);
  const primo = voce.indexOf(true), ultimo = voce.lastIndexOf(true);
  if (primo < 0) return stimaParole(testo, durata);
  const inizio = primo / 100, fine = (ultimo + 1) / 100;

  // pause dentro la voce, con la loro posizione in tempo parlato (`p`)
  const pause: { da: number; a: number; p: number }[] = [];
  let saltato = 0;
  for (let f = primo; f <= ultimo; f++) {
    if (voce[f]) continue;
    let g = f;
    while (g <= ultimo && !voce[g]) g++;
    if (g - f >= 12) { pause.push({ da: f / 100, a: g / 100, p: f / 100 - inizio - saltato }); saltato += (g - f) / 100; }
    f = g;
  }
  const parlato = fine - inizio - saltato;
  const peso = parole.map((w) => Math.max(1, (w.match(/[aeiouàèéìòóùy]+/gi) ?? []).length));
  const totale = peso.reduce((a, b) => a + b, 0);
  const prima: number[] = []; // sillabe prima di ogni parola
  peso.reduce((acc, x, i) => { prima[i] = acc; return acc + x; }, 0);
  const posizione = (i: number) => (prima[i]! / totale) * parlato; // inizio della parola i, tempo parlato
  const confini = parole.map((w, i) => ({ i, p: posizione(i + 1 < parole.length ? i + 1 : i) }))
    .filter(({ i }) => i < parole.length - 1 && /[,.;:!?…»"]$/.test(parole[i]!));

  // abbinamento in ordine: costo = distanza; saltare un confine 0,35 s, saltare una pausa 0,15 s
  const B = confini.length, P = pause.length, SALTA_B = 0.35, SALTA_P = 0.15;
  const c = Array.from({ length: B + 1 }, () => new Array<number>(P + 1).fill(Infinity));
  const da = Array.from({ length: B + 1 }, () => new Array<number>(P + 1).fill(0));
  c[0]![0] = 0;
  for (let b = 0; b <= B; b++) for (let q = 0; q <= P; q++) {
    const x = c[b]![q]!;
    if (x === Infinity) continue;
    if (b < B && x + SALTA_B < c[b + 1]![q]!) { c[b + 1]![q] = x + SALTA_B; da[b + 1]![q] = 1; }
    if (q < P && x + SALTA_P < c[b]![q + 1]!) { c[b]![q + 1] = x + SALTA_P; da[b]![q + 1] = 2; }
    if (b < B && q < P) {
      const y = x + Math.abs(confini[b]!.p - pause[q]!.p);
      if (y < c[b + 1]![q + 1]!) { c[b + 1]![q + 1] = y; da[b + 1]![q + 1] = 3; }
    }
  }
  const ancore: { i: number; p: number }[] = [];
  for (let b = B, q = P; b > 0 || q > 0;) {
    const m = da[b]![q]!;
    if (m === 3) { ancore.unshift({ i: confini[b - 1]!.i, p: pause[q - 1]!.p }); b--; q--; }
    else if (m === 1) b--;
    else q--;
  }

  // tempo parlato di ogni parola: tra due ancore, in proporzione alle sillabe
  const parlatoDi = new Array<number>(parole.length);
  let daI = 0, daP = 0;
  for (const a of [...ancore, { i: parole.length - 1, p: parlato }]) {
    const fineP = a.i === parole.length - 1 ? parlato : a.p;
    const s0 = prima[daI]!, s1 = a.i + 1 < parole.length ? prima[a.i + 1]! : totale;
    for (let i = daI; i <= a.i; i++) parlatoDi[i] = daP + ((prima[i]! - s0) / Math.max(1, s1 - s0)) * (fineP - daP);
    daI = a.i + 1; daP = fineP;
  }
  // dal tempo parlato al tempo vero: si aggiungono le pause che vengono prima (o proprio lì)
  return parole.map((w, i) => {
    const x = parlatoDi[i]!;
    let t = inizio + x;
    for (const q of pause) if (q.p <= x + 1e-6) t += q.a - q.da;
    return { w, t };
  });
}
