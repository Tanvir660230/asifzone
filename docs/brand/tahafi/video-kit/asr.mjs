import { pipeline } from '@huggingface/transformers';
import fs from 'node:fs';
import wf from 'wavefile';
const w = new wf.WaveFile(fs.readFileSync(process.argv[2]));
w.toBitDepth('32f'); w.toSampleRate(16000);
let s = w.getSamples(); if (Array.isArray(s)) s = s[0];
const audio = Float32Array.from(s);
const asr = await pipeline('automatic-speech-recognition', 'onnx-community/whisper-large-v3-turbo', { dtype: { encoder_model: 'fp32', decoder_model_merged: 'fp32' } });
const WIN = 2, SR = 16000, STEP = 0.5, T0 = Number(process.argv[3]), T1 = Number(process.argv[4]);
for (let t = T0; t < T1; t += STEP) {
  const seg = audio.subarray(Math.floor(t * SR), Math.min(audio.length, Math.floor((t + WIN) * SR)));
  const o = await asr(seg, { language: 'bengali', task: 'transcribe', no_repeat_ngram_size: 3, max_new_tokens: 80 });
  console.log(`[${t.toFixed(0)}-${(t + WIN).toFixed(0)}] ${o.text.trim()}`);
}
