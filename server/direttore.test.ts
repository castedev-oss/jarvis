import { expect, test } from "bun:test";
import type { RequestPermissionRequest } from "./acp.ts";
import { DEFAULT, type Config } from "./config.ts";
import { Direttore } from "./direttore.ts";
import type { Voce } from "./voce/index.ts";

function prova() {
  const dette: string[] = [];
  const voce = { dette, dici: async (t: string) => { dette.push(t); }, streaming: () => ({ aggiungi() {}, fine: async () => {} }), interrompi() {} } as unknown as Voce;
  const config = structuredClone(DEFAULT) as Config;
  const d = new Direttore({
    config: () => config, voce: () => voce, cartella: "/tmp", fileSessioni: "/tmp/jarvis-test-sessioni.json",
    mcp: () => [], microfono: () => {}, svuotaOrecchie: () => {},
  });
  return { d, dette };
}

const richiesta = {
  sessionId: "s",
  toolCall: { toolCallId: "t1", title: "Esegui `curl -sI https://example.com`" },
  options: [
    { optionId: "si", name: "Consenti", kind: "allow_once" },
    { optionId: "no", name: "Rifiuta", kind: "reject_once" },
  ],
} as unknown as RequestPermissionRequest;

test("permesso: la domanda si fa a voce e un sì scritto sceglie allow_once", async () => {
  const { d, dette } = prova();
  const r = d.permesso(richiesta, "");
  await Bun.sleep(10);
  expect(dette.at(-1)).toContain("posso esegui curl -sI https://example.com? Sì o no?");
  d.scritto("sì, vai pure");
  expect(await r).toEqual({ outcome: { outcome: "selected", optionId: "si" } });
  expect(dette.at(-1)).toBe("Procedo.");
});

test("permesso: un no sceglie reject_once, una frase vaga non risponde", async () => {
  const { d } = prova();
  const r = d.permesso(richiesta, "l'operaio su saluto");
  await Bun.sleep(10);
  d.scritto("che tempo fa?");
  d.scritto("no, lascia stare");
  expect(await r).toEqual({ outcome: { outcome: "selected", optionId: "no" } });
});

test("permessi in coda: uno alla volta", async () => {
  const { d, dette } = prova();
  const a = d.permesso(richiesta, "primo");
  const b = d.permesso(richiesta, "secondo");
  await Bun.sleep(10);
  expect(dette.filter((t) => t.includes("Sì o no")).length).toBe(1);
  d.scritto("sì");
  await a;
  await Bun.sleep(10);
  expect(dette.filter((t) => t.includes("Sì o no")).length).toBe(2);
  d.scritto("no");
  expect(await b).toEqual({ outcome: { outcome: "selected", optionId: "no" } });
});
