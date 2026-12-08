import { expect, test } from "bun:test";
import { istruzioniVoce } from "./direttore.ts";
import { cortesiaDi, personalita, PERSONALITA, stileDi } from "./personalita.ts";

test("personalità: ognuna ha nome, stile e cortesia; la mia usa il testo dell'utente", () => {
  for (const p of PERSONALITA.filter((x) => x.id !== "personalizzata")) {
    expect(p.stile.length).toBeGreaterThan(40);
    expect(p.cortesia.length).toBeGreaterThan(1);
  }
  expect(personalita("inesistente").id).toBe("maggiordomo");
  expect(stileDi("personalizzata", "  come un pirata,\n frasi brevi ")).toBe("come un pirata, frasi brevi");
  expect(stileDi("personalizzata", "x".repeat(900)).length).toBe(600);
  expect(cortesiaDi("cavernicolo", ["Subito, signore."])).toEqual(["Io fare.", "Ugh. Io pensare.", "Subito. Io andare."]);
  expect(cortesiaDi("personalizzata", ["Mie."])).toEqual(["Mie."]);
});

test("lo stile entra nelle istruzioni della voce", () => {
  expect(istruzioniVoce("Jarvis", "it", stileDi("breve"))).toContain("Il tuo modo di parlare: Vai dritto al punto");
  expect(istruzioniVoce("Jarvis", "it")).not.toContain("Il tuo modo di parlare");
});
