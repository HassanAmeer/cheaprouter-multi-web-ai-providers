"""Managed Pokka 1.0 Full TTS & Voice Cloning worker for FinalRouter.

Lives inside: providers/media-providers/built-in/pokka/
Supports:
- Global + per-project isolated cloned voices
- Live RAM (RSS/VMS) & ROM/disk usage reporting
- Generation performance & accuracy metrics (RT, TTFA, duration, chars/s)
- Config read/write persisted to config.json
- Serving the external demo HTML (/home/hasan/Documents/reactjs/cloud1/pokka-test/index.html)
- Full OpenAI-compatible audio synthesis via FinalRouter /v1/audio/speech
"""

import base64
import io
import json
import os
import re
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import soundfile as sf
from pokka import LANGUAGES, VARIETIES, PokkaTTS

ROOT = Path(__file__).resolve().parent
CONFIG_PATH = ROOT / "config.json"
CLONE_DIR = ROOT / "cloned_voices"
PROJECTS_CLONE_DIR = CLONE_DIR / "projects"
CLONE_DIR.mkdir(parents=True, exist_ok=True)
PROJECTS_CLONE_DIR.mkdir(parents=True, exist_ok=True)

DEFAULT_EXTERNAL_HTML = Path("/home/hasan/Documents/reactjs/cloud1/pokka-test/index.html")


def load_config() -> dict:
    defaults = {
        "model": "bgub/pokka",
        "variant": "pokka",
        "host": "127.0.0.1",
        "port": 8787,
        "defaultLang": "ur",
        "defaultVoice": "ur",
        "temp": 0.25,
        "seed": 470,
        "pauseSeconds": 0.22,
        "paragraphPauseSeconds": 0.45,
        "trimSilence": True,
        "splitBySentence": True,
        "maxRefSeconds": 5.0,
        "pricePer1kCharsUsd": 0.015,
        "externalDemoPath": str(DEFAULT_EXTERNAL_HTML),
    }
    if CONFIG_PATH.exists():
        try:
            saved = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
            if isinstance(saved, dict):
                defaults.update(saved)
        except Exception:
            pass
    return defaults


def save_config(patch: dict) -> dict:
    cfg = load_config()
    allowed = {
        "variant",
        "host",
        "port",
        "defaultLang",
        "defaultVoice",
        "temp",
        "seed",
        "pauseSeconds",
        "paragraphPauseSeconds",
        "trimSilence",
        "splitBySentence",
        "maxRefSeconds",
        "pricePer1kCharsUsd",
        "externalDemoPath",
    }
    for k, v in patch.items():
        if k in allowed:
            cfg[k] = v
    CONFIG_PATH.write_text(json.dumps(cfg, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return cfg


def safe_project_id(raw: str | None) -> str:
    if not raw:
        return ""
    cleaned = re.sub(r"[^a-zA-Z0-9_\-]", "_", str(raw).strip()).strip("_")
    return cleaned[:80]


def safe_voice_name(raw: str | None) -> str:
    if not raw:
        return ""
    return re.sub(r"[^a-zA-Z0-9_\-]", "_", str(raw).strip()).strip("_")[:64]


def get_dir_size_bytes(path: Path, dereference: bool = False) -> int:
    if not path.exists():
        return 0
    total = 0
    seen_inodes = set()
    for root, _dirs, files in os.walk(path, followlinks=False):
        for fname in files:
            fpath = os.path.join(root, fname)
            try:
                st = os.stat(fpath) if dereference else os.lstat(fpath)
                if dereference:
                    key = (st.st_dev, st.st_ino)
                    if key in seen_inodes:
                        continue
                    seen_inodes.add(key)
                total += st.st_size
            except OSError:
                pass
    return total


def get_process_memory_bytes() -> dict:
    rss_kb = 0
    vms_kb = 0
    hwm_kb = 0
    try:
        status_path = Path("/proc/self/status")
        if status_path.exists():
            for line in status_path.read_text(encoding="utf-8").splitlines():
                if line.startswith("VmRSS:"):
                    rss_kb = int(line.split()[1])
                elif line.startswith("VmSize:"):
                    vms_kb = int(line.split()[1])
                elif line.startswith("VmHWM:"):
                    hwm_kb = int(line.split()[1])
    except Exception:
        pass
    return {
        "rssBytes": rss_kb * 1024,
        "rssMB": round(rss_kb / 1024, 2),
        "vmsBytes": vms_kb * 1024,
        "vmsMB": round(vms_kb / 1024, 2),
        "peakRssMB": round(hwm_kb / 1024, 2),
    }


def get_disk_usage() -> dict:
    hf_cache = Path.home() / ".cache" / "huggingface" / "hub" / "models--bgub--pokka"
    pkg_dir = None
    try:
        import pokka as _p
        pkg_dir = Path(_p.__file__).resolve().parent
    except Exception:
        pass

    provider_folder_bytes = get_dir_size_bytes(ROOT, dereference=False)
    clones_bytes = get_dir_size_bytes(CLONE_DIR, dereference=False)
    weights_bytes = get_dir_size_bytes(hf_cache, dereference=True) if hf_cache.exists() else 0
    pkg_bytes = get_dir_size_bytes(pkg_dir, dereference=False) if pkg_dir else 0
    total_rom_bytes = provider_folder_bytes + weights_bytes + pkg_bytes

    return {
        "providerFolderPath": str(ROOT),
        "providerFolderMB": round(provider_folder_bytes / (1024 * 1024), 2),
        "clonesFolderMB": round(clones_bytes / (1024 * 1024), 2),
        "modelCachePath": str(hf_cache),
        "modelWeightsMB": round(weights_bytes / (1024 * 1024), 2),
        "packagePath": str(pkg_dir) if pkg_dir else "",
        "packageMB": round(pkg_bytes / (1024 * 1024), 2),
        "totalRomMB": round(total_rom_bytes / (1024 * 1024), 2),
    }


def clone_dir_for_project(project_id: str) -> Path:
    pid = safe_project_id(project_id)
    if pid:
        p = PROJECTS_CLONE_DIR / pid
        p.mkdir(parents=True, exist_ok=True)
        return p
    return CLONE_DIR


def _read_clone_meta(wav_path: Path) -> dict:
    meta_path = wav_path.with_suffix(".json")
    if meta_path.exists():
        try:
            d = json.loads(meta_path.read_text(encoding="utf-8"))
            if isinstance(d, dict):
                return d
        except Exception:
            pass
    return {}


def _write_clone_meta(wav_path: Path, lang: str, show_in_dropdown: bool):
    meta_path = wav_path.with_suffix(".json")
    meta_path.write_text(
        json.dumps({"lang": lang or "ur", "showInDropdown": bool(show_in_dropdown)}, indent=2) + "\n",
        encoding="utf-8",
    )


def list_clones_for_project(project_id: str = "") -> list[dict]:
    items = []
    # Project-specific clones first
    pid = safe_project_id(project_id)
    if pid:
        pdir = PROJECTS_CLONE_DIR / pid
        if pdir.exists():
            for wav in sorted(pdir.glob("*.wav")):
                meta = _read_clone_meta(wav)
                items.append({
                    "name": wav.stem,
                    "id": f"clone:{wav.stem}",
                    "scope": "project",
                    "projectId": pid,
                    "lang": str(meta.get("lang") or "all"),
                    "showInDropdown": bool(meta.get("showInDropdown", True)),
                    "sizeKB": round(wav.stat().st_size / 1024, 1),
                    "updatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(wav.stat().st_mtime)),
                })
    # Global built-in clones
    for wav in sorted(CLONE_DIR.glob("*.wav")):
        meta = _read_clone_meta(wav)
        items.append({
            "name": wav.stem,
            "id": f"clone:{wav.stem}",
            "scope": "global",
            "projectId": None,
            "lang": str(meta.get("lang") or "all"),
            "showInDropdown": bool(meta.get("showInDropdown", True)),
            "sizeKB": round(wav.stat().st_size / 1024, 1),
            "updatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(wav.stat().st_mtime)),
        })
    return items


CFG = load_config()
HOST = os.environ.get("POKKA_HOST", str(CFG.get("host", "127.0.0.1")))
PORT = int(os.environ.get("POKKA_PORT", str(CFG.get("port", 8787))))
MODEL_VARIANT = os.environ.get("POKKA_VARIANT", str(CFG.get("variant", "pokka")))

STARTED_AT = time.time()
LOAD_TIME_S = 0.0
print(f"[pokka] Loading model bgub/pokka (variant={MODEL_VARIANT!r}) from built-in folder {ROOT}...")
t_load = time.perf_counter()
tts = PokkaTTS.from_pretrained("bgub/pokka", variant=MODEL_VARIANT)
LOAD_TIME_S = round(time.perf_counter() - t_load, 2)

VOICES = list(tts.list_voices()) if hasattr(tts, "list_voices") else []
VOICE_DETAILS = []
for _v in VOICES:
    try:
        _info = tts.voice_info(_v) or {}
    except Exception:
        _info = {}
    VOICE_DETAILS.append({
        "id": _v,
        "name": _info.get("name", _v),
        "lang": _info.get("lang", ""),
        "variety": _info.get("variety", ""),
        "gender": _info.get("gender", ""),
    })

CLONE_CACHE: dict[str, object] = {}
gen_lock = threading.Lock()
METRICS = {
    "generations": 0,
    "totalAudioSeconds": 0.0,
    "totalGenSeconds": 0.0,
    "totalChars": 0,
    "lastGen": None,
    "avgRt": 0.0,
    "avgTtfaMs": 0.0,
    "_ttfaSum": 0.0,
}

print(
    f"[pokka] Ready in {LOAD_TIME_S}s | backend={tts.backend} | voices={len(VOICES)} | "
    f"ram={get_process_memory_bytes()['rssMB']} MB"
)


class PokkaHandler(BaseHTTPRequestHandler):
    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Project-Id")

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def _send_json(self, data: dict, status: int = 200):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self._cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _project_id(self, payload: dict | None = None) -> str:
        hdr = self.headers.get("X-Project-Id", "")
        if hdr:
            return safe_project_id(hdr)
        parsed = urlparse(self.path)
        qs = parse_qs(parsed.query)
        if qs.get("project_id"):
            return safe_project_id(qs["project_id"][0])
        if payload and payload.get("project_id"):
            return safe_project_id(str(payload.get("project_id")))
        return ""

    def _read_json(self) -> dict:
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0:
            return {}
        return json.loads(self.rfile.read(length).decode("utf-8"))

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path

        if path in ("/", "/index.html", "/demo"):
            self._send_json({"error": "External demo HTML page has been removed."}, status=404)
            return

        if path == "/api/health":
            mem = get_process_memory_bytes()
            self._send_json({
                "ok": True,
                "status": "loaded",
                "model": f"bgub/pokka ({MODEL_VARIANT})",
                "backend": tts.backend,
                "pid": os.getpid(),
                "uptimeSeconds": round(time.time() - STARTED_AT, 1),
                "loadTimeS": LOAD_TIME_S,
                "memory": mem,
            })
            return

        if path == "/api/stats":
            mem = get_process_memory_bytes()
            disk = get_disk_usage()
            self._send_json({
                "ok": True,
                "model": f"bgub/pokka ({MODEL_VARIANT})",
                "variant": MODEL_VARIANT,
                "backend": tts.backend,
                "sampleRate": tts.SAMPLE_RATE,
                "pid": os.getpid(),
                "uptimeSeconds": round(time.time() - STARTED_AT, 1),
                "loadTimeS": LOAD_TIME_S,
                "memory": mem,
                "disk": disk,
                "metrics": {
                    "generations": METRICS["generations"],
                    "totalAudioSeconds": round(METRICS["totalAudioSeconds"], 2),
                    "totalGenSeconds": round(METRICS["totalGenSeconds"], 2),
                    "totalChars": METRICS["totalChars"],
                    "avgRt": round(METRICS["avgRt"], 2),
                    "avgTtfaMs": round(METRICS["avgTtfaMs"], 1),
                    "lastGen": METRICS["lastGen"],
                },
            })
            return

        if path == "/api/config":
            self._send_json({"ok": True, "config": load_config()})
            return

        if path == "/api/clone/list":
            pid = self._project_id()
            clones = list_clones_for_project(pid)
            self._send_json({
                "ok": True,
                "projectId": pid or None,
                "clones": clones,
                "cloned_voices": [c["name"] for c in clones],
            })
            return

        if path == "/api/meta":
            pid = self._project_id()
            clones = list_clones_for_project(pid)
            mem = get_process_memory_bytes()
            disk = get_disk_usage()
            self._send_json({
                "model": f"bgub/pokka ({MODEL_VARIANT})",
                "variant": MODEL_VARIANT,
                "backend": tts.backend,
                "sample_rate": tts.SAMPLE_RATE,
                "languages": list(LANGUAGES),
                "voices": VOICES,
                "voice_details": VOICE_DETAILS,
                "cloned_voices": [c["name"] for c in clones],
                "clone_details": clones,
                "varieties": list(VARIETIES),
                "memory": mem,
                "disk": disk,
                "load_time_s": LOAD_TIME_S,
                "uptime_s": round(time.time() - STARTED_AT, 1),
                "config": load_config(),
            })
            return

        self.send_error(404, "Not found")

    def _resolve_voice_arg(self, voice: str | None, project_id: str = ""):
        if voice and voice.startswith("clone:"):
            cname = safe_voice_name(voice[len("clone:"):])
            pid = safe_project_id(project_id)
            candidates = []
            if pid:
                candidates.append((f"{pid}:{cname}", PROJECTS_CLONE_DIR / pid / f"{cname}.wav"))
            candidates.append((f"global:{cname}", CLONE_DIR / f"{cname}.wav"))
            for cache_key, cpath in candidates:
                if cache_key in CLONE_CACHE and cpath.exists():
                    return CLONE_CACHE[cache_key]
                if cpath.exists():
                    cfg = load_config()
                    enc = tts.encode_voice(str(cpath), max_seconds=float(cfg.get("maxRefSeconds", 5.0)))
                    CLONE_CACHE[cache_key] = enc
                    return enc
            raise FileNotFoundError(f"Cloned voice '{cname}' not found.")
        return voice

    def _handle_clone_save(self):
        try:
            payload = self._read_json()
            pid = self._project_id(payload)
            scope = str(payload.get("scope") or ("project" if pid else "global")).lower()
            name = safe_voice_name(payload.get("name"))
            if not name:
                self._send_json({"error": "Voice name is required (e.g. my_voice)."}, status=400)
                return
            audio_b64 = payload.get("audio_b64")
            max_ref_seconds = float(payload.get("max_ref_seconds", 5.0))
            clone_lang = str(payload.get("lang") or "").strip()
            show_in_dropdown = bool(payload.get("showInDropdown", payload.get("show_in_dropdown", True)))
            if not clone_lang:
                self._send_json({"error": "Language selection is required for voice clone."}, status=400)
                return
            if not audio_b64:
                self._send_json({"error": "Audio file or recording is required."}, status=400)
                return

            target_dir = clone_dir_for_project(pid if scope == "project" else "")
            audio_bytes = base64.b64decode(audio_b64)
            data, sr = sf.read(io.BytesIO(audio_bytes))
            if data.ndim > 1:
                data = data.mean(axis=1)
            out_path = target_dir / f"{name}.wav"
            sf.write(out_path, data, sr, subtype="PCM_16")
            _write_clone_meta(out_path, clone_lang, show_in_dropdown)

            t0 = time.perf_counter()
            with gen_lock:
                enc = tts.encode_voice(str(out_path), max_seconds=max_ref_seconds)
            cache_key = f"{pid}:{name}" if (scope == "project" and pid) else f"global:{name}"
            CLONE_CACHE[cache_key] = enc
            enc_ms = round((time.perf_counter() - t0) * 1000, 1)

            clones = list_clones_for_project(pid)
            self._send_json({
                "ok": True,
                "name": name,
                "id": f"clone:{name}",
                "scope": "project" if (scope == "project" and pid) else "global",
                "projectId": pid if (scope == "project" and pid) else None,
                "encode_ms": enc_ms,
                "clones": clones,
                "cloned_voices": [c["name"] for c in clones],
            })
        except Exception as exc:
            self._send_json({"error": f"Clone error: {exc}"}, status=500)

    def _handle_clone_delete(self):
        try:
            payload = self._read_json()
            pid = self._project_id(payload)
            scope = str(payload.get("scope") or "").lower()
            name = safe_voice_name(payload.get("name"))
            if not name:
                self._send_json({"error": "Voice name is required."}, status=400)
                return

            deleted = False
            if pid and scope != "global":
                p = PROJECTS_CLONE_DIR / pid / f"{name}.wav"
                CLONE_CACHE.pop(f"{pid}:{name}", None)
                if p.exists():
                    p.unlink()
                    deleted = True
            if not deleted and scope != "project":
                p = CLONE_DIR / f"{name}.wav"
                CLONE_CACHE.pop(f"global:{name}", None)
                if p.exists():
                    p.unlink()
                    meta_p = p.with_suffix(".json")
                    if meta_p.exists():
                        meta_p.unlink()
                    deleted = True

            clones = list_clones_for_project(pid)
            self._send_json({
                "ok": True,
                "deleted": deleted,
                "clones": clones,
                "cloned_voices": [c["name"] for c in clones],
            })
        except Exception as exc:
            self._send_json({"error": str(exc)}, status=500)

    def do_POST(self):
        parsed = urlparse(self.path)
        path = parsed.path

        if path == "/api/config":
            try:
                payload = self._read_json()
                cfg = save_config(payload)
                self._send_json({"ok": True, "config": cfg})
            except Exception as exc:
                self._send_json({"error": str(exc)}, status=400)
            return

        if path == "/api/clone/save":
            self._handle_clone_save()
            return
        if path == "/api/clone/update":
            try:
                payload = self._read_json()
                pid = self._project_id(payload)
                scope = str(payload.get("scope") or "").lower()
                name = safe_voice_name(payload.get("name"))
                target = (PROJECTS_CLONE_DIR / pid / f"{name}.wav") if (pid and scope == "project") else (CLONE_DIR / f"{name}.wav")
                if not target.exists():
                    self._send_json({"error": "Clone not found."}, status=404)
                    return
                cur = _read_clone_meta(target)
                lang = str(payload.get("lang") or cur.get("lang") or "all")
                show = bool(payload.get("showInDropdown", cur.get("showInDropdown", True)))
                _write_clone_meta(target, lang, show)
                clones = list_clones_for_project(pid)
                self._send_json({"ok": True, "clones": clones, "cloned_voices": [c["name"] for c in clones]})
            except Exception as exc:
                self._send_json({"error": str(exc)}, status=500)
            return
        if path == "/api/clone/delete":
            self._handle_clone_delete()
            return
        if path == "/api/stream":
            self._handle_stream()
            return
        if path != "/api/generate":
            self.send_error(404, "Not found")
            return

        try:
            payload = self._read_json()
            cfg = load_config()
            pid = self._project_id(payload)

            text = (payload.get("text") or "").strip()
            if not text:
                self._send_json({"error": "Text is empty."}, status=400)
                return

            lang = payload.get("lang") or cfg.get("defaultLang") or "ur"
            voice = payload.get("voice") or cfg.get("defaultVoice") or None
            variety = payload.get("variety") or None
            temp = float(payload.get("temp", cfg.get("temp", 0.25)))
            seed = int(payload.get("seed", cfg.get("seed", 470)))
            pause_seconds = float(payload.get("pause_seconds", cfg.get("pauseSeconds", 0.22)))
            paragraph_pause_seconds = float(
                payload.get("paragraph_pause_seconds", cfg.get("paragraphPauseSeconds", 0.45))
            )
            trim_silence = bool(payload.get("trim_silence", cfg.get("trimSilence", True)))
            split_by_sentence = bool(payload.get("split_by_sentence", cfg.get("splitBySentence", True)))
            ref_audio_b64 = payload.get("ref_audio_b64")
            ref_filename = payload.get("ref_filename") or "ref.wav"
            max_ref_seconds = float(payload.get("max_ref_seconds", cfg.get("maxRefSeconds", 5.0)))

            tmp_path = None
            try:
                with gen_lock:
                    if ref_audio_b64:
                        suffix = Path(ref_filename).suffix or ".wav"
                        audio_bytes = base64.b64decode(ref_audio_b64)
                        with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tf:
                            tf.write(audio_bytes)
                            tmp_path = tf.name
                        t_enc = time.perf_counter()
                        voice_arg = tts.encode_voice(tmp_path, max_seconds=max_ref_seconds)
                        enc_ms = (time.perf_counter() - t_enc) * 1000
                    else:
                        voice_arg = self._resolve_voice_arg(voice, project_id=pid)
                        enc_ms = None

                    t_gen = time.perf_counter()
                    wav, info = tts.generate(
                        text,
                        lang=lang,
                        voice=voice_arg,
                        variety=variety,
                        temp=temp,
                        seed=seed,
                        pause_seconds=pause_seconds,
                        paragraph_pause_seconds=paragraph_pause_seconds,
                        trim_silence=trim_silence,
                        split_by_sentence=split_by_sentence,
                    )
                    gen_s = time.perf_counter() - t_gen
            finally:
                if tmp_path and os.path.exists(tmp_path):
                    os.remove(tmp_path)

            duration_s = len(wav) / tts.SAMPLE_RATE
            rt = float(info.get("rt", (gen_s / duration_s) if duration_s > 0 else 0.0))
            ttfa_ms = float(info.get("ttfa_ms", gen_s * 1000))
            chunks = int(info.get("num_chunks", 1))

            METRICS["generations"] += 1
            METRICS["totalAudioSeconds"] += duration_s
            METRICS["totalGenSeconds"] += gen_s
            METRICS["totalChars"] += len(text)
            METRICS["_ttfaSum"] += ttfa_ms
            METRICS["avgRt"] = (
                METRICS["totalGenSeconds"] / METRICS["totalAudioSeconds"]
                if METRICS["totalAudioSeconds"] > 0
                else rt
            )
            METRICS["avgTtfaMs"] = METRICS["_ttfaSum"] / METRICS["generations"]
            METRICS["lastGen"] = {
                "lang": lang,
                "voice": voice or "auto",
                "chars": len(text),
                "durationS": round(duration_s, 2),
                "genS": round(gen_s, 2),
                "rt": round(rt, 2),
                "ttfaMs": round(ttfa_ms, 1),
                "chunks": chunks,
                "charsPerSec": round(len(text) / gen_s, 1) if gen_s > 0 else 0,
                "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            }

            buf = io.BytesIO()
            sf.write(buf, wav, tts.SAMPLE_RATE, format="WAV")
            wav_b64 = base64.b64encode(buf.getvalue()).decode("ascii")

            self._send_json({
                "audio_b64": wav_b64,
                "sample_rate": tts.SAMPLE_RATE,
                "duration_s": round(duration_s, 2),
                "gen_s": round(gen_s, 2),
                "rt": round(rt, 2),
                "ttfa_ms": round(ttfa_ms, 1),
                "chunks": chunks,
                "encode_ms": round(enc_ms, 1) if enc_ms is not None else None,
                "backend": tts.backend,
                "chars": len(text),
                "chars_per_sec": round(len(text) / gen_s, 1) if gen_s > 0 else 0,
                "memory": get_process_memory_bytes(),
            })
        except Exception as exc:
            self._send_json({"error": str(exc)}, status=500)

    def _handle_stream(self):
        import numpy as np

        try:
            payload = self._read_json()
            pid = self._project_id(payload)
            text = (payload.get("text") or "").strip()
            if not text:
                self._send_json({"error": "Text is empty."}, status=400)
                return

            cfg = load_config()
            lang = payload.get("lang") or cfg.get("defaultLang") or "ur"
            voice = payload.get("voice") or cfg.get("defaultVoice") or None
            variety = payload.get("variety") or None
            temp = float(payload.get("temp", cfg.get("temp", 0.25)))
            seed = int(payload.get("seed", cfg.get("seed", 470)))
            pause_seconds = float(payload.get("pause_seconds", cfg.get("pauseSeconds", 0.22)))
            paragraph_pause_seconds = float(
                payload.get("paragraph_pause_seconds", cfg.get("paragraphPauseSeconds", 0.45))
            )
            raw_max_tokens = payload.get("max_tokens_per_chunk")
            max_tokens_per_chunk = int(raw_max_tokens) if raw_max_tokens not in (None, "", 0, "0") else None

            self.send_response(200)
            self._cors()
            self.send_header("Content-Type", "application/x-ndjson; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Connection", "close")
            self.end_headers()

            t0 = time.perf_counter()
            chunk_info_out = []
            emitted_segments = 0
            with gen_lock:
                voice_arg = self._resolve_voice_arg(voice, project_id=pid)
                stream_kwargs = {
                    "lang": lang,
                    "voice": voice_arg,
                    "variety": variety,
                    "temp": temp,
                    "seed": seed,
                    "pause_seconds": pause_seconds,
                    "paragraph_pause_seconds": paragraph_pause_seconds,
                    "chunk_info_out": chunk_info_out,
                }
                if max_tokens_per_chunk is not None:
                    stream_kwargs["max_tokens_per_chunk"] = max_tokens_per_chunk
                for idx, samples in enumerate(
                    tts.stream(text, **stream_kwargs),
                    1,
                ):
                    pcm = np.clip(samples, -1.0, 1.0)
                    pcm_i16 = (pcm * 32767.0).astype(np.int16)
                    chunk_text = ""
                    if idx - 1 < len(chunk_info_out):
                        chunk_text = str(chunk_info_out[idx - 1].get("text") or "")
                    msg = {
                        "type": "chunk",
                        "index": idx,
                        "text": chunk_text,
                        "sample_rate": tts.SAMPLE_RATE,
                        "elapsed_ms": round((time.perf_counter() - t0) * 1000, 1),
                        "duration_ms": round(len(pcm_i16) / tts.SAMPLE_RATE * 1000, 1),
                        "pcm16_b64": base64.b64encode(pcm_i16.tobytes()).decode("ascii"),
                    }
                    self.wfile.write((json.dumps(msg) + "\n").encode("utf-8"))
                    self.wfile.flush()
                    while emitted_segments < len(chunk_info_out):
                        info = chunk_info_out[emitted_segments]
                        emitted_segments += 1
                        seg_msg = {
                            "type": "segment",
                            "index": emitted_segments,
                            "text": str(info.get("text") or ""),
                            "tokens": int(info.get("tokens") or 0),
                            "seconds": round(float(info.get("seconds") or 0), 2),
                            "elapsed_ms": round((time.perf_counter() - t0) * 1000, 1),
                        }
                        self.wfile.write((json.dumps(seg_msg) + "\n").encode("utf-8"))
                        self.wfile.flush()

            while emitted_segments < len(chunk_info_out):
                info = chunk_info_out[emitted_segments]
                emitted_segments += 1
                seg_msg = {
                    "type": "segment",
                    "index": emitted_segments,
                    "text": str(info.get("text") or ""),
                    "tokens": int(info.get("tokens") or 0),
                    "seconds": round(float(info.get("seconds") or 0), 2),
                    "elapsed_ms": round((time.perf_counter() - t0) * 1000, 1),
                }
                self.wfile.write((json.dumps(seg_msg) + "\n").encode("utf-8"))
                self.wfile.flush()

            done = {
                "type": "done",
                "total_ms": round((time.perf_counter() - t0) * 1000, 1),
                "segments": [
                    {
                        "index": i + 1,
                        "text": str(inf.get("text") or ""),
                        "tokens": int(inf.get("tokens") or 0),
                        "seconds": round(float(inf.get("seconds") or 0), 2),
                    }
                    for i, inf in enumerate(chunk_info_out)
                ],
            }
            self.wfile.write((json.dumps(done) + "\n").encode("utf-8"))
            self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception as exc:
            try:
                err = {"type": "error", "error": str(exc)}
                self.wfile.write((json.dumps(err) + "\n").encode("utf-8"))
                self.wfile.flush()
            except Exception:
                pass

    def log_message(self, format, *args):
        print(f"[pokka-ui] {args[0]}")


if __name__ == "__main__":
    server = ThreadingHTTPServer((HOST, PORT), PokkaHandler)
    print(f"[pokka] Serving at http://{HOST}:{PORT}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n[pokka] Stopping server.")
        server.server_close()
