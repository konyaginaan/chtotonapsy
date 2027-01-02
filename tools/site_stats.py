#!/usr/bin/env python3
"""Статистика журнала из Яндекс Метрики → заметка в Саду (Obsidian), проект «Канал @chtotonapsy».

    python3 -I tools/site_stats.py [дней=7] [путь к базе]

Токен Метрики (права metrika:read) лежит в связке ключей macOS:
    security add-generic-password -a "$USER" -s yandex-metrika-chtotonapsy -w
Пишет «Канал/Сайт/Сайт ГГГГ-ММ-ДД.md»: посещаемость, источники, поиск (поисковики и фразы),
страницы пересказов /r/, выпуски, цели
(пересказы, разделы, первоисточники, переход в канал) и какие пересказы открывали.
Выводы словами дописывает человек или Claude поверх цифр.
"""
from collections import defaultdict
import json, re, subprocess, sys, urllib.parse, datetime
from pathlib import Path

COUNTER = 114414582
OWN_CITY = "Limassol"
BOT_CITIES = {"Ashburn"}  # дата-центры: роботы и превью ссылок
GOALS = {"retelling": (686785100, "открыли пересказ"), "section": (686785117, "развернули раздел"),
         "source": (686785119, "перешли к первоисточнику"), "telegram": (686785120, "перешли в канал")}
DAYS = int(sys.argv[1]) if len(sys.argv) > 1 else 7
VAULT = Path(sys.argv[2]) if len(sys.argv) > 2 else Path.home() / "Сад" / "Инфраструктура"
ROOT = Path(__file__).resolve().parent.parent


def token():
    r = subprocess.run(["security", "find-generic-password", "-s", "yandex-metrika-chtotonapsy", "-w"],
                       capture_output=True, text=True)
    if r.returncode:
        sys.exit("Нет токена Метрики в связке ключей (yandex-metrika-chtotonapsy) — см. начало файла.")
    return r.stdout.strip()


TOKEN = None


def api(**params):
    params.setdefault("ids", COUNTER)
    params.setdefault("date1", f"{DAYS}daysAgo")
    params.setdefault("date2", "today")
    params.setdefault("accuracy", "full")
    url = "https://api-metrika.yandex.net/stat/v1/data?" + urllib.parse.urlencode(params)
    r = subprocess.run(["curl", "-sS", "-m", "60", "-H", f"Authorization: OAuth {TOKEN}", url],
                       capture_output=True, text=True)
    d = json.loads(r.stdout or "{}")
    if "errors" in d:
        sys.exit(f"Метрика ответила ошибкой: {d.get('message') or d['errors']}")
    return d


def rows(d):
    return [([x.get("name") or x.get("id") or "—" for x in r["dimensions"]], r["metrics"]) for r in d.get("data", [])]


def titles():
    """uid материала (<выпуск>-<k>) → название, по файлам выпусков (порядок как на сайте)."""
    order = ["science", "neuro", "journals", "community", "ru", "media", "culture"]
    out = {}
    for f in sorted((ROOT / "issues").glob("*.json")):
        d = json.loads(f.read_text())
        n = 0
        secs = d["sections"]
        if len(d["id"]) == 10:  # у дополнительного выпуска порядок разделов — как в JSON
            secs = sorted((s for s in secs if s["key"] in order), key=lambda s: order.index(s["key"]))
        for s in secs:
            for it in s["items"]:
                n += 1
                out[f"{d['id']}-{n}"] = it["title"]
    return out


def n(x):
    x = float(x)
    return str(int(round(x))) if abs(x - round(x)) < 0.05 or x >= 100 else f"{x:.1f}".replace(".", ",")


def main():
    global TOKEN
    TOKEN = token()
    today = datetime.date.today().isoformat()
    tot = api(metrics="ym:s:visits,ym:s:users,ym:s:pageviews,ym:s:avgVisitDurationSeconds,ym:s:bounceRate,ym:s:pageDepth")["totals"]
    visits, users, pv, dur, bounce, depth = tot
    src = rows(api(dimensions="ym:s:lastTrafficSource", metrics="ym:s:visits", sort="-ym:s:visits"))
    pages = rows(api(dimensions="ym:pv:URLPath", metrics="ym:pv:pageviews", sort="-ym:pv:pageviews", limit=30))
    # Поиск: какие поисковики и по каким фразам привели (фразы Яндекс и Google отдают не всегда).
    engines = rows(api(dimensions="ym:s:lastSearchEngine", metrics="ym:s:visits", sort="-ym:s:visits",
                       filters="ym:s:lastTrafficSource=='organic'"))
    phrases = rows(api(dimensions="ym:s:lastSearchPhrase", metrics="ym:s:visits", sort="-ym:s:visits", limit=30,
                       filters="ym:s:lastTrafficSource=='organic'"))
    # Отдельные страницы пересказов (/r/…): просмотры и визиты, которые с них начались.
    rpv = rows(api(dimensions="ym:pv:URLPath", metrics="ym:pv:pageviews", sort="-ym:pv:pageviews", limit=30,
                   filters="ym:pv:URLPath=@'/r/'"))
    rin = rows(api(dimensions="ym:s:startURLPath", metrics="ym:s:visits", sort="-ym:s:visits", limit=30,
                   filters="ym:s:startURLPath=@'/r/'"))
    gm = ",".join(f"ym:s:goal{gid}reaches" for gid, _ in GOALS.values())
    goals = api(metrics=gm)["totals"]
    params = rows(api(dimensions="ym:s:paramsLevel1,ym:s:paramsLevel2", metrics="ym:s:visits",
                      sort="-ym:s:visits", limit=50))
    names = titles()
    # Визиты из Лимасола — почти наверняка владелица канала (фильтра IP в Метрике нет); считаем читателей без них.
    city_utm = rows(api(dimensions="ym:s:regionCity,ym:s:UTMCampaign", metrics="ym:s:visits,ym:s:users",
                        sort="-ym:s:visits", limit=100))
    own = sum(float(m[0]) for d, m in city_utm if d[0] == OWN_CITY)
    bots = sum(float(m[0]) for d, m in city_utm if d[0] in BOT_CITIES)
    readers = float(visits) - own - bots
    # Метрика выкидывает из разреза по городам визиты с неизвестным городом, поэтому итоги по меткам — отдельным запросом.
    utm = rows(api(dimensions="ym:s:UTMCampaign", metrics="ym:s:visits", sort="-ym:s:visits", limit=100))
    tot_c = {d[0]: float(m[0]) for d, m in utm if d[0] not in ("—", None)}
    tot_c["без метки"] = float(visits) - sum(tot_c.values())
    own_c = defaultdict(float)
    for d, m in city_utm:
        if d[0] == OWN_CITY:
            own_c[d[1] if d[1] not in ("—", None) else "без метки"] += float(m[0])
    camp_rows = "\n".join(f"| {c} | {n(t)} | {n(own_c[c])} | **{n(t - own_c[c])}** |"
                          for c, t in sorted(tot_c.items(), key=lambda x: (x[0] == "без метки", -x[1])) if t > 0)
    cities = defaultdict(float)
    for d, m in city_utm:
        cities[d[0]] += float(m[0])
    if float(visits) - sum(cities.values()) > 0:
        cities["город не определен"] = float(visits) - sum(cities.values())
    city_rows = ", ".join(f"{c} — {n(v)}" for c, v in sorted(cities.items(), key=lambda x: -x[1]))

    goal_rows = "\n".join(f"| {label} | {n(v)} | {n(100 * float(v) / max(1, float(visits)))}% |"
                          for (gid, label), v in zip(GOALS.values(), goals))
    src_rows = "\n".join(f"| {d[0]} | {n(m[0])} |" for d, m in src) or "| — | 0 |"
    pie = "\n".join(f'    "{d[0].replace(chr(96), chr(39)).replace(chr(34), chr(39))}" : {n(m[0])}' for d, m in src if float(m[0]) > 0)
    search_total = sum(float(m[0]) for _, m in engines)
    engine_rows = "\n".join(f"| {d[0]} | {n(m[0])} |" for d, m in engines) or "| пока никто | — |"
    phrase_rows = "\n".join(f"| {d[0]} | {n(m[0])} |" for d, m in phrases if d[0] not in ("—", None)) or "| фраз нет | — |"
    entry = {d[0]: m[0] for d, m in rin}
    r_rows = "\n".join(f"| {d[0]} | {n(m[0])} | {n(entry.get(d[0], 0))} |" for d, m in rpv) or "| пока никто | — | — |"
    page_rows = "\n".join(f"| {d[0]} | {n(m[0])} |" for d, m in pages) or "| — | 0 |"
    ret = [(names.get(d[1], d[1]), m[0]) for d, m in params if d[0] == "uid"]
    sec = [(d[1], m[0]) for d, m in params if d[0] == "key"]
    ret_rows = "\n".join(f"| {t} | {n(v)} |" for t, v in ret[:15]) or "| пока никто | — |"
    sec_rows = "\n".join(f"| {t} | {n(v)} |" for t, v in sec) or "| пока никто | — |"

    out = VAULT / "Проекты" / "Канал @chtotonapsy" / "Сайт"
    out.mkdir(parents=True, exist_ok=True)
    (out / f"Сайт {today}.md").write_text(f"""---
дата: {today}
период: последние {DAYS} дней
cssclasses: [klodik]
---
# Журнал на сайте · {today}

> [!цифры] За {DAYS} дней
> - Визитов **{n(visits)}**, посетителей **{n(users)}**, просмотров страниц **{n(pv)}**.
> - Без Лимасола (скорее всего, это вы) и роботов — **{n(readers)}** визитов читателей; из Лимасола {n(own)}, роботов {n(bots)}.
> - В среднем **{n(depth)}** страницы за визит, **{n(float(dur) / 60)}** мин на сайте, отказов **{n(bounce)}%**.

## Откуда приходят
```dataviewjs
await dv.view("Шаблоны/scripts/график", `
pie showData
  title Визиты по источникам
{pie or '    "нет данных" : 1'}
`)
```

| Источник | Визиты |
|---|---|
{src_rows}

Сколько людей привел каждый пост (метка utm_campaign в ссылке; без Лимасола — колонка «Читатели», в ней могут быть и роботы):

| Метка | Всего визитов | Из Лимасола | Читатели |
|---|---|---|---|
{camp_rows or '| — | — | — | — |'}

Города: {city_rows or '—'}.

## Поиск
Из поисковиков — **{n(search_total)}** визитов.

| Поисковик | Визиты |
|---|---|
{engine_rows}

| Поисковая фраза | Визиты |
|---|---|
{phrase_rows}

## Страницы пересказов
| Страница | Просмотры | Визиты, начавшиеся с нее |
|---|---|---|
{r_rows}

## Что делают на сайте
| Действие | Сколько раз | На 100 визитов |
|---|---|---|
{goal_rows}

### Какие пересказы открывали
| Материал | Визиты с открытием |
|---|---|
{ret_rows}

### Какие разделы разворачивали
| Раздел | Визиты |
|---|---|
{sec_rows}

## Какие страницы смотрят
| Страница | Просмотры |
|---|---|
{page_rows}

## Выводы
> [!вывод] Что говорят цифры
> _Дописывается поверх цифр._
""", encoding="utf-8")
    print(f"Метрика: {n(visits)} визитов за {DAYS} дней → {out}")


if __name__ == "__main__":
    main()
