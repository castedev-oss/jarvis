# Jarvis: istruzioni per agenti di codice

Assistente vocale open source. L'utente parla, il server ascolta in locale, passa il comando a un agente AI via ACP, risponde a voce e mostra un HUD.

## Build e comandi

- `bun install`: dipendenze di tutto il monorepo (workspaces Bun).
- `bun run dev`: server con ricarica, serve l'HUD su http://127.0.0.1:7777.
- `bun run typecheck`: TypeScript di server e web.
- `bun run sidecar`: `bun build --compile` del server in `app/src-tauri/binaries/jarvis-server-<target>`.
- `bun run app`: app Tauri in sviluppo (compila anche il sidecar).
- `bun run app:build`: bundle `.app`.
- `bun run test`: test del server (`bun test`).
- `bun run test:acp <claude|codex> <cartella>`: prova ACP minima, manda "ciao" all'agente e stampa lo streaming. La cartella deve essere dedicata (per Codex, una cartella git).

## Architettura

- `server/` (Bun, TypeScript): il direttore d'orchestra. HTTP + WebSocket su `127.0.0.1:7777`, cattura del microfono, client ACP verso gli agenti (processi figli). Non pensa: sposta testo e audio.
- `web/`: l'HUD, pagina web pura. Riceve stati e volumi dal server via WebSocket. Si sviluppa anche in un browser normale.
- `app/`: guscio Tauri v2 (Rust). Avvia il server come sidecar, gestisce icona nella barra dei menu, scorciatoia globale, finestra overlay e finestra a schermo intero. Le finestre caricano l'HUD dal server.
- `modello-workspace/`: istruzioni e memoria iniziali dell'agente, copiate nella cartella di lavoro dell'utente.

Flusso: microfono (server) -> VAD + Whisper -> nome riconosciuto -> agente via ACP -> risposta in streaming -> voce + HUD.

Messaggi WebSocket (server -> HUD), JSON:
- `{ "t": "stato", "stato": "riposo" | "ascolto" | "ragiona" | "cerca" | "terminale" | "file" | "web" | "permesso" | "parla" | "errore", "etichetta"?: string }`
- `{ "t": "volume", "v": number }` (0..1, circa 30 al secondo)
- `{ "t": "mic", "acceso": boolean }`

Microfono: `server/orecchie/` usa PvRecorder (binding nativo N-API, Apache-2.0, binari già compilati, 16 kHz mono Int16) dentro un Worker, perché la lettura è bloccante. Acceso/spento con un flag condiviso (`Atomics`). Il `.node` è richiesto con percorsi letterali così `bun build --compile` lo include; il worker è un entrypoint a parte nella compilazione. Su macOS il permesso del microfono va all'app (Info.plist con `NSMicrophoneUsageDescription`), il sidecar lo eredita.

ACP: `server/acp.ts` avvia l'agente (`server/agenti.ts`: `npx @agentclientprotocol/claude-agent-acp` o `npx @agentclientprotocol/codex-acp`) con l'ambiente ripulito, fa `initialize`, apre una sessione nella cartella di lavoro e legge gli aggiornamenti in streaming. I permessi per ora vengono rifiutati.

Comandi dal guscio al server: righe JSON sullo stdin del sidecar (`{"t":"mic","acceso":false}`, `{"t":"scorciatoia"}`, `{"t":"vista",...}`). Il server esce quando lo stdin si chiude.

## Regole del codice

- Il server ascolta solo su `127.0.0.1`. Mai `0.0.0.0`, mai altre interfacce.
- Il WebSocket accetta solo l'Origin dell'HUD (`http://127.0.0.1:7777`) o client locali senza Origin: un sito aperto nel browser non deve poter comandare Jarvis.
- Le orecchie stanno nel server, non nella pagina: la pagina non chiede mai il microfono.
- Niente chiavi, token o credenziali nel codice o nei file del repo. Niente `.env` nel repo.
- Jarvis non legge mai le credenziali degli agenti. Lancia solo i CLI ufficiali. Prima di avviare un agente, toglie dall'ambiente del figlio le variabili che forzerebbero le API a pagamento: `ANTHROPIC_*` (Claude), `OPENAI_API_KEY` e `CODEX_API_KEY` (Codex), `XAI_API_KEY` (Grok).
- Gli agenti lavorano solo nella cartella di lavoro configurata, mai nella home.
- Nessun asset di terzi protetto (loghi, grafica di film, voci clonate). Icone e forme sono nostre.
- HUD: cambi di forma lenti (circa 1 secondo); grafica ferma quando nascosta, leggera a riposo.
- TypeScript stretto. Nomi e testi del dominio in italiano, come nel resto del codice.
