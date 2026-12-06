# Tahafi video kit

Rules, data and the step-by-step are in [../VIDEO_EDIT_GUIDE.md](../VIDEO_EDIT_GUIDE.md).

- `make.mjs` — the whole pipeline from one project JSON: `node make.mjs projects/<name>.json all|audio|base|overlay|compose|check|preview <t1,t2>`.
- `overlay.html` — all on-screen graphics, built from the project JSON (blocks, pointers, colours, size card, end card).
- `projects/*.json` — one per video; copy `export7-haven-sleeveless.json` to start a new one.
- `asr.mjs` — Whisper timing helper: `node asr.mjs voice16k.wav <fromSec> <toSec>` (needs `npm i @huggingface/transformers wavefile` in a scratch folder; make voice16k.wav with `ffmpeg -i src -vn -ac 1 -ar 16000 voice16k.wav`).
- `bd.rnnn` — RNNoise voice model (GregorR/rnnoise-models, beguiling-drafter) used by the audio step.
- `stacked.svg` — Tahafi stacked logo (cream). `glassmask.png` is generated on first compose.

Needs ffmpeg/ffprobe on PATH, Node 20+, and Playwright installed in the Asif Zone repo (`node_modules/.pnpm/playwright@1.62.1`).
