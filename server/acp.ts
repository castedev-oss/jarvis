// Client ACP minimo: avvia un agente come processo figlio e parla con lui su stdin/stdout.
import { client, ndJsonStream, type ClientContext, type SessionUpdate } from "@agentclientprotocol/sdk";
import { homedir } from "node:os";
import { existsSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { ambientePulito, COMANDI, type Cervello } from "./agenti.ts";

export interface OpzioniAgente {
  cervello: Cervello;
  /** Cartella di lavoro dell'agente: assoluta, esistente, mai la home. */
  cartella: string;
  /** Ogni aggiornamento della sessione (testo, pensieri, strumenti, piano). */
  aggiornamento?: (u: SessionUpdate) => void;
  /** Righe di stderr dell'agente. */
  log?: (riga: string) => void;
}

export function controllaCartella(cartella: string, cervello: Cervello) {
  const abs = resolve(cartella);
  if (!isAbsolute(abs) || !existsSync(abs) || !statSync(abs).isDirectory()) throw new Error(`cartella non valida: ${abs}`);
  // rifiuta la home e ogni cartella che la contiene (la radice compresa)
  const versoHome = relative(abs, resolve(homedir()));
  if (versoHome === "" || (!versoHome.startsWith("..") && !isAbsolute(versoHome))) throw new Error("gli agenti non lavorano nella home né sopra di essa");
  if (cervello === "codex" && !existsSync(resolve(abs, ".git"))) throw new Error("codex richiede una cartella git (git init)");
  return abs;
}

/** Avvia l'agente, apre una sessione nella cartella, esegue `op`, poi chiude tutto. */
export async function conAgente<T>(opz: OpzioniAgente, op: (ctx: { ctx: ClientContext; prompt: (testo: string) => Promise<string> }) => Promise<T>) {
  const cartella = controllaCartella(opz.cartella, opz.cervello);
  const { env } = ambientePulito();
  const proc = Bun.spawn(COMANDI[opz.cervello], { cwd: cartella, env, stdin: "pipe", stdout: "pipe", stderr: "pipe" });

  // stderr dell'agente, riga per riga
  (async () => {
    const dec = new TextDecoder();
    let resto = "";
    for await (const pezzo of proc.stderr) {
      resto += dec.decode(pezzo, { stream: true });
      const righe = resto.split("\n");
      resto = righe.pop()!;
      for (const r of righe) if (r.trim()) opz.log?.(r);
    }
  })();

  const verso = new WritableStream<Uint8Array>({
    write(pezzo) { proc.stdin.write(pezzo); proc.stdin.flush(); },
    close() { proc.stdin.end(); },
  });
  const stream = ndJsonStream(verso, proc.stdout);

  const app = client({ name: "jarvis" })
    // Fase 0: nessun permesso viene concesso. Arriveranno a voce.
    .onRequest("session/request_permission", async ({ params }) => {
      opz.log?.(`permesso chiesto: ${params.toolCall.title ?? "?"} -> rifiutato (fase 0)`);
      return { outcome: { outcome: "cancelled" } };
    });

  try {
    return await app.connectWith(stream, async (ctx) => {
      await ctx.request("initialize", {
        protocolVersion: 1,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
        clientInfo: { name: "jarvis", version: "0.0.1" },
      });
      const sessione = await ctx.buildSession(cartella).start();
      const prompt = async (testo: string) => {
        const risposta = sessione.prompt(testo);
        let completo = "";
        while (true) {
          const m = await sessione.nextUpdate();
          if (m.kind === "stop") break;
          opz.aggiornamento?.(m.update);
          if (m.update.sessionUpdate === "agent_message_chunk" && m.update.content.type === "text") completo += m.update.content.text;
        }
        await risposta;
        return completo;
      };
      try { return await op({ ctx, prompt }); } finally { sessione.dispose(); }
    });
  } finally {
    proc.kill();
    await proc.exited;
  }
}
