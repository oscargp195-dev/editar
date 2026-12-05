"""GPU worker for the AI PC (Ubuntu).

Runs next to VoiceStudio and gives the Proxmox server three things over the LAN:
  POST /tts     text -> WAV, through VoiceStudio's OpenAI-compatible API on localhost:3900
  POST /align   WAV + text -> word timings (faster-whisper on the RTX 3060), for captions
  POST /cutout  photo -> PNG with the background removed (rembg)
VoiceStudio only accepts key-less calls from localhost, which is why this worker sits on the same PC.
"""
import base64
import io
import os
import re
import threading

import httpx
import numpy as np
import soundfile as sf
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel

VS_URL = os.environ.get("VOICESTUDIO_URL", "http://127.0.0.1:3900").rstrip("/")
VS_KEY = os.environ.get("VOICESTUDIO_API_KEY", "")
TOKEN = os.environ.get("WORKER_TOKEN", "")
WHISPER_MODEL = os.environ.get("WHISPER_MODEL", "small")
SPANISH = re.compile(r"(^|[\W_])(es|es-es|es_es|spa|spanish|espa[ñn]ol|castellano|españa|spain)([\W_]|$)", re.I)

app = FastAPI(title="editar GPU worker")
_lock = threading.Lock()  # one GPU job at a time keeps VRAM use predictable on 12 GB
_whisper = None
_rembg = None


@app.middleware("http")
async def check_token(request: Request, call_next):
    if TOKEN and request.url.path != "/health" and request.headers.get("x-worker-token") != TOKEN:
        return JSONResponse({"error": "bad worker token"}, status_code=401)
    return await call_next(request)


def vs_headers():
    return {"authorization": f"Bearer {VS_KEY}"} if VS_KEY else {}


def has(module: str) -> bool:
    try:
        __import__(module)
        return True
    except Exception:
        return False


@app.get("/health")
def health():
    try:
        vs = httpx.get(f"{VS_URL}/health", headers=vs_headers(), timeout=3).status_code < 500
    except Exception:
        vs = False
    return {"ok": True, "voicestudio": vs, "align": has("faster_whisper"), "cutout": has("rembg")}


def list_voices():
    r = httpx.get(f"{VS_URL}/v1/audio/voices", headers=vs_headers(), timeout=15)
    r.raise_for_status()
    data = r.json()
    items = data.get("voices") or data.get("data") or [] if isinstance(data, dict) else data
    out = []
    for v in items:
        if isinstance(v, str):
            out.append({"id": v, "name": v})
        elif isinstance(v, dict):
            vid = v.get("voice_id") or v.get("id") or v.get("name")
            if vid:
                out.append({"id": str(vid), "name": str(v.get("name") or vid), "language": v.get("language") or v.get("lang") or ""})
    return out


@app.get("/voices")
def voices():
    try:
        return list_voices()
    except Exception as e:
        raise HTTPException(502, f"VoiceStudio voices: {e}")


def pick_voice(requested: str) -> str:
    if requested:
        return requested
    try:
        vs = list_voices()
    except Exception:
        return "alloy"
    for v in vs:
        if SPANISH.search(f"{v['name']} {v.get('language', '')}"):
            return v["id"]
    return vs[0]["id"] if vs else "alloy"


class TTSIn(BaseModel):
    text: str
    voice: str = ""
    model: str = "tts-1"
    speed: float = 1.0


@app.post("/tts")
def tts(body: TTSIn):
    voice = pick_voice(body.voice)
    payload = {"model": body.model, "voice": voice, "input": body.text, "response_format": "wav", "speed": body.speed}
    with _lock:
        r = httpx.post(f"{VS_URL}/v1/audio/speech", json=payload, headers=vs_headers(), timeout=300)
    if r.status_code >= 400:
        raise HTTPException(502, f"VoiceStudio {r.status_code}: {r.text[:300]}")
    # Re-encode so the WAV header is always complete (streamed WAVs can carry a bogus size).
    audio, sr = sf.read(io.BytesIO(r.content), dtype="float32", always_2d=True)
    audio = audio.mean(axis=1)
    pad = np.zeros(int(sr * 0.08), dtype="float32")
    audio = np.concatenate([pad, audio, pad])
    buf = io.BytesIO()
    sf.write(buf, audio, sr, format="WAV", subtype="PCM_16")
    return Response(buf.getvalue(), media_type="audio/wav", headers={"x-duration": f"{len(audio) / sr:.3f}", "x-voice": voice})


class AlignIn(BaseModel):
    audio_b64: str
    text: str = ""
    language: str = "es"


def whisper():
    global _whisper
    if _whisper is None:
        from faster_whisper import WhisperModel

        try:
            _whisper = WhisperModel(WHISPER_MODEL, device="cuda", compute_type="float16")
        except Exception:
            _whisper = WhisperModel(WHISPER_MODEL, device="cpu", compute_type="int8")
    return _whisper


@app.post("/align")
def align(body: AlignIn):
    if not has("faster_whisper"):
        raise HTTPException(501, "faster-whisper is not installed")
    wav = io.BytesIO(base64.b64decode(body.audio_b64))
    with _lock:
        segments, _ = whisper().transcribe(wav, language=body.language, word_timestamps=True, initial_prompt=body.text[:400], vad_filter=False, beam_size=5)
        words = [{"text": w.word.strip(), "start": round(w.start, 3), "end": round(w.end, 3)} for s in segments for w in (s.words or []) if w.word.strip()]
    return {"words": words}


@app.post("/cutout")
async def cutout(request: Request):
    if not has("rembg"):
        raise HTTPException(501, "rembg is not installed")
    global _rembg
    from rembg import new_session, remove

    data = await request.body()
    with _lock:
        if _rembg is None:
            _rembg = new_session(os.environ.get("REMBG_MODEL", "isnet-general-use"))
        out = remove(data, session=_rembg)
    return Response(out, media_type="image/png")


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host=os.environ.get("HOST", "0.0.0.0"), port=int(os.environ.get("PORT", "8770")))
