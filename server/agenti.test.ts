import { expect, test } from "bun:test";
import { homedir, tmpdir } from "node:os";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { ambientePulito } from "./agenti.ts";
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
