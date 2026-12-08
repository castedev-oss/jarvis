// Motori della voce. Tutti restituiscono una Clip mono; l'altoparlante fa il resto.
import { $ } from "bun";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chiave, type Config } from "../config.ts";
import { Kokoro, Supertonic } from "../nativo/sherpa.ts";
import { leggiWav, type Clip } from "./audio.ts";
import { DESCRIZIONI_QWEN, linguaQwen, Qwen, ritmoQwen } from "./qwen.ts";

export interface Motore {
  nome: string;
  genera(testo: string): Promise<Clip>;
  /** Motori in streaming: l'audio a pezzi, man mano che esce. */
  flusso?(testo: string): AsyncGenerator<Clip>;
  chiudi?(): void;
}

// ---------- voce di sistema: zero download ----------

const MASCHILI_MAC = ["Luca", "Eddy", "Reed", "Rocko", "Grandpa"];

async function vociMac(lingua: string) {
  const righe = (await $`say -v ?`.text()).split("\n");
  const loc = lingua.length === 2 ? `${lingua}_` : lingua;
  // righe tipo: "Eddy (Italian (Italy)) it_IT    # Ciao! Mi chiamo Eddy."
  return [...new Set(righe
    .map((r) => r.match(/^(.+?)\s+([a-z]{2,3}_[A-Z0-9]{2,3})\s+#/))
    .filter((m): m is RegExpMatchArray => !!m && m[2]!.startsWith(loc))
    .map((m) => m[1]!.trim()))];
}

/** Voci del sistema per la lingua di Jarvis (per le Impostazioni). */
export async function vociSistema(c: Config): Promise<string[]> {
  try {
    if (process.platform === "darwin") return await vociMac(c.lingua);
    if (process.platform === "win32") {
      const ps = `Add-Type -AssemblyName System.Speech; (New-Object System.Speech.Synthesis.SpeechSynthesizer).GetInstalledVoices() | % { $_.VoiceInfo.Name + '|' + $_.VoiceInfo.Culture.Name }`;
      const out = await $`powershell -NoProfile -Command ${ps}`.text();
      return out.split(/\r?\n/).map((r) => r.split("|")).filter((x) => x[1]?.startsWith(c.lingua)).map((x) => x[0]!);
    }
  } catch {}
  return [];
}

async function voceMac(lingua: string, scelta: string) {
  if (scelta) return scelta;
  const adatte = await vociMac(lingua);
  return MASCHILI_MAC.map((m) => adatte.find((a) => a === m || a.startsWith(`${m} (`))).find(Boolean) ?? adatte[0] ?? "";
}

export async function motoreSistema(c: Config): Promise<Motore> {
  const dir = mkdtempSync(join(tmpdir(), "jarvis-voce-"));
  process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
  let n = 0;
  if (process.platform === "darwin") {
    const voce = await voceMac(c.lingua, c.sistema.voce);
    return {
      nome: `sistema (${voce || "predefinita"})`,
      async genera(testo) {
        const f = join(dir, `${n++}.wav`);
        const v = voce ? ["-v", voce] : [];
        const r = ["-r", String(Math.round(175 * c.velocita))];
        await $`say ${v} ${r} -o ${f} --data-format=LEI16@22050 ${testo}`.quiet();
        const clip = leggiWav(readFileSync(f).buffer as ArrayBuffer);
        rmSync(f, { force: true });
        return clip;
      },
    };
  }
  if (process.platform === "win32") {
    return {
      nome: "sistema (SAPI)",
      async genera(testo) {
        const f = join(dir, `${n++}.wav`);
        const ps = `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; ` +
          (c.sistema.voce ? `$s.SelectVoice('${c.sistema.voce.replace(/'/g, "''")}'); ` : "") +
          `$s.Rate = ${Math.round(Math.max(-10, Math.min(10, (c.velocita - 1) * 10)))}; ` +
          `$s.SetOutputToWaveFile($env:JARVIS_WAV); $s.Speak($env:JARVIS_TESTO); $s.Dispose()`;
        await $`powershell -NoProfile -Command ${ps}`.env({ ...process.env, JARVIS_WAV: f, JARVIS_TESTO: testo }).quiet();
        const clip = leggiWav(readFileSync(f).buffer as ArrayBuffer);
        rmSync(f, { force: true });
        return clip;
      },
    };
  }
  // Linux: espeak-ng (o espeak), di solito già presente
  const bin = (await $`command -v espeak-ng`.nothrow().text()).trim() || "espeak";
  return {
    nome: `sistema (${bin})`,
    async genera(testo) {
      const f = join(dir, `${n++}.wav`);
      await $`${bin} -v ${c.sistema.voce || c.lingua} -s ${Math.round(170 * c.velocita)} -w ${f} ${testo}`.quiet();
      const clip = leggiWav(readFileSync(f).buffer as ArrayBuffer);
      rmSync(f, { force: true });
      return clip;
    },
  };
}

// ---------- Kokoro: locale, va scaricato ----------

export async function motoreKokoro(c: Config, cartellaModelli: string): Promise<Motore> {
  const k = await Kokoro.crea(cartellaModelli, c.lingua);
  return {
    nome: `kokoro (${c.kokoro.voce})`,
    genera: (testo) => k.genera(testo, c.kokoro.voce, c.velocita),
  };
}

// ---------- Supertonic: locale, va scaricato, gira ovunque ----------

export async function motoreSupertonic(c: Config, cartellaModelli: string): Promise<Motore> {
  const s = await Supertonic.crea(cartellaModelli, c.lingua);
  return {
    nome: `supertonic (${c.supertonic.voce})`,
    genera: (testo) => s.genera(testo, c.supertonic.voce, c.velocita),
  };
}

// ---------- Qwen3-TTS: Python locale, streaming ----------

export async function motoreQwen(c: Config, cartellaModelli: string): Promise<Motore> {
  const descritta = c.qwen.voce === "descritta";
  const q = new Qwen(cartellaModelli, descritta ? "descritta" : "voci");
  await q.avviato();
  const voce = descritta ? "" : c.qwen.voce;
  const istruzione = [descritta ? (c.qwen.descrizione.trim() || DESCRIZIONI_QWEN.maggiordomo!) : "", ritmoQwen(c.velocita)].filter(Boolean).join(" ");
  const flusso = (testo: string) => q.flusso(testo, voce, istruzione, linguaQwen(c.lingua));
  return {
    nome: `qwen (${descritta ? "voce descritta" : c.qwen.voce})`,
    flusso,
    async genera(testo) {
      const pezzi: Float32Array[] = [];
      let rate = 24000;
      for await (const p of flusso(testo)) { pezzi.push(p.samples); rate = p.rate; }
      const out = new Float32Array(pezzi.reduce((n, p) => n + p.length, 0));
      let o = 0;
      for (const p of pezzi) { out.set(p, o); o += p.length; }
      return { samples: out, rate };
    },
    chiudi: () => q.chiudi(),
  };
}

// ---------- ElevenLabs: online, con la chiave di Jarvis ----------

export async function motoreElevenLabs(c: Config): Promise<Motore> {
  const k = chiave("ELEVENLABS_API_KEY");
  if (!k) throw new Error("manca ELEVENLABS_API_KEY (nel .env dei dati dell'app)");
  const RATE = 24000;
  return {
    nome: `elevenlabs (${c.elevenlabs.voce})`,
    async genera(testo) {
      const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${c.elevenlabs.voce}/with-timestamps?output_format=pcm_${RATE}`, {
        method: "POST",
        headers: { "xi-api-key": k, "content-type": "application/json" },
        // ElevenLabs accetta speed tra 0.7 e 1.2
        body: JSON.stringify({ text: testo, model_id: c.elevenlabs.modello, language_code: c.lingua, voice_settings: { speed: Math.min(1.2, c.velocita) } }),
      });
      if (!r.ok) throw new Error(`ElevenLabs ${r.status}: ${(await r.text()).slice(0, 200)}`);
      const j = (await r.json()) as { audio_base64: string; alignment?: { characters: string[]; character_start_times_seconds: number[] } };
      const pcm = new Int16Array(Buffer.from(j.audio_base64, "base64").buffer.slice(0));
      const samples = new Float32Array(pcm.length);
      for (let i = 0; i < pcm.length; i++) samples[i] = pcm[i]! / 32768;
      // tempi di ogni carattere -> inizio di ogni parola
      const parole: { w: string; t: number }[] = [];
      const a = j.alignment;
      if (a) {
        let cur = "", t0 = 0;
        a.characters.forEach((ch, i) => {
          if (/\s/.test(ch)) { if (cur) parole.push({ w: cur, t: t0 }); cur = ""; }
          else { if (!cur) t0 = a.character_start_times_seconds[i]!; cur += ch; }
        });
        if (cur) parole.push({ w: cur, t: t0 });
      }
      return { samples, rate: RATE, parole: parole.length ? parole : undefined };
    },
  };
}
