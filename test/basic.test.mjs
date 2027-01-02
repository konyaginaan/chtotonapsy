import { test } from "node:test";
import assert from "node:assert/strict";
import { period, esc, renderIndex, renderIssue, renderRetelling, retellingPages } from "../worker/render.js";
import { weekFriday } from "../worker/index.js";

const env = { SITE_URL: "https://x.test", PUBLIC_URL: "https://p.test/chtotonapsy", BASE: "/chtotonapsy", CHANNEL: "@chtotonapsy" };

test("период выпуска по-русски", () => {
  assert.equal(period("2026-11-14", "2026-11-20"), "14–20 ноября 2026");
  assert.equal(period("2026-11-28", "2026-12-04"), "28 ноября – 4 декабря 2026");
  assert.equal(period("2026-12-26", "2027-01-01"), "26 декабря 2026 – 1 января 2027");
});

test("пятница недели: сб и вс относятся к прошлой пятнице", () => {
  assert.equal(weekFriday("2026-11-20", "Fri"), "2026-11-20");
  assert.equal(weekFriday("2026-11-21", "Sat"), "2026-11-20");
  assert.equal(weekFriday("2026-11-26", "Thu"), "2026-11-20");
});

test("текст экранируется, javascript:-ссылки не проходят", () => {
  const page = renderIssue({
    id: "2026-11-20", number: 1, title: "<script>x</script>", lead: "", status: "published",
    period_from: "2026-11-14", period_to: "2026-11-20",
    sections: [{ key: "science", items: [{ title: "a", url: "javascript:alert(1)" }] }],
  }, {}, env);
  assert.ok(!page.includes("<script>x</script>"));
  assert.ok(page.includes(esc("<script>x</script>")));
  assert.ok(!page.includes("javascript:alert"));
});

test("ссылки на Pages идут с префиксом, черновик закрыт от индексации", () => {
  const page = renderIssue({
    id: "2026-11-20", number: 1, title: "t", lead: "", status: "draft",
    period_from: "2026-11-14", period_to: "2026-11-20", sections: [],
  }, { prev: { id: "2026-11-13", title: "p" } }, env);
  assert.ok(page.includes('href="/chtotonapsy/issue/2026-11-13/"'));
  assert.ok(page.includes('href="/chtotonapsy/"'));
  assert.ok(page.includes('<meta name="robots" content="noindex">'));
  assert.ok(page.includes('<link rel="canonical" href="https://p.test/chtotonapsy/issue/2026-11-20/">'));
});

// ---------- Дополнительные выпуски ----------

const week = (id, title) => ({ id, title, lead: "", status: "published", period_from: id, period_to: id, post: "",
  sections: [{ key: "science", items: [{ title: `Статья ${id}`, url: "https://a.test", retelling: "слово ".repeat(130) }] }] });
const extra = { ...week("2026-11-28-prazdniki", "Праздники"), sections: [
  { key: "science", title: "Первая тема", items: [{ title: "Раз", url: "https://a.test", retelling: "слово ".repeat(130) }] },
  { key: "culture", title: "Вторая тема", items: [{ title: "Два", url: "https://a.test" }] },
  { key: "science", title: "Третья тема", items: [{ title: "Три", url: "https://a.test" }] },
] };

test("дополнительный выпуск не сдвигает номера недельных", () => {
  const page = renderIndex([week("2026-12-04", "В"), extra, week("2026-11-27", "Б"), week("2026-11-20", "А")], env);
  for (const s of ["Свежий выпуск · № 3", "№ 2. Б", "№ 1. А", "из выпуска № 2", "из дополнительного выпуска", "доп. выпуск"]) assert.ok(page.includes(s), s);
  assert.ok(!page.includes("№ 4") && !page.includes("№ null") && !page.includes("№ undefined"));
});

test("дополнительный выпуск: без номера, свои разделы в порядке JSON, якоря не повторяются", () => {
  const page = renderIssue({ ...extra, number: null }, {}, env);
  assert.ok(page.includes("Дополнительный выпуск · 28 ноября 2026"));
  assert.ok(!page.includes("№ null") && !page.includes("issueNumber"));
  assert.ok(page.indexOf("<h2>Первая тема") < page.indexOf("<h2>Вторая тема") && page.indexOf("<h2>Вторая тема") < page.indexOf("<h2>Третья тема"));
  assert.ok(page.includes('id="science"') && page.includes('id="science-2"'));
  const [r] = retellingPages(extra);
  assert.equal(r.slug, "2026-11-28-prazdniki-raz");
  const rp = renderRetelling({ ...extra, number: null }, r, env);
  assert.ok(rp.includes("Пересказ по-русски · Первая тема") && rp.includes("Весь выпуск<") && !rp.includes("№ null"));
});
