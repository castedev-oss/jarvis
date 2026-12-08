import { expect, test } from "bun:test";
import { homedir, tmpdir } from "node:os";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { ambienteExtra, ambientePulito, modoLibero, PAGAMENTO } from "./agenti.ts";
import { controllaCartella } from "./acp.ts";

test("toglie le variabili che forzerebbero le API a pagamento", () => {
  const { env, tolte } = ambientePulito({
    ANTHROPIC_API_KEY: "finta", ANTHROPIC_BASE_URL: "finta", ANTHROPIC_AUTH_TOKEN: "finta",
    OPENAI_API_KEY: "finta", CODEX_API_KEY: "finta", XAI_API_KEY: "finta",
    CLAUDECODE: "1", CLAUDE_CODE_ENTRYPOINT: "cli",
    PATH: "/usr/bin", HOME: "/tmp/casa", OPENAI_BASE_URL_NON_CHIAVE: "resta",
  });
  expect(Object.keys(env).sort()).toEqual(["HOME", "OPENAI_BASE_URL_NON_CHIAVE", "PATH"]);
  expect(tolte).toContain("ANTHROPIC_API_KEY");
  expect(tolte).toContain("OPENAI_API_KEY");
  expect(tolte).toContain("CODEX_API_KEY");
});

test("gli agenti non lavorano nella home", () => {
  expect(() => controllaCartella(homedir(), "claude")).toThrow();
  expect(() => controllaCartella("/", "claude")).toThrow();
  expect(() => controllaCartella(join(homedir(), ".."), "claude")).toThrow();
});

test("codex vuole una cartella git", () => {
  const d = mkdtempSync(join(tmpdir(), "jarvis-"));
  expect(controllaCartella(d, "claude")).toBe(d);
  expect(() => controllaCartella(d, "codex")).toThrow(/git/);
});

test("open e xdg-open bloccati nel PATH degli agenti", () => {
  const { env } = ambientePulito({ PATH: "/usr/bin:/bin" });
  const r = Bun.spawnSync(["open", "https://example.com"], { env });
  expect(r.exitCode).toBe(1);
  expect(r.stderr.toString()).toContain("non è permesso");
});

test("OpenCode con permessi liberi: tutto permesso", () => {
  const conf = JSON.parse(ambienteExtra("opencode", true).OPENCODE_CONFIG_CONTENT!);
  expect(conf.permission).toEqual({ bash: "allow", edit: "allow", webfetch: "allow", external_directory: "allow" });
  expect(ambienteExtra("claude", true)).toEqual({});
});

test("permessi liberi: la modalità senza domande di ogni agente, e solo i pagamenti a voce", () => {
  const claude = ["default", "acceptEdits", "plan", "auto", "bypassPermissions"].map((id) => ({ id }));
  expect(modoLibero(claude)).toBe("bypassPermissions");
  expect(modoLibero(["read-only", "workspace-write", "agent", "agent-full-access"].map((id) => ({ id })))).toBe("agent-full-access");
  expect(modoLibero([{ id: "default" }])).toBeUndefined();
  for (const t of ["Paga ora", "Acquista", "Procedi al checkout", "Compra adesso"]) expect(PAGAMENTO.test(t)).toBe(true);
  for (const t of ["Invia messaggio", "Prenota un tavolo", "Esegui `rm -rf build`", "Contatta il negozio"]) expect(PAGAMENTO.test(t)).toBe(false);
});

test("OpenCode con permessi a voce: comandi normali liberi, rischiosi a voce", () => {
  const conf = JSON.parse(ambienteExtra("opencode", false).OPENCODE_CONFIG_CONTENT!);
  const bash = conf.permission.bash as Record<string, string>;
  expect(Object.keys(bash)[0]).toBe("*");
  expect(bash["*"]).toBe("allow");
  for (const c of ["rm *", "sudo *", "git push*", "curl *"]) expect(bash[c]).toBe("ask");
  expect(conf.permission.external_directory).toBe("ask");
});
