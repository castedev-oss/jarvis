// Cervelli supportati: quale CLI ufficiale lanciare in modalità ACP e con quale ambiente.
// Jarvis non legge né tocca credenziali: lancia solo il CLI, che usa il login già fatto dall'utente.

export type Cervello = "claude" | "codex";

export const COMANDI: Record<Cervello, string[]> = {
  claude: ["npx", "-y", "@agentclientprotocol/claude-agent-acp"],
  codex: ["npx", "-y", "@agentclientprotocol/codex-acp"],
};

/**
 * Variabili che farebbero usare le API a pagamento invece dell'abbonamento.
 * Le togliamo tutte per ogni agente: a nessuno servono quelle degli altri.
 */
const DA_TOGLIERE = [/^ANTHROPIC_/, /^OPENAI_API_KEY$/, /^CODEX_API_KEY$/, /^XAI_API_KEY$/];

/**
 * Marcatori di una sessione Claude Code in corso (se Jarvis viene avviato da un terminale
 * dentro Claude Code durante lo sviluppo). Non sono credenziali, ma confondono il figlio.
 */
const MARCATORI_SESSIONE = [/^CLAUDECODE$/, /^CLAUDE_CODE_/, /^CLAUDE_PID$/, /^CLAUDE_EFFORT$/];

export function ambientePulito(base: Record<string, string | undefined> = process.env) {
  const env: Record<string, string> = {};
  const tolte: string[] = [];
  for (const [k, v] of Object.entries(base)) {
    if (v === undefined) continue;
    if (DA_TOGLIERE.some((r) => r.test(k)) || MARCATORI_SESSIONE.some((r) => r.test(k))) { tolte.push(k); continue; }
    env[k] = v;
  }
  return { env, tolte };
}
