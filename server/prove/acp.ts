// Prova ACP minima: avvia l'agente, apre una sessione nella cartella data, manda "ciao"
// e stampa lo streaming.  Uso: bun server/prove/acp.ts <claude|codex> <cartella>
import { conAgente } from "../acp.ts";
import { ambientePulito, type Cervello } from "../agenti.ts";

const cervello = (process.argv[2] ?? "claude") as Cervello;
const cartella = process.argv[3];
if (!cartella || !["claude", "codex"].includes(cervello)) {
  console.error("uso: bun server/prove/acp.ts <claude|codex> <cartella>");
  process.exit(2);
}

const { tolte } = ambientePulito();
console.log(`[prova] cervello: ${cervello}`);
console.log(`[prova] variabili tolte dall'ambiente del figlio: ${tolte.length ? tolte.join(", ") : "nessuna"}`);

const t0 = performance.now();
let primo = 0;
const scrivi = (s: string) => process.stdout.write(s);

const testo = await conAgente(
  {
    cervello,
    cartella,
    log: (r) => console.error(`[agente] ${r}`),
    aggiornamento: (u) => {
      switch (u.sessionUpdate) {
        case "agent_message_chunk":
          if (u.content.type === "text") {
            if (!primo) { primo = performance.now(); scrivi(`[prova] primo testo dopo ${((primo - t0) / 1000).toFixed(1)} s\n> `); }
            scrivi(u.content.text);
          }
          break;
        case "agent_thought_chunk": break;
        case "tool_call": console.log(`\n[strumento] ${u.kind ?? ""} ${u.title}`); break;
        default: console.log(`\n[aggiornamento] ${u.sessionUpdate}`);
      }
    },
  },
  async ({ prompt }) => prompt("ciao"),
);

console.log(`\n[prova] fine in ${((performance.now() - t0) / 1000).toFixed(1)} s, ${testo.length} caratteri`);
process.exit(0);
