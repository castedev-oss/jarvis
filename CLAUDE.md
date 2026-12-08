# Jarvis: istruzioni per agenti di codice

Assistente vocale open source. L'utente parla, il server ascolta in locale, passa il comando a un agente AI via ACP, risponde a voce e mostra un HUD.

## Build e comandi

- `bun install`: dipendenze di tutto il monorepo (workspaces Bun).
- `bun run dev`: server con ricarica, serve l'HUD su http://127.0.0.1:7777.
- `bun run typecheck`: TypeScript di server e web.
- `bun run sidecar`: `bun build --compile` del server in `app/src-tauri/binaries/jarvis-server-<target>`, più le risorse native in `app/src-tauri/risorse/` (ignorata da git).
- `bun run app`: app Tauri in sviluppo (compila anche il sidecar).
- `bun run app:build`: bundle `.app`.
- `bun run test`: test del server (`bun test`).
- `bun run test:acp <claude|codex> <cartella>`: prova ACP minima, manda "ciao" all'agente e stampa lo streaming. La cartella deve essere dedicata (per Codex, una cartella git).

## Architettura

- `server/` (Bun, TypeScript): il direttore d'orchestra. HTTP + WebSocket su `127.0.0.1:7777`, orecchie, voce, client ACP verso gli agenti (processi figli), MCP locale. Non pensa: sposta testo e audio.
- `web/`: HUD (`index.html`, servito su `/`, `/overlay`, `/schermo`) e Impostazioni (`impostazioni.html`: menu a sinistra che segue la sezione, righe con testo e controllo, stessi colori e loghi della configurazione guidata). Pagine web pure, si sviluppano anche in un browser normale.
- `app/`: guscio Tauri v2 (Rust). Avvia il server come sidecar, icona nella barra dei menu, scorciatoia globale, finestre overlay, schermo intero e impostazioni. Le finestre caricano le pagine dal server.
- `modello-workspace/`: istruzioni e memoria iniziali dell'agente, copiate nella cartella di lavoro dell'utente.

Flusso: microfono -> VAD (Silero) -> Whisper -> nome riconosciuto (`orecchie/nome.ts`) -> `direttore.ts` -> capo via ACP -> testo in streaming -> frasi (`voce/frasi.ts`) -> motore della voce -> altoparlante, con stato, sottotitoli e analisi audio verso l'HUD.

Comandi che Jarvis fa da solo (`Direttore.locale`): stop, congedo, schermo intero, impostazioni, microfono, browser. "Chiuditi" detto da solo si riconosce anche spezzato dal trascrittore ("chiodi ti", "chiude ti", "QDT": `congedoSentitoMale`), e valgono anche "chiudi" ed "esci" da soli.

Messaggi WebSocket: tutti i tipi stanno in `server/protocollo.ts` (`Messaggio` server -> pagine, `Comando` pagine -> server); `web/tipi.ts` li reimporta. I tempi di `frase` sono in millisecondi.

Orecchie (`server/orecchie/`): PvRecorder (N-API, Apache-2.0) in un Worker, perché la lettura è bloccante; acceso/spento con un flag condiviso (`Atomics`). Il `.node` è richiesto con percorsi letterali così `bun build --compile` lo include; il worker è un entrypoint a parte. VAD e Whisper con sherpa-onnx in modalità asincrona. Su macOS il permesso del microfono va all'app (Info.plist), il sidecar lo eredita.

sherpa-onnx (`server/nativo/sherpa.ts`): versione fissata a 1.13.x (la 2.x ha tolto espeak-ng, che serve a Kokoro per l'italiano). L'addon carica due librerie dinamiche accanto a sé, quindi non entra nell'eseguibile: `bun run sidecar` copia il pacchetto della piattaforma in `app/src-tauri/risorse/nativo/` (bundle.resources) e il guscio passa `JARVIS_NATIVO`, `JARVIS_RISORSE`, `JARVIS_MODELLO_WORKSPACE`.

Modelli (`server/modelli.ts`): catalogo con dimensioni, scaricati in `.jarvis/modelli/` solo quando l'utente clicca nelle Impostazioni. Mai download automatici. I campioni delle voci (Kokoro, Supertonic, Qwen) stanno in `web/campioni/` (generati con `server/scripts/campioni.ts`).

Eco (`server/nativo/voceio.ts`): su macOS microfono e voce passano da `jarvis-audio` (Swift, `server/nativo/mac/`), che usa il voice processing del sistema: la voce di Jarvis viene tolta dal microfono. Deve fare anche la riproduzione, perché il sistema toglie solo quello che passa dal suo motore. In sviluppo si compila da solo con `swiftc`; nell'app lo compila `bun run sidecar`. Se manca o non parte si torna a PvRecorder e PvSpeaker. `JARVIS_AEC=0` lo spegne; `server/prove/eco.ts` misura quanto toglie. In più, le frasi registrate sopra la voce di Jarvis valgono solo con il nome o una parola di stop. Con la cancellazione dell'eco, se il VAD sente l'utente per 600 ms mentre Jarvis parla, è un'interruzione (`Direttore.voceUtente`): Jarvis tace, ferma il turno e la frase successiva vale come comando.

Parlato del capo: `istruzioniVoce` (in `direttore.ts`) va nel system prompt di Claude via `_meta.systemPrompt.append` (lingua della config, niente commenti tra uno strumento e l'altro). Vale anche con un CLAUDE.md vecchio nella cartella di lavoro, che Jarvis non sovrascrive.

Voce (`server/voce/`): cinque motori (sistema operativo, Kokoro, Supertonic, Qwen, ElevenLabs), velocità globale 0.7..1.5, audio suonato nel server con PvSpeaker. Kokoro e Supertonic girano con sherpa-onnx ovunque. Le frasi di cortesia sono preparate in anticipo per coprire l'attesa del primo testo (non per Qwen, che parte subito).

Voce Qwen (`server/voce/qwen.ts`, `qwen.py`): Qwen3-TTS in Python, installato solo dal clic in `.jarvis/modelli/qwen` con uv (Python, librerie, cache e modello restano lì; niente di sistema). Due modelli: `qwen-voci` (Aiden, Serena, Uncle_Fu...) e `qwen-descritta` (la voce nasce da una descrizione a parole, non è la copia di nessuno). Un processo sempre acceso con il modello caricato, JSON su stdin e stdout; su Mac con Apple Silicon usa MLX ed è in streaming (primo pezzo in circa 0,3 s), su Linux, Windows e Mac Intel usa PyTorch (`--torch-backend auto`: CUDA se c'è una NVIDIA) e la frase esce intera. I motori in streaming hanno `flusso`: `Voce.diciAPezzi` suona ogni pezzo appena esce; il primo messaggio `frase` porta le parole stimate, gli altri hanno `segue` (`web/seguito.ts` allunga la frase nell'HUD) e l'ultimo, vuoto, corregge i tempi delle parole.

ACP: `server/acp.ts` avvia l'agente (`server/agenti.ts`: `npx @agentclientprotocol/claude-agent-acp`, `npx @agentclientprotocol/codex-acp`, `grok agent stdio`, `opencode acp`) con l'ambiente ripulito (tutte le `*_API_KEY` e le variabili dei fornitori). OpenCode riceve `OPENCODE_CONFIG_CONTENT`: i comandi normali partono da soli, quelli in `COMANDI_RISCHIOSI` (cancellare, spostare, permessi, push, installare, scaricare) e tutto quello fuori dalla cartella passano dal permesso a voce. Solo Claude ha il system prompt in `_meta`; agli altri le istruzioni della voce vanno in testa al primo prompt della sessione. Il modello (`modello` nella config) si sceglie con `session/set_config_option` tra quelli che l'agente offre. Il capo ha una sessione sempre aperta, ripresa da `.jarvis/sessioni.json`, con il server MCP `jarvis` (HTTP su `/mcp`, token casuale, niente Origin) che offre `lancia_task`, `stato_task`, `ricorda`, `apri_sul_computer` (`server/apri.ts`: Finder con il file selezionato, o l'app predefinita solo per documenti; solo dentro la cartella di lavoro, mai programmi o script). Gli operai (`server/operai.ts`) sono altre sessioni ACP in `progetti/<nome>`. I permessi chiesti dagli agenti passano da `Direttore.permesso`: uno alla volta, a voce, sì o no (anche scritto); "sì, sempre" sceglie `allow_always` se l'agente lo offre, così per quel comando non chiede più nella sessione. Mentre aspetta la risposta le orecchie tengono anche i pezzi da 0.15 s (un "sì" è corto), altrimenti da 0.3 s.

Browser di Jarvis (`server/browser/`): Chrome installato guidato con `playwright-core`, profilo in `datiApp()/browser` (fuori dalla cartella di lavoro: gli agenti non leggono cookie e accessi). È una finestra vera di Chrome, messa a sinistra dell'overlay: quando si apre lo schermo intero si chiude e Jarvis passa all'overlay in alto a destra, che poi se ne va come al solito. `strato.ts` è iniettato in ogni pagina: cursore con il nome, fumetto, evidenziazione, onda. Strumenti MCP `browser_*`: mai password (l'accesso lo fa l'utente nella finestra), permesso a voce prima di inviare, pagare, confermare, cancellare o scaricare. Mai aggirare captcha o controlli anti-robot.

Lavagna (`server/lavagna.ts`, `web/lavagna.ts`): i widget che il capo mette sullo schermo intero con `lavagna_metti` / `lavagna_togli` / `lavagna_pulisci` (barre, linee, torta, numero, tabella, nota, immagine, file, html). Righe piene da 12 colonne (`impagina` in `web/lavagna.ts`): niente buchi, ogni riga si allarga fino al bordo; le righe di solo testo sono alte quanto il contenuto, quelle con grafici si prendono lo spazio. Un widget da solo sta al centro, quello con `centro` in mezzo alla prima riga; la sfera sale piccola in alto. Nelle note una riga tutta in grassetto diventa etichetta (con ":") o titoletto numerato. Immagini e file solo dalla cartella di lavoro (realpath, niente link che escono), servite da `/lavagna/immagine/<id>`. L'html libero gira in un iframe `sandbox="allow-scripts"` senza `allow-same-origin` e con una CSP senza rete: non tocca l'HUD né il WebSocket. "Togli" e "pulisci lo schermo" la svuotano. La pagina di sviluppo ha pulsanti con widget finti (e operai finti).

Consumi (`server/consumi.ts`): dopo ogni turno l'agente dice token (`PromptResponse.usage`) e costo di sessione (`usage_update`); Claude manda anche l'uso dell'abbonamento in `_meta["_claude/rateLimit"]`, per Codex si legge solo il file della propria sessione in `~/.codex/sessions/.../rollout-*-<sessione>.jsonl` (`rate_limits`). Per giorno e per agente in `.jarvis/consumi.json` (30 giorni), messaggio `consumi` all'HUD, strumento MCP `consumi` per il capo.

Configurazione guidata (`server/benvenuto.ts`, `web/benvenuto.*`, finestra `benvenuto` del guscio da 1100 × 700): si apre al primo avvio o quando mancano i modelli dell'ascolto, al posto delle Impostazioni. Prova ogni agente avviandolo via ACP e aprendo una sessione senza messaggi (pronto, login, non installato: niente token, niente file di credenziali); dalla stessa sessione prende i modelli che l'agente offre (`StatoCervello.modelli`), così sotto l'agente scelto si sceglie anche il modello (vuoto: quello predefinito dell'agente). Nelle Impostazioni il modello è un elenco dello stesso tipo, dal capo acceso (`Direttore.modelli`, con l'agente da cui viene); cambiare agente riporta il modello al predefinito. Poi legge il computer (`macchina`: processore, memoria, spazio libero, Ollama, scheda NVIDIA) e propone i profili (`profili`, `consigliato`): Equilibrato con Kokoro, Il migliore con Qwen dove va veloce (Mac Apple Silicon o NVIDIA, altrimenti Kokoro), Leggero con Supertonic. In "personalizza" le voci vengono da `vociBenvenuto`. Il download parte solo dal clic, un modello alla volta con il comando `scarica`. All'ultimo passo chiede il nome anche a voce (`benvenuto-nome` -> `chiediNome`); alla fine la domanda si chiude (`smettiDiChiedereNome`), e il nome di adesso sentito male ("Gervis") vale come "resto così". Finché una pagina della configurazione è collegata, il server non apre overlay né schermo intero (`inBenvenuto` in `guscio.ts`): la risposta si legge nella pagina. `/benvenuto#microfono` apre direttamente un passo (sviluppo). Le sfere sono in Canvas 2D (`web/scena/sfere2d.ts`), disegnate solo nel passo visibile.

Nome (`server/config.ts`, `direttore.ts`): senza configurazione guidata (`JARVIS_CHIEDI_NOME=1`) Jarvis si presenta e chiede come chiamarsi (`chiediNome`, `estraiNome`). Cambiare nome aggiorna CLAUDE.md e AGENTS.md della cartella di lavoro e le squadre, e riavvia il capo.

Aspetto dell'HUD (`server/aspetto.ts`): `hud` nella config con colori per stato, `forma_riposo` (sfera o logo), `logo` (SVG o PNG dentro la cartella di lavoro, servito da `/hud/logo` e caricato come immagine, quindi senza script), `pannelli`, `densita`. Messaggio `aspetto`; nell'HUD `applicaColori` e `Entita.formaRiposo` (il logo campionato in punti come le icone).

Barra di stato (`server/sistema.ts`): icone SVG a linea nell'HUD, niente emoji. Messaggio `sistema` ogni minuto (cervello, eco, batteria da `pmset` o `/sys/class/power_supply`, meteo). Il meteo chiede a Open-Meteo, senza chiave, solo se `meteo` nella config ha una città; ogni 15 minuti al massimo. Gli operai mandano anche i nomi dei passi del piano (`nomiPassi`) e l'ora di partenza; la conversazione nell'HUD si costruisce dai `sentito` con `comando` e dalle `frase` quando partono.

Squadre (`server/squadre.ts`): agenti stabili con un ruolo, creati dal capo con `squadra_crea` ("un team vendite: uno controlla le ads, uno scrive"). Ogni membro ha la cartella `squadre/<squadra>/<membro>/` (CLAUDE.md e AGENTS.md con il ruolo, `memoria.md`) e una sessione ripresa a ogni compito (`.jarvis/squadre.json`, con firma come il capo); quando non lavora non gira nessun processo. `squadra_assegna` mette un compito in coda al membro; partono finché c'è posto nel limite `operai_max`, che vale per operai e membri insieme (chi aspetta un collega non conta). Ogni membro ha il suo token MCP: `gestisciMcp` sa chi chiama e gli dà solo `STRUMENTI_MEMBRO` (browser nella sua finestra, lavagna senza prendere lo schermo, `ricorda` nella sua memoria, `passa_a_collega` anche aspettando il risultato). `squadra_togli` sposta le cartelle in `squadre/.archivio`, non cancella. Nell'HUD le squadre stanno nel pannello di sinistra sopra gli operai.

Browser con più finestre: un solo Chrome (un profilo, gli accessi valgono per tutti), una finestra per chi lo usa (`CAPO` o l'id del membro), aperta con `Target.createTarget` e `newWindow`; ognuna ha il cursore con il nome e il colore di chi la guida, e lo spazio a sinistra dell'overlay si divide tra le finestre aperte. Solo la finestra del capo tiene Jarvis in overlay; le schede aperte da un link vanno a chi guidava la pagina.

Canale con il guscio (`server/guscio.ts`): guscio -> server righe JSON sullo stdin (`mic`, `scorciatoia`, `vista`, `area`); server -> guscio righe `@@jarvis {json}` sullo stdout (`mostra` overlay/schermo/impostazioni/nessuna/overlay-via, `mic`). Il server esce quando lo stdin si chiude. Monitor di Jarvis: quello del puntatore quando Jarvis compare; overlay, schermo intero e browser vanno lì (`area` dice al server dove mettere Chrome).

Registro: nell'app tutto l'output del server va anche in `jarvis.log` nei dati dell'app (su macOS `~/Library/Application Support/jarvis/`), con le frasi scartate e il perché (eco, sopra la voce, HUD nascosto).

Debug: `JARVIS_DEBUG=1` stampa gli aggiornamenti ACP; `JARVIS_MIC=0` parte col microfono spento; `JARVIS_CARTELLA` sceglie la cartella di lavoro; la pagina `/` ha pulsanti degli stati e una casella per scrivere i comandi.

## Regole del codice

- Il server ascolta solo su `127.0.0.1`. Mai `0.0.0.0`, mai altre interfacce.
- Il WebSocket accetta solo l'Origin dell'HUD (`http://127.0.0.1:7777`) o client locali senza Origin: un sito aperto nel browser non deve poter comandare Jarvis.
- Le orecchie e la voce stanno nel server, non nella pagina: la pagina non chiede mai il microfono e non suona audio.
- Nessun modello si scarica da solo: lo sceglie l'utente nelle Impostazioni.
- Niente chiavi, token o credenziali nel codice o nei file del repo. Niente `.env` nel repo.
- Jarvis non legge mai le credenziali degli agenti. Lancia solo i CLI ufficiali. Prima di avviare un agente, toglie dall'ambiente del figlio le variabili che forzerebbero le API a pagamento: `ANTHROPIC_*` (Claude), `OPENAI_API_KEY` e `CODEX_API_KEY` (Codex), `XAI_API_KEY` (Grok).
- Gli agenti lavorano solo nella cartella di lavoro configurata, mai nella home.
- Nessuna grafica di film né voci clonate. I loghi degli agenti (Claude, Codex, OpenCode, Grok) si usano solo per indicare quale agente si sceglie, monocromatici, da `web/loghi.ts` (Lobe Icons, MIT); tutte le altre icone e forme sono nostre.
- HUD: cambi di forma lenti (circa 1 secondo); grafica ferma quando nascosta, leggera a riposo.
- TypeScript stretto. Nomi e testi del dominio in italiano, come nel resto del codice.
