# Jarvis

Assistente vocale open source con un HUD a particelle. Usa l'agente AI che hai già installato sul tuo computer (Claude Code, Codex, Grok o OpenCode) attraverso ACP, l'Agent Client Protocol. Jarvis non tocca mai token o credenziali degli agenti: lancia solo i CLI ufficiali con cui hai già fatto login.

Dici "Jarvis, ..." e lui ascolta, passa il comando all'agente, risponde a voce mentre la risposta arriva e mostra cosa sta facendo. I lavori lunghi li affida a un operaio in background e ti avvisa a voce quando ha finito.

Stato: v1, provata su macOS.

## Requisiti

- [Bun](https://bun.sh) 1.3 o più recente
- Rust stabile e i [prerequisiti di Tauri v2](https://v2.tauri.app/start/prerequisites/)
- Almeno un agente installato, con il login già fatto: Claude Code (`claude`), Codex (`codex`), Grok (`grok`) o OpenCode (`opencode`)
- macOS per ora. Server, orecchie e voce sono multipiattaforma (sherpa-onnx, PvRecorder, PvSpeaker), ma overlay e bundle sono provati solo su Mac.

## Avvio

```sh
bun install
bun run app        # app Tauri: barra dei menu, overlay, schermo intero
bun run app:build  # bundle .app
bun run dev        # solo server + HUD su http://127.0.0.1:7777 (con una casella per scrivere i comandi)
```

Alla prima esecuzione si apre la configurazione guidata:
1. controlla quali agenti hai e se hai fatto il login (e ti dice il comando se manca);
2. propone un profilo adatto al tuo computer (Equilibrato, Il migliore, Leggero, Tutto in locale), o scegli tu ascolto e voce;
3. scarica i modelli con un solo clic: Jarvis non scarica niente da solo;
4. prova il microfono;
5. sceglie il nome, anche a voce ("chiamami Friday").

Si può rifare dalle Impostazioni.

## Come si usa

- "Jarvis" da solo: ascolta per qualche secondo senza bisogno del nome; se resti in silenzio risponde "Sì, signore?".
- "Jarvis, ..." con il comando nella stessa frase.
- ⌥Spazio: come dire il nome. Mentre parla o lavora, lo ferma.
- Schermo intero: menu della barra → Schermo intero, oppure "Jarvis, schermo intero". Esc o "riduciti" per uscire. Con Aspetto "schermo intero" nelle Impostazioni si apre così a ogni comando. In alto la barra di stato (cervello, batteria, microfono e, se scrivi una città nelle Impostazioni, il meteo da Open-Meteo); a sinistra gli operai con i passi del loro piano; a destra la conversazione e le attività.
- Interromperlo: parlagli sopra. Su macOS (con la cancellazione dell'eco) dopo mezzo secondo di voce tace e prende la tua frase come comando nuovo. Ovunque, mentre parla, "stop", "basta", "smetti", "fermo", "aspetta" lo fermano anche senza il nome.
- Lavagna: chiedi numeri, confronti o grafici ("mettimelo in un grafico") e Jarvis li mostra a schermo intero: grafici, tabelle, note, immagini e file della cartella di lavoro. "Togli" o "pulisci lo schermo" per tornare alla sfera.
- Squadre: "crea un team vendite: uno controlla le mie ads, uno scrive i post". I membri restano, ognuno con la sua memoria e la sua finestra di Chrome, e lavorano in parallelo; "chiedi a quello delle ads com'è andata la settimana". Possono passarsi il lavoro. Quanti lavorano insieme (operai compresi) si sceglie nelle Impostazioni.
- Consumi: "quanto ho consumato oggi?". Per Claude e Codex Jarvis sa quanta parte dell'abbonamento hai usato (finestra di 5 ore e settimana) e quando si azzera; per tutti conta token e costo ai prezzi delle API. Nella barra di stato dello schermo intero c'è un indicatore, i dettagli nelle Impostazioni.
- "Aprimelo nel Finder": Jarvis apre il Finder con il file selezionato (solo file della cartella di lavoro).
- "stop", "basta": si ferma e la conversazione finisce (poi serve di nuovo il nome). "Chiuditi", "spegniti", "vai via": tace e sparisce. "Schermo intero", "riduciti", "nasconditi", "apri le impostazioni", "spegni il microfono", "nuova conversazione".
- Su Mac Jarvis non si sente da solo: il microfono usa la cancellazione dell'eco del sistema, come nelle chiamate. Su Windows e Linux per ora meglio le cuffie.
- Permessi: quando l'agente chiede di fare qualcosa, Jarvis lo chiede a voce. Rispondi sì o no.
- Web: "Jarvis, vai su ... e trovami ...". Jarvis usa un suo Chrome (serve Google Chrome installato), separato dal tuo, in una finestra a sinistra, con il suo cursore che si muove; Jarvis resta piccolo in alto a destra. "Chiudi il browser" per chiuderla. Non scrive mai password: l'accesso lo fai tu nella finestra, una volta; il profilo ricorda la sessione. Prima di inviare, pagare, confermare o scaricare chiede a voce.

## Impostazioni

Menu della barra → Impostazioni… (oppure http://127.0.0.1:7777/impostazioni).

- Voce: quella del sistema operativo (nessun download), Kokoro (locale, i campioni si ascoltano prima di scaricare) o ElevenLabs (serve una chiave). Velocità da 0.7 a 1.5.
- Ascolto: Whisper tiny, base, small (consigliato) o turbo. Pausa prima di rispondere (default 1,2 s): quanto silenzio chiude una frase.
- Modelli: elenco con le dimensioni, si scaricano solo con un clic.
- Nome: come si chiama (anche a voce, la prima volta). Cambia anche nelle istruzioni della cartella di lavoro.
- Agente: il cervello (Claude, Codex, Grok, OpenCode), il modello, quanti agenti lavorano insieme, aspetto. Le chiavi di API nell'ambiente vengono tolte prima di avviare l'agente, così si usa sempre l'abbonamento.
- Aspetto dell'HUD: colori degli stati, forma a riposo (la sfera o un tuo logo SVG/PNG della cartella di lavoro, fatto di punti), quanti punti, pannelli a schermo intero sì o no.
- Consumi: abbonamento, token e costo per giorno e per agente.

### Cervelli

| | Login | Note |
|---|---|---|
| Claude | `claude` (abbonamento Pro o Max) | consigliato |
| Codex | `codex login` (ChatGPT) | la cartella di lavoro diventa un repo git |
| Grok | `grok login` | serve il CLI `grok` |
| OpenCode | `opencode auth login` | i suoi modelli (OpenCode Zen, anche gratuiti) o Ollama in locale; mai l'abbonamento Claude. Con Jarvis i comandi nel terminale chiedono sempre il permesso |

Tutto finisce in `.jarvis/config.yaml` nella cartella di lavoro, che si può anche modificare a mano.

### Cartella di lavoro

Gli agenti lavorano solo lì, mai nella home. Di default è `~/jarvis-workspace`; per cambiarla scrivi il percorso nel file `cartella` dei dati dell'app (macOS `~/Library/Application Support/jarvis/`, Windows `%APPDATA%\jarvis\`, Linux `~/.config/jarvis/`) oppure usa la variabile `JARVIS_CARTELLA`.

Dentro: `CLAUDE.md`/`AGENTS.md` (istruzioni dell'agente), `memoria/` (un fatto per file), `progetti/` (il lavoro degli operai), `.jarvis/` (config, sessioni, modelli).

### Chiavi di Jarvis

Solo per servizi di Jarvis, mai per gli agenti. ElevenLabs: `ELEVENLABS_API_KEY` nel file `.env` della cartella dei dati dell'app, o nell'ambiente.

## Struttura

```
server/             Bun + TypeScript, 127.0.0.1:7777
  orecchie/         microfono (PvRecorder), VAD + Whisper (sherpa-onnx), riconoscimento del nome
  voce/             motori (sistema, Kokoro, ElevenLabs), frasi in streaming, altoparlante (PvSpeaker)
  direttore.ts      dal sentito all'agente e ritorno: stati, voce, permessi, comandi locali
  acp.ts            client ACP; agenti.ts: comandi e ambiente ripulito
  operai.ts         agenti in background in progetti/<nome>
  mcp-jarvis.ts     MCP locale per il capo: lancia_task, stato_task, ricorda, consumi, squadre, lavagna, browser
  consumi.ts        token, costo e abbonamento per giorno e per agente
web/                HUD (Three.js) e pagina Impostazioni
app/                guscio Tauri v2: icona, scorciatoia, finestre, avvio del server
modello-workspace/  copiato nella cartella di lavoro alla prima esecuzione
```

## Licenza

MIT. I loghi degli agenti vengono da [Lobe Icons](https://github.com/lobehub/lobe-icons) (MIT) e servono solo a indicare quale agente scegli; i marchi sono dei rispettivi proprietari. Modelli e librerie hanno le loro licenze: sherpa-onnx e PvRecorder/PvSpeaker Apache-2.0, Whisper MIT, Kokoro Apache-2.0, Silero VAD MIT.
