// Server MCP "jarvis", dentro il server: gli strumenti che il capo può usare.
// Trasporto HTTP minimo (risposte JSON, niente SSE) su 127.0.0.1:7777/mcp,
// protetto da un token casuale che conosce solo il capo.
import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { McpServer } from "./acp.ts";

export const TOKEN_MCP = randomBytes(24).toString("hex");

export interface Strumenti {
  lanciaTask(cartella: string, istruzioni: string): Promise<string>;
  statoTask(): string;
  ricorda(fatto: string): string;
  interfaccia(azione: string): string;
  browser(strumento: string, a: Record<string, unknown>): Promise<string>;
  lavagna(azione: "metti" | "togli" | "pulisci", a: Record<string, unknown>): string;
  apri(percorso: string, modo: "mostra" | "apri"): string;
}

const elemento = {
  elemento: { type: "number", description: "Numero dell'elemento, dall'elenco di browser_leggi o browser_apri." },
  testo: { type: "string", description: "In alternativa al numero: il testo visibile del pulsante o del link." },
};

export const STRUMENTI = [
  {
    name: "lavagna_metti",
    description: "Mette un widget sulla lavagna di Jarvis: lo schermo intero, una griglia di 12 colonne per 4 righe, che si apre da sola. Usala quando una risposta ha numeri, confronti, andamenti, elenchi, immagini o file da far vedere: a voce di' solo il succo, i dettagli vanno qui. Scegli tu tipo e misura in base a cosa serve; più widget insieme si dispongono da soli. Con lo stesso id aggiorni un widget già messo. Il widget più importante mettilo con centro=true: va al centro e la sfera si sposta.\n" +
      "Tipi e dati:\n" +
      "- barre: {etichette: [..], valori: [..], unita?, evidenzia?: indice da far risaltare}\n" +
      "- torta: come barre\n" +
      "- linee: {etichette: [..], serie: [{nome, valori: [..]}], unita?} (la prima serie è in evidenza, le altre tratteggiate)\n" +
      "- numero: {valore, unita?, variazione?: es. '+12% da ieri', nota?}\n" +
      "- tabella: {colonne: [..], righe: [[..], ..], evidenzia?: indice della riga}\n" +
      "- nota: {testo} (frasi brevi; **grassetto** e a capo vanno bene)\n" +
      "- immagine: {percorso} di un file nella cartella di lavoro (png, jpg, gif, webp, svg)\n" +
      "- file: {percorso, righe?: quante (max 80), evidenzia?: [testi delle righe da accendere]}\n" +
      "- html: {html} libero, per quello che gli altri tipi non fanno. Gira isolato: niente rete, niente file esterni; CSS e JS solo inline. Sfondo scuro (#07080A), testo #E7E9EE, accento #5EEAD4, font di sistema.",
    inputSchema: {
      type: "object",
      properties: {
        tipo: { type: "string", enum: ["barre", "linee", "torta", "numero", "tabella", "nota", "immagine", "file", "html"] },
        titolo: { type: "string" },
        sottotitolo: { type: "string", description: "Piccolo, a destra del titolo: unità, fonte, periodo." },
        dati: { type: "object", description: "Dipende dal tipo: vedi la descrizione dello strumento." },
        larghezza: { type: "number", description: "Colonne su 12 (2..12). Se manca, una misura adatta al tipo." },
        altezza: { type: "number", description: "Righe su 4 (1..4)." },
        id: { type: "string", description: "Per aggiornare o togliere il widget dopo. Se manca, lo sceglie Jarvis." },
        centro: { type: "boolean", description: "In evidenza: va al centro, grande, e gli altri gli stanno intorno. Un widget da solo sta sempre al centro." },
      },
      required: ["tipo", "titolo", "dati"],
    },
  },
  {
    name: "lavagna_togli",
    description: "Toglie un widget dalla lavagna.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
  },
  {
    name: "lavagna_pulisci",
    description: "Toglie tutti i widget: lo schermo intero torna alla sfera. L'utente può anche dire «togli» o «pulisci lo schermo».",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "lancia_task",
    description: "Affida un lavoro lungo a un operaio (un altro agente in background) in una cartella di progetto. Usalo per costruire, modificare o analizzare progetti: tu rispondi subito all'utente, l'operaio lavora e alla fine il risultato viene annunciato a voce.",
    inputSchema: {
      type: "object",
      properties: {
        cartella: { type: "string", description: "Nome del progetto, es. 'pizzeria'. Diventa progetti/<nome> nella cartella di lavoro." },
        istruzioni: { type: "string", description: "Cosa deve fare l'operaio, in modo completo: lui non vede questa conversazione." },
      },
      required: ["cartella", "istruzioni"],
    },
  },
  {
    name: "stato_task",
    description: "Elenca gli operai e a che punto sono.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "ricorda",
    description: "Salva un fatto importante sull'utente nella memoria a lungo termine (preferenze, progetti, persone).",
    inputSchema: {
      type: "object",
      properties: { fatto: { type: "string", description: "Il fatto, in una frase." } },
      required: ["fatto"],
    },
  },
  {
    name: "apri_sul_computer",
    description: "Apre sul computer dell'utente un file o una cartella della cartella di lavoro. Usalo quando l'utente chiede di aprire, mostrare o trovare un file \"nel Finder\" o \"sul computer\": lo fa Jarvis, è permesso, non rifiutare. modo 'mostra' (predefinito) apre il Finder con il file selezionato; 'apri' lo apre con l'app predefinita (solo documenti: md, txt, pdf, immagini, csv, office...). Una cartella si apre nel Finder. Solo percorsi dentro la cartella di lavoro.",
    inputSchema: {
      type: "object",
      properties: {
        percorso: { type: "string", description: "Percorso relativo alla cartella di lavoro (es. progetti/opsent/idee.md) o assoluto dentro di essa." },
        modo: { type: "string", enum: ["mostra", "apri"] },
      },
      required: ["percorso"],
    },
  },
  {
    name: "interfaccia",
    description: "Mostra o nasconde l'interfaccia di Jarvis (cioè la tua). 'impostazioni' apre le impostazioni di Jarvis: voce, velocità, pausa, modelli, agente. Quando l'utente dice \"le impostazioni\" senza specificare intende queste, non quelle del computer: non aprire mai le impostazioni del sistema.",
    inputSchema: {
      type: "object",
      properties: { azione: { type: "string", enum: ["impostazioni", "schermo_intero", "overlay", "nascondi"] } },
      required: ["azione"],
    },
  },
  {
    name: "browser_apri",
    description: "Apre una pagina nel browser di Jarvis: una finestra di Chrome che l'utente vede, con il cursore di Jarvis che si muove. Usalo quando l'utente vuole vedere qualcosa sul web o fare qualcosa su un sito (\"cerca su Google\", \"vai su...\", \"fammi vedere\"). Accetta un indirizzo o delle parole da cercare (le parole vanno su DuckDuckGo: Google blocca i browser automatici). Se un sito mostra un controllo anti-robot (captcha), non provare mai ad aggirarlo: chiedi all'utente di risolverlo lui nella finestra, o usa un'altra fonte. Restituisce testo ed elementi della pagina.",
    inputSchema: { type: "object", properties: { indirizzo: { type: "string", description: "es. 'fiscozen.it' oppure 'chi è Elon Musk'" } }, required: ["indirizzo"] },
  },
  {
    name: "browser_leggi",
    description: "Rilegge la pagina aperta nel browser di Jarvis: testo ed elementi numerati su cui agire.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "browser_clicca",
    description: "Clicca un elemento della pagina (il cursore di Jarvis ci va sopra, lo si vede). Per inviare, pagare, confermare o cancellare Jarvis chiede prima il permesso a voce.",
    inputSchema: { type: "object", properties: elemento },
  },
  {
    name: "browser_scrivi",
    description: "Scrive in un campo della pagina, lettera per lettera. Mai password o dati di pagamento: per l'accesso chiedi all'utente di farlo lui nella finestra di Jarvis.",
    inputSchema: {
      type: "object",
      properties: { elemento: elemento.elemento, testo: { type: "string" }, invio: { type: "boolean", description: "Premi Invio dopo (es. per cercare)." } },
      required: ["elemento", "testo"],
    },
  },
  {
    name: "browser_chiudi",
    description: "Chiude il browser di Jarvis quando l'utente ha finito con il web.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "browser_scarica",
    description: "Scarica un file cliccando l'elemento, dopo il permesso a voce. Il file finisce in download/ nella cartella di lavoro.",
    inputSchema: { type: "object", properties: elemento },
  },
];

export function serverMcp(url: string): McpServer {
  return { type: "http", name: "jarvis", url, headers: [{ name: "Authorization", value: `Bearer ${TOKEN_MCP}` }] };
}

type Rpc = { jsonrpc: "2.0"; id?: string | number; method: string; params?: Record<string, unknown> };

export async function gestisciMcp(req: Request, s: Strumenti): Promise<Response> {
  if (req.headers.get("authorization") !== `Bearer ${TOKEN_MCP}`) return new Response("non autorizzato", { status: 401 });
  if (req.headers.get("origin")) return new Response("origine non ammessa", { status: 403 });
  if (req.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });

  const corpo = (await req.json()) as Rpc | Rpc[];
  const lista = Array.isArray(corpo) ? corpo : [corpo];
  const risposte = [];
  for (const m of lista) {
    if (m.id === undefined) continue; // notifiche (es. notifications/initialized)
    try {
      risposte.push({ jsonrpc: "2.0", id: m.id, result: await esegui(m, s) });
    } catch (e) {
      risposte.push({ jsonrpc: "2.0", id: m.id, error: { code: -32603, message: String(e instanceof Error ? e.message : e) } });
    }
  }
  if (!risposte.length) return new Response(null, { status: 202 });
  return Response.json(Array.isArray(corpo) ? risposte : risposte[0]);
}

async function esegui(m: Rpc, s: Strumenti) {
  switch (m.method) {
    case "initialize":
      return {
        protocolVersion: (m.params?.protocolVersion as string) ?? "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "jarvis", version: "0.1.0" },
      };
    case "ping":
      return {};
    case "tools/list":
      return { tools: STRUMENTI };
    case "tools/call": {
      const nome = m.params?.name as string;
      const a = (m.params?.arguments ?? {}) as Record<string, unknown>;
      const testo = (t: string, errore = false) => ({ content: [{ type: "text", text: t }], isError: errore });
      try {
        if (nome === "lancia_task") return testo(await s.lanciaTask(String(a.cartella ?? ""), String(a.istruzioni ?? "")));
        if (nome === "stato_task") return testo(s.statoTask());
        if (nome === "ricorda") return testo(s.ricorda(String(a.fatto ?? "")));
        if (nome === "apri_sul_computer") return testo(s.apri(String(a.percorso ?? ""), a.modo === "apri" ? "apri" : "mostra"));
        if (nome === "interfaccia") return testo(s.interfaccia(String(a.azione ?? "")));
        if (nome.startsWith("browser_")) return testo(await s.browser(nome.slice(8), a));
        if (nome === "lavagna_metti" || nome === "lavagna_togli" || nome === "lavagna_pulisci") return testo(s.lavagna(nome.slice(8) as "metti", a));
        return testo(`strumento sconosciuto: ${nome}`, true);
      } catch (e) {
        return testo(String(e instanceof Error ? e.message : e), true);
      }
    }
    default:
      throw new Error(`metodo non supportato: ${m.method}`);
  }
}

/** Memoria a lungo termine: un fatto per file, più l'indice. */
export function salvaRicordo(cartellaMemoria: string, fatto: string) {
  const f = fatto.trim();
  if (!f) throw new Error("fatto vuoto");
  mkdirSync(cartellaMemoria, { recursive: true });
  const data = new Date().toISOString().slice(0, 10);
  const slug = f.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "fatto";
  let nome = `${data}-${slug}.md`;
  for (let i = 2; existsSync(join(cartellaMemoria, nome)); i++) nome = `${data}-${slug}-${i}.md`;
  writeFileSync(join(cartellaMemoria, nome), `${f}\n`);
  const indice = join(cartellaMemoria, "INDICE.md");
  if (!existsSync(indice)) writeFileSync(indice, "# Memoria\n\nUn fatto per file. Questo indice elenca i file.\n");
  appendFileSync(indice, `- [${f.slice(0, 80)}](${nome})\n`);
  return `Ricordato in memoria/${nome}`;
}
