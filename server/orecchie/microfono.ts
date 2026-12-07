// Microfono nel server (mai nella pagina). Cattura con PvRecorder in un Worker,
// manda il volume all'HUD e rende disponibili i frame PCM (per VAD e Whisper, più avanti).
import { EventEmitter } from "node:events";
import { invia } from "../bus.ts";

const MOTORE = "pvrecorder";

/** rms -> 0..1 su scala in dB: -55 dB (silenzio) = 0, -15 dB (voce vicina) = 1. */
export function volumeDaRms(rms: number) {
  const db = 20 * Math.log10(Math.max(rms, 1e-6));
  return Math.max(0, Math.min(1, (db + 55) / 40));
}

type Eventi = { pcm: [Int16Array] };
export const audio = new EventEmitter<Eventi>();

let worker: Worker | null = null;
let flag: Int32Array | null = null;
let dispositivo = "";

function avviaWorker() {
  const sab = new SharedArrayBuffer(4);
  flag = new Int32Array(sab);
  // Nell'eseguibile compilato il worker è un entrypoint a parte, con il percorso relativo a server/.
  const compilato = import.meta.url.includes("$bunfs");
  worker = new Worker(compilato ? "./orecchie/microfono-worker.ts" : new URL("./microfono-worker.ts", import.meta.url).href);
  worker.onmessage = (e: MessageEvent) => {
    const m = e.data;
    switch (m.t) {
      case "frame":
        audio.emit("pcm", m.pcm);
        invia({ t: "volume", v: volumeDaRms(m.rms) });
        break;
      case "acceso":
        dispositivo = m.dispositivo;
        console.log(`microfono: acceso (${m.dispositivo}, ${m.rate} Hz, ${MOTORE})`);
        invia({ t: "mic", acceso: true, motore: MOTORE });
        break;
      case "spento":
        console.log("microfono: spento");
        invia({ t: "mic", acceso: false, motore: MOTORE });
        invia({ t: "volume", v: 0 });
        break;
      case "errore":
        console.error(`microfono: ${m.errore}`);
        invia({ t: "mic", acceso: false, motore: MOTORE, errore: m.errore });
        break;
    }
  };
  worker.onerror = (e) => {
    console.error("microfono: worker", e.message);
    invia({ t: "mic", acceso: false, motore: MOTORE, errore: e.message });
  };
  worker.postMessage({ flag: sab });
}

export function microfono(acceso: boolean) {
  if (!worker) avviaWorker();
  Atomics.store(flag!, 0, acceso ? 1 : 0);
  Atomics.notify(flag!, 0);
}

export function dispositivoMic() { return dispositivo; }
