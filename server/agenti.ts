// Cervelli supportati: quale CLI ufficiale lanciare in modalità ACP e con quale ambiente.
// Jarvis non legge né tocca credenziali: lancia solo il CLI, che usa il login già fatto dall'utente.
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

export const CERVELLI = ["claude", "codex", "grok", "opencode"] as const;
export type Cervello = (typeof CERVELLI)[number];

export const COMANDI: Record<Cervello, string[]> = {
  claude: ["npx", "-y", "@agentclientprotocol/claude-agent-acp"],
  codex: ["npx", "-y", "@agentclientprotocol/codex-acp"],
  // Grok Build (SuperGrok / X Premium+): login con `grok login`
  grok: ["grok", "agent", "stdio"],
  // OpenCode: ChatGPT, SuperGrok, OpenCode Zen o modelli locali di Ollama (`ollama/...`).
  // Mai l'abbonamento Claude: le regole di Anthropic non lo permettono fuori da Claude Code.
  opencode: ["opencode", "acp"],
};

/** Il file di istruzioni che legge ogni agente (Claude Code legge CLAUDE.md, gli altri AGENTS.md). */
export const FILE_ISTRUZIONI: Record<Cervello, string> = { claude: "CLAUDE.md", codex: "AGENTS.md", grok: "AGENTS.md", opencode: "AGENTS.md" };

/**
 * Ambiente in più per agente. OpenCode di default esegue i comandi senza chiedere: con Jarvis i
 * comandi nel terminale passano dal permesso a voce, come con Claude e Codex. Le modifiche ai file
 * della cartella di lavoro restano libere; fuori dalla cartella, chiede.
 */
export const AMBIENTE_EXTRA: Partial<Record<Cervello, Record<string, string>>> = {
  opencode: { OPENCODE_CONFIG_CONTENT: JSON.stringify({ permission: { bash: "ask", edit: "allow", webfetch: "allow", external_directory: "ask" } }) },
};

/** Il CLI c'è? (Claude e Codex passano da npx, che scarica l'adattatore ACP ufficiale.) */
export function installato(c: Cervello): boolean {
  const cmd = COMANDI[c][0]!;
  return cmd === "npx" || Bun.which(cmd) !== null;
}

/**
 * Variabili che farebbero usare le API a pagamento invece dell'abbonamento.
 * Le togliamo tutte per ogni agente: a nessuno servono quelle degli altri.
 */
const DA_TOGLIERE = [/^ANTHROPIC_/, /^OPENAI_API_KEY$/, /^CODEX_API_KEY$/, /^XAI_API_KEY$/,
  // e ogni altra chiave di API nell'ambiente (Gemini, DashScope, OpenRouter...): OpenCode le userebbe
  // in silenzio, a pagamento. Chi vuole un provider a chiave fa `opencode auth login`.
  /_API_KEY$/, /^GOOGLE_GENERATIVE_AI_/, /^DASHSCOPE_/, /^OPENROUTER_/, /^GROQ_/, /^MISTRAL_/, /^DEEPSEEK_/];

/**
 * Marcatori di una sessione Claude Code in corso (se Jarvis viene avviato da un terminale
 * dentro Claude Code durante lo sviluppo). Non sono credenziali, ma confondono il figlio.
 */
const MARCATORI_SESSIONE = [/^CLAUDECODE$/, /^CLAUDE_CODE_/, /^CLAUDE_PID$/, /^CLAUDE_EFFORT$/];

// Gli agenti lavorano nella loro cartella e non devono aprire niente sullo schermo dell'utente
// (browser, TextEdit, app). Le istruzioni lo dicono, ma un agente può ignorarle: davanti al PATH
// del figlio mettiamo un "open" (e "xdg-open") che rifiuta e spiega perché.
const RIFIUTO = "Jarvis: aprire file, link o app sul computer dell'utente non è permesso. Rispondi a voce con quello che serve.";
let cartellaBlocchi: string | null = null;
function blocchi() {
  if (process.platform === "win32") return null;
  if (cartellaBlocchi && existsSync(cartellaBlocchi)) return cartellaBlocchi;
  const d = mkdtempSync(join(tmpdir(), "jarvis-blocchi-"));
  for (const nome of ["open", "xdg-open"]) {
    const f = join(d, nome);
    writeFileSync(f, `#!/bin/sh\necho "${RIFIUTO}" >&2\nexit 1\n`);
    chmodSync(f, 0o755);
  }
  process.on("exit", () => rmSync(d, { recursive: true, force: true }));
  return (cartellaBlocchi = d);
}

export function ambientePulito(base: Record<string, string | undefined> = process.env) {
  const env: Record<string, string> = {};
  const tolte: string[] = [];
  for (const [k, v] of Object.entries(base)) {
    if (v === undefined) continue;
    if (DA_TOGLIERE.some((r) => r.test(k)) || MARCATORI_SESSIONE.some((r) => r.test(k))) { tolte.push(k); continue; }
    env[k] = v;
  }
  const b = blocchi();
  if (b) env.PATH = `${b}${delimiter}${env.PATH ?? ""}`;
  return { env, tolte };
}
