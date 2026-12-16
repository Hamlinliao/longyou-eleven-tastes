#!/bin/bash
# 龙游十一味 · 录屏 BGM 纯享剪辑
# 输入：原始录屏（无音轨；不随仓库分发，请用 REC 指定路径）、tools/audio/bgm-longyou.wav（配乐母带）
# 输出：默认写到项目上级目录的 龙游十一味-BGM纯享剪辑.mp4（可用 OUT 覆盖）
# 依赖：ffmpeg（libx264 + aac + ebur128）。可用 ffmpeg-static / brew install ffmpeg。
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
FF="${FF:-ffmpeg}"
REC="${REC:-$ROOT/../录屏.mov}"
BGM="$ROOT/tools/audio/bgm-longyou.wav"
OUT="${OUT:-$ROOT/../龙游十一味-BGM纯享剪辑.mp4}"
MIX="$ROOT/tools/video/bgm-only-mix.wav"

# 画面对照：录屏总长 111.33s。78.0s 起由终章回到首页；79.90s 首页稳定，
# 79.95s 起开始出现黑屏/窗口切换。因此保留 [0, 79.90s]，其后全部剪掉。
# 声音：仅配乐（无环境/食音；原录屏本身无音轨）。自配乐主旋律 11.2s 起播，
# 画面 0.15s 起播，0.9s 淡入；77.7s 起 2.2s 淡出；整体约 -15 LUFS。
"$FF" -hide_banner -loglevel error -y \
  -ss 11.2 -t 79.75 -i "$BGM" \
  -af "afade=t=in:st=0:d=0.9,afade=t=out:st=77.55:d=2.2,volume=-4.1dB,adelay=150|150,apad=whole_dur=79.9" \
  -t 79.9 -ar 48000 -ac 2 -c:a pcm_s16le "$MIX"

"$FF" -hide_banner -y -t 79.9 -i "$REC" -i "$MIX" \
  -map 0:v:0 -map 1:a:0 \
  -vf "scale=2560:-2:flags=lanczos,format=yuv420p" -r 60 -fps_mode cfr \
  -c:v libx264 -preset medium -crf 19 -profile:v high -level 5.1 \
  -x264-params "keyint=120:min-keyint=60:ref=3:bframes=3" \
  -c:a aac -b:a 256k -ar 48000 -ac 2 \
  -t 79.9 -movflags +faststart \
  -metadata title="龙游十一味 · A Taste of Longyou" \
  -metadata comment="Screen recording edit · BGM only · 《龙游拾味》" \
  "$OUT"

echo "done: $OUT"
