/* «Что-то на психоаналитическом» — еженедельный обзор.
 *
 * Один воркер:
 *   - журнал: / (все выпуски и все материалы с поиском), /issue/<id> и /r/<id>-<название> (пересказы);
 *   - POST /api/draft — задача по расписанию на маке присылает готовый выпуск,
 *     бот пересылает пост владельцу в личку с кнопками;
 *   - POST /webhook — нажатие «Опубликовать»/«Отклонить» (только от владельца);
 *   - cron — ежечасно: напоминания (пт после 17:00, сб после 10:00 по Кипру) и посты на таймере
 *     напоминает включить мак, если выпуска этой недели ещё нет.
 *
 * Бот общий с каналом @vokruhkipra (@vokrugkipra_bot). Вебхук подписан только
 * на callback_query, чтобы не мешать: кипрские скрипты лишь отправляют посты.
 *
 * Постоянный адрес журнала — GitHub Pages (PUBLIC_URL): после публикации воркер просит GitHub
 * пересобрать сайт, а сборка забирает готовые страницы из /api/export. Страницы на самом воркере
 * закрыты от индексации и нужны для черновиков.
 *
 * Секреты (wrangler secret put):
 *   BOT_TOKEN       — токен бота;
 *   DRAFT_KEY       — ключ задачи на маке (заголовок Authorization: Bearer …);
 *   WEBHOOK_SECRET  — подтверждает, что вебхук дёрнул Telegram;
 *   GITHUB_TOKEN    — токен с доступом к репозиторию журнала, чтобы запустить пересборку.
 */

import { renderIndex, renderIssue, renderNotFound, renderRetelling, retellingPages, SECTIONS, ISSUE_ID, isExtra } from "./render.js";

const TZ = "Asia/Nicosia";

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
const html = (body, status = 200) =>
  new Response(body, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=300" },
  });

const isDate = (x) => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x);
// Недельный выпуск — ГГГГ-ММ-ДД, дополнительный — ГГГГ-ММ-ДД-<тема> (без номера, см. isExtra в render.js).
const isIssueId = (x) => typeof x === "string" && new RegExp(`^${ISSUE_ID}$`).test(x);
const R_COVER = new RegExp(`^/(api/)?cover/(${ISSUE_ID})(\\.jpg)?$`);
const R_ISSUE = new RegExp(`^/issue/(${ISSUE_ID})/?$`);
const R_STATUS = new RegExp(`^/api/status/(${ISSUE_ID})$`);
const R_BUTTON = new RegExp(`^(pub|rej):(${ISSUE_ID})$`);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const p = url.pathname;
    try {
      if (p === "/webhook" && request.method === "POST") return await webhook(request, env);
      if (p === "/api/draft" && request.method === "POST") return await postDraft(request, env);
      if (p === "/api/post" && request.method === "POST") return await postSingle(request, env);
      if (p === "/api/latest") return await latest(env);
      const st = p.match(R_STATUS);
      if (st) return await issueStatus(env, st[1]);
      if (p === "/api/update-published" && request.method === "POST") return await updatePublished(request, env);
      if (p === "/api/preview" && request.method === "POST") return await preview(request, env);
      const c = p.match(R_COVER);
      if (c && c[1] && request.method === "PUT") return await putCover(request, env, c[2]);
      if (c && !c[1]) return await getCover(env, c[2]);
      if (p === "/setup") return await setup(env, url);
      if (p === "/api/export") return json(await exportSite(env));
      if (p === "/") return html(renderIndex(await publishedIssues(env), onWorker(env)));
      const m = p.match(R_ISSUE);
      if (m) return await issuePage(env, m[1]);
      const rp = p.match(/^\/r\/(\d{4}-\d{2}-\d{2}-[a-z0-9-]+)\/?$/);
      if (rp) return await retellingPage(env, rp[1]);
      return html(renderNotFound(onWorker(env)), 404);
    } catch (e) {
      console.error("unhandled", e && (e.stack || e.message));
      return json({ error: "internal" }, 500);
    }
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(remind(env));
    ctx.waitUntil(publishDue(env));
  },
};

// ---------- Telegram ----------

async function tg(env, method, body) {
  const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await r.json();
  if (!data.ok) console.error("tg", method, data.description);
  return data;
}

const issueUrl = (env, id) => `${env.SITE_URL}/issue/${id}`;          // на воркере (черновик)
const publicUrl = (env, id) => `${env.PUBLIC_URL}/issue/${id}/`;     // на GitHub Pages
const onWorker = (env) => ({ ...env, BASE: "", NOINDEX: true });
const onPages = (env) => ({ ...env, BASE: new URL(env.PUBLIC_URL).pathname.replace(/\/$/, ""), NOINDEX: false });

// Ссылка на обложку с версией: Telegram кэширует превью по адресу, новая версия — новый адрес.
async function coverUrl(env, id) {
  const r = await env.DB.prepare("SELECT version FROM covers WHERE id = ?").bind(id).first();
  return r ? `${env.SITE_URL}/cover/${id}.jpg?v=${r.version}` : null;
}

// Обложка — большой картинкой над текстом; без неё превью страницы выпуска.
async function previewOptions(env, id, fallbackUrl) {
  const cover = await coverUrl(env, id);
  if (cover) return { url: cover, show_above_text: true, prefer_large_media: true };
  return fallbackUrl ? { url: fallbackUrl, prefer_small_media: true } : { is_disabled: true };
}

async function putCover(request, env, id) {
  if (!authorized(request, env)) return json({ error: "unauthorized" }, 401);
  const img = await request.arrayBuffer();
  if (!img.byteLength || img.byteLength > 1_500_000) return json({ error: "размер обложки 1 байт – 1,5 МБ" }, 400);
  const version = Date.now().toString(36);
  await env.DB.prepare(
    "INSERT INTO covers (id, img, version) VALUES (?1, ?2, ?3) ON CONFLICT(id) DO UPDATE SET img = ?2, version = ?3"
  ).bind(id, img, version).run();
  return json({ ok: true, url: await coverUrl(env, id) });
}

async function getCover(env, id) {
  const r = await env.DB.prepare("SELECT img FROM covers WHERE id = ?").bind(id).first();
  if (!r) return new Response("not found", { status: 404 });
  return new Response(new Uint8Array(r.img), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=31536000, immutable" },
  });
}

// Пробная отправка поста владельцу — без кнопок, чтобы сравнить варианты оформления.
async function preview(request, env) {
  if (!authorized(request, env)) return json({ error: "unauthorized" }, 401);
  const d = await request.json();
  const sent = await tg(env, "sendMessage", {
    chat_id: env.OWNER_ID, text: d.post, parse_mode: "HTML",
    link_preview_options: d.id ? await previewOptions(env, d.id) : { is_disabled: true },
  });
  return sent.ok ? json({ ok: true }) : json({ error: "telegram", details: sent.description }, 502);
}

// ---------- Данные ----------

function rowToIssue(r) {
  return { ...r, sections: JSON.parse(r.sections), theme: r.theme ? JSON.parse(r.theme) : null };
}

async function publishedIssues(env) {
  const { results } = await env.DB.prepare(
    "SELECT * FROM issues WHERE status = 'published' ORDER BY id DESC"
  ).all();
  return results.map(rowToIssue);
}

// Выпуск с номером и соседями — для страницы на воркере и для экспорта на Pages.
async function loadIssue(env, id) {
  const row = await env.DB.prepare("SELECT * FROM issues WHERE id = ?").bind(id).first();
  if (!row || row.status === "rejected") return null;
  const issue = rowToIssue(row);
  // Номер выпуска — порядковый среди опубликованных; у черновика — следующий.
  // Дополнительные выпуски (id длиннее даты) номера не имеют и в счёт не идут.
  const { n } = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM issues WHERE status = 'published' AND length(id) = 10 AND id < ?"
  ).bind(id).first();
  issue.number = isExtra(id) ? null : n + 1;
  const prev = await env.DB.prepare(
    "SELECT id, title FROM issues WHERE status = 'published' AND id < ? ORDER BY id DESC LIMIT 1"
  ).bind(id).first();
  const next = await env.DB.prepare(
    "SELECT id, title FROM issues WHERE status = 'published' AND id > ? ORDER BY id ASC LIMIT 1"
  ).bind(id).first();
  // Для меню на весь экран: все опубликованные выпуски, свежие сверху.
  const { results: menu } = await env.DB.prepare(
    "SELECT id, title, theme FROM issues WHERE status = 'published' ORDER BY id DESC"
  ).all();
  issue.menu = menu.map((r) => ({ id: r.id, title: r.title, theme: r.theme ? JSON.parse(r.theme) : null }));
  return { issue, prev, next };
}

async function issuePage(env, id) {
  const x = await loadIssue(env, id);
  if (!x) return html(renderNotFound(onWorker(env)), 404);
  x.issue.cover = await coverUrl(env, id);
  const res = html(renderIssue(x.issue, x, onWorker(env)));
  if (x.issue.status === "draft") res.headers.set("Cache-Control", "no-store");
  return res;
}

// Страница пересказа на воркере (закрыта от индексации, как и весь воркер) — для предпросмотра.
// Адрес — <id выпуска>-<название>; у дополнительного выпуска в id тоже есть слова, поэтому выпуск ищем по началу адреса.
async function retellingPage(env, slug) {
  const { results } = await env.DB.prepare(
    "SELECT id FROM issues WHERE status = 'published' AND substr(?1, 1, length(id) + 1) = id || '-' ORDER BY length(id) DESC"
  ).bind(slug).all();
  let x, page, id;
  for (const r of results) {
    id = r.id;
    x = await loadIssue(env, id);
    page = x && retellingPages(x.issue).find((q) => q.slug === slug);
    if (page) break;
  }
  if (!page) return html(renderNotFound(onWorker(env)), 404);
  x.issue.cover = await coverUrl(env, id);
  return html(renderRetelling(x.issue, page, onWorker(env)));
}

// Всё для статической копии на GitHub Pages: готовые страницы и адреса обложек.
async function exportSite(env) {
  const v = onPages(env);
  const issues = await publishedIssues(env);
  const files = { "index.html": renderIndex(issues, v), "404.html": renderNotFound(v) };
  const covers = {};
  const urls = []; // [адрес, lastmod] для sitemap.xml
  for (const { id } of issues) {
    const x = await loadIssue(env, id);
    const cover = await coverUrl(env, id);
    if (cover) {
      covers[`cover/${id}.jpg`] = cover;
      x.issue.cover = `${env.PUBLIC_URL}/cover/${id}.jpg`;
    }
    files[`issue/${id}/index.html`] = renderIssue(x.issue, x, v);
    const day = (x.issue.published_at || "").slice(0, 10);
    urls.push([publicUrl(env, id), day]);
    // Отдельные страницы пересказов этого выпуска.
    for (const page of retellingPages(x.issue)) {
      files[`r/${page.slug}/index.html`] = renderRetelling(x.issue, page, v);
      urls.push([`${env.PUBLIC_URL}/r/${page.slug}/`, day]);
    }
  }
  const newest = urls.reduce((d, [, l]) => (l > d ? l : d), "");
  files["sitemap.xml"] = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
<url><loc>${env.PUBLIC_URL}/</loc>${newest ? `<lastmod>${newest}</lastmod>` : ""}</url>
${urls.map(([u, l]) => `<url><loc>${u}</loc>${l ? `<lastmod>${l}</lastmod>` : ""}</url>`).join("\n")}
</urlset>
`;
  files["robots.txt"] = `User-agent: *\nAllow: /\n\nSitemap: ${env.PUBLIC_URL}/sitemap.xml\n`;
  return { files, covers };
}

// Попросить GitHub пересобрать журнал. Без токена — молча пропускаем: сборка всё равно идёт раз в час.
async function rebuildPages(env) {
  if (!env.GITHUB_TOKEN) return;
  const r = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/dispatches`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: "application/vnd.github+json",
      "User-Agent": "chtotonapsy-worker", "Content-Type": "application/json" },
    body: JSON.stringify({ event_type: "publish" }),
  });
  if (!r.ok) console.error("github dispatch", r.status, await r.text());
}

// Последний недельный выпуск: по нему пятничная задача считает период. Дополнительные сюда не попадают.
async function latest(env) {
  const row = await env.DB.prepare(
    "SELECT id, period_from, period_to, status FROM issues WHERE status != 'rejected' AND length(id) = 10 ORDER BY id DESC LIMIT 1"
  ).first();
  return json(row || null);
}

// Состояние одного выпуска (draft | published | rejected) — для сторожа публикации watch-publish.yml.
async function issueStatus(env, id) {
  const row = await env.DB.prepare("SELECT id, status FROM issues WHERE id = ?").bind(id).first();
  return json(row || { id, status: "none" });
}

// ---------- Черновик от задачи на маке ----------

function authorized(request, env) {
  const h = request.headers.get("Authorization") || "";
  return env.DRAFT_KEY && h === `Bearer ${env.DRAFT_KEY}`;
}

// Проверяем форму выпуска, чтобы сломанный JSON не испортил журнал.
function validate(d) {
  const errs = [];
  if (!isIssueId(d.id)) errs.push("id: ГГГГ-ММ-ДД или ГГГГ-ММ-ДД-тема (дополнительный выпуск)");
  if (!d.title || typeof d.title !== "string") errs.push("title");
  if (!isDate(d.period_from) || !isDate(d.period_to)) errs.push("period_from/period_to");
  if (typeof d.post !== "string" || !d.post.trim()) errs.push("post");
  const plain = (d.post || "").replace(/<[^>]+>/g, "").replace(/&(amp|lt|gt|quot);/g, "x");
  if (plain.length > 4096) errs.push(`post: ${plain.length} знаков, лимит Telegram 4096`);
  if (d.theme != null) {
    const t = d.theme, hex = (x) => x == null || /^#[0-9a-fA-F]{6}$/.test(x);
    if (typeof t !== "object" || !hex(t.accent) || !hex(t.accent_dark) || !hex(t.shade) || (t.art != null && typeof t.art !== "boolean"))
      errs.push("theme: {art: bool, accent/accent_dark/shade: #rrggbb}");
  }
  if (!Array.isArray(d.sections)) errs.push("sections");
  else
    for (const s of d.sections) {
      if (!SECTIONS[s.key]) errs.push(`раздел ${s.key}: неизвестный`);
      if (s.title != null && (!isExtra(d.id) || typeof s.title !== "string" || !s.title.trim() || s.title.length > 40))
        errs.push(`раздел ${s.key}: своё название (title, до 40 знаков) бывает только у дополнительного выпуска`);
      for (const it of s.items || [])
        if (!it.title || !/^https?:\/\//.test(it.url || "")) errs.push(`материал «${it.title}»: нужны title и url`);
    }
  return errs;
}

async function postDraft(request, env) {
  if (!authorized(request, env)) return json({ error: "unauthorized" }, 401);
  const d = await request.json();
  const errs = validate(d);
  if (errs.length) return json({ error: "invalid", details: errs }, 400);

  const old = await env.DB.prepare("SELECT status, draft_msg_id FROM issues WHERE id = ?").bind(d.id).first();
  if (old && old.status === "published") return json({ error: "already_published" }, 409);

  const sections = d.sections.filter((s) => (s.items || []).length);
  await env.DB.prepare(
    `INSERT INTO issues (id, title, lead, period_from, period_to, sections, post, status, created_at, theme)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'draft', ?8, ?9)
     ON CONFLICT(id) DO UPDATE SET title=?2, lead=?3, period_from=?4, period_to=?5,
       sections=?6, post=?7, status='draft', created_at=?8, theme=?9`
  ).bind(d.id, d.title, d.lead || "", d.period_from, d.period_to, JSON.stringify(sections), d.post,
    new Date().toISOString(), d.theme ? JSON.stringify(d.theme) : null).run();

  // Прошлый вариант черновика больше не публикуем — убираем у него кнопки.
  if (old && old.draft_msg_id)
    await tg(env, "editMessageReplyMarkup", { chat_id: env.OWNER_ID, message_id: old.draft_msg_id,
      reply_markup: { inline_keyboard: [] } });

  // Владелец видит пост ровно таким, каким он уйдёт в канал, и под ним кнопки.
  const sent = await tg(env, "sendMessage", {
    chat_id: env.OWNER_ID,
    text: d.post,
    parse_mode: "HTML",
    link_preview_options: await previewOptions(env, d.id),
    reply_markup: { inline_keyboard: [
      [{ text: "✅ Опубликовать", callback_data: `pub:${d.id}` }],
      [{ text: "📖 Страница выпуска", url: issueUrl(env, d.id) }],
      [{ text: "✖️ Отклонить", callback_data: `rej:${d.id}` }],
    ] },
  });
  if (!sent.ok) return json({ error: "telegram", details: sent.description }, 502);
  await env.DB.prepare("UPDATE issues SET draft_msg_id = ? WHERE id = ?").bind(sent.result.message_id, d.id).run();
  return json({ ok: true, page: issueUrl(env, d.id) });
}

// Поправить уже опубликованный выпуск: данные журнала и сам пост в канале (бот правит своё сообщение).
async function updatePublished(request, env) {
  if (!authorized(request, env)) return json({ error: "unauthorized" }, 401);
  const d = await request.json();
  const errs = validate(d);
  if (errs.length) return json({ error: "invalid", details: errs }, 400);
  const row = await env.DB.prepare("SELECT status, channel_msg_id FROM issues WHERE id = ?").bind(d.id).first();
  if (!row || row.status !== "published") return json({ error: "not_published" }, 409);
  await env.DB.prepare("UPDATE issues SET title=?, lead=?, sections=?, post=?, theme=? WHERE id=?")
    .bind(d.title, d.lead || "", JSON.stringify(d.sections.filter((s) => (s.items || []).length)), d.post,
      d.theme ? JSON.stringify(d.theme) : null, d.id).run();
  let edited = null;
  if (row.channel_msg_id) {
    const r = await tg(env, "editMessageText", {
      chat_id: env.CHANNEL, message_id: row.channel_msg_id, text: d.post, parse_mode: "HTML",
      link_preview_options: await previewOptions(env, d.id, publicUrl(env, d.id)),
    });
    edited = r.ok || r.description;
  }
  await rebuildPages(env);
  return json({ ok: true, edited });
}

// ---------- Кнопки ----------

async function webhook(request, env) {
  if (request.headers.get("X-Telegram-Bot-Api-Secret-Token") !== env.WEBHOOK_SECRET)
    return new Response("forbidden", { status: 403 });
  const u = await request.json();
  const cq = u.callback_query;
  if (!cq) return new Response("ok");
  const answer = (text) => tg(env, "answerCallbackQuery", { callback_query_id: cq.id, text });

  if (String(cq.from.id) !== String(env.OWNER_ID)) { await answer("Нет доступа"); return new Response("ok"); }
  const sp = /^(ppub|prej):([a-z0-9-]{1,40})$/.exec(cq.data || "");
  if (sp) return await singleCallback(env, cq, sp[1], sp[2], answer);
  const m = R_BUTTON.exec(cq.data || "");
  if (!m) { await answer(""); return new Response("ok"); }
  const [, action, id] = m;
  const row = await env.DB.prepare("SELECT * FROM issues WHERE id = ?").bind(id).first();
  const msg = cq.message;
  const reply = (text) => tg(env, "sendMessage", { chat_id: env.OWNER_ID, text,
    reply_parameters: msg ? { message_id: msg.message_id, allow_sending_without_reply: true } : undefined,
    link_preview_options: { is_disabled: true } });
  const dropButtons = () => msg && tg(env, "editMessageReplyMarkup",
    { chat_id: env.OWNER_ID, message_id: msg.message_id, reply_markup: { inline_keyboard: [] } });

  if (!row || (msg && row.draft_msg_id !== msg.message_id)) {
    await answer("Этот черновик устарел");
    await dropButtons();
    return new Response("ok");
  }
  if (row.status === "published") { await answer("Уже опубликовано"); await dropButtons(); return new Response("ok"); }

  if (action === "rej") {
    await env.DB.prepare("UPDATE issues SET status = 'rejected' WHERE id = ?").bind(id).run();
    await answer("Отклонено");
    await dropButtons();
    await reply("Черновик отклонён. Чтобы поправить, напишите Claude, что изменить, — он пришлёт новый вариант.");
    return new Response("ok");
  }

  // Сначала помечаем, потом шлём: двойное нажатие не даст двух постов.
  const lock = await env.DB.prepare(
    "UPDATE issues SET status = 'published', published_at = ? WHERE id = ? AND status = 'draft'"
  ).bind(new Date().toISOString(), id).run();
  if (!lock.meta.changes) { await answer("Уже публикуется"); return new Response("ok"); }
  // Сразу запускаем сборку журнала: пока пост дойдёт до читателей, страница уже будет на месте.
  await rebuildPages(env);

  const sent = await tg(env, "sendMessage", {
    chat_id: env.CHANNEL,
    text: row.post,
    parse_mode: "HTML",
    link_preview_options: await previewOptions(env, id, publicUrl(env, id)),
  });
  if (!sent.ok) {
    await env.DB.prepare("UPDATE issues SET status = 'draft', published_at = NULL WHERE id = ?").bind(id).run();
    await answer("Telegram не принял пост");
    await reply(`Не получилось опубликовать: ${sent.description}`);
    return new Response("ok");
  }
  await env.DB.prepare("UPDATE issues SET channel_msg_id = ? WHERE id = ?").bind(sent.result.message_id, id).run();
  await answer("Опубликовано");
  await dropButtons();
  const ch = env.CHANNEL.replace(/^@/, "");
  await reply(`✅ Опубликовано: https://t.me/${ch}/${sent.result.message_id}`);
  return new Response("ok");
}

// ---------- Напоминание включить мак ----------

function nicosiaNow(d = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "short", year: "numeric", month: "2-digit",
      day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(d).map((x) => [x.type, x.value])
  );
  return { weekday: parts.weekday, hour: +parts.hour, date: `${parts.year}-${parts.month}-${parts.day}` };
}

// Пятница той недели, к которой относится момент (сб и вс — ещё прошлая пятница).
export function weekFriday(dateStr, weekday) {
  const back = { Fri: 0, Sat: 1, Sun: 2, Mon: 3, Tue: 4, Wed: 5, Thu: 6 }[weekday];
  const d = new Date(dateStr + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - back);
  return d.toISOString().slice(0, 10);
}

export async function remind(env, now = new Date()) {
  const t = nicosiaNow(now);
  let slot = null;
  if (t.weekday === "Fri" && t.hour >= 17) slot = "fri";
  if (t.weekday === "Sat" && t.hour >= 10) slot = "sat";
  if (!slot) return;
  const id = weekFriday(t.date, t.weekday);
  const exists = await env.DB.prepare("SELECT 1 FROM issues WHERE id = ?").bind(id).first();
  if (exists) return;
  const key = `remind:${id}:${slot}`;
  if (await env.DB.prepare("SELECT 1 FROM meta WHERE key = ?").bind(key).first()) return;
  await env.DB.prepare("INSERT INTO meta (key, value) VALUES (?, ?)").bind(key, now.toISOString()).run();
  await tg(env, "sendMessage", {
    chat_id: env.OWNER_ID,
    text: slot === "fri"
      ? "🔔 Обзор недели для @chtotonapsy не собрался — похоже, мак выключен. Включите его и откройте Claude: черновик придёт сюда сам."
      : "🔔 Напоминаю: обзора недели всё ещё нет. Включите мак и откройте Claude — задача догонит пропущенное.",
  });
}

// ---------- Разовая настройка вебхука ----------

async function setup(env, url) {
  if (!env.DRAFT_KEY || url.searchParams.get("k") !== env.DRAFT_KEY) return json({ error: "unauthorized" }, 401);
  const info = await tg(env, "getWebhookInfo", {});
  const ours = `${env.SITE_URL}/webhook`;
  const current = info.result && info.result.url;
  // Чужой вебхук не перезаписываем молча: бот общий с кипрским каналом.
  if (current && current !== ours && url.searchParams.get("force") !== "1")
    return json({ changed: false, reason: "у бота уже есть другой вебхук", current });
  const set = await tg(env, "setWebhook", {
    url: ours, secret_token: env.WEBHOOK_SECRET, allowed_updates: ["callback_query"],
  });
  const me = await tg(env, "getMe", {});
  const member = me.ok ? await tg(env, "getChatMember", { chat_id: env.CHANNEL, user_id: me.result.id }) : {};
  const m = member.result || {};
  return json({ changed: set.ok, previous: current || null, bot: me.result && me.result.username,
    channel: { status: m.status || member.description, can_post: m.can_post_messages ?? null } });
}

// ---------- Отдельные посты (не выпуски обзора) ----------
// Черновик хранится в meta под ключом post:<slug>; публикует только владелица кнопкой в боте.

// Время по Кипру для подписей: «сб 5 декабря, 13:00».
const whenCy = (iso) => new Intl.DateTimeFormat("ru-RU", { timeZone: TZ, weekday: "short", day: "numeric", month: "long",
  hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

// Отдельный пост. Необязательное поле at (ISO) — таймер: кнопка владелицы ставит пост в очередь,
// воркер выпускает его ежечасным cron, как только наступит время. Без её кнопки в канал ничего не уходит.
async function postSingle(request, env) {
  if (!authorized(request, env)) return json({ error: "unauthorized" }, 401);
  const d = await request.json();
  if (!/^[a-z0-9-]{1,40}$/.test(d.slug || "") || typeof d.text !== "string" || !d.text.trim() || d.text.length > 4000)
    return json({ error: "invalid: slug [a-z0-9-], text до 4000 знаков" }, 400);
  const at = d.at ? new Date(d.at) : null;
  if (at && (isNaN(at) || at < Date.now())) return json({ error: "invalid: at — время в будущем, ISO" }, 400);
  const key = `post:${d.slug}`;
  const old = await env.DB.prepare("SELECT value FROM meta WHERE key = ?").bind(key).first();
  const prev = old ? JSON.parse(old.value) : null;
  if (prev && prev.status === "published") return json({ error: "already_published" }, 409);
  if (prev && prev.draft_msg_id)
    await tg(env, "editMessageReplyMarkup", { chat_id: env.OWNER_ID, message_id: prev.draft_msg_id, reply_markup: { inline_keyboard: [] } });
  await tg(env, "sendMessage", { chat_id: env.OWNER_ID, text: at
    ? `📝 Черновик поста для канала с таймером: ${whenCy(at)} (Кипр). Ниже текст как он будет выглядеть:`
    : "📝 Черновик поста для канала. Ниже текст как он будет выглядеть:" });
  const sent = await tg(env, "sendMessage", {
    chat_id: env.OWNER_ID, text: d.text, parse_mode: "HTML", link_preview_options: { is_disabled: true },
    reply_markup: { inline_keyboard: [[{ text: at ? `⏰ Поставить на ${whenCy(at)}` : "✅ Опубликовать", callback_data: `ppub:${d.slug}` },
                                      { text: "✖️ Отклонить", callback_data: `prej:${d.slug}` }]] },
  });
  if (!sent.ok) return json({ error: "telegram", details: sent.description }, 502);
  const v = { text: d.text, status: "draft", draft_msg_id: sent.result.message_id, ...(at ? { at: at.toISOString() } : {}) };
  await env.DB.prepare("INSERT INTO meta (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2")
    .bind(key, JSON.stringify(v)).run();
  return json({ ok: true, draft_msg_id: v.draft_msg_id });
}

// Отправка в канал с защитой от двойной публикации: строка меняется, только если не менялась с момента чтения.
async function sendSingle(env, key, rowValue) {
  const v = JSON.parse(rowValue);
  const locked = { ...v, status: "published" };
  const lock = await env.DB.prepare("UPDATE meta SET value = ?2 WHERE key = ?1 AND value = ?3")
    .bind(key, JSON.stringify(locked), rowValue).run();
  if (!lock.meta.changes) return { busy: true };
  const sent = await tg(env, "sendMessage", { chat_id: env.CHANNEL, text: v.text, parse_mode: "HTML",
    link_preview_options: { is_disabled: true } });
  if (!sent.ok) {
    await env.DB.prepare("UPDATE meta SET value = ?2 WHERE key = ?1").bind(key, rowValue).run();
    await tg(env, "sendMessage", { chat_id: env.OWNER_ID, text: `Не получилось опубликовать: ${sent.description}` });
    return { error: sent.description };
  }
  await env.DB.prepare("UPDATE meta SET value = ?2 WHERE key = ?1")
    .bind(key, JSON.stringify({ ...locked, channel_msg_id: sent.result.message_id })).run();
  await tg(env, "sendMessage", { chat_id: env.OWNER_ID,
    text: `✅ Опубликовано: https://t.me/${env.CHANNEL.replace(/^@/, "")}/${sent.result.message_id}`, link_preview_options: { is_disabled: true } });
  return { ok: true };
}

// Ежечасно: выпустить посты, поставленные владелицей на таймер, время которых наступило.
async function publishDue(env, now = new Date()) {
  const { results } = await env.DB.prepare("SELECT key, value FROM meta WHERE key LIKE 'post:%' AND value LIKE '%\"scheduled\"%'").all();
  for (const r of results) {
    const v = JSON.parse(r.value);
    if (v.status === "scheduled" && v.at && new Date(v.at) <= now) await sendSingle(env, r.key, r.value);
  }
}

async function singleCallback(env, cq, action, slug, answer) {
  const key = `post:${slug}`;
  const row = await env.DB.prepare("SELECT value FROM meta WHERE key = ?").bind(key).first();
  const msg = cq.message;
  const setKb = (kb) => msg && tg(env, "editMessageReplyMarkup",
    { chat_id: env.OWNER_ID, message_id: msg.message_id, reply_markup: { inline_keyboard: kb } });
  const drop = () => setKb([]);
  const v = row ? JSON.parse(row.value) : null;
  if (!v || (msg && v.draft_msg_id !== msg.message_id)) { await answer("Этот черновик устарел"); await drop(); return new Response("ok"); }
  if (v.status !== "draft" && !(v.status === "scheduled" && action === "prej")) { await answer("Уже обработан"); await drop(); return new Response("ok"); }
  const save = (nv) => env.DB.prepare("UPDATE meta SET value = ?2 WHERE key = ?1 AND value = ?3")
    .bind(key, JSON.stringify(nv), row.value).run();
  if (action === "prej") {
    await save({ ...v, status: "rejected" }); await drop();
    await answer(v.status === "scheduled" ? "Таймер снят, пост не выйдет" : "Отклонено"); return new Response("ok");
  }
  if (v.at && new Date(v.at) > Date.now()) {
    const ok = await save({ ...v, status: "scheduled" });
    if (!ok.meta.changes) { await answer("Уже обработан"); return new Response("ok"); }
    await setKb([[{ text: `⏰ Выйдет ${whenCy(v.at)} · снять с таймера`, callback_data: `prej:${slug}` }]]);
    await answer(`Поставлено: ${whenCy(v.at)}`);
    return new Response("ok");
  }
  const r = await sendSingle(env, key, row.value);
  if (r.busy) { await answer("Уже публикуется"); return new Response("ok"); }
  if (r.error) { await answer("Telegram не принял пост"); return new Response("ok"); }
  await answer("Опубликовано"); await drop();
  return new Response("ok");
}
