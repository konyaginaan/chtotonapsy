#!/usr/bin/env python3
"""Статистика по каждому выпуску журнала → заметка в Саду «Обзор недели — выпуски.md».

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
NOTE = PROJ / "Обзор недели — выпуски.md"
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
    i, prev, parts = p["id"] - 1, None, 0
    while i > 0:
        q = post(i)
        if not q["dt"]:
            i -= 1
            continue
        if prev and q["dt"] != prev["dt"]:
            break
        prev, parts = q, parts + 1
        i -= 1
    if prev:
        prev["parts"] = parts
    return prev


def issues():
    r = subprocess.run(["npx", "wrangler", "d1", "execute", "chtotonapsy", "--remote", "--json", "--command",
                        "select id, channel_msg_id from issues where status='published' and channel_msg_id is not null order by id"],
                       capture_output=True, text=True, cwd=ROOT)
    rows = json.loads(r.stdout[r.stdout.index("["):])[0]["results"]
    out = []
    k = 0
    for row in rows:
        # Дополнительный выпуск (id длиннее даты) номера не имеет и недельную нумерацию не сдвигает.
        extra = len(row["id"]) > 10
        k += not extra
        f = ROOT / "issues" / f"{row['id']}.json"
        d = json.loads(f.read_text()) if f.exists() else {}
        items = [i for sec in d.get("sections", []) for i in sec["items"]]
        out.append(dict(num=row["id"] if extra else k, extra=extra, tag="доп." if extra else f"№ {k}",
                        camp=f"dop-{row['id'][11:]}" if extra else f"issue-{k}", id=row["id"], msg=row["channel_msg_id"], title=d.get("title", ""),
                        post_text=d.get("post", ""), items=sum(1 for i in items if not i.get("articles")),
                        articles=sum(len(i.get("articles") or []) for i in items)))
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
        c = camp(it["camp"])
        path = f"/chtotonapsy/issue/{it['id']}/"
        opened = sorted(((names.get(k[1], k[1]), v) for k, v in readers_par.items()
                         if k[0] == "uid" and re.fullmatch(re.escape(it["id"]) + r"-\d+", k[1])), key=lambda x: -x[1])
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

    # Остальные метки — отдельные посты; страницы пересказов /r/.
    other = [(c, camp(c)) for c in tot if c not in ("—", None) and not re.fullmatch(r"issue-\d+", c)
             and c not in {x["camp"] for x in data}]
    r_pv = sum(v for k, v in pv.items() if "/r/" in k)
    r_read = sum(v - pv_own[k] for k, v in pv.items() if "/r/" in k)

    hist = defaultdict(list)
    with CSV.open() as f:
        for r in csv.DictReader(f):
            hist[r["выпуск"]].append((r["дата_среза"], int(r["просмотры"])))

    def week(x):
        """Просмотры через неделю: срез, ближайший к 7-му дню после выхода (6–9 дней)."""
        if not x["p"]["dt"]:
            return None
        pub = x["p"]["dt"].date()
        best = [(abs((datetime.date.fromisoformat(d) - pub).days - 7), v) for d, v in hist[str(x["num"])]
                if 6 <= (datetime.date.fromisoformat(d) - pub).days <= 9]
        return min(best)[1] if best else None

    msg2num = {x["msg"]: x["tag"] for x in data}
    DOW = ["пн", "вт", "ср", "чт", "пт", "сб", "вс"]

    def prev_cell(x):
        q = x["prev"]
        if not q or not x["p"]["dt"]:
            return "—"
        what = f"альбом из {q['parts']}" if q.get("parts", 1) > 1 else f"выпуск {msg2num[q['id']]}" if q["id"] in msg2num else (" ".join(q["text"].split())[:25].replace("|", "/") + "…" if q["text"] else "без текста")
        return f"[{q['id']}](https://t.me/chtotonapsy/{q['id']}) {what}, за {n((x['p']['dt'] - q['dt']).total_seconds() / 3600)} ч"

    def when(x):
        p = x["p"]
        return f"{p['dt'].strftime('%d.%m')} {DOW[p['dt'].weekday()]} {p['dt'].strftime('%H:%M')}" if p["dt"] else "—"

    def site_cell(x):
        c, v = x["c"], x["p"]["views"]
        return f"{n(c['readers'])} ({n(100 * c['readers'] / v)}%)" if c and v and c["readers"] else "—"

    def row(x):
        p, w = x["p"], week(x)
        return (f"| {'доп.' if x['extra'] else x['num']} | [{x['title']}](https://konyaginaan.github.io/chtotonapsy/issue/{x['id']}/) | "
                f"{when(x)} | **{w if w is not None else '…'}** | {p['react']} | {site_cell(x)} | "
                f"[{x['msg']}](https://t.me/chtotonapsy/{x['msg']}) |")

    table = "\n".join(row(x) for x in reversed(data))
    # Средние, графики и сводка — только по недельным выпускам; дополнительные есть в таблице и карточках.
    weekly = [x for x in data if not x["extra"]]
    wk = [x for x in weekly if week(x) is not None]
    site = [x for x in weekly if x["c"] and x["p"]["views"]]
    last = weekly[-1]

    def chart(title, xs, vals, y):
        return f"""```dataviewjs
await dv.view("Шаблоны/scripts/график", `
xychart-beta
  title "{title}"
  x-axis [{", ".join(f'"№ {x["num"]}"' for x in xs)}]
  y-axis "{y}"
  bar [{", ".join(n(v).replace(",", ".") for v in vals)}]
`)
```"""

    cards = []
    for x in reversed(data):
        p, c = x["p"], x["c"]
        score = defaultdict(lambda: [0, 0])
        for t, v in x["opened"]:
            score[t][0] += v
        for t, v in x["src"]:
            score[t][1] += v
        top = sorted(score.items(), key=lambda kv: -(kv[1][0] + kv[1][1]))[:3]
        tops = "\n".join(f"> - {t} — {n(a)} / {n(b)}" for t, (a, b) in top) or "> - пока никто"
        site_txt = (f"{n(c['readers'])} читателей, {n(100 * c['readers'] / max(1, p['views']))}% от просмотров, "
                f"{n(c['minutes'])} мин на визит; пересказов открыли {n(c['goals'][0])}, к статьям ушли {n(c['goals'][2])}"
                if c else "нет данных (Метрика с 27.11)" if x["num"] == 1 else "пока никто")
        cards.append(f"""> [!note]- {x['tag']} · {x['title']}
> **Пост** [{x['msg']}](https://t.me/chtotonapsy/{x['msg']}) · {when(x)} · сейчас просмотров {p['views']}, реакций {p['react']} ({n(100 * p['react'] / max(1, p['views']))} на 100)
> **Сайт** {site_txt}
> **Пост перед ним** {prev_cell(x)} · ссылок в посте {x['links']} · материалов {x['items']}, статей {x['articles']}
> **Что читали** (пересказ / к статье):
{tops}""")

    other_line = "; ".join(f"{c} — {n(v['readers'])} визита, {n(v['minutes'])} мин" for c, v in other if v) or "нет"
    avg_w = sum(week(x) for x in wk) / max(1, len(wk))
    avg_c = sum(100 * x["c"]["readers"] / x["p"]["views"] for x in site) / max(1, len(site))

    old_tail = ""
    if NOTE.exists():
        t = NOTE.read_text()
        i = t.find("\n## Выводы")
        if i >= 0:
            old_tail = t[i + 1:]
    tail = old_tail or "## Выводы\n> [!вывод] Что говорят цифры\n> (допишите)\n"
    full = [x for x in wk]  # выпуски с недельной цифрой
    head = []
    if full:
        f = full[-1]
        others = [week(x) for x in full if x is not f]
        avg_o = sum(others) / max(1, len(others))
        cf = f["c"]
        head.append(f"> [!цифры] Неделя № {f['num']} «{f['title']}»")
        head.append(f"> - Просмотров за неделю **{week(f)}** (у остальных в среднем {n(avg_o)}), реакций **{f['p']['react']}**.")
        if cf:
            head.append(f"> - На сайт пришли **{n(cf['readers'])}** ({n(100 * cf['readers'] / max(1, f['p']['views']))}% от просмотров; в среднем {n(avg_c)}%).")
    if last is not (full[-1] if full else None):
        hrs = (datetime.datetime.now(CY) - last["p"]["dt"]).total_seconds() / 3600 if last["p"]["dt"] else 0
        cl = last["c"]
        head.append(f"> - Свежий № {last['num']} «{last['title']}»: за {n(hrs)} ч просмотров {last['p']['views']}, реакций {last['p']['react']}, на сайт {n(cl['readers']) if cl else 0}.")
    head = "\n".join(head)

    NOTE.write_text(f"""---
дата: {today}
cssclasses: [klodik]
---
Журнал: https://konyaginaan.github.io/chtotonapsy/ · обновлено {today}, само по пятницам · история: [[выпуски.csv]]

{head}

| № | Выпуск | Вышел | Просмотры за неделю | Реакции | На сайт | Пост |
|---|---|---|---|---|---|---|
{table}

{chr(10).join(c + chr(10) for c in cards)}
{chart("Просмотры поста за первую неделю", wk, [week(x) for x in wk], "просмотры")}

{chart("Пост → сайт, % от просмотров", site, [100 * x["c"]["readers"] / x["p"]["views"] for x in site], "%")}

Отдельные посты: {other_line}. Страницы пересказов /r/: {n(r_pv)} просмотров, читателей {n(r_read)}.

> [!info]- Как считается
> Пост — публичная страница Telegram, время по Кипру. «За неделю» — срез на 6–9-й день после выхода (… — неделя ещё не прошла).
> Сайт — Яндекс Метрика с вечера 27.11: у № 1 и первых часов № 2 данных нет. «Читатели» — визиты по метке issue-N (у дополнительных dop-<тема>) без Лимасола (это вы) и роботов (Ашберн).
> Материалов — материалы + статьи журналов. Пересчёт: `python3 -I tools/issue_stats.py` в ~/projects/chtotonapsy.

{tail}""")
    print(f"Выпусков: {len(data)} → {NOTE}")
    for x in data:
        c = x["c"]
        print(f"{x['tag']} {x['id']} пост {x['msg']}: {x['p']['views']} просм., {x['p']['react']} реакц.; "
              f"читателей {n(c['readers']) if c else '—'}")


if __name__ == "__main__":
    main()
