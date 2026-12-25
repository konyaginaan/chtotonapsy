#!/bin/bash
# Отправляет выпуск воркеру: сначала обложку (issues/<id>.jpg, если есть), затем сам выпуск —
# бот пришлёт черновик владельцу с кнопкой «Опубликовать».
#   tools/send-draft.sh issues/2026-11-20.json
# Ключ лежит в ~/.config/chtotonapsy/draft_key (тот же, что секрет DRAFT_KEY воркера).
set -euo pipefail
file="${1:?укажите файл выпуска}"
key=$(cat ~/.config/chtotonapsy/draft_key)
site=https://chtotonapsy.norevia.workers.dev
id=$(basename "$file" .json)
cover="${file%.json}.jpg"
if [ -f "$cover" ]; then
  curl -sS -m 60 -X PUT "$site/api/cover/$id" -H "Authorization: Bearer $key" \
    -H "Content-Type: image/jpeg" --data-binary @"$cover"
  echo
fi
answer=$(curl -sS -m 60 -X POST "$site/api/draft" \
  -H "Authorization: Bearer $key" -H "Content-Type: application/json" \
  --data-binary @"$file")
echo "$answer"
case "$answer" in *'"ok":true'*) ;; *) exit 1 ;; esac
# Сторож на GitHub дождётся кнопки «Опубликовать» и сразу соберёт сайт.
gh workflow run watch-publish.yml --repo konyaginaan/chtotonapsy --ref main -f id="$id" \
  || { echo "ВНИМАНИЕ: сторож не запустился, после публикации выполните: gh workflow run pages.yml" >&2; exit 1; }
