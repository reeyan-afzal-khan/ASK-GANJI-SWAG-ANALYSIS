#!/usr/bin/env bash
set -euo pipefail
export PYTHONDONTWRITEBYTECODE=1
# The folder the command was typed in, kept so hints can name commands that work from there.
export CALLER_DIR="${CALLER_DIR:-$PWD}"
PROJECT_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
cd -- "$PROJECT_ROOT"

# Where setup puts the Linux environments: the home folder of the user who runs it.
VENVS="$HOME/.venvs"
# The CUDA torch every model environment gets before its requirements file.
TORCH_SPEC='torch==2.11.0'
TORCH_INDEX='https://download.pytorch.org/whl/cu128'
# The CrisperWhisper model transcription, word timing and English all use.
CRISPER_REPO='nyralabs/CrisperWhisper2.0_large'

# A repository command as it can be typed from the caller's folder, e.g. `hint scripts/01-setup/run.sh check`.
hint() {
    local path="$PROJECT_ROOT/$1" shown
    shift
    if [[ "$CALLER_DIR" == "$PROJECT_ROOT" ]]; then shown="${path#"$PROJECT_ROOT/"}"
    elif [[ "$CALLER_DIR/" == "$PROJECT_ROOT/"* ]] && shown="$(realpath --relative-to="$CALLER_DIR" "$path" 2>/dev/null)"; then :
    else shown="$path"
    fi
    printf 'bash %q' "$shown"
    (($#)) && printf ' %s' "$@"
    echo
}
SETUP_COMMAND="$(hint scripts/01-setup/run.sh)"
export SETUP_COMMAND

select_python() {
    local environment="${1:-}"
    if [[ -n "${GANJI_PYTHON:-}" ]]; then
        RUN_PYTHON="$GANJI_PYTHON"
    elif [[ -n "$environment" && -x "$VENVS/$environment/bin/python" ]]; then
        RUN_PYTHON="$VENVS/$environment/bin/python"
    elif [[ -n "$environment" ]]; then
        echo "The $environment environment is missing ($VENVS/$environment). Run setup first:" >&2
        echo "  $SETUP_COMMAND" >&2
        exit 1
    elif command -v python3 >/dev/null 2>&1; then RUN_PYTHON=python3
    else RUN_PYTHON=python
    fi
}
select_downloader() {
    # Setup keeps yt-dlp and deno together in their own environment.
    if [[ -x "$VENVS/yt-dlp/bin/yt-dlp" ]]; then export PATH="$VENVS/yt-dlp/bin:$PATH"; fi
    local tool
    for tool in yt-dlp ffmpeg; do
        command -v "$tool" >/dev/null || { echo "$tool is missing. Run setup first:" >&2; echo "  $SETUP_COMMAND" >&2; exit 1; }
    done
}
lock_pipeline() {
    command -v flock >/dev/null || { echo 'flock is required; run inside Ubuntu/WSL2.' >&2; exit 1; }
    exec 9>"$PROJECT_ROOT/.ct2-batch.lock"
    flock -n 9 || { echo 'Another workflow is running in this repository.' >&2; exit 1; }
}

# --- What setup has done --------------------------------------------------------------------------------
# Setup marks an environment ready, with a stamp of what it installed, once `pip check` passes in it;
# a changed requirements file changes the stamp, so setup knows to install again.
requirements_of() {
    case "$1" in
        ask-ganji-ct2) echo "$PROJECT_ROOT/scripts/01-setup/requirements-transcription.txt" ;;
        ask-ganji-roman) echo "$PROJECT_ROOT/scripts/01-setup/requirements-romanization.txt" ;;
    esac
}
environment_stamp() {
    { echo "$TORCH_SPEC $TORCH_INDEX"; cat -- "$(requirements_of "$1")"; } | sha256sum | cut -d' ' -f1
}
environment_ready() {
    local stamp="$VENVS/$1/.ask-ganji-ready"
    [[ -x "$VENVS/$1/bin/python" && -f "$stamp" && "$(cat -- "$stamp")" == "$(environment_stamp "$1")" ]]
}
roman_model_ready() {
    [[ -s "$PROJECT_ROOT/.cache/roman-model/revisions.json" ]]
}
crisper_model_ready() {
    # A model chosen by hand (CRISPER_MODEL, or the legacy CrisperWhisper2_Large/ folder) is the user's to manage.
    [[ -n "${CRISPER_MODEL:-}" || -d "$PROJECT_ROOT/CrisperWhisper2_Large" ]] && return 0
    local hub="${HF_HUB_CACHE:-${HF_HOME:-$HOME/.cache/huggingface}/hub}"
    local converted="${CRISPERWHISPER_CACHE:-$HOME/.cache/crisperwhisper}"
    compgen -G "$hub/models--${CRISPER_REPO//\//--}/snapshots/*/model.safetensors" >/dev/null &&
        compgen -G "$converted/${CRISPER_REPO//\//--}_float16_*/.conversion_complete" >/dev/null
}
# One line for each thing setup still has to do; nothing once it is done.
setup_problems() {
    if [[ "$(uname -s)" != Linux ]]; then echo 'This is not Linux: run it in Ubuntu (WSL2).'; return; fi
    command -v flock >/dev/null || echo 'flock is missing (util-linux)'
    command -v ffmpeg >/dev/null || echo 'ffmpeg is missing'
    [[ -x "$VENVS/yt-dlp/bin/yt-dlp" && -x "$VENVS/yt-dlp/bin/deno" ]] || echo "yt-dlp and Deno are not installed ($VENVS/yt-dlp)"
    if [[ -z "${GANJI_PYTHON:-}" ]]; then
        [[ -n "${CRISPER_PYTHON:-}" ]] || environment_ready ask-ganji-ct2 ||
            echo "the transcription environment is missing or out of date ($VENVS/ask-ganji-ct2)"
        environment_ready ask-ganji-roman || echo "the Roman Urdu environment is missing or out of date ($VENVS/ask-ganji-roman)"
    fi
    roman_model_ready || echo 'the Roman Urdu model is not downloaded (.cache/roman-model)'
    crisper_model_ready || echo "the CrisperWhisper model is not downloaded ($CRISPER_REPO)"
}
# Setup done by another Linux user is invisible to this one, since the environments live in each home folder.
setup_owner_hint() {
    [[ -d "$VENVS/ask-ganji-ct2" ]] && return 0
    local home owner me
    me="$(id -un)"
    for home in /root /home/*; do
        owner="$(basename -- "$home")"
        if [[ "$owner" != "$me" && -d "$home/.venvs/ask-ganji-ct2" ]]; then
            echo "Note: setup was done for the Linux user $owner, not $me. Open Ubuntu as that user"
            echo "(wsl -d Ubuntu -u $owner) or run setup again as $me."
            return 0
        fi
    done
}
gpu_ready() {
    command -v nvidia-smi >/dev/null && nvidia-smi -L >/dev/null 2>&1
}
