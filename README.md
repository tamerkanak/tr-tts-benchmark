# Turkish TTS benchmark: guided listening page

Live page: https://tamerkanak.github.io/tr-tts-benchmark/

Eight open-source Turkish text-to-speech models (EMA Lightning, Supertonic 3, OmniVoice, ZONOS3-Mini, Chatterbox Multilingual, VoxCPM2, Antalia-1, FreyaTTS-small) were run under one protocol on an NVIDIA T4. The page walks through the main findings in four steps:

1. **One sentence, two inputs:** the same model reads a stress-test sentence from raw written text and from normalized text.
2. **Eight models, same sentence:** every model on both inputs, with WER and what Whisper-large-v3 heard.
3. **Speed race:** every model produces five seconds of speech at its measured T4 speed (median real-time factor), replayed in real time against a real-time reference lane.
4. **What the numbers say:** the headline numbers and the Pareto front, with the full results table, all figures, 14 sentences × 8 models and the method folded below.

An orb in the side rail reacts to whatever is playing and to each finish in the race. It is [Voice orb by UV](https://github.com/imuvrays1/voice-orb) (MIT), ported to plain JavaScript in `voice-orb/voice-orb.js` with its licence in `voice-orb/LICENSE`.

WER is computed after Turkish text normalization with normalizer-tr 0.8.2 (Turkish İ/ı casing, apostrophe suffixes joined, numbers spelled out) on both the reference and the transcript.

The page is plain HTML, CSS and JavaScript with no build step. `data.json`, `audio/` and `fig/` are generated from the benchmark results.

Ulaş Ceylan and Tamer Kanak. MSc course project, Advanced Information Systems, 2026.

Set A sentences: Freya-TR-Eval (CC-BY-4.0). Reference voice for the cloning models: FLEURS Turkish (CC-BY-4.0). Each model's weights are under its own license, listed in the results table.
