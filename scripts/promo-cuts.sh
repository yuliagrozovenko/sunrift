#!/usr/bin/env bash
# Мастера с сохранённым HUD. Производные ролики не заменяют снимки реального боя.
set -euo pipefail
ffmpeg -v error -y -nostdin -i promo/gameplay.mp4 -an -c:v copy -movflags +faststart promo/social/silent.mp4
for source in gameplay portrait; do
  # Два разных эпизода из захвата, без изменения скорости и без подмены управления.
  ffmpeg -v error -y -nostdin -i "promo/$source.mp4" -filter_complex \
    '[0:v]trim=start=0:end=2.5,setpts=PTS-STARTPTS[a];[0:v]trim=start=3.5:end=6,setpts=PTS-STARTPTS[b];[a][b]concat=n=2:v=1:a=0,fade=out:st=4.75:d=0.25[v];[0:a]atrim=duration=5,afade=out:st=4.4:d=0.6[s]' \
    -map '[v]' -map '[s]' -r 24 -fps_mode cfr -c:v libx264 -threads 2 -crf 18 -pix_fmt yuv420p -c:a aac -movflags +faststart "promo/social/$source-ad.mp4"
done
