// Confronto dei trascrittori (Whisper small, turbo, Parakeet v3) sugli stessi audio.
//   bun server/prove/trascrittori.ts <cartella modelli> <cartella audio>
// La cartella audio ha frasi.txt (una frase per riga) e file NN-<voce>.wav (16 kHz mono 16 bit),
// dove NN è la riga della frase. Ogni audio si prova pulito e con rumore (SNR 10 dB); in più un
// pezzo di solo rumore, dove la trascrizione giusta è niente.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CARTELLA_PARAKEET, Parakeet, Whisper } from "../nativo/sherpa.ts";
import { normalizza, trovaNome } from "../orecchie/nome.ts";

const [modelli, audio] = process.argv.slice(2);
if (!modelli || !audio) { console.error("uso: bun server/prove/trascrittori.ts <modelli> <audio>"); process.exit(1); }

/** Campioni di un WAV PCM 16 bit (salta i blocchi che non sono "data"). */
function leggiWav(p: string): Float32Array {
  const b = readFileSync(p);
  let i = 12;
  while (i < b.length - 8) {
    const id = b.toString("ascii", i, i + 4), n = b.readUInt32LE(i + 4);
    if (id === "data") {
      const s = new Float32Array(n / 2);
      for (let k = 0; k < s.length; k++) s[k] = b.readInt16LE(i + 8 + k * 2) / 32768;
      return s;
    }
    i += 8 + n + (n % 2);
  }
  throw new Error(`niente dati in ${p}`);
}

// rumore ripetibile (stesso seme per tutti i modelli)
let seme = 7;
const caso = () => ((seme = (seme * 16807) % 2147483647) / 2147483647) * 2 - 1;
function conRumore(s: Float32Array, snrDb: number) {
  const pot = s.reduce((a, x) => a + x * x, 0) / s.length;
  const amp = Math.sqrt(pot / 10 ** (snrDb / 10)) * Math.sqrt(3);
  let prima = 0;
  return s.map((x) => { prima = prima * 0.7 + caso() * 0.3; return x + prima * amp * 1.8; });
}
/** 0.25 s di silenzio prima e dopo, come arriva dal VAD. */
const conMargine = (s: Float32Array) => { const m = 4000, o = new Float32Array(s.length + 2 * m); o.set(s, m); return o; };

function errori(giusto: string, sentito: string) {
  const a = normalizza(giusto).split(" ").filter(Boolean), b = normalizza(sentito).split(" ").filter(Boolean);
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
  return { err: d[a.length]![b.length]!, parole: a.length };
}

const frasi = readFileSync(join(audio, "frasi.txt"), "utf8").split("\n").filter(Boolean);
const casi = readdirSync(audio).filter((f) => f.endsWith(".wav")).sort().map((f) => {
  const s = conMargine(leggiWav(join(audio, f)));
  return { f, frase: frasi[Number(f.slice(0, 2)) - 1]!, pulito: s, rumore: conRumore(s, 10) };
});
seme = 11;
const soloRumore = conRumore(new Float32Array(24000).map(() => 0.02 * caso()), 0);

type Trascrittore = { trascrivi: (s: Float32Array) => Promise<string> };
const candidati: [string, () => Promise<Trascrittore>][] = [
  ["whisper small", () => Whisper.crea(modelli, "small", "it")],
  ["whisper turbo", () => Whisper.crea(modelli, "turbo", "it")],
  ["parakeet v3", () => Parakeet.crea(modelli)],
];

for (const [nome, crea] of candidati) {
  if (nome.startsWith("parakeet") ? !existsSync(join(modelli, CARTELLA_PARAKEET)) : !existsSync(join(modelli, `whisper-${nome.split(" ")[1]}`))) continue;
  const t = await crea();
  await t.trascrivi(casi[0]!.pulito); // riscaldamento
  for (const tipo of ["pulito", "rumore"] as const) {
    let err = 0, parole = 0, esatte = 0, nomi = 0, conNome = 0, ms = 0;
    const sbagliate: string[] = [];
    for (const c of casi) {
      const t0 = performance.now();
      const sentito = await t.trascrivi(c[tipo]);
      ms += performance.now() - t0;
      const e = errori(c.frase, sentito);
      err += e.err; parole += e.parole;
      if (e.err === 0) esatte++; else sbagliate.push(`«${c.frase}» -> «${sentito}»`);
      if (/jarvis/i.test(c.frase)) { conNome++; if (trovaNome(sentito, "Jarvis").trovato) nomi++; }
    }
    console.log(`${nome.padEnd(14)} ${tipo.padEnd(6)}  errori ${(100 * err / parole).toFixed(1).padStart(5)}%  esatte ${esatte}/${casi.length}  nome ${nomi}/${conNome}  ${Math.round(ms / casi.length)} ms/frase`);
    if (process.env.DETTAGLI) for (const x of sbagliate) console.log(`    ${x}`);
  }
  const inventato = await t.trascrivi(soloRumore);
  console.log(`${nome.padEnd(14)} solo rumore: «${inventato}»`);
}
process.exit(0);
