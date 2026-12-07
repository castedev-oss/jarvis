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
