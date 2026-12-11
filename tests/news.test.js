const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("../server/app");
const { setupAdmin } = require("../server/db");
const { parseHTML } = require("linkedom");
const { sanitizeNewsHtml } = require("../server/news-html");

test("资讯富 HTML 只保留编辑格式，删除危险节点、属性和外部图片", () => {
  const unsafe = `<h2 id="location" onclick="alert(1)" class="ql-align-center invented">标题</h2>
    <p style="text-align: right;"><strong>粗体</strong><em>斜体</em><u>下划线</u><s>删除线</s><br>第二行</p>
    <blockquote>引用</blockquote><ol><li data-list="bullet">无序</li></ol>
    <ol><li class="ql-indent-1" data-list="ordered">有序</li></ol>
    <p style="text-align:center;background:url(javascript:alert(1))">非法样式</p>
    <a href="https://example.com/read" target="evil" ping="https://evil.invalid">安全链接</a>
    <a href="/contact">本站链接</a><a href="mailto:info@example.com">邮件</a><a href="tel:4000000000">电话</a>
    <a href="javascript:alert(1)">危险链接</a><a href="&#x6a;avascript:alert(2)">编码链接</a>
    <a href="//evil.invalid">协议相对链接</a><a href="/\\evil.invalid">反斜杠链接</a>
    <img src="assets/care.jpg" alt="正文图片" onerror="alert(1)" style="width:expression(alert(1))">
    <img src="/uploads/photo.webp" alt="上传图片"><img src="//uploads/evil.jpg">
    <img src="https://evil.invalid/a.jpg"><img src="data:image/svg+xml,test"><img src="assets/../secret.jpg">
    <script>alert('SCRIPT')</script><style>.evil{display:none}</style><iframe srcdoc="<script>alert(1)</script>"></iframe>
    <svg><a href="javascript:alert(1)">SVG隐藏内容</a></svg><math><mtext>数学隐藏内容</mtext></math>
    <template><img src="assets/template.jpg"></template><object data="javascript:alert(1)"></object>`;
  const html = sanitizeNewsHtml(unsafe);
  const { document } = parseHTML(`<html><body>${html}</body></html>`);
  assert.equal(
    document.querySelector(
      "script,style,iframe,svg,math,template,object,embed",
    ),
    null,
  );
  assert.doesNotMatch(
    html,
    /onclick|onerror|srcdoc|expression|background|invented|SCRIPT|SVG隐藏内容|数学隐藏内容/,
  );
  assert.equal(
    document.querySelector("h2").getAttribute("class"),
    "ql-align-center",
  );
  assert.equal(document.querySelector("h2").getAttribute("id"), null);
  assert.equal(
    document.querySelector("p[style]").getAttribute("style"),
    "text-align:right",
  );
  for (const tag of ["strong", "em", "u", "s", "br", "blockquote", "ul", "ol"])
    assert.ok(document.querySelector(tag), tag);
  assert.equal(document.querySelectorAll("img").length, 2);
  assert.deepEqual(
    [...document.querySelectorAll("img")].map((img) => img.getAttribute("src")),
    ["/assets/care.jpg", "/uploads/photo.webp"],
  );
  assert.equal(document.querySelectorAll("a[href]").length, 4);
  assert.equal(
    document.querySelector('a[href^="https:"]').getAttribute("rel"),
    "noopener noreferrer",
  );
  assert.equal(
    document.querySelector('a[href^="https:"]').getAttribute("target"),
    "_blank",
  );
  assert.equal(sanitizeNewsHtml(html), html);
});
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
    assert.equal(saved.body, data.body);
    assert.equal(saved.bodyFormat, "markdown");
    assert.match(saved.bodyHtml, /<h2>品牌新闻<\/h2>/);
    assert.match(saved.bodyHtml, /&lt;script&gt;alert/);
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
    const richData = {
      title: "真正的富文本资讯",
      summary: "富文本摘要",
      bodyFormat: "html",
      body: `<h2 class="ql-align-center">富文本标题</h2><p>段落<strong>粗体</strong>、<em>斜体</em>与<u>下划线</u>。</p><blockquote>引用内容</blockquote><ul><li>列表一</li><li>列表二</li></ul><p><a href="https://example.com/news" onclick="alert(1)">链接文字</a></p><p><img src="assets/care.jpg" alt="正文配图" onerror="alert(1)"></p><script>alert("恶意脚本")</script><iframe src="https://evil.invalid"></iframe>`,
      author: "富文本编辑",
      publishedAt: "2026-12-09",
      updatedAt: "2026-12-10",
      sort: 0,
    };
    const richResponse = await request("/api/admin/news", "POST", {
      data: richData,
      published: true,
    });
    assert.equal(richResponse.status, 201, await richResponse.clone().text());
    const richId = (await richResponse.json()).id;
    const storedRich = JSON.parse(
      db.prepare("SELECT data FROM items WHERE id=?").get(richId).data,
    );
    assert.equal(storedRich.bodyFormat, "html");
    assert.match(storedRich.body, /<strong>粗体<\/strong>/);
    assert.doesNotMatch(
      storedRich.body,
      /script|iframe|onclick|onerror|恶意脚本/,
    );
    const apiRich = (
      await (await request("/api/admin/news")).json()
    ).items.find((item) => item.id === richId);
    assert.equal(apiRich.body, storedRich.body);
    assert.equal(apiRich.bodyHtml, storedRich.body);
    const richDetail = await (await request("/news/" + richId)).text();
    const richArticle =
      parseHTML(richDetail).document.querySelector(".news-rich-body");
    for (const tag of [
      "h2",
      "strong",
      "em",
      "u",
      "blockquote",
      "ul li",
      "a[href]",
      "img",
    ])
      assert.ok(richArticle.querySelector(tag), tag);
    assert.equal(
      richArticle.querySelector("script,iframe,img[onerror],a[onclick]"),
      null,
    );
    assert.equal(
      richArticle.querySelector("img").getAttribute("src"),
      "/assets/care.jpg",
    );
    const listing = parseHTML(await (await request("/news")).text()).document;
    assert.equal(
      listing
        .querySelector(`.brand-news-card[href="/news/${richId}"] img`)
        .getAttribute("src"),
      "/assets/care.jpg",
    );
    assert.equal(
      (
        await request("/api/admin/news/" + richId, "PUT", {
          data: { ...richData, body: apiRich.body, title: "富文本再次保存" },
          published: true,
        })
      ).status,
      200,
    );
    assert.equal(
      JSON.parse(
        db.prepare("SELECT data FROM items WHERE id=?").get(richId).data,
      ).body,
      storedRich.body,
    );
    for (const body of [
      "<p><br></p>",
      "<script>alert(1)</script>",
      `<p>${"a".repeat(30000)}</p>`,
    ]) {
      assert.equal(
        (
          await request("/api/admin/news", "POST", {
            data: { ...richData, body },
            published: false,
          })
        ).status,
        400,
      );
    }
    assert.equal(
      (
        await request("/api/admin/news", "POST", {
          data: { ...richData, bodyFormat: "javascript" },
          published: false,
        })
      ).status,
      400,
    );
    const legacyAfter = JSON.parse(
      db.prepare("SELECT data FROM items WHERE id=?").get(legacyId).data,
    );
    assert.equal(legacyAfter.body, legacy.body);
    assert.equal(legacyAfter.bodyFormat, "markdown");
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
