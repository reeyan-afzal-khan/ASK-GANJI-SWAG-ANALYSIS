#!/usr/bin/env bash
source "$(dirname -- "${BASH_SOURCE[0]}")/../.shared/common.sh"
usage() {
    echo "Usage: $(hint scripts/02-download-model/run.sh) [all|roman|crisper]"
    echo 'Downloads the models, skipping what is already there (setup runs this for you):'
    echo '  roman    the pinned Roman Urdu model and tokenizer, to .cache/roman-model (about 1.94 GB)'
    echo "  crisper  $CRISPER_REPO, to ~/.cache/huggingface, converted once for transcription"
    echo '           to ~/.cache/crisperwhisper (about 3.1 GB; English and word timing use it too)'
}
target="${1:-all}"
case "$target" in
    --help|-h) usage; exit 0 ;;
    all|roman|crisper) ;;
    *) echo "Unknown target: $target" >&2; usage >&2; exit 2 ;;
esac
lock_pipeline
if [[ "$target" == all || "$target" == roman ]]; then
    select_python ask-ganji-roman
    "$RUN_PYTHON" -u "$PROJECT_ROOT/scripts/02-download-model/download_model.py"
fi
if [[ "$target" == all || "$target" == crisper ]]; then
    if crisper_model_ready; then echo '[SKIP] CrisperWhisper'
    else
        if [[ -n "${CRISPER_PYTHON:-}" ]]; then export GANJI_PYTHON="$CRISPER_PYTHON"; fi
        select_python ask-ganji-ct2
        "$RUN_PYTHON" -u "$PROJECT_ROOT/scripts/02-download-model/download_crisper.py"
    fi
fi
