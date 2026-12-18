#!/usr/bin/env bash
# Один рендер на всю серию. Копируем только известные игровые файлы.
set -euo pipefail
stage=${2:?media directory}
commit=${3:?exact source SHA}
[[ "$commit" =~ ^[0-9a-f]{40}$ && "$(git rev-parse HEAD)" == "$commit" ]]
files=(promo/gameplay.mp4 promo/portrait.mp4 promo/social/gameplay-ad.mp4 promo/social/portrait-ad.mp4 promo/social/silent.mp4)
for level in 1 241 500; do files+=("release/screens/score-samples/sunrift-arena-$level.wav"); done
case "${1:?pack or restore}" in
  pack)
    mkdir -p "$stage"
    cp --parents -- "${files[@]}" "$stage"
    (cd "$stage"; echo "$commit" > COMMIT; sha256sum -- "${files[@]}" > SHA256SUMS.txt)
    ;;
  restore)
    [[ "$(cat "$stage/COMMIT")" == "$commit" ]]
    # Не используем имена из загруженного манифеста как пути. Сравниваем с нашим списком.
    (cd "$stage"; sha256sum -- "${files[@]}" | cmp - SHA256SUMS.txt)
    for name in "${files[@]}"; do mkdir -p "$(dirname "$name")"; cp -- "$stage/$name" "$name"; done
    ;;
  *) exit 2 ;;
esac
