#!/usr/bin/env bash
source "$(dirname -- "${BASH_SOURCE[0]}")/.shared/common.sh"
usage() {
    cat <<EOF
Usage: $(hint scripts/add-episode.sh) [NUMBER VIDEO_URL | --episodes 243,244]

Give the episode number and direct YouTube video URL to download the episode and its question list.
The script makes the subtitles (Urdu, then Roman Urdu with even timing, then English), checks them,
sorts the questions into categories and rebuilds the app. Making subtitles needs the GPU.

The first time, it checks that setup is done and offers to run it ($SETUP_COMMAND).

The audio waits in the root folder as episode_NNN.mp3, NNN being the episode number, and is deleted
once both subtitles pass the check; an episode that has them is never made again. Audio put there
by hand is used instead of a download. Run without arguments to resume all pending local audio, or
pass --episodes to choose which local audio to process.

If it stops, repeat the command to resume. Finished work is skipped.
EOF
}
# One more than the highest episode number in the index, the subtitles, local audio or download metadata.
next_episode() {
    {
        sed -nE 's@^<summary><strong>Episode ([0-9]+)</strong></summary>$@\1@p' docs/episode-index.md 2>/dev/null
        printf '%s\n' episode_*.mp3 transcripts-{urdu-roman,english}/episode_*.srt .cache/downloads/episode_*.info.json |
            sed -nE 's@^(.*/)?episode_([0-9]+)\.(mp3|srt|info\.json)$@\2@p'
    } | awk '$1 + 0 > latest { latest = $1 + 0 } END { print latest + 1 }'
}
# What to say when the first argument is no number, such as the README's placeholder or the URL alone.
not_a_number() {
    local url="${2:-VIDEO_URL}" next
    if (($# == 1)) && [[ "$1" == *://* || "$1" == *youtu* ]]; then
        url="$1"
        echo 'The episode number is missing: it goes before the video URL.'
    else
        echo "$1 is not an episode number."
    fi
    next="$(next_episode)"
    echo "Use the episode's own number, the one after # in its YouTube title. The next free number is $next:"
    echo "  $(hint scripts/add-episode.sh "$next" "\"$url\"")"
}
episodes=''
number=''
asked=''
video_url=''
case "${1:-}" in
    '') ;;
    --help|-h) usage; exit 0 ;;
    --episodes)
        [[ $# -eq 2 && -n "$2" ]] || { usage >&2; exit 2; }
        episodes="$2"
        ;;
    -*) usage >&2; exit 2 ;;
    *)
        [[ "$1" =~ ^0*[1-9][0-9]*$ ]] || { not_a_number "$@" >&2; exit 2; }
        [[ $# -eq 2 && -n "$2" ]] || { usage >&2; exit 2; }
        number="$((10#$1))"
        asked="$number"
        video_url="$2"
        ;;
esac

# Setup first: everything below needs it, and finding out halfway through costs a long GPU run.
if [[ "${GANJI_SKIP_SETUP_CHECK:-}" != 1 ]]; then
    problems="$(setup_problems)"
    if [[ -n "$problems" ]]; then
        echo 'Setup is not finished:' >&2
        sed 's/^/  - /' <<<"$problems" >&2
        setup_owner_hint >&2
        if [[ -t 0 && -t 1 ]]; then
            read -r -p 'Run setup now? It downloads about 12 GB the first time. [Y/n] ' answer
            [[ "${answer:-y}" =~ ^[Yy] ]] || { echo "Run it when you are ready: $SETUP_COMMAND"; exit 1; }
            bash "$PROJECT_ROOT/scripts/01-setup/run.sh"
        else
            echo "Run this once, then run add-episode again: $SETUP_COMMAND" >&2
            exit 1
        fi
    fi
fi

current=''
step() { current="$1"; printf '\n=== %s  [%s] ===\n' "$1" "$(date +%H:%M)"; }
trap 'status=$?; if ((status)) && [[ -n "$current" ]]; then
    printf "\nStopped during: %s (exit %d). Fix the error above, then repeat the command to resume.\n" \
        "$current" "$status" >&2; fi' EXIT

# An episode has all it needs its audio for once both subtitles are made.
has_subtitles() { [[ -s "transcripts-urdu-roman/$1.srt" && -s "transcripts-english/$1.srt" ]]; }
# The numbers of the episodes whose audio waits in the root folder: those not made yet, or with --made the rest.
waiting() {
    local audio name
    for audio in episode_*.mp3; do
        name="${audio%.mp3}"
        [[ -f "$audio" && "$name" =~ ^episode_[0-9]+$ ]] || continue
        if has_subtitles "$name"; then [[ "${1:-}" == --made ]] || continue
        elif [[ "${1:-}" == --made ]]; then continue
        fi
        echo "$((10#${name#episode_}))"
    done | paste -sd, -
}
# Of the episode numbers in the comma-separated lists given, those with no questions in the index yet, once each.
without_questions() {
    local n
    for n in ${*//,/ }; do
        [[ "$n" =~ ^[0-9]+$ ]] || continue
        n="$((10#$n))"
        grep -qF "<summary><strong>Episode $(printf '%03d' "$n")</strong></summary>" docs/episode-index.md 2>/dev/null || echo "$n"
    done | awk '!seen[$0]++' | paste -sd, -
}
# The video URL of episode $1: the one given to this run, else the one its kept download metadata names.
video_of() {
    local url=''
    if [[ "$1" == "$asked" ]]; then
        url="$video_url"
    else
        url="$(grep -o '"webpage_url": *"[^"]*"' ".cache/downloads/episode_$(printf '%03d' "$1").info.json" 2>/dev/null |
            head -1 | cut -d'"' -f4 || true)"
    fi
    echo "${url:-VIDEO_URL}"
}
if [[ -n "$episodes" ]]; then
    for number in ${episodes//,/ }; do
        audio="episode_$(printf '%03d' "$((10#$number))").mp3"
        [[ -f "$audio" ]] || { echo "Put the episode's audio in the root folder first, as $audio" >&2; exit 1; }
    done
elif [[ -n "$video_url" ]]; then
    step 'Download'
    bash scripts/03-download-audio/run.sh "$number" "$video_url"
    name="episode_$(printf '%03d' "$number")"
    if [[ -f "$name.mp3" ]] && ! has_subtitles "$name"; then
        episodes="$number"
    fi
else
    episodes="$(waiting)"
fi
if [[ -n "$episodes" ]]; then
    if [[ "${GANJI_SKIP_SETUP_CHECK:-}" != 1 ]] && ! gpu_ready; then
        echo 'No NVIDIA GPU is visible (nvidia-smi fails). Making subtitles needs it: check that nvidia-smi works' >&2
        echo 'in Windows and in Ubuntu; the Windows NVIDIA driver provides it to WSL.' >&2
        exit 1
    fi
    step "Transcribe episode $episodes (GPU)"
    bash scripts/04-transcribe/run.sh --episodes "$episodes"
    step 'Roman Urdu'
    bash scripts/05-romanize/run.sh --episodes "$episodes"
    step 'Word timing, missed speech and decoding loops (GPU)'
    bash scripts/06-format/run.sh --episodes "$episodes" --fill --loops --no-pace
    bash scripts/05-romanize/run.sh --alignment --episodes "$episodes"
    step 'Even timing'
    bash scripts/06-format/run.sh --episodes "$episodes" --skip-align
    step 'English (GPU)'
    bash scripts/06-format/run.sh --translate --episodes "$episodes"
fi
made="$(waiting --made)"
if [[ -n "$made" ]]; then
    step "Check the subtitles of episode $made"
    bash scripts/07-validate/run.sh --episodes "$made"
    step 'Delete the audio'
    for number in ${made//,/ }; do
        audio="episode_$(printf '%03d' "$number").mp3"
        rm -- "$audio"
        echo "Deleted $audio: the episode has its Roman Urdu and English subtitles."
    done
elif [[ -z "$episodes" ]]; then
    echo 'No new episode to make subtitles for.'
fi
step 'Sort the questions'
bash ganji-model/run.sh label
step 'Build the app'
bash app/run.sh
current=''
printf '\n=== Done  [%s] ===\n' "$(date +%H:%M)"
# An episode whose video had no chapters yet has no questions. The download step says so first, hours of
# output before this, so it is said again here, last, with the command that adds them later.
missing="$(without_questions "$asked" "$episodes" "$made")"
if [[ -n "$made" ]]; then
    echo "Episode $made is in the app. Preview it with $(hint app/run.sh --serve), then commit the changes."
    sorted="$(for n in ${made//,/ }; do [[ ",$missing," == *",$n,"* ]] || echo "$n"; done | paste -sd, -)"
    [[ -z "$sorted" ]] || echo "To check the categories the model guessed: $(hint ganji-model/run.sh label --review --episodes "$sorted")"
fi
for n in ${missing//,/ }; do
    echo "Episode $n has no questions yet: they come from the chapters of its YouTube video. Once it has them, add them with:"
    echo "  $(hint scripts/add-episode.sh "$n" "\"$(video_of "$n")\"")"
done
