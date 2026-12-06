#!/usr/bin/env bash
source "$(dirname -- "${BASH_SOURCE[0]}")/../.shared/common.sh"
usage() {
    cat <<EOF
Usage: $(hint scripts/01-setup/run.sh) [check|download|transcription|roman|models]

With no argument, sets up everything a new episode needs, in order. It is safe to run again:
finished parts are skipped, and yt-dlp is updated. The first run downloads about 12 GB.

  1. System packages   ffmpeg and python3-venv, with apt (sudo unless you are root)
  2. download          yt-dlp and Deno in $VENVS/yt-dlp; run it alone when YouTube downloads fail
  3. transcription     CrisperWhisper with CUDA torch in $VENVS/ask-ganji-ct2
  4. roman             The Roman Urdu model's libraries in $VENVS/ask-ganji-roman (also the Ganji model's)
  5. models            The Roman Urdu model and CrisperWhisper 2.0 Large (step 02)

  check                Only report what is missing; installs nothing.

The environments live in the home folder of the Linux user who runs this, so run the pipeline as that user.
EOF
}
target="${1:-all}"
case "$target" in
    --help|-h) usage; exit 0 ;;
    all|check|download|transcription|roman|models) ;;
    *) echo "Unknown target: $target" >&2; usage >&2; exit 2 ;;
esac

report() {
    local problems
    problems="$(setup_problems)"
    if [[ -z "$problems" ]]; then
        echo 'Setup is complete.'
        gpu_ready && echo "GPU: $(nvidia-smi --query-gpu=name --format=csv,noheader | head -n 1)" ||
            echo 'Warning: no NVIDIA GPU is visible (nvidia-smi). New episodes need it; update the Windows NVIDIA driver.'
        echo "Next: $(hint scripts/add-episode.sh NUMBER VIDEO_URL)"
        return 0
    fi
    echo 'Setup is not finished:'
    sed 's/^/  - /' <<<"$problems"
    setup_owner_hint
    echo "Run: $SETUP_COMMAND"
    return 1
}
if [[ "$target" == check ]]; then report; exit; fi

[[ "$(uname -s)" == Linux ]] || { echo 'Run setup in Ubuntu (WSL2), not Windows.' >&2; exit 1; }
lock_pipeline

part=0
parts=1
[[ "$target" == all ]] && parts=5
heading() { part=$((part + 1)); printf '\n=== [%d/%d] %s ===\n' "$part" "$parts" "$1"; }

install_system_packages() {
    heading 'System packages'
    local missing=()
    command -v ffmpeg >/dev/null || missing+=(ffmpeg)
    python3 -c 'import ensurepip' 2>/dev/null || missing+=(python3-venv)
    if ((${#missing[@]} == 0)); then echo 'ffmpeg and python3-venv are installed.'; return 0; fi
    local sudo=()
    ((EUID == 0)) || sudo=(sudo)
    echo "Installing ${missing[*]} with apt-get"
    "${sudo[@]}" apt-get update
    "${sudo[@]}" apt-get install -y "${missing[@]}"
}
create_download_environment() {
    heading 'yt-dlp and Deno'
    local venv="$VENVS/yt-dlp"
    [[ -x "$venv/bin/python" ]] || python3 -m venv "$venv"
    "$venv/bin/python" -m pip install --quiet --disable-pip-version-check --upgrade pip
    # Always upgraded: yt-dlp has to keep up with YouTube.
    "$venv/bin/python" -m pip install --quiet --disable-pip-version-check --upgrade \
        -r "$PROJECT_ROOT/scripts/01-setup/requirements-download.txt"
    echo "yt-dlp $("$venv/bin/yt-dlp" --version), $("$venv/bin/deno" --version | head -n 1)"
}
create_environment() {
    local name="$1" title="$2"
    local venv="$VENVS/$name" bootstrap="$VENVS/ct2-bootstrap"
    heading "$title ($venv)"
    if environment_ready "$name"; then echo 'Already installed and up to date.'; return 0; fi
    # uv gives Python 3.12 whatever the system's Python is, and downloads the CUDA wheels.
    [[ -x "$bootstrap/bin/uv" ]] || { python3 -m venv "$bootstrap" && "$bootstrap/bin/python" -m pip install --quiet uv; }
    local uv="$bootstrap/bin/uv"
    if [[ ! -x "$venv/bin/python" ]]; then
        "$uv" python install 3.12
        "$uv" venv --python 3.12 "$venv" --seed
    fi
    "$venv/bin/python" -m pip install --quiet --disable-pip-version-check --upgrade pip
    echo "Installing $TORCH_SPEC (CUDA, about 3 GB the first time), then $(basename -- "$(requirements_of "$name")")"
    # torch through uv: pip's downloader keeps stalling partway through its 820 MB wheel, and uv's resumes and
    # runs in parallel. The pinned stack stays with pip, whose resolution keeps the Crisper CT2 fork in place.
    UV_HTTP_TIMEOUT=120 "$uv" pip install --python "$venv/bin/python" "$TORCH_SPEC" --index-url "$TORCH_INDEX"
    "$venv/bin/python" -m pip install --disable-pip-version-check --retries 10 --timeout 60 -r "$(requirements_of "$name")"
    "$venv/bin/python" -m pip check
    environment_stamp "$name" >"$venv/.ask-ganji-ready"
    echo "$title is ready."
}
download_models() {
    heading 'Models (Roman Urdu and CrisperWhisper)'
    # Step 02 takes the lock itself, so it runs in its own process after this one lets go.
    flock -u 9
    bash "$PROJECT_ROOT/scripts/02-download-model/run.sh"
}

case "$target" in
    download) create_download_environment ;;
    transcription) create_environment ask-ganji-ct2 'Transcription environment' ;;
    roman) create_environment ask-ganji-roman 'Roman Urdu environment' ;;
    models) download_models ;;
    all)
        install_system_packages
        create_download_environment
        create_environment ask-ganji-ct2 'Transcription environment'
        create_environment ask-ganji-roman 'Roman Urdu environment'
        download_models
        printf '\n=== Check ===\n'
        report ;;
esac
