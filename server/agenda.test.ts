import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { adesso, Agenda } from "./agenda.ts";

function conOrologio(inizio: Date) {
  let t = inizio.getTime();
  const file = join(mkdtempSync(join(tmpdir(), "jv-agenda-")), "agenda.json");
  const a = new Agenda(file, () => new Date(t));
  return { a, file, vai: (d: Date) => { t = d.getTime(); } };
}

test("promemoria: parte una volta all'ora giusta, aspetta se Jarvis è occupato", () => {
  const { a, file, vai } = conOrologio(new Date(2026, 11, 8, 16, 0));
  expect(() => a.aggiungi({ tipo: "promemoria", azione: "di", testo: "x", quando: "2026-12-08T15:00" })).toThrow(/già passato/);
  expect(() => a.aggiungi({ tipo: "promemoria", azione: "di", testo: "x", quando: "domani" })).toThrow();
  expect(a.aggiungi({ tipo: "promemoria", azione: "di", testo: "Signore, il dentista.", quando: "2026-12-08 17:00" })).toContain("martedì 8/12 alle 17:00");
  expect(a.scadute(true)).toEqual([]);
  vai(new Date(2026, 11, 8, 17, 0, 30));
  expect(a.scadute(false)).toEqual([]);
  expect(a.scadute(true).map((i) => i.testo)).toEqual(["Signore, il dentista."]);
  expect(a.scadute(true)).toEqual([]);
  expect(new Agenda(file).elenco()).toEqual([]);
});

test("abitudine: certi giorni, una volta al giorno; persa da più di mezz'ora non parte", () => {
  const { a, file, vai } = conOrologio(new Date(2026, 11, 8, 20, 0)); // martedì sera
  a.aggiungi({ tipo: "abitudine", azione: "fai", testo: "Riassumi la giornata", ora: "19:00" });
  a.aggiungi({ tipo: "abitudine", azione: "di", testo: "Signore, la palestra.", ora: "7.30", giorni: [1, 3, 9] });
  expect(a.scadute(true)).toEqual([]); // creata dopo le 19: da domani
  vai(new Date(2026, 11, 9, 7, 31)); // mercoledì
  expect(a.scadute(true).map((i) => i.testo)).toEqual(["Signore, la palestra."]);
  vai(new Date(2026, 11, 9, 19, 5));
  expect(a.scadute(true).map((i) => i.testo)).toEqual(["Riassumi la giornata"]);
  expect(a.scadute(true)).toEqual([]);
  vai(new Date(2026, 11, 10, 7, 31)); // giovedì: niente palestra
  expect(a.scadute(true)).toEqual([]);
  vai(new Date(2026, 11, 10, 20, 0)); // computer addormentato alle 19
  expect(a.scadute(true)).toEqual([]);
  vai(new Date(2026, 11, 11, 19, 0));
  expect(a.scadute(true)).toHaveLength(1);

  const elenco = new Agenda(file, () => new Date(2026, 11, 11, 19, 1));
  expect(elenco.testoElenco()).toContain("ogni giorno alle 19:00 faccio: \"Riassumi la giornata\"");
  expect(elenco.testoElenco()).toContain("lunedì, mercoledì alle 07:30 ti dico");
  const id = elenco.elenco()[0]!.id;
  expect(elenco.togli(`[${id}]`)).toContain("Tolto");
  expect(() => elenco.togli("zzz")).toThrow();
});

test("adesso dice giorno, data e ora", () => {
  expect(adesso(new Date(2026, 11, 8, 9, 5))).toBe("martedì 8 dicembre 2026, 09:05 (2026-12-08T09:05)");
});
