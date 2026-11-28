"""Download CrisperWhisper 2.0 Large and convert it for CTranslate2, as transcription would on its first run.

The Hugging Face copy (~/.cache/huggingface/hub) is what English translation and word timing read; the
converted copy (~/.cache/crisperwhisper) is what transcription loads. Both are skipped when already there.
"""
import os
from pathlib import Path

from crisperwhisper.converter import ensure_ct2_model
from crisperwhisper.model import resolve_model_id

ROOT = Path(__file__).resolve().parents[2]


def main():
    chosen = os.environ.get('CRISPER_MODEL') or ('CrisperWhisper2_Large' if (ROOT / 'CrisperWhisper2_Large').is_dir() else 'large')
    model = resolve_model_id(chosen)
    print(f'CrisperWhisper: {model} (about 3.1 GB; converting it the first time needs a few minutes and ~6 GB of memory)', flush=True)
    path = ensure_ct2_model(model, quantization='float16')
    print(f'[DONE] CrisperWhisper is ready at {path}', flush=True)


if __name__ == '__main__':
    main()
