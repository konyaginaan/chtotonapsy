#!/usr/bin/env python3
"""Сообщает Яндексу (IndexNow) о новых и изменившихся страницах журнала.

    python3 tools/indexnow.py _site/sitemap.xml [старый sitemap.xml] [--all]

Сравнивает свежую карту сайта со старой (той, что была на Pages до деплоя): отправляет
адреса, которых не было или у которых сменился lastmod. С --all (или без старой карты) —
все адреса. Ключ — единственный файл public/<32 hex>.txt, он лежит в корне журнала.
Ошибки только печатает: сборка из-за IndexNow падать не должна.
"""
import json, re, sys, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ENDPOINT = "https://yandex.com/indexnow"


def urls(path):
    try:
        text = Path(path).read_text(encoding="utf-8")
    except OSError:
        return None
    return {m.group(1): (m.group(3) or "") for m in
            re.finditer(r"<loc>([^<]+)</loc>(<lastmod>([^<]+)</lastmod>)?", text)}


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    new = urls(args[0]) or {}
    old = urls(args[1]) if len(args) > 1 else None
    if "--all" in sys.argv or not old:
        todo = sorted(new)
    else:
        todo = sorted(u for u, lm in new.items() if old.get(u) != lm)
    if not todo:
        print("IndexNow: новых и изменённых адресов нет")
        return
    keys = [p for p in (ROOT / "public").glob("*.txt") if re.fullmatch(r"[0-9a-f]{32}", p.stem)]
    if len(keys) != 1:
        print("IndexNow: не нашёлся ключ public/<ключ>.txt — пропускаю")
        return
    key = keys[0].stem
    base = todo[0].split("/chtotonapsy/")[0] + "/chtotonapsy"
    body = {"host": re.sub(r"^https?://([^/]+).*", r"\1", base), "key": key,
            "keyLocation": f"{base}/{key}.txt", "urlList": todo[:10000]}
    req = urllib.request.Request(ENDPOINT, data=json.dumps(body).encode(), method="POST",
                                 headers={"Content-Type": "application/json; charset=utf-8",
                                          "User-Agent": "chtotonapsy-pages"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            print(f"IndexNow: {len(todo)} адресов → {r.status}")
    except urllib.error.HTTPError as e:
        print(f"IndexNow: ответ {e.code}: {e.read()[:300]!r}")
    except Exception as e:  # сеть и прочее — не валим сборку
        print(f"IndexNow: не отправилось: {e}")


if __name__ == "__main__":
    main()
