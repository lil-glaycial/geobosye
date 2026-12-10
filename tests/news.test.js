const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("../server/app");
const { setupAdmin } = require("../server/db");
const { parseHTML } = require("linkedom");
test("品牌资讯：后台发布、草稿隔离、分页、转义与删除", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bosye-news-"));
  const { app, db } = createApp({ dataDir: dir });
  setupAdmin(db, "admin", "NewsTesting!123", "测试管理员", false);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const base = "http://127.0.0.1:" + server.address().port;
  let headers = { "Content-Type": "application/json" };
  const request = (url, method = "GET", body) =>
    fetch(base + url, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
  try {
    assert.equal((await request("/api/admin/news")).status, 401);
    const login = await request("/api/auth/login", "POST", {
      username: "admin",
      password: "NewsTesting!123",
    });
    headers.Cookie = login.headers.get("set-cookie").split(";")[0];
    headers["X-CSRF-Token"] = (await login.json()).csrf;
    const data = {
      title: "品牌资讯 <script>标题</script>",
      summary: "摘要内容",
      body: "## 品牌新闻\n\n<script>alert(1)</script>\n\n![正文配图](assets/care.jpg)",
      publishedAt: "2026-12-01",
      updatedAt: "2026-12-03",
      sort: 0,
      author: "品牌编辑 <img src=x onerror=alert(1)>",
    };
    let res = await request("/api/admin/news", "POST", {
      data,
      published: false,
    });
    assert.equal(res.status, 201);
    const { id } = await res.json();
    assert.equal((await request("/news/" + id)).status, 404);
    assert.match(await (await request("/news")).text(), /暂无品牌资讯/);
    assert.ok(!(await (await request("/sitemap.xml")).text()).includes(id));
    assert.equal(
      (
        await request("/api/admin/news/" + id, "PUT", {
          data: { ...data, publishedAt: "2026-02-30" },
          published: true,
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await request("/api/admin/news/" + id, "PUT", {
          data: { ...data, updatedAt: "2026-02-30" },
          published: true,
        })
      ).status,
      400,
    );
    assert.equal(
      (await request("/api/admin/news/" + id, "PUT", { data, published: true }))
        .status,
      200,
    );
    const detail = await (await request("/news/" + id)).text();
    assert.match(detail, /&lt;script&gt;alert/);
    assert.match(detail, /<h2>品牌新闻<\/h2>/);
    assert.doesNotMatch(detail, /来源账号|原文图片|微信公众号原文|摘要内容/);
    assert.doesNotMatch(detail, /阅读完整资讯/);
    const { document } = parseHTML(detail);
    const article = document.querySelector("article");
    assert.match(article.textContent, /作者[：:\s]+品牌编辑/);
    assert.match(article.textContent, /发布时间[：:\s]+2026-12-01/);
    assert.match(article.textContent, /最后更新[：:\s]+2026-12-03/);
    assert.equal(article.querySelector(".content-heading img"), null);
    assert.equal(article.querySelectorAll(".content-body img").length, 1);
    assert.equal(
      article.querySelector(".content-body img").getAttribute("src"),
      "/assets/care.jpg",
    );
    assert.equal(article.querySelector("img[onerror]"), null);
    const graph = JSON.parse(
      document.querySelector('script[type="application/ld+json"]').textContent,
    )["@graph"];
    const structured = graph.find((node) => node["@type"] === "Article");
    assert.equal(structured.datePublished, data.publishedAt);
    assert.equal(structured.dateModified, data.updatedAt);
    assert.equal(structured.author.name, data.author);
    let saved = (await (await request("/api/admin/news")).json()).items.find(
      (item) => item.id === id,
    );
    assert.equal(saved.author, data.author);
    assert.equal(saved.publishedAt, data.publishedAt);
    assert.equal(saved.updatedAt, data.updatedAt);
    assert.match(saved.recordUpdatedAt, /^\d{4}-\d{2}-\d{2}T/);
    assert.equal(
      (
        await request("/api/admin/news/" + id, "PUT", {
          data: { ...data, title: "修改标题后仍保留手动更新时间" },
          published: true,
        })
      ).status,
      200,
    );
    saved = (await (await request("/api/admin/news")).json()).items.find(
      (item) => item.id === id,
    );
    assert.equal(saved.updatedAt, "2026-12-03");
    assert.ok(
      (await (await request("/sitemap.xml")).text()).includes("/news/" + id),
    );
    for (let i = 0; i < 12; i++)
      assert.equal(
        (
          await request("/api/admin/news", "POST", {
            data: { ...data, title: "测试资讯 " + i, sort: i + 1 },
            published: true,
          })
        ).status,
        201,
      );
    const first = await (await request("/news")).text();
    const second = await (await request("/news?page=2")).text();
    assert.equal((first.match(/class="brand-news-card"/g) || []).length, 12);
    assert.equal((second.match(/class="brand-news-card"/g) || []).length, 1);
    assert.match(second, /第 2 \/ 2 页，共 13 篇/);
    for (const page of ["0", "-1", "3", "abc", "1.5"])
      assert.equal((await request("/news?page=" + page)).status, 404);
    assert.equal(
      (await request("/api/admin/news/" + id, "DELETE")).status,
      200,
    );
    assert.equal((await request("/news/" + id)).status, 404);
    const legacyId = "legacy-news";
    db.prepare("INSERT INTO items VALUES(?,?,?,?,?,?)").run(
      legacyId,
      "news",
      JSON.stringify({
        title: "历史品牌资讯",
        summary: "历史摘要",
        body: "原有正文",
        account: "原来的作者",
        publishedDate: "2026-10-29",
        publishedAt: "2026-10-29T10:30",
        image: "assets/care.jpg",
        imageCount: 21,
        sourceUrl: "https://mp.weixin.qq.com/s/legacy",
        sort: 1,
      }),
      1,
      "2026-10-29T01:00:00.000Z",
      "2026-11-07T18:00:00.000Z",
    );
    const legacy = (await (await request("/api/admin/news")).json()).items.find(
      (item) => item.id === legacyId,
    );
    assert.equal(legacy.author, "原来的作者");
    assert.equal(legacy.publishedAt, "2026-10-29");
    assert.equal(legacy.updatedAt, "2026-11-08");
    const legacyDetail = await (await request("/news/" + legacyId)).text();
    assert.match(legacyDetail, /原有正文/);
    assert.doesNotMatch(legacyDetail, /阅读完整资讯|mp\.weixin\.qq\.com/);
    assert.equal(
      parseHTML(legacyDetail).document.querySelectorAll(".content-body img")
        .length,
      0,
    );
    assert.equal(
      (
        await request("/api/admin/news/" + legacyId, "PUT", {
          data: {
            title: legacy.title,
            summary: legacy.summary,
            body: legacy.body,
            author: legacy.author,
            publishedAt: legacy.publishedAt,
            updatedAt: legacy.updatedAt,
            sort: legacy.sort,
          },
          published: true,
        })
      ).status,
      200,
    );
    assert.equal(
      JSON.parse(
        db.prepare("SELECT data FROM items WHERE id=?").get(legacyId).data,
      ).image,
      "assets/care.jpg",
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
