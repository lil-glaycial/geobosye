import { createRequire } from "node:module";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium } from "playwright";
const require = createRequire(import.meta.url);
const { createApp } = require("../server/app");
const { setupAdmin, hashPassword } = require("../server/db");
const dir = mkdtempSync(path.join(os.tmpdir(), "bosye-news-browser-"));
const { app, db } = createApp({ dataDir: dir });
setupAdmin(db, "admin", "NewsBrowser!123", "测试管理员", false);
db.prepare("INSERT INTO users VALUES(?,?,?,?,?,?,?,?)").run(
  "news-viewer",
  "viewer",
  "只读测试",
  hashPassword("NewsViewer!123"),
  "viewer",
  1,
  0,
  new Date().toISOString(),
);
const server = await new Promise((resolve) => {
  const s = app.listen(0, "127.0.0.1", () => resolve(s));
});
const base = "http://127.0.0.1:" + server.address().port;
const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
});
await context.route(/^https?:\/\//, (route) =>
  new URL(route.request().url()).origin === base
    ? route.continue()
    : route.abort(),
);
const page = await context.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
mkdirSync("test-results", { recursive: true });
const pngBase64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
async function pasteImages(names = ["first.png", "second.png"]) {
  await page.locator("#newsBody").evaluate(
    (el, { names, pngBase64 }) => {
      const bytes = Uint8Array.from(atob(pngBase64), (value) =>
        value.charCodeAt(0),
      );
      const data = new DataTransfer();
      for (const name of names)
        data.items.add(new File([bytes], name, { type: "image/png" }));
      el.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
        }),
      );
    },
    { names, pngBase64 },
  );
}
const login = async (target, username, password) => {
  await target.goto(base + "/admin.html");
  await target.locator("[name=username]").fill(username);
  await target.locator("[name=password]").fill(password);
  await target.getByRole("button", { name: "登录后台" }).click();
  await target.locator("[data-view=news]").click();
};
try {
  await login(page, "admin", "NewsBrowser!123");
  await page.getByRole("button", { name: "添加品牌资讯" }).click();
  const inputs = await page
    .locator("#modalBody input[name],#modalBody textarea[name]")
    .evaluateAll((elements) => elements.map((el) => el.name));
  assert.deepEqual(inputs.slice(0, 3), ["author", "publishedAt", "updatedAt"]);
  for (const removed of [
    "account",
    "publishedDate",
    "imageCount",
    "image",
    "sourceUrl",
  ])
    assert.ok(!inputs.includes(removed));
  await page.locator("[name=author]").fill("博士园编辑部");
  await page.locator("[name=publishedAt]").fill("2026-12-01");
  await page.locator("[name=updatedAt]").fill("2026-12-05");
  await page.locator("[name=title]").fill("博士园品牌资讯：正文图片编辑验证");
  await page
    .locator("[name=summary]")
    .fill("验证图片粘贴、日期编辑和官网展示。");
  await page.locator("#newsBody").fill("## 品牌动态\n\n前段正文\n\n后段正文");
  await page.locator("#newsBody").evaluate((el) => {
    const pos = el.value.indexOf("后段正文");
    el.focus();
    el.setSelectionRange(pos, pos);
  });
  let releaseUpload;
  const uploadGate = new Promise((resolve) => {
    releaseUpload = resolve;
  });
  let firstUploadSeen;
  const uploadSeen = new Promise((resolve) => {
    firstUploadSeen = resolve;
  });
  let uploadCount = 0;
  await page.route("**/api/admin/media", async (route) => {
    if (route.request().method() === "POST" && uploadCount++ === 0) {
      firstUploadSeen();
      await uploadGate;
    }
    await route.continue();
  });
  await pasteImages();
  await uploadSeen;
  assert.equal(
    await page.locator("#modalBody button[type=submit]").isDisabled(),
    true,
  );
  assert.equal(
    (await page.locator("#newsBody").getAttribute("readonly")) !== null,
    true,
  );
  releaseUpload();
  await page
    .locator("#newsImageStatus")
    .filter({ hasText: "已按顺序插入 2 张图片" })
    .waitFor();
  await page.unroute("**/api/admin/media");
  const pastedBody = await page.locator("#newsBody").inputValue();
  const images = [...pastedBody.matchAll(/!\[([^\]]+)\]\(([^)]+)\)/g)];
  assert.equal(images.length, 2);
  assert.notEqual(images[0][2], images[1][2]);
  assert.ok(
    pastedBody.indexOf("前段正文") < images[0].index &&
      images[1].index < pastedBody.indexOf("后段正文"),
  );
  assert.equal(await page.locator("#newsBodyImages img").count(), 2);
  assert.equal(
    await page.locator("#modalBody button[type=submit]").isEnabled(),
    true,
  );
  await page.route("**/api/admin/media", (route) =>
    route.fulfill({
      status: 400,
      contentType: "application/json",
      body: JSON.stringify({ error: "模拟上传失败" }),
    }),
  );
  await pasteImages(["fail.png"]);
  await page
    .locator("#newsImageStatus")
    .filter({ hasText: "模拟上传失败" })
    .waitFor();
  assert.equal(await page.locator("#newsBody").inputValue(), pastedBody);
  await page.unroute("**/api/admin/media");
  await page.screenshot({
    path: "test-results/news-editor-desktop.png",
    fullPage: true,
  });
  await page.locator("[name=published]").check();
  const savedResponse = page.waitForResponse(
    (r) =>
      r.url() === base + "/api/admin/news" && r.request().method() === "POST",
  );
  await page.locator("#modalBody button[type=submit]").click();
  const saved = await savedResponse;
  assert.equal(saved.status(), 201, await saved.text());
  const { id } = await saved.json();
  await page.locator("#editorModal").waitFor({ state: "hidden" });
  const record = JSON.parse(
    db.prepare("SELECT data FROM items WHERE id=?").get(id).data,
  );
  assert.equal(record.author, "博士园编辑部");
  assert.equal(record.updatedAt, "2026-12-05");
  assert.equal(record.body, pastedBody);
  await page.getByRole("button", { name: "编辑", exact: true }).click();
  assert.equal(
    await page.locator("[name=publishedAt]").inputValue(),
    "2026-12-01",
  );
  assert.equal(
    await page.locator("[name=updatedAt]").inputValue(),
    "2026-12-05",
  );
  assert.equal(await page.locator("#newsBodyImages img").count(), 2);
  await page.locator("#modalClose").click();
  await page.getByRole("button", { name: /批量导入/ }).click();
  const importText = await page.locator("#modalBody").innerText();
  for (const label of ["作者", "发布时间", "最后更新时间"])
    assert.ok(importText.includes(label));
  assert.doesNotMatch(
    importText,
    /来源账号|原文图片数|微信公众号|展示图片|发布日期/,
  );
  const requiredColor = await page
    .locator("#modalBody .required")
    .first()
    .evaluate((el) => getComputedStyle(el).color);
  const [red, green, blue] = requiredColor.match(/\d+/g).map(Number);
  assert.ok(red > green + 40 && red > blue + 40, requiredColor);
  await page.locator("#modalClose").click();
  await page.goto(base + "/news");
  assert.equal(await page.locator(".brand-news-card").count(), 1);
  assert.ok(
    (await page.locator(".brand-news-card img").getAttribute("src")).includes(
      "/uploads/",
    ),
  );
  await page.locator(".brand-news-card").click();
  await page.getByRole("heading", { name: "品牌动态", exact: true }).waitFor();
  assert.match(
    await page.locator(".news-detail-meta").innerText(),
    /博士园编辑部/,
  );
  assert.deepEqual(
    await page.locator(".news-detail-meta time").allTextContents(),
    ["2026-12-01", "2026-12-05"],
  );
  assert.equal(await page.locator(".content-body img").count(), 2);
  await page.waitForFunction(() =>
    [...document.querySelectorAll(".content-body img")].every(
      (img) => img.complete && img.naturalWidth > 0,
    ),
  );
  await page.screenshot({
    path: "test-results/news-detail-desktop.png",
    fullPage: true,
  });
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    for (const route of ["/news/" + id, "/news"]) {
      await page.goto(base + route);
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        `overflow ${route} ${width}`,
      );
    }
  }
  await page.goto(base + "/news/" + id);
  await page.screenshot({
    path: "test-results/news-detail-mobile.png",
    fullPage: true,
  });
  const viewerContext = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  const viewer = await viewerContext.newPage();
  await login(viewer, "viewer", "NewsViewer!123");
  await viewer.getByRole("button", { name: "查看", exact: true }).click();
  assert.equal(await viewer.locator("[name=author]").isDisabled(), true);
  assert.equal(await viewer.locator("#newsBody").isDisabled(), true);
  assert.equal(
    await viewer.locator("[data-action=news-upload-image]").count(),
    0,
  );
  await viewerContext.close();
  assert.deepEqual(errors, []);
  console.log(
    "品牌资讯作者/日期编辑、多图粘贴、上传保护、错误恢复、保存回读、只读权限、导入说明及电脑/手机详情检查通过",
  );
} finally {
  await browser.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  db.close();
  rmSync(dir, { recursive: true, force: true });
}
