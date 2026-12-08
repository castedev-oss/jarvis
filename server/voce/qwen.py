# Voce Qwen3-TTS (Apache-2.0) per Jarvis: un processo sempre acceso con il modello caricato.
# Lo avvia il server con il Python che Jarvis installa in .jarvis/modelli/qwen (mai quello di sistema).
#
#   python qwen.py <cartella del modello> <mlx|torch> <voci|descritta>
# "voci": il modello con le voci preimpostate (voce = Aiden, Serena...); "descritta": la voce nasce
# dalla descrizione scritta in "istruzione" (una voce inventata, non la copia di qualcuno).
#
# Riga per riga su stdin (JSON):
#   {"id": 1, "testo": "...", "voce": "Aiden", "istruzione": "", "lingua": "italian", "velocita": 1.0}
#   {"annulla": 1}
# Su stdout (JSON, una riga per messaggio):
#   {"pronto": true, "rate": 24000}
#   {"id": 1, "pcm": "<base64 int16 mono>"}   uno o più pezzi, man mano che escono
#   {"id": 1, "fine": true} | {"id": 1, "errore": "..."}
#
# mlx (Mac con Apple Silicon): streaming vero, il primo pezzo esce in circa 0,3 s.
# torch (Linux, Windows, Mac Intel): la frase esce intera; in tempo reale serve una scheda NVIDIA.
import base64
import json
import queue
import sys
import threading

import numpy as np

cartella, motore, tipo = sys.argv[1], sys.argv[2], sys.argv[3]
uscita = sys.stdout
sys.stdout = sys.stderr  # le librerie che stampano non devono sporcare il canale
lock = threading.Lock()
richieste: "queue.Queue[dict]" = queue.Queue()
annullate: set = set()


def scrivi(m: dict):
    with lock:
        uscita.write(json.dumps(m) + "\n")
        uscita.flush()


def pcm(audio) -> str:
    a = np.clip(np.asarray(audio, dtype=np.float32).reshape(-1), -1, 1)
    return base64.b64encode((a * 32767).astype("<i2").tobytes()).decode()


def leggi():
    for riga in sys.stdin:
        try:
            m = json.loads(riga)
        except ValueError:
            continue
        if "annulla" in m:
            annullate.add(m["annulla"])
        else:
            richieste.put(m)
    richieste.put({"esci": True})


if motore == "mlx":
    from mlx_audio.tts.utils import load_model

    modello = load_model(cartella)
    rate = modello.sample_rate

    def genera(r: dict):
        for p in modello.generate(
            text=r["testo"],
            voice=r.get("voce") or None,
            instruct=r.get("istruzione") or None,
            lang_code=r.get("lingua", "italian"),
            speed=float(r.get("velocita", 1.0)),
            stream=True,
            streaming_interval=0.4,
        ):
            if r["id"] in annullate:
                return
            yield p.audio

else:
    import torch
    from qwen_tts import Qwen3TTSModel

    cuda = torch.cuda.is_available()
    modello = Qwen3TTSModel.from_pretrained(
        cartella,
        device_map="cuda:0" if cuda else "cpu",
        dtype=torch.bfloat16 if cuda else torch.float32,
    )
    rate = 24000

    def genera(r: dict):
        lingua = r.get("lingua", "italian").capitalize()
        if r.get("voce"):
            wavs, sr = modello.generate_custom_voice(text=r["testo"], language=lingua, speaker=r["voce"], instruct=r.get("istruzione") or None)
        else:
            wavs, sr = modello.generate_voice_design(text=r["testo"], language=lingua, instruct=r.get("istruzione") or "")
        yield wavs[0]

# un giro a vuoto: la prima frase vera parte subito
prova = {"id": -1, "testo": "Pronto.", "voce": "Aiden"} if tipo == "voci" else {"id": -1, "testo": "Pronto.", "istruzione": "Voce calma."}
for _ in genera(prova):
    pass
scrivi({"pronto": True, "rate": rate})
threading.Thread(target=leggi, daemon=True).start()

while True:
    r = richieste.get()
    if r.get("esci"):
        break
    try:
        for audio in genera(r):
            if r["id"] in annullate:
                break
            scrivi({"id": r["id"], "pcm": pcm(audio)})
        scrivi({"id": r["id"], "fine": True})
    except Exception as e:  # una frase che non va non deve fermare la voce
        scrivi({"id": r["id"], "errore": str(e)[:300]})
    annullate.discard(r["id"])
