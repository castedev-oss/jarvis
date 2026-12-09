import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { classifica } from "./direttore.ts";
import { vistaChiesta, vistaMemoria, vistaSquadre } from "./viste.ts";

test("le viste si chiedono a voce, solo con frasi corte", () => {
  expect(vistaChiesta("mostrami la memoria")).toBe("memoria");
  expect(vistaChiesta("fammi vedere la tua memoria")).toBe("memoria");
  expect(vistaChiesta("mostrami le squadre")).toBe("squadre");
  expect(vistaChiesta("fammi vedere gli agenti")).toBe("squadre");
  expect(vistaChiesta("mostrami il quartier generale")).toBe("squadre");
  expect(vistaChiesta("cerca la memoria ram del mac")).toBeNull();
  expect(vistaChiesta("mostrami quanta memoria usa chrome adesso sul mio computer")).toBeNull();
  expect(classifica("Mostrami la memoria.")).toBe("memoria");
  expect(classifica("mostrami le squadre")).toBe("squadre");
});

test("vista della memoria: numeri, file dal più recente e l'ultimo ricordo", () => {
  const c = mkdtempSync(join(tmpdir(), "jarvis-viste-"));
  mkdirSync(join(c, "memoria"), { recursive: true });
  mkdirSync(join(c, "procedure"), { recursive: true });
  mkdirSync(join(c, "diario"), { recursive: true });
  writeFileSync(join(c, "memoria", "INDICE.md"), "# indice\n");
  writeFileSync(join(c, "memoria", "clienti.md"), "# Clienti\n\nRossi vuole dodici sedie.\n");
  writeFileSync(join(c, "procedure", "fattura.md"), "# Fattura\n1. apri\n2. scrivi\n");
  writeFileSync(join(c, "diario", "2026-12-08.jsonl"), "{}\n");
  const w = vistaMemoria(c, join(c, "diario"));
  const per = (id: string) => w.find((x) => x.id === id) as { dati: Record<string, unknown> } | undefined;
  expect(per("memoria-ricordi")?.dati.valore).toBe("1");
  expect(per("memoria-procedure")?.dati.valore).toBe("1");
  expect(per("memoria-diario")?.dati.valore).toBe("1");
  expect((per("memoria-file")?.dati.righe as string[][]).map((r) => r[0])).toEqual(expect.arrayContaining(["memoria/clienti.md", "procedure/fattura.md"]));
  expect(w.some((x) => x.id === "memoria-ultimo")).toBe(true);
  const vuota = vistaMemoria(mkdtempSync(join(tmpdir(), "jarvis-viste-")), "/nessuna");
  expect(vuota.some((x) => x.id === "memoria-vuota")).toBe(true);
});

test("vista delle squadre: un riquadro per squadra con i membri", () => {
  const w = vistaSquadre([{ id: "vendite", nome: "Vendite", membri: [
    { id: "vendite/anna", nome: "Anna", ruolo: "ads", colore: "#fff", stato: "lavora", coda: 0, compito: "controlla le campagne", passi: [] },
    { id: "vendite/bruno", nome: "Bruno", ruolo: "post", colore: "#fff", stato: "fermo", coda: 1, passi: [] },
  ] }]);
  const s = w.find((x) => x.id === "squadre-vendite") as { dati: { voci: { testo: string; stato: string; nota: string }[] } };
  expect(s.dati.voci[0]).toMatchObject({ testo: "Anna, ads", stato: "in_corso" });
  expect(s.dati.voci[0]!.nota).toContain("controlla le campagne");
  expect(s.dati.voci[1]!.nota).toContain("1 in coda");
  expect(vistaSquadre([])[0]!.id).toBe("squadre-vuote");
});
