# tinyasr Built-in STT Runtime

Local, zero-dependency, quantized INT4 Speech-to-Text provider powered by [dkaraush/tinyasr](https://github.com/dkaraush/tinyasr).

- **Models source:** `https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/`
- **Footprint:** ~28–38 MiB compressed per language pack, ~40–46 MB RAM per loaded model.
- **Audio input:** 16 kHz mono float32 PCM (`[-1, 1]`).
- **Assets directory:** `models/` (downloaded `.tzf`, `silero_vad.onnx`, `tinylid.bin`, `tinypar.tpar`).
- **Native binary:** `bin/tinyasr_cli` (compiled from `dkaraush/tinyasr` with `cargo build --release --features c-api` + `gcc` bridge `engine/tinyasr_cli.c`).
- **Config:** `config.json` (managed from Dashboard → Media Providers → Speech To Text → Built-in).
