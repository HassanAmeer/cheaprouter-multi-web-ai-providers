# Pokka 1.0 Built-in Media Provider

Location: `providers/media-providers/built-in/pokka/`

- `server.py` — Managed local TTS & voice cloning HTTP worker (default `http://127.0.0.1:8787`).
- `config.json` — Persisted runtime settings (variant, port, default lang/voice, temp, seed, pauses, pricing, external demo path).
- `cloned_voices/` — Global cloned reference WAV files.
- `cloned_voices/projects/<projectId>/` — Per-project isolated cloned voices.

Model weights live in HuggingFace cache (`~/.cache/huggingface/hub/models--bgub--pokka`, ~475 MB).
Python package (`pokka`, ~24 MB) is installed via `pip install pokka`.
Live RAM (RSS/VMS), ROM/disk size, RT speed, and TTFA metrics are reported via `/api/stats` and the FinalRouter dashboard.
