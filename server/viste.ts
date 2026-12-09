// Viste pronte sulla lavagna, chieste a voce senza passare dall'agente:
// "mostrami la memoria" (cosa ricorda Jarvis, con l'entità a forma di cervello) e
// "mostrami le squadre" (il quartier generale: ogni squadra con i suoi membri e cosa fanno).
// Sono widget normali della lavagna, con id che iniziano per "memoria-" o "squadre-".

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import type { InfoSquadra } from "./protocollo.ts";

export type DefWidget = Record<string, unknown>;

/** Comandi a voce per le viste. */
export function vistaChiesta(t: string): "memoria" | "squadre" | null {
  if (t.split(" ").length > 7) return null;
  const apri = /^(mostra|mostrami|fammi vedere|fai vedere|apri|vediamo|voglio vedere|fammi un giro)\b/;
  if (!apri.test(t)) return null;
  if (/\b(memoria|ricordi|cervello)$/.test(t)) return "memoria";
  if (/\b(squadre|squadra|agenti|team|quartier generale|headquarter)$/.test(t)) return "squadre";
  return null;
}

interface FileMemoria { nome: string; righe: number; parole: number; quando: number; testo: string }

function leggiCartella(base: string, cartella: string, out: FileMemoria[], profondita = 0) {
  if (!existsSync(cartella) || profondita > 3) return;
  for (const voce of readdirSync(cartella, { withFileTypes: true })) {
    if (voce.name.startsWith(".")) continue;
    const p = join(cartella, voce.name);
    if (voce.isDirectory()) { leggiCartella(base, p, out, profondita + 1); continue; }
    if (!voce.isFile() || !/\.(md|txt)$/i.test(voce.name)) continue;
    try {
      const st = statSync(p);
      if (st.size > 2_000_000) continue;
      const testo = readFileSync(p, "utf8");
      out.push({ nome: relative(base, p), righe: testo.split("\n").filter((r) => r.trim()).length, parole: testo.split(/\s+/).filter(Boolean).length, quando: st.mtimeMs, testo });
    } catch { /* file sparito o illeggibile */ }
  }
}

function quandoUmano(ms: number, adesso = Date.now()) {
  const g = Math.floor((adesso - ms) / 86_400_000);
  if (g <= 0) return "oggi";
  if (g === 1) return "ieri";
  if (g < 30) return `${g} giorni fa`;
  return new Date(ms).toLocaleDateString("it-IT", { day: "numeric", month: "short", year: "numeric" });
}

/** I widget della memoria: numeri, l'elenco dei file e l'ultimo ricordo. */
export function vistaMemoria(cartella: string, dirDiario: string, adesso = Date.now()): DefWidget[] {
  const ricordi: FileMemoria[] = [];
  leggiCartella(cartella, join(cartella, "memoria"), ricordi);
  const procedure: FileMemoria[] = [];
  leggiCartella(cartella, join(cartella, "procedure"), procedure);
  const veri = ricordi.filter((f) => !/INDICE\.md$/i.test(f.nome));
  const proc = procedure.filter((f) => !/INDICE\.md$/i.test(f.nome));
  const giorni = existsSync(dirDiario) ? readdirSync(dirDiario).filter((f) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)).length : 0;
  const parole = [...veri, ...proc].reduce((s, f) => s + f.parole, 0);
  const tutti = [...veri, ...proc].sort((a, b) => b.quando - a.quando);

  const w: DefWidget[] = [
    { id: "memoria-ricordi", tipo: "numero", titolo: "Ricordi", larghezza: 3, altezza: 1, dati: { valore: String(veri.length), unita: veri.length === 1 ? "file" : "file", nota: "in memoria/" } },
    { id: "memoria-procedure", tipo: "numero", titolo: "Procedure", larghezza: 3, altezza: 1, dati: { valore: String(proc.length), nota: "cose che so fare" } },
    { id: "memoria-diario", tipo: "numero", titolo: "Diario", larghezza: 3, altezza: 1, dati: { valore: String(giorni), unita: giorni === 1 ? "giorno" : "giorni", nota: "di conversazioni" } },
    { id: "memoria-parole", tipo: "numero", titolo: "Parole", larghezza: 3, altezza: 1, dati: { valore: parole >= 10000 ? `${(parole / 1000).toFixed(1)} k` : String(parole), nota: "scritte da me" } },
  ];
  if (tutti.length) {
    w.push({
      id: "memoria-file", tipo: "tabella", titolo: "Cosa ricordo", sottotitolo: "dal più recente", larghezza: 7, altezza: 3,
      dati: { colonne: ["file", "righe", "aggiornato"], righe: tutti.slice(0, 14).map((f) => [f.nome, String(f.righe), quandoUmano(f.quando, adesso)]) },
    });
    const ultimo = tutti[0]!;
    const estratto = ultimo.testo.replace(/^#.*$/gm, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, 600);
    w.push({ id: "memoria-ultimo", tipo: "nota", titolo: `Ultimo: ${ultimo.nome}`, larghezza: 5, altezza: 3, dati: { testo: estratto || "(vuoto)" } });
  } else {
    w.push({ id: "memoria-vuota", tipo: "nota", titolo: "Ancora niente", larghezza: 6, altezza: 2, dati: { testo: "Non ho ancora ricordi. Dimmi \"ricordati che...\" e li scrivo in memoria/; \"ricordati come si fa\" salva una procedura." } });
  }
  return w;
}

const STATO_COMPITO: Record<string, string> = { lavora: "in_corso", permesso: "in_corso", aspetta: "in_corso", in_coda: "da_fare", fermo: "da_fare", errore: "bloccato" };
const STATO_DETTO: Record<string, string> = { lavora: "al lavoro", permesso: "aspetta un permesso", aspetta: "aspetta un collega", in_coda: "in coda", fermo: "libero", errore: "si è fermato" };

/** Il quartier generale: un riquadro per squadra, con ogni membro, il ruolo e cosa sta facendo. */
export function vistaSquadre(squadre: InfoSquadra[]): DefWidget[] {
  if (!squadre.length) {
    return [{ id: "squadre-vuote", tipo: "nota", titolo: "Nessuna squadra", larghezza: 6, altezza: 2, dati: { testo: "Non ci sono ancora squadre. Chiedimi per esempio: \"crea una squadra vendite con uno che controlla le ads e uno che scrive i post\"." } }];
  }
  const membri = squadre.flatMap((s) => s.membri);
  const al = membri.filter((m) => m.stato !== "fermo").length;
  const w: DefWidget[] = [
    { id: "squadre-totale", tipo: "numero", titolo: "Agenti", larghezza: 3, altezza: 1, dati: { valore: String(membri.length), nota: `${squadre.length} ${squadre.length === 1 ? "squadra" : "squadre"}` } },
    { id: "squadre-lavoro", tipo: "numero", titolo: "Al lavoro", larghezza: 3, altezza: 1, dati: { valore: String(al), nota: al ? "adesso" : "tutti liberi" } },
  ];
  const larghezza = squadre.length === 1 ? 12 : squadre.length === 2 ? 6 : 4;
  for (const s of squadre.slice(0, 6)) {
    w.push({
      id: `squadre-${s.id}`.slice(0, 40), tipo: "compiti", titolo: s.nome, sottotitolo: s.obiettivo ? `obiettivo: ${s.obiettivo}` : `${s.membri.length} ${s.membri.length === 1 ? "membro" : "membri"}`, larghezza, altezza: 3,
      dati: {
        voci: s.membri.map((m) => ({
          testo: `${m.nome}, ${m.ruolo}`,
          stato: STATO_COMPITO[m.stato] ?? "da_fare",
          nota: m.compito ? `${STATO_DETTO[m.stato] ?? m.stato}: ${m.compito}` : `${STATO_DETTO[m.stato] ?? m.stato}${m.coda ? `, ${m.coda} in coda` : ""}`,
        })),
      },
    });
  }
  return w;
}
