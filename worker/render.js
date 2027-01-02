/* Вёрстка журнала. Всё текстовое — через esc(), ссылки — только http(s). */

export const SECTIONS = {
  science:   { title: "Наука и исследования", short: "Наука" },
  neuro:     { title: "Мозг и психика",       short: "Мозг и психика" },
  journals:  { title: "Свежие номера журналов", short: "Журналы" },
  community: { title: "Сообщество",          short: "Сообщество" },
  ru:        { title: "Русскоязычное поле",  short: "По-русски" },
  media:     { title: "Подкасты и видео",    short: "Подкасты и видео" },
  culture:   { title: "Культура и медиа",    short: "Культура" },
};
const ORDER = ["science", "neuro", "journals", "community", "ru", "media", "culture"];

// Дополнительный выпуск (подборка вне недельной сетки): id = <дата>-<тема>, например 2027-01-02-nichego-ne-delat.
// Номера у него нет, и недельную нумерацию он не сдвигает.
export const ISSUE_ID = "\\d{4}-\\d{2}-\\d{2}(?:-[a-z][a-z0-9-]{0,39})?";
export const isExtra = (id) => String(id).length > 10;

const MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа",
  "сентября", "октября", "ноября", "декабря"];

// Префикс ссылок: "" на воркере, "/chtotonapsy" на GitHub Pages. Задаётся в начале каждого
// render*(): отрисовка синхронная, так что между запросами он не перепутается.
let B = "";
const issueHref = (id) => `${B}/issue/${id}/`;

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
// Короткие слова (союзы, предлоги: «и», «в», «на») не оставляем висеть в конце строки:
// неразрывный пробел привязывает их к следующему слову.
const tx = (s) => esc(s).replace(/(^|[\s(«]|&nbsp;)([А-Яа-яЁёA-Za-z]{1,2}) (?=\S)/g, "$1$2&nbsp;")
  .replace(/(^|[\s(«]|&nbsp;)([А-Яа-яЁёA-Za-z]{1,2}) (?=\S)/g, "$1$2&nbsp;");
const safeUrl = (u) => (/^https?:\/\//i.test(u || "") ? esc(u) : "#");

function parts(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return { y, m, d };
}
export function period(from, to) {
  const a = parts(from), b = parts(to);
  if (from === to) return `${b.d} ${MONTHS[b.m - 1]} ${b.y}`;
  if (a.y !== b.y) return `${a.d} ${MONTHS[a.m - 1]} ${a.y} – ${b.d} ${MONTHS[b.m - 1]} ${b.y}`;
  if (a.m !== b.m) return `${a.d} ${MONTHS[a.m - 1]} – ${b.d} ${MONTHS[b.m - 1]} ${b.y}`;
  return `${a.d}–${b.d} ${MONTHS[b.m - 1]} ${b.y}`;
}
// Дата материала: ГГГГ-ММ-ДД превращаем в «18 ноября», остальное оставляем как есть.
function itemDate(s) {
  if (!s) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return m ? `${+m[3]} ${MONTHS[+m[2] - 1]}` : s;
}
const plural = (n, one, few, many) => {
  const a = n % 10, b = n % 100;
  return n + " " + (a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many);
};
const countItems = (issue) => issue.sections.reduce((n, s) => n + s.items.length, 0);
// Разделы в порядке показа: {key, items, title, short, anchor}. У недельного выпуска порядок и названия
// постоянные. У дополнительного — порядок из JSON и свои названия (title); ключ даёт цвет, эмблему и фильтр
// на главной, поэтому один ключ может повторяться: якоря тогда science, science-2…
const sorted = (issue) => {
  if (!isExtra(issue.id))
    return ORDER.map((k) => issue.sections.find((s) => s.key === k)).filter((s) => s && s.items.length)
      .map((s) => ({ key: s.key, items: s.items, title: SECTIONS[s.key].title, short: SECTIONS[s.key].short, anchor: s.key }));
  const seen = {};
  return issue.sections.filter((s) => s.items.length).map((s) => {
    const k = (seen[s.key] = (seen[s.key] || 0) + 1);
    return { key: s.key, items: s.items, title: s.title || SECTIONS[s.key].title, short: s.title || SECTIONS[s.key].short,
      anchor: k > 1 ? `${s.key}-${k}` : s.key };
  });
};
// Номера недельных выпусков: порядковые, дополнительные пропускаем (number = null). Список — свежие сверху.
const numbered = (issues) => {
  let n = issues.filter((is) => !isExtra(is.id)).length;
  return issues.map((is) => (isExtra(is.id) ? null : n--));
};
const label = (is) => (isExtra(is.id) ? "Дополнительный выпуск" : `Выпуск № ${is.number}`);
const captioned = (is) => (isExtra(is.id) ? `${is.title}` : `№ ${is.number}. ${is.title}`);
const capDate = (is) => `${isExtra(is.id) ? "дополнительный выпуск · " : ""}${period(is.period_from, is.period_to)}`;
// [{it, key, uid, section}] в порядке показа; uid = <выпуск>-<номер> — по нему открывается пересказ (#r-uid).
const flat = (issue) => {
  let n = 0;
  return sorted(issue).flatMap((s) => s.items.map((it) => ({ it, key: s.key, section: s.title, uid: `${issue.id}-${++n}` })));
};

// Отдельные страницы пересказов (/r/<выпуск>-<название транслитом>/) — для поисковиков.
// Страницу получает пересказ не короче MIN_WORDS слов. Адрес зависит только от даты выпуска
// и названия, поэтому не меняется, если в выпуске переставят материалы.
const MIN_WORDS = 120;
const TR = { а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l",
  м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts", ч: "ch", ш: "sh", щ: "shch",
  ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya" };
const translit = (s) => String(s || "").toLowerCase().replace(/./gu, (c) => TR[c] ?? c)
  .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const words = (s) => String(s || "").trim().split(/\s+/).filter(Boolean).length;
const SLUG = new WeakMap(); // материал → адрес его страницы (заполняет retellingPages)
// [{it, key, uid, slug}] — пересказы выпуска, у которых есть своя страница.
export function retellingPages(issue) {
  const seen = new Set();
  return flat(issue).filter(({ it }) => it.retelling && words(it.retelling) >= MIN_WORDS).map((x) => {
    let base = translit(x.it.title);
    if (base.length > 64) base = base.slice(0, 64).replace(/-[^-]*$/, "");
    let slug = `${issue.id}-${base || x.uid.split("-").pop()}`, k = 2;
    while (seen.has(slug)) slug = `${issue.id}-${base}-${k++}`;
    seen.add(slug);
    SLUG.set(x.it, slug);
    return { ...x, slug };
  });
}
const rHref = (slug) => `${B}/r/${slug}/`;

const FONTS = "https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,500;1,600&family=Literata:ital,opsz,wght@0,7..72,400;0,7..72,600;1,7..72,400&family=Manrope:wght@500;600;700&display=swap";

const CSS = `
:root{
  --bg:#ece8e2; --paper:#f7f4ef; --ink:#1d2225; --muted:#5c6266; --faint:#8e9396;
  --rule:#d9d2c8; --accent:#b9532a; --accent-ink:#943f1d; --soft:#e4ddd3; --mark:#f0c7a6;
  --gold:#b8955a; --plum:#1c2729;
  --grad:linear-gradient(100deg,#b9532a 0%,#d98a5f 45%,#c9a24a 100%);
  --science:#3b7476; --neuro:#6b5b8c; --journals:#a67a26; --community:#b9532a; --ru:#9c4436; --media:#56698a; --culture:#2f6a5a;
  --shadow:0 1px 2px rgba(20,30,30,.05),0 18px 50px rgba(20,30,30,.10);
}
@media (prefers-color-scheme:dark){:root{
  --bg:#121617; --paper:#1a2022; --ink:#ece7df; --muted:#a9afb1; --faint:#7a8184;
  --rule:#2d3538; --on-accent:#1b1412; --accent:#ec9468; --accent-ink:#f5b08c; --soft:#232b2e; --mark:#5a3a2a;
  --science:#7fc4c2; --neuro:#b3a3d6; --journals:#e2be6e; --community:#ec9468; --ru:#e48a78; --media:#9fb3d6; --culture:#7fc7a8;
  --shadow:0 14px 40px rgba(0,0,0,.35);
}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font:400 17px/1.65 Literata,Georgia,serif;font-optical-sizing:auto}
a{color:inherit}
img{display:block;max-width:100%}
.wrap{max-width:1160px;margin:0 auto;padding:0 24px}
.over{font:700 11px/1.3 Manrope,system-ui,sans-serif;letter-spacing:.24em;text-transform:uppercase;color:var(--accent)}
.muted{color:var(--muted)}
h1,h2,h3{font-family:"Cormorant Garamond",Georgia,serif;font-weight:600;line-height:1.06;margin:0;letter-spacing:-.005em}
.gt{background:var(--grad);-webkit-background-clip:text;background-clip:text;color:transparent}

/* шапка */
.top{position:relative;z-index:5}
.top .wrap{display:flex;justify-content:space-between;align-items:center;gap:12px;height:68px}
.brand{display:flex;align-items:center;gap:10px;font:600 21px/1 "Cormorant Garamond",Georgia,serif;text-decoration:none}
.brand .psi{width:34px;height:34px;border-radius:50%;background:var(--accent);display:grid;place-items:center;
  color:#fff;font:italic 600 21px/1 "Cormorant Garamond",serif;box-shadow:0 0 0 2px rgba(255,255,255,.5) inset}
.brand i{font-style:italic}
.tg{font:600 12.5px/1 Manrope,sans-serif;letter-spacing:.02em;text-decoration:none;
  padding:11px 16px;border-radius:99px;white-space:nowrap;border:1px solid var(--rule);background:var(--paper)}
.tg:hover{border-color:var(--accent);color:var(--accent)}
.on-hero .top{position:absolute;left:0;right:0;top:0;color:#f6f1ea}
.on-hero .top .tg,.on-hero .top .mbtn{background:rgba(16,24,26,.35);border-color:rgba(246,241,234,.45);color:#f6f1ea;backdrop-filter:blur(8px)}
.tr{display:flex;gap:8px;align-items:center}
.tsub{font:700 12.5px/1 Manrope,sans-serif;letter-spacing:.02em;text-decoration:none;display:inline-flex;align-items:center;gap:8px;
  padding:11px 16px;border-radius:99px;white-space:nowrap;background:var(--accent);color:var(--on-accent,#fff);border:1px solid var(--accent);box-shadow:0 2px 10px rgba(0,0,0,.12)}
.tsub:hover{background:var(--accent-ink);border-color:var(--accent-ink)}
.tsub .tgi{width:16px;height:16px;flex:none}
.fsub{position:fixed;right:18px;bottom:18px;z-index:20;padding:13px 18px;font-size:13.5px;box-shadow:0 6px 24px rgba(0,0,0,.25);
  opacity:0;transform:translateY(12px);pointer-events:none;transition:opacity .25s,transform .25s}
.fsub.on{opacity:1;transform:none;pointer-events:auto}
.nsub{display:block;margin:28px 0 4px;padding:16px 18px;border-radius:10px;background:var(--accent);color:var(--on-accent,#fff);text-decoration:none}
.nsub .k{display:block;font:600 11px/1.3 Manrope,sans-serif;letter-spacing:.12em;text-transform:uppercase;opacity:.85;margin-bottom:6px}
.nsub .v{display:block;font-size:19px;line-height:1.25}
.nsub:hover{background:var(--accent-ink)}
.mbtn{font:600 12.5px/1 Manrope,sans-serif;letter-spacing:.02em;padding:11px 16px;border-radius:99px;border:1px solid var(--rule);
  background:var(--paper);color:inherit;cursor:pointer;display:inline-flex;gap:10px;align-items:center}
.mbtn:hover{border-color:var(--accent)}
.mbtn span{display:grid;gap:4px}.mbtn span i{display:block;width:16px;height:1.5px;background:currentColor}

/* меню на весь экран: слева пункты, справа обложка того, на что навели */
.menu{position:fixed;inset:0;z-index:30;display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);background:var(--paper);color:var(--ink);
  clip-path:inset(0 100% 0 0);visibility:hidden;transition:clip-path .7s cubic-bezier(.7,0,.2,1),visibility 0s .7s}
.menu.open{clip-path:inset(0 0 0 0);visibility:visible;transition:clip-path .7s cubic-bezier(.7,0,.2,1),visibility 0s}
body.mopen{overflow:hidden}
.ml{padding:0 clamp(20px,5vw,64px) 32px;display:flex;flex-direction:column;overflow:auto}
.mtop{display:flex;justify-content:space-between;align-items:center;gap:12px;height:68px;flex:none}
.menu ol{list-style:none;margin:28px 0 0;padding:0;counter-reset:m}
.menu li{counter-increment:m;border-top:1px solid var(--rule)}
.menu li:last-child{border-bottom:1px solid var(--rule)}
.menu li a{display:flex;align-items:baseline;gap:18px;padding:13px 0;text-decoration:none;font:500 clamp(26px,3.3vw,40px)/1.08 "Cormorant Garamond",Georgia,serif;
  transition:padding .4s cubic-bezier(.3,.7,.2,1),color .25s}
.menu li a:before{content:counter(m,decimal-leading-zero);font:600 11px/1 Manrope,sans-serif;color:var(--faint);letter-spacing:.1em;width:22px;flex:none}
.menu li a:hover,.menu li a:focus-visible{padding-left:14px;color:var(--accent);outline:none}
.menu li a small{margin-left:auto;white-space:nowrap;font:italic 400 15px/1 Literata,Georgia,serif;color:var(--muted)}
.mems{display:flex;gap:6px;margin-top:auto;padding-top:28px}
.mems img{width:30px;height:30px;border-radius:50%;box-shadow:0 0 0 1.5px var(--gold)}
.mr{position:relative;background:var(--plum);overflow:hidden}
.mr img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0;transform:scale(1.06);transition:opacity .5s,transform 1.4s}
.mr img.on{opacity:1;transform:none}
.mr:after{content:"";position:absolute;inset:0;background:linear-gradient(0deg,rgba(16,24,26,.7),transparent 45%)}
.mcap{position:absolute;left:28px;right:28px;bottom:26px;z-index:1;color:#f6f1ea;font:italic 500 26px/1.2 "Cormorant Garamond",Georgia,serif}

/* главная: обложка */
.hero{position:relative;min-height:min(92vh,780px);color:#f6f1ea;display:flex;align-items:center;overflow:hidden;
  background:#1c2729 image-set(url("{{B}}/assets/hero.webp") 1x) center 30%/cover no-repeat}
.hero:before{content:"";position:absolute;inset:0;
  background:linear-gradient(90deg,rgba(16,24,26,.82) 0%,rgba(16,24,26,.55) 34%,rgba(16,24,26,.1) 62%,rgba(16,24,26,0) 80%)}
.hero .wrap{position:relative;width:100%;padding-top:110px;padding-bottom:150px}
.hero .over{color:#f0c7a6}
.hero h1{font-size:clamp(54px,9vw,118px);font-weight:500;line-height:.95;margin:18px 0 22px;max-width:640px;text-shadow:0 4px 40px rgba(20,0,30,.5)}
.hero h1 em{font-style:italic;color:#f0b48c;position:relative;display:inline-block}
.hand{position:absolute;left:-3%;bottom:-.08em;width:106%;height:.3em;overflow:visible;pointer-events:none}
.hand path{fill:none;stroke:#c9a24a;stroke-width:3;stroke-linecap:round;stroke-dasharray:1200;stroke-dashoffset:1200;
  animation:draw 1.5s .5s cubic-bezier(.6,0,.2,1) forwards}
@keyframes draw{to{stroke-dashoffset:0}}
.hero p{max-width:520px;font-size:18.5px;line-height:1.6;color:#e9e3da;margin:0}
.cta{display:flex;flex-wrap:wrap;gap:12px;margin-top:32px}
/* кнопка «чернила»: заливка поднимается снизу волной, стрелка уходит вправо и возвращается слева */
.btn{position:relative;display:inline-flex;align-items:center;gap:14px;overflow:hidden;isolation:isolate;
  font:700 12px/1 Manrope,sans-serif;letter-spacing:.16em;text-transform:uppercase;text-decoration:none;padding:18px 22px 18px 26px;
  border-radius:2px;background:#b9532a;border:1px solid #b9532a;color:#fff;white-space:nowrap;transition:color .45s}
.btn:before{content:"";position:absolute;inset:-1px;z-index:-1;background:#1c2729;transform:translateY(101%);
  border-radius:50% 50% 0 0/45% 45% 0 0;transition:transform .55s cubic-bezier(.7,0,.2,1),border-radius .55s}
.btn:hover:before,.btn:focus-visible:before{transform:none;border-radius:0}
.ar{position:relative;width:16px;height:14px;overflow:hidden;flex:none}
.ar i{position:absolute;inset:0;display:grid;place-items:center;font-style:normal;transition:transform .45s cubic-bezier(.7,0,.2,1)}
.ar i+i{transform:translateX(-130%)}
.btn:hover .ar i:first-child,.tile:hover .ar i:first-child{transform:translateX(130%)}
.btn:hover .ar i+i,.tile:hover .ar i+i{transform:none}
.btn.ghost{background:transparent;border-color:rgba(246,241,234,.6)}
.btn.ghost:before{background:#f6f1ea}
.btn.ghost:hover,.btn.ghost:focus-visible{color:#1c2729}
.fade{position:absolute;left:0;right:0;bottom:-1px;height:140px;background:linear-gradient(0deg,var(--bg),transparent);pointer-events:none}

/* свежий выпуск */
.feat{position:relative;margin-top:-60px;z-index:2;background:var(--paper);border-radius:4px;box-shadow:var(--shadow);
  display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);overflow:hidden;border:1px solid var(--rule)}
.feat .cv{display:flex;align-items:center;position:relative;overflow:hidden;background:var(--plum)}
.feat .cv .bg{position:absolute;inset:-30px;background:center/cover no-repeat;filter:blur(22px) brightness(.55);transform:scale(1.1)}
.feat .cv img{position:relative}
.feat .cv img{width:100%;height:auto;aspect-ratio:16/9;box-shadow:0 20px 50px rgba(20,0,30,.45)}
/* у выпуска есть своя картинка — она занимает всю левую часть, без надписей обложки */
.feat .cv.art{min-height:340px}
.feat .cv.art img{position:absolute;inset:0;width:100%;height:100%;aspect-ratio:auto;object-fit:cover;object-position:right center;box-shadow:none}
.feat .tx{padding:clamp(24px,4vw,44px);display:flex;flex-direction:column;justify-content:center}
.feat h2{font-size:clamp(32px,4vw,48px);margin:12px 0 14px}
.feat h2 a{text-decoration:none}
.feat h2 a:hover{color:var(--accent)}
.feat .lead{font-size:16.5px;color:var(--muted);margin:0}
.feat .btn{align-self:flex-start;margin-top:24px}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:20px}
.chip{font:600 12.5px/1 Manrope,system-ui,sans-serif;padding:6px 13px 6px 6px;border-radius:99px;background:var(--soft);
  color:var(--ink);border:1px solid transparent;display:inline-flex;align-items:center;gap:8px;text-decoration:none;transition:border-color .2s}
.chip:hover{border-color:var(--c,var(--accent))}
.em{width:24px;height:24px;border-radius:50%;flex:none;object-fit:cover;box-shadow:0 0 0 1.5px var(--gold)}
.dot{width:7px;height:7px;border-radius:50%;background:var(--c,var(--accent));flex:none}

/* сетка: материалы + выпуски */
.grid{max-width:860px;margin:80px auto 90px}
.more-w{text-align:center;margin-top:28px}.more .mn{color:var(--faint);font-weight:500}
main .about{margin-top:64px}
.h-sec{display:flex;align-items:baseline;justify-content:space-between;gap:12px;padding-bottom:12px;margin-bottom:6px;position:relative}
.h-sec:after{content:"";position:absolute;left:0;right:0;bottom:0;height:1px;background:var(--ink)}
.h-sec h2{font-size:38px}
.tools{display:flex;flex-wrap:wrap;gap:8px;margin:20px 0 8px}
.search{flex:1 1 240px;font:500 15px/1 Manrope,system-ui,sans-serif;color:var(--ink);background:var(--paper);
  border:1px solid var(--rule);border-radius:2px;padding:13px 18px;min-width:0}
.search:focus{outline:2px solid var(--accent);outline-offset:1px}
.filter{cursor:pointer}
.filter[aria-pressed=true]{background:var(--ink);color:var(--bg)}

.item{padding:26px 0;border-bottom:1px solid var(--rule);position:relative}
/* номер материала: на широком экране на левом поле, как в бумажном журнале */
.no{font:italic 600 22px/1 "Cormorant Garamond",Georgia,serif;color:var(--c);margin-bottom:8px}
@media (min-width:1200px){.body .no{position:absolute;left:-150px;top:-1px;width:120px;text-align:right;margin:0;
  border-top:1px solid var(--ink);padding-top:12px;font-size:32px}}
.meta{font:600 12px/1.5 Manrope,system-ui,sans-serif;color:var(--muted);letter-spacing:.02em;display:flex;flex-wrap:wrap;gap:4px 10px;align-items:center}
.meta .kind{color:var(--c);text-transform:uppercase;letter-spacing:.12em;display:inline-flex;gap:6px;align-items:center;font-family:Manrope,sans-serif;font-size:10.5px;font-weight:600}
.item h3{font-size:27px;margin:9px 0 6px;font-weight:600}
.item h3 a{text-decoration:none;background-image:linear-gradient(var(--mark),var(--mark));
  background-size:0 38%;background-position:0 88%;background-repeat:no-repeat;transition:background-size .3s}
.item h3 a:hover{background-size:100% 38%}
.ext{font:400 .62em/1 Manrope,sans-serif;color:var(--faint);margin-left:5px}
.authors{font-style:italic;color:var(--muted);font-size:15px;margin:0 0 7px}
.item p.sum{margin:0;font-size:16.5px}
.arts{list-style:none;margin:14px 0 0;padding:4px 0 4px 18px;border-left:3px solid var(--c);font-size:15.5px;border-radius:2px}
.arts li{padding:7px 0;line-height:1.45}
.arts a{text-decoration:none;font-weight:600}
.arts a:hover{color:var(--accent)}
.arts .o{display:block;font-size:13.5px;color:var(--muted);font-style:italic}
.flag{font:700 10px/1 Manrope,system-ui,sans-serif;text-transform:uppercase;letter-spacing:.1em;border-radius:2px;padding:4px 7px;
  color:var(--culture);border:1px solid currentColor}
.from{font:600 12.5px/1 Manrope,system-ui,sans-serif;color:var(--faint);margin-top:12px;display:inline-block;text-decoration:none}
.from:hover{color:var(--accent)}
.empty{padding:40px 0;color:var(--muted);font-style:italic}

/* архив выпусков веером */
.arch{margin-top:84px}
.fan{position:relative;height:clamp(230px,23vw,290px);margin-top:18px;--w:min(340px,38vw)}
.fan .card{position:absolute;left:50%;bottom:22px;width:var(--w);margin-left:calc(var(--w) / -2);aspect-ratio:16/9;border-radius:6px;overflow:hidden;
  z-index:var(--z);background:var(--plum);box-shadow:0 18px 40px rgba(20,10,10,.3);transform-origin:50% 100%;
  transform:translateX(calc(var(--o) * 34px)) rotate(calc(var(--o) * 6deg));transition:transform .65s cubic-bezier(.3,.7,.2,1),box-shadow .3s}
.fan .card img{width:100%;height:100%;object-fit:cover}
.fan:hover .card,.fan:focus-within .card{transform:translateX(calc(var(--o) * var(--sp))) rotate(calc(var(--o) * 2.5deg))}
.fan .card:hover,.fan .card:focus-visible{z-index:20;box-shadow:0 30px 60px rgba(20,10,10,.4);
  transform:translateX(calc(var(--o) * var(--sp))) translateY(-22px) rotate(0deg)!important;outline:none}
.fan-cap{text-align:center;margin:4px 0 0;font:italic 500 24px/1.3 "Cormorant Garamond",Georgia,serif;min-height:1.3em}
.fan-cap span{font:600 12px/1 Manrope,sans-serif;font-style:normal;color:var(--faint);margin-left:10px}
.older{text-align:center;font:600 13px/1.8 Manrope,sans-serif;color:var(--muted)}
.issues{list-style:none;margin:18px 0 0;padding:0}
.issues li{border-bottom:1px solid var(--rule)}
.issues a{display:grid;grid-template-columns:92px 1fr;gap:14px;align-items:center;padding:14px 0;text-decoration:none}
.issues img{width:92px;aspect-ratio:16/9;object-fit:cover;border-radius:10px;background:var(--plum)}
.issues .n{font:600 11px/1 Manrope,sans-serif;color:var(--accent);letter-spacing:.06em}
.issues .t{font:600 20px/1.12 "Cormorant Garamond",Georgia,serif;margin-top:5px}
.issues a:hover .t{color:var(--accent)}
.issues .d{font:500 12px/1.3 Manrope,system-ui,sans-serif;color:var(--faint);margin-top:5px}
aside .sticky{position:sticky;top:24px}
.about{margin-top:32px;padding:24px;border-radius:4px;font-size:15px;color:var(--muted);background:var(--paper);border:1px solid var(--rule)}
.about b{color:var(--ink);font-weight:600}
.about .ems{display:flex;margin-bottom:14px}
.about .ems img{width:34px;height:34px;border-radius:50%;margin-right:-8px;box-shadow:0 0 0 2px var(--paper)}

/* страница выпуска */
.draft{position:fixed;left:0;right:0;bottom:0;z-index:20;background:#f0c7a6;color:#3b2a00;font:700 13px/1.4 Manrope,system-ui,sans-serif;text-align:center;padding:10px 16px}
.ihero{position:relative;color:#f6f1ea;overflow:hidden;
  background:#1c2729 url("{{B}}/assets/cover-bg.webp") right center/cover no-repeat}
.ihero:before{content:"";position:absolute;inset:0;background:linear-gradient(90deg,rgba(16,24,26,.88),rgba(16,24,26,.6) 50%,rgba(16,24,26,.15))}
.ihead{position:relative;max-width:780px;padding:120px 0 150px}
.back{font:600 13px/1 Manrope,system-ui,sans-serif;color:#e9ddd0;text-decoration:none}
.back:hover{color:#fff}
.ihead .over{margin-top:34px;color:#f0c7a6}
.ihead h1{font-size:clamp(44px,7vw,84px);margin:14px 0 22px;font-weight:500;line-height:.98}
.ihead .lead{font:italic 400 19px/1.6 Literata,Georgia,serif;color:#e6dfd5;margin:0}
/* вопросы выпуска печатаются с кареткой */
.ask{margin:28px 0 0;font:500 clamp(25px,3.2vw,36px)/1.15 "Cormorant Garamond",Georgia,serif;color:#f6f1ea;min-height:2.5em}
.ask-k{display:block;font:700 11px/1 Manrope,sans-serif;letter-spacing:.24em;text-transform:uppercase;color:#f0c7a6;margin-bottom:12px}
.car{display:inline-block;width:2px;height:.85em;background:#c9a24a;margin-left:3px;vertical-align:-.06em;animation:blink 1s steps(1) infinite}
@keyframes blink{50%{opacity:0}}
.toc{display:flex;flex-wrap:wrap;gap:8px;margin:30px 0 0}
.ihead .chip{background:rgba(246,241,234,.1);color:#f6f1ea;border-color:rgba(246,241,234,.3);backdrop-filter:blur(6px)}
.body{max-width:780px;margin:0 auto 40px}
.sec{margin-top:56px;scroll-margin-top:20px;border-bottom:1px solid var(--rule)}
.sec>summary{list-style:none;cursor:pointer;padding:6px 0 14px}
.sec>summary::-webkit-details-marker{display:none}
.sec .tog{width:36px;height:36px;border-radius:50%;border:1px solid var(--rule);display:grid;place-items:center;flex:none;
  color:var(--muted);font:400 20px/1 Manrope,sans-serif;transition:transform .25s,border-color .2s}
.sec>summary:hover .tog{border-color:var(--c);color:var(--c)}
.sec[open] .tog{transform:rotate(45deg)}
.sec .peek{font:500 13.5px/1.5 Manrope,system-ui,sans-serif;color:var(--faint);margin:6px 0 0 90px}
.sec[open] .peek{display:none}
.allsw{background:none;border:0;padding:0;margin-top:22px;font:700 11px/1 Manrope,sans-serif;letter-spacing:.2em;text-transform:uppercase;
  color:#f0c7a6;cursor:pointer}
.sec-h{display:flex;align-items:center;gap:18px;margin-bottom:6px}
.sec-h img{width:72px;height:72px;border-radius:50%;box-shadow:0 0 0 2px var(--gold),0 10px 24px rgba(70,20,60,.18);flex:none}
.sec-h h2{font-size:40px;min-width:0;overflow-wrap:anywhere}
.sec-h .rule{flex:1;height:2px;background:linear-gradient(90deg,var(--c),transparent)}
.sec-h .cnt{font:600 12px/1 Manrope,sans-serif;color:var(--c)}
.inav{max-width:780px;margin:24px auto 80px;display:grid;grid-template-columns:1fr 1fr;gap:16px}
.inav a{display:block;padding:20px;border:1px solid var(--rule);border-radius:18px;text-decoration:none;background:var(--paper)}
.inav a:hover{border-color:var(--accent)}
.inav .over{font-size:10.5px}
.inav .t{font:600 21px/1.2 "Cormorant Garamond",Georgia,serif;margin-top:6px}
.inav .r{text-align:right;grid-column:2}
/* футер: одна большая плитка и огромное слово, срезанное краем страницы */
.foot{position:relative;background:var(--plum);color:#a9b0b1;margin-top:40px;padding:72px 0 0;overflow:hidden;
  font:500 13px/1.6 Manrope,system-ui,sans-serif}
.tile{display:flex;flex-direction:column;justify-content:space-between;gap:40px;min-height:200px;padding:22px 26px 26px;text-decoration:none;
  color:#f6f1ea;border:1px solid rgba(246,241,234,.2);border-radius:4px;transition:background .45s,border-color .45s}
.tile:hover,.tile:focus-visible{background:#b9532a;border-color:#b9532a;outline:none}
.tile .k{font:700 11px/1 Manrope,sans-serif;letter-spacing:.2em;text-transform:uppercase;opacity:.75}
.tile .v{display:flex;justify-content:space-between;align-items:flex-end;gap:20px;font:500 clamp(36px,5.4vw,64px)/1 "Cormorant Garamond",Georgia,serif}
.tile .ar{width:30px;height:32px;font:400 28px/1 Manrope,sans-serif}
.fmeta{display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px 24px;margin-top:22px}
.giant{font:italic 500 clamp(44px,10.6vw,132px)/.8 "Cormorant Garamond",Georgia,serif;white-space:nowrap;text-align:center;letter-spacing:-.02em;
  margin:36px 0 -.2em;color:transparent;background:linear-gradient(180deg,#e9ddd0 5%,rgba(233,221,208,.06) 92%);-webkit-background-clip:text;background-clip:text;user-select:none}
@media (prefers-reduced-motion:reduce){.hand path{animation:none;stroke-dashoffset:0}.btn:before,.menu,.fan .card{transition:none}.car{animation:none}}

/* заметка-пересказ */
.rt{margin-top:14px;font:600 12px/1 Manrope,system-ui,sans-serif;letter-spacing:.02em;color:var(--accent);background:var(--soft);
  border:1px solid transparent;border-radius:99px;padding:10px 16px 10px 13px;cursor:pointer;display:inline-flex;gap:8px;align-items:center;transition:all .2s}
.rt:hover{background:var(--accent);color:#fff}
.rt svg{width:14px;height:14px}
dialog.note{border:0;padding:0;width:min(700px,calc(100% - 32px));max-width:none;max-height:min(86vh,920px);
  border-radius:6px;background:var(--paper);color:var(--ink);box-shadow:0 40px 100px rgba(10,20,20,.45);overflow:hidden}
dialog.note[open]{display:flex;flex-direction:column;animation:pop .25s ease-out}
dialog.note:before{content:"";height:4px;flex:none;background:var(--accent)}
dialog.note::backdrop{background:rgba(16,24,26,.55);backdrop-filter:blur(5px)}
@keyframes pop{from{opacity:0;transform:translateY(14px) scale(.98)}to{opacity:1;transform:none}}
.ns{overflow:auto;padding:34px 42px 30px;overscroll-behavior:contain}
.nx{position:absolute;top:22px;right:16px;width:40px;height:40px;border-radius:50%;border:1px solid var(--rule);
  background:var(--paper);color:var(--muted);font:400 22px/1 Manrope,sans-serif;cursor:pointer;z-index:1}
.nx:hover{color:var(--accent);border-color:var(--accent)}
.note .meta{padding-right:44px}
.note h3{font-size:34px;margin:10px 0 8px;font-weight:600}
.note .orig{font-style:italic;color:var(--muted);font-size:15px;margin:0 0 20px}
.note .nb p{margin:0 0 14px;font-size:17px;line-height:1.72}
.note .nb p:first-child::first-letter{font:500 3.4em/.8 "Cormorant Garamond",serif;float:left;margin:6px 10px 0 0;color:var(--accent)}
.nf{display:flex;flex-wrap:wrap;justify-content:space-between;gap:10px 16px;align-items:center;border-top:1px solid var(--rule);
  margin-top:12px;padding-top:16px;font:600 12.5px/1.4 Manrope,system-ui,sans-serif;color:var(--faint)}
.nf a{color:var(--accent);text-decoration:none}
.nf a:hover{text-decoration:underline}

/* страница пересказа */
.rhead{padding:110px 0 120px}
.rhero h1{font-size:clamp(36px,5.2vw,62px);line-height:1.02}
.rhero .lead{font-size:17px}
.rpage{padding-top:40px}
.rpage .meta{margin-bottom:22px}
.rpage .nb p{margin:0 0 16px;font-size:18px;line-height:1.75}
.rpage .nb p:first-child::first-letter{font:500 3.4em/.8 "Cormorant Garamond",serif;float:left;margin:6px 10px 0 0;color:var(--accent)}
.sub{margin:40px 0 0;padding:28px 30px 30px;background:var(--paper);border:1px solid var(--rule);border-left:4px solid var(--accent);border-radius:4px}
.sub p{margin:10px 0 0;font:500 25px/1.25 "Cormorant Garamond",Georgia,serif}
.sub .cta{margin-top:22px}
.btn.line{background:transparent;border-color:var(--ink);color:var(--ink)}
.btn.line:before{background:var(--ink)}
.btn.line:hover,.btn.line:focus-visible{color:var(--paper)}
.more-r{margin-top:48px}
.more-r h2{font-size:32px;margin-bottom:10px}
.more-r ul{list-style:none;margin:0;padding:0}
.more-r li{border-top:1px solid var(--rule)}
.more-r a{display:block;padding:14px 0;text-decoration:none;font:600 21px/1.25 "Cormorant Garamond",Georgia,serif}
.more-r a:hover{color:var(--accent)}
.more-r .kind{display:flex;gap:6px;align-items:center;margin-bottom:4px;font:600 10.5px/1 Manrope,sans-serif;letter-spacing:.12em;text-transform:uppercase;color:var(--c)}

@media (max-width:900px){
  .grid{grid-template-columns:1fr;gap:48px}
  aside .sticky{position:static}
  .feat{grid-template-columns:1fr}
  .feat .cv.art{min-height:0;aspect-ratio:16/9}
  .hero{background-image:url("{{B}}/assets/hero-900.webp");background-position:70% center}
  .hero:before{background:linear-gradient(0deg,rgba(34,8,42,.94) 0%,rgba(34,8,42,.75) 45%,rgba(34,8,42,.2) 100%)}
  .hero{align-items:flex-end;min-height:88vh}
  .ihero{background-image:url("{{B}}/assets/cover-bg-900.webp")}
  .menu{grid-template-columns:1fr}
  .mr{display:none}
}
@media (max-width:700px){
  .fan{height:auto;display:flex;gap:14px;overflow-x:auto;scroll-snap-type:x mandatory;padding:4px 0 18px;margin-right:-16px;scrollbar-width:none}
  .fan .card{position:relative;left:auto;bottom:auto;margin:0;flex:0 0 80%;transform:none!important;scroll-snap-align:start}
  .fan-cap{display:none}
}
@media (max-width:560px){
  .sub{padding:22px 18px 24px}.sub p{font-size:22px}.rpage .nb p{font-size:17px}
  .wrap{padding:0 16px}
  body{font-size:16.5px}
  .brand span{display:none}
  .hero .wrap{padding-bottom:120px}
  .hero p{font-size:16.5px}
  .item h3{font-size:23px}
  .ihead{padding:96px 0 130px}
  .ihead .lead{font-size:17px}
  .sec-h{gap:12px}
  .sec-h img{width:48px;height:48px}
  .sec-h h2{font-size:27px}
  .ihero{background-position:72% center}
  .inav{grid-template-columns:1fr}
  .inav .r{grid-column:1}
  .tg span{display:none}
  .waves{height:70px}
  dialog.note{width:100%;margin:auto 0 0;border-radius:8px 8px 0 0;max-height:90vh}
  dialog.note[open]{animation:up .28s ease-out}
  .ns{padding:28px 22px 26px}
  .note h3{font-size:28px}
}
@keyframes up{from{transform:translateY(40px);opacity:.4}to{transform:none;opacity:1}}
`;
// Картинки оформления лежат в public/assets: на воркере их отдаёт статика, на Pages их копирует сборка.
const css = () => CSS.replaceAll("{{B}}", B);
// Эмблема раздела: public/assets/<ключ раздела>.webp (240×240).
const em = (key) => `${B}/assets/${key}.webp`;
// Психоделические волны-разделители (цвета из иллюстраций ChatGPT).
const WAVES = `<div class="fade" aria-hidden="true"></div>`;


// env.PUBLIC_URL — постоянный адрес журнала (GitHub Pages); на воркере страницы закрыты от
// индексации (NOINDEX), чтобы поисковики не видели два одинаковых сайта.
// Яндекс Метрика и цели: открыли пересказ, развернули раздел, ушли к первоисточнику, в канал.
// Цели с такими идентификаторами заведены в интерфейсе Метрики (JavaScript-события).
const metrika = (id) => `<script>
(function(m,e,t,r,i,k,a){m[i]=m[i]||function(){(m[i].a=m[i].a||[]).push(arguments)};m[i].l=1*new Date();
for(var j=0;j<document.scripts.length;j++){if(document.scripts[j].src===r)return;}
k=e.createElement(t),a=e.getElementsByTagName(t)[0],k.async=1,k.src=r,a.parentNode.insertBefore(k,a)})
(window,document,"script","https://mc.yandex.ru/metrika/tag.js","ym");
ym(${id},"init",{clickmap:true,trackLinks:true,accurateTrackBounce:true,webvisor:true});
(function(){
  function goal(g,p){ try{ ym(${id},"reachGoal",g,p); }catch(e){} }
  document.addEventListener("click",function(e){
    var r=e.target.closest("[data-r]"); if(r) return goal("retelling",{uid:r.dataset.r});
    var a=e.target.closest("a[href]"); if(!a) return;
    if(a.href.indexOf("//t.me/")>-1) return goal("telegram");
    if(a.closest(".item h3, .arts, .nf") && !a.classList.contains("perm")) goal("source",{url:a.href});
  });
  document.addEventListener("toggle",function(e){ if(e.target.matches&&e.target.matches("details.sec")&&e.target.open) goal("section",{key:e.target.id}); },true);
})();
</script><noscript><div><img src="https://mc.yandex.ru/watch/${id}" style="position:absolute;left:-9999px" alt=""></div></noscript>`;

function layout({ title, description, body, env, path = "/", image, noindex, ld, onHero, menu = [] }) {
  const ch = env.CHANNEL.replace(/^@/, "");
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta property="og:type" content="website"><meta property="og:site_name" content="Что-то на психоаналитическом">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(env.PUBLIC_URL + path)}">
<link rel="canonical" href="${esc(env.PUBLIC_URL + path)}">
${noindex || env.NOINDEX ? `<meta name="robots" content="noindex">` : ""}
${env.GOOGLE_VERIFY ? `<meta name="google-site-verification" content="${esc(env.GOOGLE_VERIFY)}">` : ""}
${env.YANDEX_VERIFY ? `<meta name="yandex-verification" content="${esc(env.YANDEX_VERIFY)}">` : ""}
${ld ? `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>` : ""}
${image ? `<meta property="og:image" content="${esc(image)}"><meta name="twitter:card" content="summary_large_image">` : ""}
<meta name="color-scheme" content="light dark">
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="#b9532a"/><stop offset="1" stop-color="#d98a5f"/></linearGradient></defs><circle cx="16" cy="16" r="16" fill="url(#g)"/><text x="16" y="23" font-family="Georgia,serif" font-size="20" font-style="italic" text-anchor="middle" fill="#fff">ψ</text></svg>')}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="${FONTS}">
<style>${css()}</style></head><body${onHero ? ' class="on-hero"' : ""}>
<header class="top"><div class="wrap">
<a class="brand" href="${B}/"><span class="psi">ψ</span><span>Что-то на <i>психоаналитическом</i></span></a>
<div class="tr">
<a class="tsub" href="https://t.me/${esc(ch)}?utm_source=site&amp;utm_campaign=header"><svg class="tgi" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M21.4 4.3 2.9 11.4c-1.3.5-1.2 1.2-.2 1.5l4.7 1.5 1.8 5.6c.2.6.4.8.8.8s.6-.2.9-.5l2.3-2.2 4.8 3.5c.9.5 1.5.2 1.7-.8l3.1-14.7c.3-1.3-.5-1.9-1.4-1.3ZM9.6 14.2l8.6-7.7c.4-.3 0-.5-.5-.2L7.8 13l.4 4.2 1.4-3Z"/></svg><span>Подписаться</span></a>
<button class="mbtn" type="button" aria-expanded="false" aria-controls="menu">Меню <span aria-hidden="true"><i></i><i></i></span></button></div>
</div></header>
${menuHtml(menu, ch)}
${body}
<dialog class="note" id="note" aria-label="Пересказ"><button class="nx" aria-label="Закрыть">×</button><div class="ns"></div></dialog>
<script>
(function(){
  var d=document.getElementById('note'), box=d.querySelector('.ns');
  var NSUB='<a class="nsub" href="https://t.me/${esc(ch)}?utm_source=site&amp;utm_campaign=note"><span class="k">Новые пересказы каждую пятницу</span><span class="v">Подписаться на канал @${esc(ch)} ↗</span></a>';
  function open(id,mark){
    var t=document.getElementById('t-'+id); if(!t) return;
    box.innerHTML=t.innerHTML+NSUB; box.scrollTop=0;
    if(!d.open) d.showModal();
    if(mark) history.replaceState(null,'','#r-'+id);
  }
  document.addEventListener('click',function(e){var b=e.target.closest('[data-r]'); if(b) open(b.dataset.r,true);});
  d.querySelector('.nx').addEventListener('click',function(){d.close();});
  d.addEventListener('click',function(e){if(e.target===d) d.close();});
  d.addEventListener('close',function(){if(location.hash.indexOf('#r-')===0) history.replaceState(null,'',location.pathname+location.search);});
  if(location.hash.indexOf('#r-')===0) open(location.hash.slice(3),false);
})();
</script>
${env.METRIKA_ID && !env.NOINDEX ? metrika(env.METRIKA_ID) : ""}
<a class="tsub fsub" href="https://t.me/${esc(ch)}?utm_source=site&amp;utm_campaign=float" aria-label="Подписаться на канал в Telegram"><svg class="tgi" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M21.4 4.3 2.9 11.4c-1.3.5-1.2 1.2-.2 1.5l4.7 1.5 1.8 5.6c.2.6.4.8.8.8s.6-.2.9-.5l2.3-2.2 4.8 3.5c.9.5 1.5.2 1.7-.8l3.1-14.7c.3-1.3-.5-1.9-1.4-1.3ZM9.6 14.2l8.6-7.7c.4-.3 0-.5-.5-.2L7.8 13l.4 4.2 1.4-3Z"/></svg><span>Подписаться на канал</span></a>
<script>addEventListener('DOMContentLoaded',function(){var f=document.querySelector('.fsub'),ft=document.querySelector('.foot');if(!f||!ft)return;var seen=false;function u(){var r=ft.getBoundingClientRect();f.classList.toggle('on',scrollY>500&&r.top>innerHeight);}addEventListener('scroll',u,{passive:true});u();});</script>
<footer class="foot"><div class="wrap">
<a class="tile" href="https://t.me/${esc(ch)}"><span class="k">Каждую пятницу · @${esc(ch)}</span><span class="v">Подписаться на канал ${ARW("↗")}</span></a>
<div class="fmeta"><span>«Психоанализ за неделю», еженедельный обзор канала @${esc(ch)}</span><span>Каждый материал ведёт на первоисточник, англоязычные с пересказом по-русски</span></div>
</div><div class="giant" aria-hidden="true">психоаналитическом</div></footer>
</body></html>`;
}

// Стрелка кнопки: две копии, одна уезжает вправо, другая въезжает слева.
const ARW = (c) => `<span class="ar" aria-hidden="true"><i>${c}</i><i>${c}</i></span>`;
// Картинка выпуска для меню: его иллюстрация, а если её нет — обложка.
const issueArt = (is) => (is.theme && is.theme.art ? `${B}/assets/issues/${esc(is.id)}-900.webp` : `${B}/cover/${esc(is.id)}.jpg`);

// Вопросы выпуска для шапки: предложения с вопросительным знаком из поста в канале.
function questions(post) {
  const plain = String(post || "").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  const out = [];
  for (const line of plain.split("\n"))
    for (const m of line.matchAll(/[^.!?…\n]*\?/g)) {
      const q = m[0].replace(/^[\s•·*\-–—]+/, "").trim();
      if (q.length >= 14 && q.length <= 110 && !/https?:/.test(q) && !out.includes(q)) out.push(q);
    }
  return out.slice(0, 7);
}

// Меню на весь экран: выпуски (с картинкой справа), все материалы, канал.
function menuHtml(menu, ch) {
  const nums = numbered(menu);
  const items = [
    ...menu.slice(0, 6).map((is, i) => ({ href: issueHref(is.id), t: tx(is.title), s: nums[i] ? `№ ${nums[i]}` : "доп. выпуск", img: issueArt(is), cap: esc(is.title) })),
    { href: `${B}/#all`, t: "Все материалы", s: "поиск", img: `${B}/assets/hero-900.webp`, cap: "Все материалы с пересказами" },
    { href: `https://t.me/${esc(ch)}`, t: "Канал в Telegram", s: "↗", img: `${B}/assets/hero-900.webp`, cap: "Каждую пятницу в канале" },
  ];
  return `<div class="menu" id="menu" inert aria-label="Меню"><div class="ml">
<div class="mtop"><a class="brand" href="${B}/"><span class="psi">ψ</span><span>Что-то на <i>психоаналитическом</i></span></a>
<button class="mbtn mclose" type="button">Закрыть ✕</button></div>
<ol>${items.map((x, i) => `<li><a href="${x.href}" data-i="${i}">${x.t}<small>${x.s}</small></a></li>`).join("")}</ol>
<div class="mems">${ORDER.map((k) => `<img src="${em(k)}" alt="" loading="lazy">`).join("")}</div></div>
<div class="mr">${items.map((x, i) => `<img src="${x.img}" alt="" loading="lazy"${i ? "" : ' class="on"'} data-cap="${x.cap}">`).join("")}<div class="mcap">${items[0].cap}</div></div></div>
<script>
(function(){
  var m=document.getElementById('menu'), b=document.querySelector('.top .mbtn'), imgs=m.querySelectorAll('.mr img'), cap=m.querySelector('.mcap');
  function open(){ m.inert=false; m.classList.add('open'); document.body.classList.add('mopen'); b.setAttribute('aria-expanded','true'); var a=m.querySelector('ol a'); if(a) a.focus({preventScroll:true}); }
  function close(){ m.classList.remove('open'); m.inert=true; document.body.classList.remove('mopen'); b.setAttribute('aria-expanded','false'); b.focus({preventScroll:true}); }
  b.addEventListener('click',open); m.querySelector('.mclose').addEventListener('click',close);
  document.addEventListener('keydown',function(e){ if(e.key==='Escape'&&m.classList.contains('open')) close(); });
  m.addEventListener('click',function(e){ var a=e.target.closest('a[href^="#"],a[href*="/#"]'); if(a) close(); });
  [].forEach.call(m.querySelectorAll('ol a'),function(a){
    function show(){ var i=+a.dataset.i; [].forEach.call(imgs,function(im,k){ im.classList.toggle('on',k===i); }); cap.textContent=imgs[i].dataset.cap; }
    a.addEventListener('mouseenter',show); a.addEventListener('focus',show);
  });
})();
</script>`;
}

const BOOK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 4h7a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H2z"/><path d="M22 4h-7a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h8z"/></svg>';

// Пересказ лежит скрытым блоком рядом с материалом (его видят поисковики) и открывается в общем окне — без отдельных страниц.
function retellingHtml(it, key, uid, meta) {
  const paras = String(it.retelling).split(/\n\s*\n/).map((p) => `<p>${esc(p.trim())}</p>`).join("");
  return `<div hidden class="rtx" id="t-${uid}"><div style="--c:var(--${key})">
<div class="meta">${meta}</div>
<h3>${tx(it.title)}</h3>
${it.original || it.authors ? `<p class="orig">${[it.authors, it.original && `«${it.original}»`].filter(Boolean).map(esc).join(" · ")}</p>` : ""}
<div class="nb">${paras}</div>
<div class="nf"><span>Пересказ по ${esc(it.retelling_basis || "аннотации")}</span><a href="${safeUrl(it.url)}" target="_blank" rel="noopener">Оригинал ↗</a>${SLUG.has(it) ? `<a class="perm" href="${rHref(SLUG.get(it))}">Отдельной страницей →</a>` : ""}</div>
</div></div>`;
}

function metaHtml(it, key) {
  return [
    `<span class="kind"><span class="dot"></span>${esc(it.kind || SECTIONS[key].short)}</span>`,
    it.source && `<span>${esc(it.source)}</span>`,
    it.date && `<span>${esc(itemDate(it.date))}</span>`,
    it.open_access && `<span class="flag">открытый доступ</span>`,
    it.lang && it.lang !== "ru" && `<span>${esc(it.lang.toUpperCase())}</span>`,
  ].filter(Boolean).join("");
}

function itemHtml(it, key, issue, uid, showFrom, no) {
  const meta = metaHtml(it, key);
  return `<article class="item" style="--c:var(--${key})">
${no ? `<div class="no" aria-hidden="true">${no}</div>` : ""}<div class="meta">${meta}</div>
<h3><a href="${safeUrl(it.url)}" target="_blank" rel="noopener">${tx(it.title)}<span class="ext">↗</span></a></h3>
${it.authors || it.original ? `<p class="authors">${[it.authors, it.original && `«${it.original}»`].filter(Boolean).map(esc).join(" · ")}</p>` : ""}
${it.summary ? `<p class="sum">${esc(it.summary)}</p>` : ""}
${Array.isArray(it.articles) && it.articles.length ? `<ul class="arts">${it.articles.map((a) =>
  `<li><a href="${safeUrl(a.url)}" target="_blank" rel="noopener">${esc(a.title)}</a>${a.authors ? ` · ${esc(a.authors)}` : ""}${a.original ? `<span class="o">${esc(a.original)}</span>` : ""}</li>`).join("")}</ul>` : ""}
${it.retelling ? `<button class="rt" data-r="${esc(uid)}">${BOOK}Пересказ по-русски</button>${retellingHtml(it, key, uid, meta)}` : ""}
${showFrom ? `<a class="from" href="${issueHref(issue.id)}">${isExtra(issue.id) ? "из дополнительного выпуска" : `из выпуска № ${issue.number}`} · ${esc(period(issue.period_from, issue.period_to))}</a>` : ""}
</article>`;
}

export function renderIndex(issues, env) {
  B = env.BASE || "";
  const nums = numbered(issues);
  issues.forEach((is, i) => { is.number = nums[i]; retellingPages(is); });
  const last = issues[0];
  const total = issues.reduce((n, is) => n + countItems(is), 0);

  const feat = last ? `<section class="wrap"><div class="feat">
${last.theme && last.theme.art
  ? `<a class="cv art" href="${issueHref(last.id)}"><img src="${B}/assets/issues/${esc(last.id)}.webp" alt="${isExtra(last.id) ? "Иллюстрация дополнительного выпуска" : `Иллюстрация выпуска № ${last.number}`}" onerror="this.parentNode.style.display='none'"></a>`
  : `<a class="cv" href="${issueHref(last.id)}"><img src="${B}/cover/${esc(last.id)}.jpg" alt="${isExtra(last.id) ? "Обложка дополнительного выпуска" : `Обложка выпуска № ${last.number}`}" onerror="this.parentNode.style.display='none'"></a>`}
<div class="tx"><div class="over">${isExtra(last.id) ? "Дополнительный выпуск" : `Свежий выпуск · № ${last.number}`} · ${esc(period(last.period_from, last.period_to))}</div>
<h2><a href="${issueHref(last.id)}">${tx(last.title)}</a></h2>
<p class="lead">${tx(last.lead)}</p>
<div class="chips">${sorted(last).map((s) =>
  `<a class="chip" style="--c:var(--${s.key})" href="${issueHref(last.id)}#${s.anchor}"><img class="em" src="${em(s.key)}" alt="">${esc(s.short)} · ${s.items.length}</a>`).join("")}</div>
<a class="btn" href="${issueHref(last.id)}">Читать выпуск${ARW("→")}</a></div>
</div></section>` : `<section class="wrap"><div class="feat"><div class="tx"><div class="over">Скоро</div>
<h2>Первый выпуск готовится</h2><p class="lead">Каждую пятницу здесь будет появляться обзор недели: новые исследования, статьи журналов, подкасты, новости сообщества и культура.</p></div></div></section>`;

  // Архив веером: последние пять выпусков, свежий сверху; на телефоне — лента с прокруткой.
  const fanIs = issues.slice(1, 6), k = fanIs.length, f0 = fanIs[0];
  const fan = k ? `<section class="wrap arch" id="issues"><div class="h-sec"><h2>Прошлые выпуски</h2><span class="over muted">всего ${plural(issues.length, "выпуск", "выпуска", "выпусков")}</span></div>
<div class="fan" style="--sp:${k > 1 ? `min(320px, calc((88vw - var(--w)) / ${k - 1}))` : "0px"}">${fanIs.map((is, i) => {
    const o = (k - 1) / 2 - i;
    return `<a class="card" href="${issueHref(is.id)}" style="--o:${o};--z:${k - i}" data-t="${esc(captioned(is))}" data-d="${esc(capDate(is))}"><img src="${B}/cover/${esc(is.id)}.jpg" alt="${isExtra(is.id) ? "Обложка дополнительного выпуска." : `Обложка выпуска № ${is.number}.`} ${esc(is.title)}" loading="lazy"></a>`;
  }).join("")}</div>
<p class="fan-cap" aria-hidden="true">${isExtra(f0.id) ? "" : `№ ${f0.number}. `}${tx(f0.title)}<span>${esc(capDate(f0))}</span></p>
${issues.length > 6 ? `<p class="older">Ранее: ${issues.slice(6).map((is) => `<a href="${issueHref(is.id)}">${isExtra(is.id) ? "" : `№ ${is.number}. `}${tx(is.title)}</a>`).join(" · ")}</p>` : ""}
<script>
(function(){
  var cap=document.querySelector('.fan-cap'), def=cap.innerHTML;
  [].forEach.call(document.querySelectorAll('.fan .card'),function(c){
    function show(){ cap.textContent=c.dataset.t; var s=document.createElement('span'); s.textContent=c.dataset.d; cap.appendChild(s); }
    c.addEventListener('mouseenter',show); c.addEventListener('focus',show);
  });
  document.querySelector('.fan').addEventListener('mouseleave',function(){ cap.innerHTML=def; });
})();
</script></section>` : "";

  const items = issues.flatMap((is) => flat(is).map((x) => ({ ...x, is })));
  const list = items.map(({ it, key, is, uid }) => {
    const text = [it.title, it.summary, it.source, it.authors, it.kind, it.original].join(" ").toLowerCase();
    return `<div class="row" data-s="${key}" data-q="${esc(text)}">${itemHtml(it, key, is, uid, true)}</div>`;
  }).join("");

  const filters = ORDER.map((k) =>
    `<button class="chip filter" style="--c:var(--${k})" data-f="${k}" aria-pressed="false"><img class="em" src="${em(k)}" alt="">${esc(SECTIONS[k].short)}</button>`).join("");

  const body = `
<section class="hero"><div class="wrap">
<div class="over">Еженедельный обзор · по пятницам</div>
<h1>Психоанализ <em>за&nbsp;неделю<svg class="hand" viewBox="0 0 300 30" preserveAspectRatio="none" aria-hidden="true"><path pathLength="1200" d="M4 19 C 60 9, 118 27, 178 15 S 268 9, 296 15"/></svg></em></h1>
<p>Всё, что за неделю вышло о психоанализе: исследования, свежие номера журналов, подкасты и видео, новости сообщества, книги и культура — с пересказами по-русски.</p>
<div class="cta">${last ? `<a class="btn" href="${issueHref(last.id)}">Читать свежий выпуск${ARW("→")}</a>` : ""}<a class="btn ghost" href="https://t.me/${esc(env.CHANNEL.replace(/^@/, ""))}">Канал в Telegram${ARW("↗")}</a></div>
</div>${WAVES}</section>
${feat}
${fan}
<div class="wrap grid">
<main id="all">
<div class="h-sec"><h2>Все материалы</h2><span class="over muted">${plural(total, "материал", "материала", "материалов")}</span></div>
${items.length ? `<div class="tools"><input class="search" type="search" placeholder="Поиск: автор, журнал, тема…" aria-label="Поиск по материалам">${filters}</div>
<div id="list">${list}</div><p class="empty" id="none" hidden>Ничего не нашлось.</p><div class="more-w"><button class="btn ghost more" id="more" hidden>Показать ещё<span class="mn"></span></button></div>` : `<p class="empty">Материалы появятся с первым выпуском.</p>`}
<div class="about"><div class="ems">${ORDER.map((k) => `<img src="${em(k)}" alt="">`).join("")}</div><b>Как собирается обзор.</b> Каждую неделю мы просматриваем три десятка психоаналитических журналов, научные базы, подкасты и видеоканалы, сайты обществ, издательства и прессу. В обзор попадает только то, что можно открыть и проверить по ссылке; англоязычные материалы мы пересказываем по-русски.</div>
</main>
</div>
<script>
(function(){
  var q=document.querySelector('.search'); if(!q) return;
  var rows=[].slice.call(document.querySelectorAll('#list .row')), none=document.getElementById('none'), on=null;
  var STEP=24, lim=STEP, more=document.getElementById('more'), mn=more.querySelector('.mn');
  function apply(){
    var s=q.value.trim().toLowerCase(), n=0;
    rows.forEach(function(r){var ok=(!on||r.dataset.s===on)&&(!s||r.dataset.q.indexOf(s)>=0);r.hidden=!ok||n>=lim;if(ok)n++;});
    none.hidden=n>0; more.hidden=n<=lim; mn.textContent=' · осталось '+(n-lim);
  }
  more.addEventListener('click',function(){ lim+=STEP; apply();
    var f=rows.filter(function(r){return !r.hidden;})[lim-STEP]; if(f){var a=f.querySelector('a');if(a)a.focus({preventScroll:true});} });
  q.addEventListener('input',function(){lim=STEP;apply();});
  [].forEach.call(document.querySelectorAll('.filter'),function(b){
    b.addEventListener('click',function(){
      on=on===b.dataset.f?null:b.dataset.f;
      [].forEach.call(document.querySelectorAll('.filter'),function(x){x.setAttribute('aria-pressed',x.dataset.f===on);});
      lim=STEP; apply();
    });
  });
  apply();
})();
</script>`;
  return layout({
    title: "Психоанализ за неделю — Что-то на психоаналитическом", onHero: true,
    ld: { "@context": "https://schema.org", "@type": "Periodical", name: "Психоанализ за неделю", inLanguage: "ru",
      url: env.PUBLIC_URL + "/", description: "Еженедельный обзор: исследования, новые статьи психоаналитических журналов, подкасты, новости сообщества и культура." },
    description: "Всё, что за неделю вышло о психоанализе: исследования, новые статьи журналов, подкасты и видео, новости сообщества и культура — с пересказами по-русски.",
    body, env, menu: issues,
  });
}

// Облик выпуска: своя картинка в шапке (public/assets/issues/<id>.webp) и свои акцентные цвета.
// Цвета проверены в validate() как #rrggbb, поэтому их можно вставлять в CSS как есть.
function themeStyle(issue) {
  const t = issue.theme;
  if (!t) return "";
  const id = esc(issue.id), rules = [];
  if (t.accent) rules.push(`:root{--accent:${t.accent};--accent-ink:color-mix(in srgb,${t.accent} 80%,#000)}`);
  if (t.accent_dark) rules.push(`@media (prefers-color-scheme:dark){:root{--accent:${t.accent_dark};--accent-ink:color-mix(in srgb,${t.accent_dark} 85%,#fff)}}`);
  if (t.art) rules.push(`.ihero{background-image:url("${B}/assets/issues/${id}.webp")}@media (max-width:900px){.ihero{background-image:url("${B}/assets/issues/${id}-900.webp")}}`);
  if (t.shade) rules.push(`.ihero:before{background:linear-gradient(90deg,${t.shade}e6,${t.shade}99 50%,${t.shade}26)}`);
  // На телефоне шапка узкая и высокая: cover обрезал бы картинку до полоски. Поэтому картинка
  // целиком лентой сверху (16:9 = 56.25vw), а текст — ниже, на тёмном фоне в тон.
  if (t.art) {
    const sh = t.shade || "#1c2729";
    rules.push(`@media (max-width:560px){.ihero{background:${sh} url("${B}/assets/issues/${id}-900.webp") center top/100% auto no-repeat}` +
      `.ihero:before{background:linear-gradient(180deg,${sh}00 calc(56.25vw - 28px),${sh} calc(56.25vw + 2px))}` +
      `.ihead{padding-top:calc(56.25vw + 8px)}.ihead .over{margin-top:18px}}`);
  }
  return `<style>${rules.join("")}</style>`;
}

export function renderIssue(issue, { prev, next }, env) {
  B = env.BASE || "";
  const secs = sorted(issue);
  const n = countItems(issue);
  const uids = new Map(flat(issue).map((x) => [x.it, x.uid]));
  if (issue.status === "published") retellingPages(issue);
  const qs = questions(issue.post);
  const body = `${themeStyle(issue)}
${issue.status === "draft" ? `<div class="draft">Черновик — ещё не опубликован в канале</div>` : ""}
<section class="ihero"><div class="wrap">
<header class="ihead">
<a class="back" href="${B}/">← Все выпуски и материалы</a>
<div class="over">${label(issue)} · ${esc(period(issue.period_from, issue.period_to))}</div>
<h1>${tx(issue.title)}</h1>
${issue.lead ? `<p class="lead">${tx(issue.lead)}</p>` : ""}
${qs.length ? `<p class="ask"><span class="ask-k">Вопросы выпуска</span><span class="typed" data-q="${esc(JSON.stringify(qs))}">${esc(qs[0])}</span></p>` : ""}
<nav class="toc">${secs.map((s) =>
  `<a class="chip" style="--c:var(--${s.key})" href="#${s.anchor}"><img class="em" src="${em(s.key)}" alt="">${esc(s.title)} · ${s.items.length}</a>`).join("")}</nav>
<button class="allsw" type="button">Развернуть все разделы</button>
</header></div>${WAVES}</section>
<div class="wrap">
<div class="body">
${secs.map((s, i) => `<details class="sec" id="${s.anchor}" style="--c:var(--${s.key})"${i === 0 || isExtra(issue.id) ? " open" : ""}>
<summary><div class="sec-h"><img src="${em(s.key)}" alt="" loading="lazy"><h2>${esc(s.title)}</h2><span class="rule"></span><span class="cnt">${s.items.length}</span><span class="tog" aria-hidden="true">+</span></div>
<div class="peek">${esc(s.items.slice(0, 3).map((it) => it.title).join(" · "))}${s.items.length > 3 ? " …" : ""}</div></summary>
${s.items.map((it) => itemHtml(it, s.key, issue, uids.get(it), false)).join("")}
</details>`).join("")}
<script>
(function(){
  var secs=[].slice.call(document.querySelectorAll('details.sec')), sw=document.querySelector('.allsw');
  function label(){ if(sw) sw.textContent = secs.every(function(d){return d.open}) ? 'Свернуть все разделы' : 'Развернуть все разделы'; }
  function openHash(){ var h=location.hash.slice(1); var d=h && document.getElementById(h);
    if(d && d.tagName==='DETAILS'){ d.open=true; d.scrollIntoView(); }
    var r=h && h.indexOf('r-')===0 && document.getElementById('t-'+h.slice(2)); if(r){ var p=r.closest('details'); if(p) p.open=true; } label(); }
  if(sw) sw.addEventListener('click',function(){ var all=secs.every(function(d){return d.open}); secs.forEach(function(d){d.open=!all}); label(); });
  secs.forEach(function(d){ d.addEventListener('toggle', label); });
  window.addEventListener('hashchange', openHash); openHash();
})();
(function(){
  var el=document.querySelector('.typed'); if(!el) return;
  var Q=JSON.parse(el.dataset.q);
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var qi=0, ci=0, del=false;
  function tick(){ var q=Q[qi];
    if(!del){ ci++; if(ci>q.length){ if(Q.length<2) { el.innerHTML=''; el.textContent=q; el.insertAdjacentHTML('beforeend','<span class="car"></span>'); return; } del=true; return setTimeout(tick,2600); } }
    else { ci--; if(ci<0){ del=false; ci=0; qi=(qi+1)%Q.length; return setTimeout(tick,350); } }
    el.textContent=q.slice(0,ci); el.insertAdjacentHTML('beforeend','<span class="car"></span>');
    setTimeout(tick, del ? 22 : 55+Math.random()*55); }
  ci=0; tick();
})();
</script>
</div>
${prev || next ? `<nav class="inav">
${prev ? `<a href="${issueHref(prev.id)}"><div class="over">← Предыдущий</div><div class="t">${tx(prev.title)}</div></a>` : ""}
${next ? `<a class="r" href="${issueHref(next.id)}"><div class="over">Следующий →</div><div class="t">${tx(next.title)}</div></a>` : ""}
</nav>` : `<div style="height:60px"></div>`}
</div>`;
  return layout({
    title: issueSeoTitle(issue),
    description: issue.lead || `${plural(n, "материал", "материала", "материалов")} за ${period(issue.period_from, issue.period_to)}`,
    body, env, path: `/issue/${issue.id}/`, image: issue.cover, onHero: true, noindex: issue.status !== "published", menu: issue.menu || [],
    ld: {
      "@context": "https://schema.org", "@type": "PublicationIssue", issueNumber: issue.number || undefined,
      name: issue.title, description: issue.lead, inLanguage: "ru",
      datePublished: (issue.published_at || issue.created_at || "").slice(0, 10) || undefined,
      url: env.PUBLIC_URL + `/issue/${issue.id}/`, image: issue.cover || undefined,
      isPartOf: { "@type": "Periodical", name: "Психоанализ за неделю", url: env.PUBLIC_URL + "/",
        publisher: { "@type": "Organization", name: "Что-то на психоаналитическом", url: `https://t.me/${env.CHANNEL.replace(/^@/, "")}` } },
      hasPart: flat(issue).filter((x) => x.key !== "journals").map(({ it }) => ({
        "@type": "CreativeWork", name: it.title, alternateName: it.original,
        url: /^https?:\/\//i.test(it.url || "") ? it.url : undefined, abstract: it.summary })),
    },
  });
}

// <title> выпуска для поисковиков: тема и период словами, номер и образный заголовок — на самой странице.
function issueSeoTitle(issue) {
  const topic = String(issue.title || "").replace(/[.!?…]+$/, "");
  if (isExtra(issue.id)) return `${topic}: подборка статей по психоанализу с пересказами | Психоанализ за неделю`;
  return `${topic}: исследования и новости психоанализа за ${period(issue.period_from, issue.period_to)} | Психоанализ за неделю`;
}

// Что пересказано — для <title>: «пересказ исследования», «пересказ статьи» и т. п.
function retellingWhat(it, key) {
  const k = String(it.kind || "").toLowerCase();
  if (/исследован|обзор|этнограф|антрополог|метаанализ/.test(k)) return "пересказ исследования";
  if (/спецвыпуск/.test(k)) return "пересказ спецвыпуска";
  if (/конференц|анонс|фестивал|премия|кино|книг|подкаст|видео/.test(k) || !["science", "neuro", "journals"].includes(key))
    return "коротко по-русски";
  return "пересказ статьи";
}
// Первые фразы пересказа — до ~160 знаков, по границе предложения или слова.
function snippet(text, max = 160) {
  const t = String(text || "").replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max + 1);
  const dot = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
  return dot > 90 ? cut.slice(0, dot + 1) : cut.slice(0, cut.lastIndexOf(" ")).replace(/[,;:—–-]+$/, "") + "…";
}

// Страница пересказа: шапка в облике выпуска, текст, первоисточник, подписка, соседние пересказы.
export function renderRetelling(issue, page, env) {
  B = env.BASE || "";
  const { it, key, slug, section } = page;
  const all = retellingPages(issue);
  const ch = env.CHANNEL.replace(/^@/, "");
  const path = `/r/${slug}/`;
  const paras = String(it.retelling).split(/\n\s*\n/).map((p) => `<p>${tx(p.trim())}</p>`).join("");
  const by = [it.authors, it.original && `«${it.original}»`].filter(Boolean).map(esc).join(" · ");
  const per = period(issue.period_from, issue.period_to);
  const date = (issue.published_at || issue.created_at || "").slice(0, 10) || undefined;
  const others = all.filter((x) => x.slug !== slug).slice(0, 6);
  const src = /^https?:\/\//i.test(it.url || "") ? it.url : undefined;
  const body = `${themeStyle(issue)}
<section class="ihero rhero"><div class="wrap">
<header class="ihead rhead">
<a class="back" href="${issueHref(issue.id)}">← ${label(issue)} · ${esc(per)}</a>
<div class="over">Пересказ по-русски · ${esc(section)}</div>
<h1>${tx(it.title)}</h1>
${by ? `<p class="lead">${by}</p>` : ""}
</header></div>${WAVES}</section>
<div class="wrap"><article class="body rpage" style="--c:var(--${key})">
<div class="meta">${metaHtml(it, key)}</div>
<div class="nb">${paras}</div>
<div class="nf"><span>Пересказ по ${esc(it.retelling_basis || "аннотации")}</span>${src ? `<a href="${safeUrl(src)}" target="_blank" rel="noopener">Первоисточник${it.source ? ` · ${esc(it.source)}` : ""} ↗</a>` : ""}</div>
<aside class="sub">
<div class="over">Каждую пятницу · @${esc(ch)}</div>
<p>Такие пересказы исследований, журналов и новостей психоанализа выходят в канале каждую неделю.</p>
<div class="cta"><a class="btn" href="https://t.me/${esc(ch)}?utm_source=site&amp;utm_campaign=retelling">Подписаться на канал${ARW("↗")}</a>
<a class="btn line" href="${issueHref(issue.id)}">Весь выпуск${isExtra(issue.id) ? "" : ` № ${issue.number}`}${ARW("→")}</a></div>
</aside>
${others.length ? `<section class="more-r"><h2>Ещё пересказы из выпуска</h2><ul>${others.map((x) =>
  `<li style="--c:var(--${x.key})"><a href="${rHref(x.slug)}"><span class="kind"><span class="dot"></span>${esc(x.it.kind || SECTIONS[x.key].short)}</span>${tx(x.it.title)}</a></li>`).join("")}</ul></section>` : ""}
</article></div>`;
  return layout({
    title: `${String(it.title).replace(/[.!?…]+$/, "")} — ${retellingWhat(it, key)} | Психоанализ за неделю`,
    description: snippet(it.retelling),
    body, env, path, image: issue.cover, onHero: true, noindex: issue.status !== "published", menu: issue.menu || [],
    ld: {
      "@context": "https://schema.org", "@type": "Article", headline: String(it.title).slice(0, 110),
      description: snippet(it.retelling), inLanguage: "ru", datePublished: date, dateModified: date,
      url: env.PUBLIC_URL + path, mainEntityOfPage: env.PUBLIC_URL + path, image: issue.cover || undefined,
      articleSection: section, wordCount: words(it.retelling),
      author: { "@type": "Organization", name: "Что-то на психоаналитическом", url: `https://t.me/${ch}` },
      publisher: { "@type": "Organization", name: "Что-то на психоаналитическом", url: `https://t.me/${ch}` },
      isPartOf: { "@type": "PublicationIssue", issueNumber: issue.number || undefined, name: issue.title, url: env.PUBLIC_URL + `/issue/${issue.id}/` },
      isBasedOn: src || it.original ? { "@type": ["science", "neuro", "journals"].includes(key) ? "ScholarlyArticle" : "CreativeWork",
        name: it.original || it.title, url: src, author: it.authors || undefined, publisher: it.source || undefined } : undefined,
    },
  });
}

export function renderNotFound(env) {
  B = env.BASE || "";
  return layout({
    title: "Не найдено — Психоанализ за неделю", description: "", env, noindex: true,
    body: `<section class="wrap mast"><div class="over">404</div><h1>Такой страницы <em>нет</em></h1>
<p><a href="${B}/">Вернуться к выпускам</a></p></section>`,
  });
}
