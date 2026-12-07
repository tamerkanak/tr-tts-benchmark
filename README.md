# Turkish TTS benchmark: listening page

Live page: https://tamerkanak.github.io/tr-tts-benchmark/

Eight open-source Turkish text-to-speech models (EMA Lightning, Supertonic 3, OmniVoice, ZONOS3-Mini, Chatterbox Multilingual, VoxCPM2, Antalia-1, FreyaTTS-small) were run under one protocol on an NVIDIA T4. The page lets you listen to the scored takes and see the results:

- **Normalizer effect:** stress-test sentences given as raw written text and as normalized text, for every model.
- **Listen and compare:** 14 sentences × 8 models, with WER, UTMOS and Whisper-large-v3's transcript of each clip.
- **Results:** the main table and figures.

WER is computed after Turkish text normalization with normalizer-tr 0.8.2 (Turkish İ/ı casing, apostrophe suffixes joined, numbers spelled out) on both the reference and the transcript.

The page is plain HTML, CSS and JavaScript with no build step. `data.json`, `audio/` and `fig/` are generated from the benchmark results.

Ulaş Ceylan and Tamer Kanak. MSc course project, Advanced Information Systems, 2026.

Set A sentences: Freya-TR-Eval (CC-BY-4.0). Reference voice for the cloning models: FLEURS Turkish (CC-BY-4.0). Each model's weights are under its own license, listed in the results table.
