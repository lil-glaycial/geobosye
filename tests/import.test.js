const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("../server/app");
const { setupAdmin } = require("../server/db");
const { toCsv } = require("../server/csv-import");

test("内容发布 CSV 批量导入会整体校验并写入", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bosye-import-"));
  const { app, db } = createApp({ dataDir: dir });
  setupAdmin(db, "admin", "InitialPassword!123", "导入测试", false);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie;
  let csrf;
  try {
    const login = await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { Origin: base, "Content-Type": "application/json" },
      body: JSON.stringify({
        username: "admin",
        password: "InitialPassword!123",
      }),
    });
    assert.equal(login.status, 200);
    cookie = login.headers.get("set-cookie").split(";", 1)[0];
    csrf = (await login.json()).csrf;
    const storeTemplate = await fetch(
      `${base}/api/admin/stores/import-template`,
      { headers: { Origin: base, Cookie: cookie } },
    );
    assert.equal(storeTemplate.status, 200);
    assert.match(await storeTemplate.text(), /门店名称\*/);
    const csv = [
      "标题,栏目,摘要,正文,图片路径,排序,发布",
      'CSV 测试文章,毛发知识,"摘要，带逗号","正文第一行\n正文第二行",assets/care.jpg,1,是',
      "CSV 草稿,品牌动态,第二条摘要,第二条正文,,2,否",
    ].join("\r\n");
    const form = new FormData();
    form.append(
      "file",
      new Blob(["\ufeff" + csv], { type: "text/csv" }),
      "articles.csv",
    );
    const imported = await fetch(`${base}/api/admin/articles/import`, {
      method: "POST",
      headers: { Origin: base, Cookie: cookie, "X-CSRF-Token": csrf },
      body: form,
    });
    const importedBody = await imported.text();
    assert.equal(imported.status, 201, importedBody);
    assert.deepEqual(JSON.parse(importedBody).imported, 2);
    const rows = await (
      await fetch(`${base}/api/admin/articles`, {
        headers: { Origin: base, Cookie: cookie },
      })
    ).json();
    assert.equal(rows.items.length, 2);
    const badForm = new FormData();
    badForm.append(
      "file",
      new Blob(
        ["标题,栏目,摘要,正文,图片路径,排序,发布\n缺少栏目,,摘要,正文,,0,否"],
        { type: "text/csv" },
      ),
      "bad.csv",
    );
    const bad = await fetch(`${base}/api/admin/articles/import`, {
      method: "POST",
      headers: { Origin: base, Cookie: cookie, "X-CSRF-Token": csrf },
      body: badForm,
    });
    assert.equal(bad.status, 400);
    assert.equal(
      (
        await (
          await fetch(`${base}/api/admin/articles`, {
            headers: { Origin: base, Cookie: cookie },
          })
        ).json()
      ).items.length,
      2,
    );
    const storeCsv = [
      "门店名称*,城市*,详细地址*,门店电话,营业时间,展示图片,排序,发布状态",
      "批量门店,上海,上海市静安区示例路 2 号,,09:00-18:00,assets/care.jpg,1,已发布",
    ].join("\n");
    const storeForm = new FormData();
    storeForm.append(
      "file",
      new Blob([storeCsv], { type: "text/csv" }),
      "stores.csv",
    );
    const storesImport = await fetch(`${base}/api/admin/stores/import`, {
      method: "POST",
      headers: { Origin: base, Cookie: cookie, "X-CSRF-Token": csrf },
      body: storeForm,
    });
    assert.equal(storesImport.status, 201, await storesImport.text());
    assert.equal(
      (
        await (
          await fetch(`${base}/api/public/stores?q=上海`, {
            headers: { Origin: base },
          })
        ).json()
      ).items.some((item) => item.name === "批量门店"),
      true,
    );
    const newsTemplate = await fetch(`${base}/api/admin/news/import-template`, {
      headers: { Origin: base, Cookie: cookie },
    });
    assert.equal(newsTemplate.status, 200);
    const newsTemplateText = await newsTemplate.text();
    assert.equal(
      newsTemplateText.trim().replace(/^\ufeff/, ""),
      "作者,发布时间*,最后更新时间,资讯标题*,资讯摘要*,资讯正文*,排序,发布状态",
    );
    assert.doesNotMatch(
      newsTemplateText,
      /来源账号|原文发布时间|原文图片数|原文链接|展示图片|发布日期/,
    );
    const newsCsv = [
      "资讯标题*,资讯摘要*,资讯正文*,发布日期*,来源账号,原文发布时间,原文图片数,公众号原文链接,展示图片,排序,发布状态",
      '批量资讯,"摘要内容","正文内容",2026-11-17,博士园会员服务中心,2026-11-17T10:30,3,https://mp.weixin.qq.com/s/test-news,assets/care.jpg,1,已发布',
    ].join("\n");
    const newsForm = new FormData();
    newsForm.append(
      "file",
      new Blob([newsCsv], { type: "text/csv" }),
      "news.csv",
    );
    const newsImport = await fetch(`${base}/api/admin/news/import`, {
      method: "POST",
      headers: { Origin: base, Cookie: cookie, "X-CSRF-Token": csrf },
      body: newsForm,
    });
    assert.equal(newsImport.status, 201, await newsImport.text());
    const newsRows = await (
      await fetch(`${base}/api/admin/news`, {
        headers: { Origin: base, Cookie: cookie },
      })
    ).json();
    assert.equal(
      newsRows.items.some((item) => item.title === "批量资讯"),
      true,
    );
    const legacyNews = newsRows.items.find((item) => item.title === "批量资讯");
    assert.equal(legacyNews.author, "博士园会员服务中心");
    assert.equal(legacyNews.publishedAt, "2026-11-17");
    assert.equal(legacyNews.bodyFormat, "markdown");
    assert.equal(legacyNews.body, "正文内容");
    assert.equal(legacyNews.bodyHtml, "<p>正文内容</p>");
    const importNewsCsv = async (csv, filename = "new-news.csv") => {
      const data = new FormData();
      data.append("file", new Blob([csv], { type: "text/csv" }), filename);
      return fetch(`${base}/api/admin/news/import`, {
        method: "POST",
        headers: { Origin: base, Cookie: cookie, "X-CSRF-Token": csrf },
        body: data,
      });
    };
    const newNewsCsv = [
      newsTemplateText.trim(),
      '品牌编辑,2026-12-01,2026-12-05,新版批量资讯,新版摘要,"第一段正文\n\n![正文图片](assets/care.jpg)\n\n第二段正文",3,已发布',
      ",2026-12-02,,默认更新时间资讯,默认摘要,默认正文,4,草稿",
    ].join("\r\n");
    const newImport = await importNewsCsv(newNewsCsv);
    const newImportBody = await newImport.text();
    assert.equal(newImport.status, 201, newImportBody);
    assert.equal(JSON.parse(newImportBody).imported, 2);
    const updatedRows = (
      await (
        await fetch(`${base}/api/admin/news`, {
          headers: { Origin: base, Cookie: cookie },
        })
      ).json()
    ).items;
    const newNews = updatedRows.find((item) => item.title === "新版批量资讯");
    assert.equal(newNews.author, "品牌编辑");
    assert.equal(newNews.publishedAt, "2026-12-01");
    assert.equal(newNews.updatedAt, "2026-12-05");
    const newDetail = await (await fetch(`${base}/news/${newNews.id}`)).text();
    assert.match(newDetail, /src="\/assets\/care.jpg"/);
    assert.match(newDetail, /品牌编辑/);
    const defaultNews = updatedRows.find(
      (item) => item.title === "默认更新时间资讯",
    );
    assert.equal(defaultNews.updatedAt, "2026-12-02");
    assert.equal(defaultNews.published, false);
    const richImport = await importNewsCsv(
      toCsv([
        [
          "作者",
          "发布时间*",
          "最后更新时间",
          "资讯标题*",
          "资讯摘要*",
          "资讯正文*",
          "排序",
          "发布状态",
          "正文格式",
        ],
        [
          "编辑",
          "2026-12-10",
          "",
          "HTML格式批量资讯",
          "摘要",
          '<h2>导入标题</h2><p><strong>加粗</strong><img src="assets/care.jpg" onerror="alert(1)"></p><script>alert(1)</script>',
          5,
          "已发布",
          "html",
        ],
        [
          "编辑",
          "2026-12-10",
          "",
          "自动识别HTML资讯",
          "摘要",
          "<p>自动识别<em>斜体</em></p>",
          6,
          "草稿",
          "",
        ],
        [
          "编辑",
          "2026-12-10",
          "",
          "明确Markdown原文",
          "摘要",
          "<p>字面 HTML 文本</p>",
          7,
          "草稿",
          "markdown",
        ],
      ]),
    );
    assert.equal(richImport.status, 201, await richImport.clone().text());
    const richRows = (
      await (
        await fetch(`${base}/api/admin/news`, {
          headers: { Origin: base, Cookie: cookie },
        })
      ).json()
    ).items;
    const htmlNews = richRows.find((item) => item.title === "HTML格式批量资讯");
    assert.equal(htmlNews.bodyFormat, "html");
    assert.match(htmlNews.body, /<strong>加粗<\/strong>/);
    assert.doesNotMatch(htmlNews.body, /script|onerror/);
    assert.equal(htmlNews.bodyHtml, htmlNews.body);
    assert.equal(
      richRows.find((item) => item.title === "自动识别HTML资讯").bodyFormat,
      "html",
    );
    const explicitMarkdown = richRows.find(
      (item) => item.title === "明确Markdown原文",
    );
    assert.equal(explicitMarkdown.bodyFormat, "markdown");
    assert.equal(explicitMarkdown.body, "<p>字面 HTML 文本</p>");
    assert.match(explicitMarkdown.bodyHtml, /&lt;p&gt;/);
    const invalidFormat = await importNewsCsv(
      toCsv([
        ["发布时间", "资讯标题", "资讯摘要", "资讯正文", "正文格式"],
        ["2026-12-10", "格式错误资讯", "摘要", "正文", "javascript"],
      ]),
    );
    assert.equal(invalidFormat.status, 400);
    const invalidImport = await importNewsCsv(
      [
        newsTemplateText.trim(),
        "编辑,2026-12-01,2026-12-05,应全部回滚资讯,摘要,正文,0,已发布",
        "编辑,2026-12-01,2026-02-30,错误日期资讯,摘要,正文,0,已发布",
      ].join("\n"),
    );
    assert.equal(invalidImport.status, 400);
    assert.match(await invalidImport.text(), /3|日期|updatedAt/);
    const afterInvalid = (
      await (
        await fetch(`${base}/api/admin/news`, {
          headers: { Origin: base, Cookie: cookie },
        })
      ).json()
    ).items;
    assert.equal(afterInvalid.length, richRows.length);
    assert.equal(
      afterInvalid.some((item) => item.title === "应全部回滚资讯"),
      false,
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
