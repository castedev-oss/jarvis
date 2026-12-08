import { expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Lavagna } from "./lavagna.ts";
import type { Widget } from "./protocollo.ts";

function prova() {
  const radice = mkdtempSync(join(tmpdir(), "jarvis-lavagna-"));
  const cartella = join(radice, "lavoro");
  mkdirSync(cartella);
  writeFileSync(join(cartella, "foto.png"), "x");
  writeFileSync(join(cartella, "note.txt"), "uno\ndue\ntre\n");
  writeFileSync(join(radice, "segreto.txt"), "non si legge");
  symlinkSync(join(radice, "segreto.txt"), join(cartella, "scorciatoia.txt"));
  let ultimo: Widget[] = [];
  const l = new Lavagna(cartella, (w) => { ultimo = w; });
  return { l, ultimo: () => ultimo };
}

test("lavagna: mette, aggiorna con lo stesso id, toglie, pulisce", () => {
  const { l, ultimo } = prova();
  const id = l.metti({ tipo: "barre", titolo: "A", dati: { etichette: ["x", "y"], valori: [1, 2] } });
  expect(ultimo().length).toBe(1);
  expect(ultimo()[0]!.larghezza).toBe(5); // misura di partenza del tipo
  l.metti({ id, tipo: "nota", titolo: "B", dati: { testo: "ciao" } });
  expect(ultimo().length).toBe(1);
  expect(ultimo()[0]!.tipo).toBe("nota");
  expect(l.togli(id)).toBe(true);
  expect(l.pulisci()).toBe(false);
});

test("lavagna: dati sbagliati e tipi sconosciuti vengono rifiutati", () => {
  const { l } = prova();
  expect(() => l.metti({ tipo: "radar", titolo: "x", dati: {} })).toThrow(/tipo sconosciuto/);
  expect(() => l.metti({ tipo: "barre", titolo: "x", dati: {} })).toThrow(/valori/);
  expect(() => l.metti({ tipo: "linee", titolo: "x", dati: { serie: [] } })).toThrow(/serie/);
});

test("lavagna: immagini e file solo dentro la cartella di lavoro", () => {
  const { l, ultimo } = prova();
  const id = l.metti({ tipo: "immagine", titolo: "foto", dati: { percorso: "foto.png" } });
  expect(l.immagine(id)?.tipo).toBe("image/png");
  l.metti({ tipo: "file", titolo: "note", dati: { percorso: "note.txt", righe: 2 } });
  expect(ultimo().at(-1)!.dati.contenuto).toBe("uno\ndue");
  expect(() => l.metti({ tipo: "file", titolo: "x", dati: { percorso: "../segreto.txt" } })).toThrow(/cartella di lavoro/);
  expect(() => l.metti({ tipo: "file", titolo: "x", dati: { percorso: "scorciatoia.txt" } })).toThrow(/dentro la cartella/);
  expect(() => l.metti({ tipo: "file", titolo: "x", dati: { percorso: "/etc/hosts" } })).toThrow();
  expect(() => l.metti({ tipo: "immagine", titolo: "x", dati: { percorso: "note.txt" } })).toThrow(/png/);
});

test("lavagna: uno solo in evidenza", () => {
  const { l, ultimo } = prova();
  l.metti({ id: "a", tipo: "nota", titolo: "a", centro: true, dati: { testo: "a" } });
  l.metti({ id: "b", tipo: "nota", titolo: "b", centro: true, dati: { testo: "b" } });
  expect(ultimo().filter((w) => w.centro).map((w) => w.id)).toEqual(["b"]);
});

test("lavagna: «togli» e «pulisci lo schermo» la svuotano", async () => {
  const { Direttore } = await import("./direttore.ts");
  const { DEFAULT } = await import("./config.ts");
  let pulita = 0;
  const d = new Direttore({
    config: () => structuredClone(DEFAULT), voce: () => ({ dette: [], dici: async () => {}, interrompi() {} }) as never,
    cartella: "/tmp", fileSessioni: "/tmp/jarvis-test-sessioni.json", mcp: () => [], microfono: () => {}, svuotaOrecchie: () => {},
    pulisciLavagna: () => { pulita++; return true; },
  });
  const loc = (d as unknown as { locale: (c: string) => boolean }).locale.bind(d);
  expect(loc("togli")).toBe(true);
  expect(loc("Pulisci lo schermo")).toBe(true);
  expect(loc("togli il sale dalla lista")).toBe(false);
  expect(pulita).toBe(2);
});
