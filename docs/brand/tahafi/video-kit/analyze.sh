#!/usr/bin/env bash
# analyze.sh <source.mov> <name>  — facts needed to write a project JSON:
# black head (YAVG 64 = black in 10-bit), speech start/end, scene cuts, per-second contact sheet, 16 kHz voice for asr.mjs.
# Output in %TEMP%/tahafi-video/<name>/ (analysis.txt, sec.jpg, voice16k.wav).
set -e
V=$1; N=$2; W="$(cygpath -m "${TEMP:-/tmp}")/tahafi-video/$N"; mkdir -p "$W"
D=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$V")
{
echo "file: $V"; echo "duration: $D"
echo "YAVG first 1.5s (24/s):"; ffmpeg -hide_banner -t 1.5 -i "$V" -vf "scale=240:240,signalstats,metadata=print:key=lavfi.signalstats.YAVG" -an -f null - 2>&1 | grep -o "YAVG=[0-9.]*" | awk -F= '{printf "%d ", $2} END{print ""}'
echo "RMS first 1.5s (0.05s):"; ffmpeg -hide_banner -t 1.5 -i "$V" -vn -af "asetnsamples=2400,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level" -f null - 2>&1 | grep -o "RMS_level=[-0-9.inf]*" | awk -F= '{printf "%s ", int($2)} END{print ""}'
T0=$(awk -v d=$D 'BEGIN{print d-5}'); echo "RMS last 5s (0.1s) from $T0:"; ffmpeg -hide_banner -ss $T0 -i "$V" -vn -af "asetnsamples=4800,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level" -f null - 2>&1 | grep -o "RMS_level=[-0-9.inf]*" | awk -F= '{printf "%s ", int($2)} END{print ""}'
echo "cuts:"; ffmpeg -hide_banner -i "$V" -an -vf "scale=480:-1,select='gt(scene,0.25)',showinfo" -fps_mode vfr -f null - 2>&1 | grep -o "pts_time:[0-9.]*" | cut -d: -f2 | tr '\n' ' '; echo
} > "$W/analysis.txt"
ffmpeg -v error -y -i "$V" -vf "fps=1,scale=200:200,drawtext=fontfile='C\:/Windows/Fonts/arial.ttf':text='%{eif\:n\:d}':x=5:y=5:fontsize=28:fontcolor=yellow:box=1:boxcolor=black@0.6,tile=10x9" -frames:v 1 "$W/sec.jpg"
ffmpeg -v error -y -i "$V" -vn -ac 1 -ar 16000 "$W/voice16k.wav"
cat "$W/analysis.txt"
