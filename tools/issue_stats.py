#!/usr/bin/env python3
"""Статистика по каждому выпуску журнала → заметка в Саду «Выпуски журнала — статистика.md».

    python3 -I tools/issue_stats.py [путь к базе]   (по умолчанию ~/Сад/Инфраструктура)

Берёт:
  • выпуски и номера постов — D1 (таблица issues, через wrangler), темы — issues/*.json;
  • просмотры, реакции и время поста — публичная страница t.me/chtotonapsy/<n>?embed=1;
  • сайт — Яндекс Метрика (функции api/token/titles из site_stats.py), метки utm_campaign=issue-N
    и отдельных постов, страницы выпусков и пересказов /r/, цели.
Лимасол (скорее всего, владелица) и дата-центры (Ашберн и т. п.) из «читателей» вычитаются.
Каждый запуск дописывает строку на выпуск в «Данные/выпуски.csv» (для графиков роста).
Числовые разделы заметки пересобираются; всё, что ниже заголовка «## Выводы», сохраняется как есть —
его пишет человек или Claude.
"""
import csv, datetime, html, importlib.util, json, re, subprocess, sys
from collections import defaultdict
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
VAULT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path.home() / "Сад" / "Инфраструктура"
PROJ = VAULT / "Проекты" / "Канал @chtotonapsy"
NOTE = PROJ / "Выпуски журнала — статистика.md"
CSV = PROJ / "Данные" / "выпуски.csv"
CY = ZoneInfo("Asia/Nicosia")
SITE_FROM = "2026-11-27"  # счётчик Метрики работает с вечера 27.11

spec = importlib.util.spec_from_file_location("site_stats", ROOT / "tools" / "site_stats.py")
ss = importlib.util.module_from_spec(spec)
sys_argv, sys.argv = sys.argv, ["site_stats"]
spec.loader.exec_module(ss)
sys.argv = sys_argv
OWN, BOTS = ss.OWN_CITY, ss.BOT_CITIES


def n(x):
    return ss.n(x)


def get(url):
    return subprocess.run(["curl", "-sL", "-m", "40", "-A", "Mozilla/5.0", url], capture_output=True, text=True).stdout


def post(i):
    """Просмотры, реакции, время выхода, текст одного поста."""
    b = get(f"https://t.me/chtotonapsy/{i}?embed=1")
    v = re.search(r'tgme_widget_message_views">([^<]+)<', b)
    d = re.search(r'datetime="([^"]+)"', b)
    react = 0
    for r in re.findall(r'class="tgme_reaction[^"]*">(.*?)</span>', b, re.S):
        parts = re.sub(r"<[^>]+>", " ", r).split()
        if parts:
            react += ss_num(parts[-1])
    t = re.search(r"tgme_widget_message_text[^>]*>(.*?)</div>", b, re.S)
    text = re.sub(r"<[^>]+>", "", html.unescape(re.sub(r"<br\s*/?>", "\n", t.group(1)))).strip() if t else ""
    return dict(id=i, views=ss_num(v.group(1)) if v else 0, react=react,
                dt=datetime.datetime.fromisoformat(d.group(1)).astimezone(CY) if d else None, text=text)


def ss_num(s):
    m = re.search(r"([\d.,]+)\s*([KM]?)", s or "")
    if not m:
        return 0
    return int(float(m.group(1).replace(",", ".")) * {"K": 1000, "M": 1000000}.get(m.group(2), 1))


def before(p):
    """Предыдущий самостоятельный пост (части альбома — с одинаковым временем — схлопываются в первый)."""
    i, prev = p["id"] - 1, None
    while i > 0:
        q = post(i)
        if not q["dt"]:
            i -= 1
            continue
        if prev and q["dt"] != prev["dt"]:
            return prev
        prev = q
        i -= 1
    return prev


def issues():
    r = subprocess.run(["npx", "wrangler", "d1", "execute", "chtotonapsy", "--remote", "--json", "--command",
                        "select id, channel_msg_id from issues where status='published' and channel_msg_id is not null order by id"],
                       capture_output=True, text=True, cwd=ROOT)
    rows = json.loads(r.stdout[r.stdout.index("["):])[0]["results"]
    out = []
    for k, row in enumerate(rows, 1):
        f = ROOT / "issues" / f"{row['id']}.json"
        d = json.loads(f.read_text()) if f.exists() else {}
        out.append(dict(num=k, id=row["id"], msg=row["channel_msg_id"], title=d.get("title", ""),
                        post_text=d.get("post", "")))
    return out


def api(**p):
    p.setdefault("date1", SITE_FROM)
    return ss.rows(ss.api(**p))


def main():
    ss.TOKEN = ss.token()
    today = datetime.date.today().isoformat()
    names = ss.titles()
    goal_ids = [g for g, _ in ss.GOALS.values()]  # пересказ, раздел, первоисточник, канал
    gm = ",".join(f"ym:s:goal{g}reaches" for g in goal_ids)

    # Метки: всего и по городам (Метрика выкидывает визиты с неизвестным городом из разреза по городам).
    tot = {d[0]: [float(x) for x in m] for d, m in api(dimensions="ym:s:UTMCampaign", limit=100,
           metrics="ym:s:visits,ym:s:users,ym:s:avgVisitDurationSeconds," + gm)}
    excl = defaultdict(lambda: [0.0] * 7)  # визиты, посетители, сек·визиты, 4 цели — Лимасол и роботы
    for d, m in api(dimensions="ym:s:UTMCampaign,ym:s:regionCity", limit=500,
                    metrics="ym:s:visits,ym:s:users,ym:s:avgVisitDurationSeconds," + gm):
        if d[1] == OWN or d[1] in BOTS:
            m = [float(x) for x in m]
            e = excl[(d[0], "own" if d[1] == OWN else "bot")]
            e[0] += m[0]; e[1] += m[1]; e[2] += m[2] * m[0]
            for j in range(4):
                e[3 + j] += m[3 + j]

    def camp(c):
        t = tot.get(c)
        if not t:
            return None
        o, b = excl[(c, "own")], excl[(c, "bot")]
        rv = t[0] - o[0] - b[0]
        return dict(visits=t[0], own=o[0], bots=b[0], readers=rv, users=t[1] - o[1] - b[1],
                    minutes=(t[2] * t[0] - o[2] - b[2]) / max(rv, 1) / 60,
                    goals=[t[3 + j] - o[3 + j] - b[3 + j] for j in range(4)])

    # Страницы выпусков и пересказов: просмотры всего и без Лимасола/роботов.
    pv, pv_own = defaultdict(float), defaultdict(float)
    for d, m in api(dimensions="ym:pv:URLPath", metrics="ym:pv:pageviews", limit=500, date1="2026-11-20"):
        pv[d[0]] += float(m[0])
    for d, m in api(dimensions="ym:pv:URLPath,ym:pv:regionCity", metrics="ym:pv:pageviews", limit=1000, date1="2026-11-20"):
        if d[1] == OWN or d[1] in BOTS:
            pv_own[d[0]] += float(m[0])

    # Какие материалы открывали и по каким первоисточникам уходили (без Лимасола и роботов).
    par, par_own = defaultdict(float), defaultdict(float)
    for d, m in api(dimensions="ym:s:paramsLevel1,ym:s:paramsLevel2", metrics="ym:s:visits", limit=1000):
        par[(d[0], d[1])] += float(m[0])
    for d, m in api(dimensions="ym:s:regionCity,ym:s:paramsLevel1,ym:s:paramsLevel2", metrics="ym:s:visits", limit=2000):
        if d[0] == OWN or d[0] in BOTS:
            par_own[(d[1], d[2])] += float(m[0])
    readers_par = {k: v - par_own[k] for k, v in par.items() if v - par_own[k] > 0}
    url_title = {}
    for f in sorted((ROOT / "issues").glob("*.json")):
        d = json.loads(f.read_text())
        for s in d["sections"]:
            for it in [a for i in s["items"] for a in [i] + (i.get("articles") or [])]:
                if isinstance(it.get("url"), str):
                    url_title.setdefault(it["url"], (d["id"], it["title"]))
                    m = re.search(r"10\.\d{4,}/\S+", it["url"])
                    if m:
                        url_title.setdefault("https://doi.org/" + m.group(0), (d["id"], it["title"]))

    iss = issues()
    data = []
    for it in iss:
        p = post(it["msg"])
        pr = before(p)
        c = camp(f"issue-{it['num']}")
        path = f"/chtotonapsy/issue/{it['id']}/"
        opened = sorted(((names.get(k[1], k[1]), v) for k, v in readers_par.items()
                         if k[0] == "uid" and k[1].startswith(it["id"] + "-")), key=lambda x: -x[1])
        src = sorted(((url_title[k[1]][1], v) for k, v in readers_par.items()
                      if k[0] == "url" and k[1] in url_title and url_title[k[1]][0] == it["id"]), key=lambda x: -x[1])
        plain = re.sub(r"<[^>]+>", "", it["post_text"])
        data.append(dict(**it, p=p, prev=pr, c=c, page=pv[path], page_r=pv[path] - pv_own[path],
                         opened=opened, src=src, chars=len(plain), links=it["post_text"].count("<a ")))

    # Снимок в CSV.
    CSV.parent.mkdir(parents=True, exist_ok=True)
    keep = [r for r in csv.reader(CSV.open())][1:] if CSV.exists() else []
    keep = [r for r in keep if r and r[0] != today]  # повторный запуск в тот же день заменяет строки
    with CSV.open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["дата_среза", "выпуск", "пост", "просмотры", "реакции", "визиты_читателей", "просмотры_страницы"])
        w.writerows(keep)
        for x in data:
            w.writerow([today, x["num"], x["msg"], x["p"]["views"], x["p"]["react"],
                        n(x["c"]["readers"]) if x["c"] else "", n(x["page_r"])])

    # Остальные метки — отдельные посты.
    other = [(c, camp(c)) for c in tot if c not in ("—", None) and not re.fullmatch(r"issue-\d+", c)]
    r_pages = sorted(((k, v, v - pv_own[k]) for k, v in pv.items() if "/r/" in k), key=lambda x: -x[1])

    # ---- Заметка ----
    def row(x):
        p, c = x["p"], x["c"]
        per100 = n(100 * p["react"] / p["views"]) if p["views"] else "—"
        when = p["dt"].strftime("%d.%m, %a %H:%M").replace("Mon", "пн").replace("Tue", "вт").replace("Wed", "ср") \
            .replace("Thu", "чт").replace("Fri", "пт").replace("Sat", "сб").replace("Sun", "вс") if p["dt"] else "—"
        if c:
            conv = f"{n(100 * c['readers'] / p['views'])}%" if p["views"] else "—"
            site = f"{n(c['readers'])} | {n(c['own'])} | {conv} | {n(c['minutes'])} | {n(c['goals'][0])} / {n(c['goals'][1])} / {n(c['goals'][2])}"
        else:
            site = "— | — | — | — | —"
        return (f"| {x['num']} | [{x['msg']}](https://t.me/chtotonapsy/{x['msg']}) | {x['title']} | {when} | "
                f"{p['views']} | {p['react']} | {per100} | {site} | {n(x['page_r'])} |")

    table = "\n".join(row(x) for x in data)
    labels = ", ".join(f'"№ {x["num"]}"' for x in data)
    views = ", ".join(str(x["p"]["views"]) for x in data)
    per100 = ", ".join(n(100 * x["p"]["react"] / max(1, x["p"]["views"])).replace(",", ".") for x in data)
    site = [x for x in data if x["c"]]
    s_labels = ", ".join(f'"№ {x["num"]}"' for x in site)
    s_read = ", ".join(n(x["c"]["readers"]).replace(",", ".") for x in site)
    s_conv = ", ".join(n(100 * x["c"]["readers"] / max(1, x["p"]["views"])).replace(",", ".") for x in site)

    neigh = "\n".join(
        f"| № {x['num']} | {x['prev']['id'] if x['prev'] else '—'} | "
        f"{(' '.join(x['prev']['text'].split())[:60].replace('|', '/') + '…') if x['prev'] and x['prev']['text'] else 'альбом/без текста'} | "
        f"{n((x['p']['dt'] - x['prev']['dt']).total_seconds() / 3600) + ' ч' if x['prev'] and x['p']['dt'] else '—'} | "
        f"{x['chars']} | {x['links']} |" for x in data)

    tops = []
    for x in data:
        o = "; ".join(f"{t} ({n(v)})" for t, v in x["opened"][:5]) or "—"
        s = "; ".join(f"{t} ({n(v)})" for t, v in x["src"][:4]) or "—"
        tops.append(f"### № {x['num']} · {x['title']}\n- Открывали пересказы: {o}\n- Уходили к первоисточнику: {s}")

    other_rows = "\n".join(f"| {c} | {n(v['visits'])} | {n(v['readers'])} | {n(v['minutes'])} | {n(v['goals'][0])} / {n(v['goals'][1])} |"
                           for c, v in other if v) or "| — | — | — | — | — |"
    r_rows = "\n".join(f"| {k.replace('/chtotonapsy/r/', '')} | {n(v)} | {n(r)} |" for k, v, r in r_pages) or "| пока никто | — | — |"

    hist = defaultdict(list)
    with CSV.open() as f:
        for r in csv.DictReader(f):
            hist[r["выпуск"]].append((r["дата_среза"], r["просмотры"]))

    gl = []
    for x in data:
        pts = sorted(hist.get(str(x["num"]), []))
        if len(pts) > 1:
            gl.append(f"| № {x['num']} | " + " · ".join(f"{d[8:10]}.{d[5:7]}: {v}" for d, v in pts) + " |")
    growth = ("| Выпуск | Просмотры поста на дату среза |\n|---|---|\n" + "\n".join(gl)) if gl else "Пока один срез."

    old_tail = ""
    if NOTE.exists():
        t = NOTE.read_text()
        i = t.find("\n## Выводы")
        if i >= 0:
            old_tail = t[i + 1:]
    tail = old_tail or "## Выводы\n> [!вывод] Что говорят цифры\n> (допишите)\n"

    NOTE.write_text(f"""---
дата: {today}
cssclasses: [klodik]
---
# Выпуски журнала — статистика

Обновлено {today}. Цифры поста — на сегодня (публичная страница Telegram). Сайт — Яндекс Метрика с вечера 27.11,
поэтому у № 1 и первых часов № 2 данных сайта нет. «Читатели» — визиты по метке выпуска без Лимасола (скорее всего, это вы)
и без дата-центров (роботы, превью ссылок). Время — по Кипру. Пересчитывается `tools/issue_stats.py`; история — [[выпуски.csv]].
Срезы канала — в [[Срез 2026-12-10|Аналитике]], выпуски — [[Обзор недели — выпуски]].

> [!цифры] Коротко
> - Выпусков: **{len(data)}**. Пост выпуска набирает в среднем **{n(sum(x['p']['views'] for x in data) / len(data))}** просмотров и **{n(sum(x['p']['react'] for x in data) / len(data))}** реакций.
> - С сайтом: в среднем **{n(sum(x['c']['readers'] for x in site) / max(1, len(site)))}** читателей приходят по ссылке выпуска, это **{n(sum(100 * x['c']['readers'] / x['p']['views'] for x in site) / max(1, len(site)))}%** от просмотров поста.
> - Отдельные страницы пересказов /r/: **{n(sum(v for _, v, _ in r_pages))}** просмотров за всё время, из них читателей — {n(sum(r for _, _, r in r_pages))}.

## По выпускам
| № | Пост | Тема | Вышел | Просмотры | Реакции | Реакций на 100 | Читатели на сайте | Визиты из Лимасола | Пост → сайт | Минут на визит | Пересказы / разделы / первоисточники | Просмотры страницы выпуска (читатели) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
{table}

«Пересказы / разделы / первоисточники» — сколько раз читатели открыли пересказ, развернули раздел и ушли по ссылке к статье.

```dataviewjs
await dv.view("Шаблоны/scripts/график", `
xychart-beta
  title "Просмотры поста выпуска"
  x-axis [{labels}]
  y-axis "просмотры"
  bar [{views}]
`)
```

```dataviewjs
await dv.view("Шаблоны/scripts/график", `
xychart-beta
  title "Реакций на 100 просмотров"
  x-axis [{labels}]
  y-axis "реакции"
  bar [{per100}]
`)
```

```dataviewjs
await dv.view("Шаблоны/scripts/график", `
xychart-beta
  title "Читатели на сайте по метке выпуска"
  x-axis [{s_labels}]
  y-axis "визиты"
  bar [{s_read}]
`)
```

```dataviewjs
await dv.view("Шаблоны/scripts/график", `
xychart-beta
  title "Пост → сайт, % от просмотров"
  x-axis [{s_labels}]
  y-axis "%"
  bar [{s_conv}]
`)
```

## Как набирают просмотры
{growth}

## Соседи и формат поста
| Выпуск | Пост перед ним | О чём | Через сколько после него | Знаков в посте | Ссылок в посте |
|---|---|---|---|---|---|
{neigh}

## Самые читаемые материалы
Только читатели (без Лимасола и роботов), за всё время, с любой метки.

{chr(10).join(tops)}

## Отдельные посты по материалам выпусков
| Метка | Визиты | Читатели | Минут на визит | Пересказы / разделы |
|---|---|---|---|---|
{other_rows}

## Страницы пересказов /r/
| Страница | Просмотры | Из них читатели |
|---|---|---|
{r_rows}

{tail}""")
    print(f"Выпусков: {len(data)} → {NOTE}")
    for x in data:
        c = x["c"]
        print(f"№{x['num']} пост {x['msg']}: {x['p']['views']} просм., {x['p']['react']} реакц.; "
              f"читателей {n(c['readers']) if c else '—'}")


if __name__ == "__main__":
    main()
