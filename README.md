# Jarvis

Assistente vocale open source con un HUD a particelle. Usa l'agente AI che hai già installato sul tuo computer (Claude Code, Codex, Grok, OpenCode) attraverso ACP, l'Agent Client Protocol. Jarvis non tocca mai token o credenziali: lancia solo i CLI ufficiali con cui hai già fatto login.

Stato: fase 0 (scheletro). Non ancora utilizzabile.

## Requisiti

- [Bun](https://bun.sh) 1.3 o più recente
- Rust stabile e i [prerequisiti di Tauri v2](https://v2.tauri.app/start/prerequisites/)
- macOS per ora (overlay trasparente e microfono testati solo lì)

## Avvio

```sh
bun install
bun run dev        # solo server + HUD su http://127.0.0.1:7777
bun run sidecar    # compila il server come eseguibile per Tauri
bun run app        # app Tauri: barra dei menu, overlay, schermo intero
```

## Struttura

```
server/             Bun + TypeScript, 127.0.0.1:7777: http, WebSocket, microfono, client ACP
web/                HUD (pagina web, Three.js), caricata dall'app o da un browser
app/                guscio Tauri v2: icona, scorciatoia, finestre, avvio del server
modello-workspace/  copiato nella cartella di lavoro alla prima esecuzione
```

## Licenza

MIT
