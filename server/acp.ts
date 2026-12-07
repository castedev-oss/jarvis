// Client ACP: avvia un agente (il CLI ufficiale) come processo figlio e parla con lui su stdin/stdout.
// Il capo resta sempre acceso; gli operai sono altri Agente con la loro sessione.
import {
  client, ndJsonStream,
  type ClientConnection, type InitializeResponse, type McpServer,
  type RequestPermissionRequest, type RequestPermissionResponse, type SessionUpdate, type StopReason,
} from "@agentclientprotocol/sdk";
import { homedir } from "node:os";
import { existsSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { ambientePulito, COMANDI, type Cervello } from "./agenti.ts";

export type { SessionUpdate, McpServer, RequestPermissionRequest, RequestPermissionResponse };

export function controllaCartella(cartella: string, cervello: Cervello) {
  const abs = resolve(cartella);
  if (!isAbsolute(abs) || !existsSync(abs) || !statSync(abs).isDirectory()) throw new Error(`cartella non valida: ${abs}`);
  // rifiuta la home e ogni cartella che la contiene (la radice compresa)
  const versoHome = relative(abs, resolve(homedir()));
  if (versoHome === "" || (!versoHome.startsWith("..") && !isAbsolute(versoHome))) throw new Error("gli agenti non lavorano nella home né sopra di essa");
  if (cervello === "codex" && !existsSync(resolve(abs, ".git"))) throw new Error("codex richiede una cartella git (git init)");
  return abs;
}

export interface OpzioniAgente {
  cervello: Cervello;
  /** Cartella in cui gira il processo. */
  cartella: string;
  permesso: (req: RequestPermissionRequest) => Promise<RequestPermissionResponse>;
  log?: (riga: string) => void;
  /** Il processo è morto (crash o chiusura). */
  morto?: (codice: number | null) => void;
}

export class Agente {
  private proc: ReturnType<typeof Bun.spawn> | null = null;
  private conn: ClientConnection | null = null;
  private ascoltatori = new Map<string, (u: SessionUpdate) => void>();
  info: InitializeResponse | null = null;

  constructor(private opz: OpzioniAgente) {}

  get cervello() { return this.opz.cervello; }
  get vivo() { return this.proc !== null && this.proc.exitCode === null; }

  async avvia() {
    const cartella = controllaCartella(this.opz.cartella, this.opz.cervello);
    const { env } = ambientePulito();
    const proc = Bun.spawn(COMANDI[this.opz.cervello], { cwd: cartella, env, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
    this.proc = proc;
    void proc.exited.then((c) => { this.proc = null; this.conn = null; this.opz.morto?.(c); });

    // stderr dell'agente, riga per riga
    void (async () => {
      const dec = new TextDecoder();
      let resto = "";
      for await (const pezzo of proc.stderr as ReadableStream<Uint8Array>) {
        resto += dec.decode(pezzo, { stream: true });
        const righe = resto.split("\n");
        resto = righe.pop()!;
        for (const r of righe) if (r.trim()) this.opz.log?.(r);
      }
    })();

    const stdin = proc.stdin as import("bun").FileSink;
    const verso = new WritableStream<Uint8Array>({
      write(pezzo) { stdin.write(pezzo); stdin.flush(); },
      close() { stdin.end(); },
    });
    const app = client({ name: "jarvis" })
      .onRequest("session/request_permission", ({ params }) => this.opz.permesso(params))
      .onNotification("session/update", ({ params }) => { this.ascoltatori.get(params.sessionId)?.(params.update); });
    this.conn = app.connect(ndJsonStream(verso, proc.stdout as ReadableStream<Uint8Array>));
    this.info = await this.conn.agent.request("initialize", {
      protocolVersion: 1,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      clientInfo: { name: "jarvis", version: "0.1.0" },
    });
    return this.info;
  }

  private get agente() {
    if (!this.conn) throw new Error("agente non avviato");
    return this.conn.agent;
  }

  /** L'agente accetta server MCP via HTTP? */
  get mcpHttp() { return this.info?.agentCapabilities?.mcpCapabilities?.http === true; }

  /**
   * Istruzioni in più nel system prompt (solo Claude: claude-agent-acp legge `_meta.systemPrompt.append`).
   * Valgono anche quando la cartella di lavoro ha un CLAUDE.md vecchio, che Jarvis non sovrascrive.
   */
  private meta(istruzioni?: string) {
    return istruzioni && this.opz.cervello === "claude" ? { _meta: { systemPrompt: { append: istruzioni } } } : {};
  }

  async nuovaSessione(cwd: string, mcpServers: McpServer[] = [], istruzioni?: string) {
    const r = await this.agente.request("session/new", { cwd: controllaCartella(cwd, this.opz.cervello), mcpServers, ...this.meta(istruzioni) });
    return r.sessionId;
  }

  /** Riprende una sessione salvata, se l'agente lo sa fare. La storia rigiocata viene ignorata. */
  async riprendiSessione(sessionId: string, cwd: string, mcpServers: McpServer[] = [], istruzioni?: string) {
    if (!this.info?.agentCapabilities?.loadSession) return false;
    try {
      await this.agente.request("session/load", { sessionId, cwd: controllaCartella(cwd, this.opz.cervello), mcpServers, ...this.meta(istruzioni) });
      return true;
    } catch {
      return false;
    }
  }

  /** Manda un messaggio e passa ogni aggiornamento a `aggiornamento` finché il turno non finisce. */
  async prompt(sessionId: string, testo: string, aggiornamento: (u: SessionUpdate) => void): Promise<StopReason> {
    this.ascoltatori.set(sessionId, aggiornamento);
    try {
      const r = await this.agente.request("session/prompt", { sessionId, prompt: [{ type: "text", text: testo }] });
      return r.stopReason;
    } finally {
      this.ascoltatori.delete(sessionId);
    }
  }

  async annulla(sessionId: string) {
    if (this.conn) await this.conn.agent.notify("session/cancel", { sessionId }).catch(() => {});
  }

  async chiudi() {
    this.conn?.close();
    this.proc?.kill();
    await this.proc?.exited;
  }
}

/** Per le prove: avvia, apre una sessione, esegue `op`, chiude. */
export async function conAgente<T>(
  opz: { cervello: Cervello; cartella: string; istruzioni?: string; aggiornamento?: (u: SessionUpdate) => void; log?: (r: string) => void },
  op: (x: { prompt: (testo: string) => Promise<string> }) => Promise<T>,
) {
  const a = new Agente({
    cervello: opz.cervello,
    cartella: opz.cartella,
    log: opz.log,
    permesso: async (req) => {
      opz.log?.(`permesso chiesto: ${req.toolCall.title ?? "?"} -> rifiutato (prova)`);
      return { outcome: { outcome: "cancelled" } };
    },
  });
  try {
    await a.avvia();
    const sid = await a.nuovaSessione(opz.cartella, [], opz.istruzioni);
    return await op({
      prompt: async (testo) => {
        let completo = "";
        await a.prompt(sid, testo, (u) => {
          opz.aggiornamento?.(u);
          if (u.sessionUpdate === "agent_message_chunk" && u.content.type === "text") completo += u.content.text;
        });
        return completo;
      },
    });
  } finally {
    await a.chiudi();
  }
}
