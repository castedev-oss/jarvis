// Server Jarvis: serve l'HUD e un WebSocket. Solo su 127.0.0.1, mai su altre interfacce.
import hud from "../web/index.html";
import { collega, invia, istantanea, STATI, type Stato } from "./bus.ts";
import { ascoltaGuscio } from "./guscio.ts";

const HOST = "127.0.0.1";
const PORTA = 7777;
const sviluppo = process.env.NODE_ENV !== "production";

// Un sito qualsiasi aperto nel browser può aprire un WebSocket verso 127.0.0.1:
// accettiamo solo l'HUD servito da qui (o client locali senza Origin, come i test).
const ORIGINI_OK = new Set([`http://${HOST}:${PORTA}`, `http://localhost:${PORTA}`]);
function originOk(req: Request) {
  const o = req.headers.get("origin");
  return o === null || ORIGINI_OK.has(o);
}

type Comando =
  | { t: "imposta-stato"; stato: Stato; etichetta?: string }
  | { t: "ping" };

const server = Bun.serve({
  hostname: HOST,
  port: PORTA,
  development: sviluppo,
  routes: {
    "/": hud,
    "/overlay": hud,
    "/schermo": hud,
    "/salute": () => Response.json({ ok: true, pid: process.pid }),
    "/ws": (req, srv) => {
      if (!originOk(req)) return new Response("origine non ammessa", { status: 403 });
      return srv.upgrade(req) ? undefined : new Response("serve un WebSocket", { status: 400 });
    },
  },
  fetch: () => new Response("non trovato", { status: 404 }),
  websocket: {
    open(ws) {
      ws.subscribe("hud");
      for (const m of istantanea()) ws.send(JSON.stringify(m));
    },
    message(ws, dati) {
      let c: Comando;
      try { c = JSON.parse(String(dati)); } catch { return; }
      if (c.t === "ping") ws.send(JSON.stringify({ t: "pong" }));
      if (c.t === "imposta-stato" && STATI.includes(c.stato)) invia({ t: "stato", stato: c.stato, etichetta: c.etichetta });
    },
  },
});

collega(server);
ascoltaGuscio();
console.log(`jarvis: in ascolto su http://${server.hostname}:${server.port}`);

for (const segnale of ["SIGINT", "SIGTERM"] as const) {
  process.on(segnale, () => { server.stop(true); process.exit(0); });
}
