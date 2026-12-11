import { createRequire } from "node:module";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium } from "playwright";
const require = createRequire(import.meta.url);
const { createApp } = require("../server/app");
const { setupAdmin, hashPassword } = require("../server/db");
const { parseHTML } = require("linkedom");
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
const localRequestsOnly = (route) =>
  new URL(route.request().url()).origin === base
    ? route.continue()
    : route.abort();
await context.route(/^https?:\/\//, localRequestsOnly);
const page = await context.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
mkdirSync("test-results", { recursive: true });
const pngBase64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
const richEditor = "#newsRichEditor .ql-editor";
const richImages = () => page.locator(`${richEditor} img`);
async function pasteImages(names = ["first.png", "second.png"]) {
  await page.locator(richEditor).evaluate(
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
async function selectRichText(text, length = text.length) {
  await page.locator("#newsRichEditor").evaluate(
    (el, { text, length }) => {
      const quill = window.Quill.find(el);
      const index = quill.getText().indexOf(text);
      if (index < 0) throw new Error(`正文中找不到：${text}`);
      quill.focus();
      quill.setSelection(index, length, "user");
    },
    { text, length },
  );
}
async function moveToEnd() {
  await page.locator("#newsRichEditor").evaluate((el) => {
    const quill = window.Quill.find(el);
    quill.focus();
    quill.setSelection(quill.getLength() - 1, 0, "user");
  });
}
async function assertRequiredInline(target, minimum = 1) {
  const labels = await target
    .locator("#modalBody .field-label:has(.required)")
    .evaluateAll((elements) =>
      elements.map((element) => {
        const text = [...element.childNodes].find(
          (node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim(),
        );
        if (!text) return { label: element.textContent, missingText: true };
        const range = document.createRange();
        range.selectNodeContents(text);
        const textBox = range.getBoundingClientRect();
        const star = element.querySelector(".required");
        const starBox = star.getBoundingClientRect();
        return {
          label: element.textContent,
          textCenter: textBox.y + textBox.height / 2,
          starCenter: starBox.y + starBox.height / 2,
          textRight: textBox.right,
          starLeft: starBox.left,
          color: getComputedStyle(star).color,
        };
      }),
    );
  assert.ok(labels.length >= minimum, `必填标签数量不足：${labels.length}`);
  for (const label of labels) {
    assert.ok(!label.missingText, JSON.stringify(label));
    assert.ok(
      Math.abs(label.textCenter - label.starCenter) < 4 &&
        label.starLeft >= label.textRight - 2,
      `必填星号与文字未在同一行：${JSON.stringify(label)}`,
    );
    const [red, green, blue] = label.color.match(/\d+/g).map(Number);
    assert.ok(red > green + 40 && red > blue + 40, label.color);
  }
}
function assertRichFormats(html) {
  const { document } = parseHTML(`<html><body>${html}</body></html>`);
  assert.equal(document.querySelector("h2")?.textContent, "品牌动态");
  assert.ok(
    [...document.querySelectorAll("strong,b")].some((el) =>
      el.textContent.includes("加粗内容"),
    ),
    html,
  );
  assert.equal(
    [...document.querySelectorAll("li")].filter((el) =>
      /列表第[一二]项/.test(el.textContent),
    ).length,
    2,
    html,
  );
  assert.ok(
    [...document.querySelectorAll("a")].some(
      (el) =>
        el.textContent === "链接文字" &&
        el.getAttribute("href") === "https://www.bosye.com/about",
    ),
    html,
  );
  assert.ok(
    [...document.querySelectorAll("strong,b")].some((el) =>
      el.textContent.includes("粘贴保留加粗"),
    ),
    html,
  );
  assert.equal(document.querySelector('img[src^="data:"]'), null);
  assert.equal(document.querySelector('img[src^="https:"]'), null);
  assert.equal(document.querySelector('[href^="javascript:"]'), null);
  assert.equal(document.querySelector("script,iframe,[onerror]"), null);
  return [...document.querySelectorAll("img")].map((el) =>
    el.getAttribute("src"),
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
  await page.locator(richEditor).waitFor();
  assert.equal(
    await page.locator(richEditor).getAttribute("contenteditable"),
    "true",
  );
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
  await assertRequiredInline(page, 5);
  await page.locator("[name=author]").fill("博士园编辑部");
  await page.locator("[name=publishedAt]").fill("2026-12-01");
  await page.locator("[name=updatedAt]").fill("2026-12-05");
  await page
    .locator("[name=title]")
    .fill("博士园品牌资讯：富文本与正文图片编辑验证");
  await page
    .locator("[name=summary]")
    .fill("验证真正富文本排版、图片粘贴、日期编辑和官网展示。");
  await page.locator("#newsRichEditor").evaluate((el) => {
    window.Quill.find(el).setText(
      "品牌动态\n加粗内容\n列表第一项\n列表第二项\n链接文字\n前段正文\n后段正文\n",
      "user",
    );
  });
  await selectRichText("加粗内容");
  await page.locator("#newsRichToolbar .ql-bold").click();
  await selectRichText("品牌动态", 0);
  await page.locator("#newsRichToolbar .ql-header .ql-picker-label").click();
  await page
    .locator('#newsRichToolbar .ql-header .ql-picker-item[data-value="2"]')
    .click();
  await selectRichText("列表第一项", "列表第一项\n列表第二项".length);
  await page.locator('#newsRichToolbar .ql-list[value="bullet"]').click();
  await selectRichText("链接文字");
  await page.locator("#newsRichToolbar .ql-link").click();
  await page
    .locator("#newsRichEditor .ql-tooltip input[data-link]")
    .fill("https://www.bosye.com/about");
  await page.locator("#newsRichEditor .ql-tooltip .ql-action").click();
  await moveToEnd();
  await page.locator(richEditor).evaluate((el) => {
    const data = new DataTransfer();
    data.setData(
      "text/html",
      '<p><strong>粘贴保留加粗</strong><em>与斜体</em></p><p><a href="javascript:alert(1)">不安全链接</a><img src="https://example.invalid/external.png"><img src="data:image/png;base64,AA=="></p>',
    );
    data.setData("text/plain", "粘贴保留加粗与斜体\n不安全链接");
    el.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await page.waitForFunction(() =>
    document.querySelector("#newsBody").value.includes("粘贴保留加粗"),
  );
  assertRichFormats(await page.locator("#newsBody").inputValue());
  await selectRichText("后段正文", 0);
  let releaseUpload;
  const uploadGate = new Promise((resolve) => {
    releaseUpload = resolve;
  });
  let uploadCount = 0;
  await page.route("**/api/admin/media", async (route) => {
    if (route.request().method() === "POST" && uploadCount++ === 0)
      await uploadGate;
    await route.continue();
  });
  const uploadSeen = page.waitForRequest(
    (request) =>
      request.url() === base + "/api/admin/media" &&
      request.method() === "POST",
  );
  await pasteImages();
  await uploadSeen;
  try {
    assert.equal(
      await page.locator("#modalBody button[type=submit]").isDisabled(),
      true,
    );
    assert.equal(
      await page.locator(richEditor).getAttribute("contenteditable"),
      "false",
    );
  } finally {
    releaseUpload();
  }
  await page
    .locator("#newsImageStatus")
    .filter({ hasText: "已按顺序插入 2 张图片" })
    .waitFor();
  await page.unroute("**/api/admin/media");
  const pastedBody = await page.locator("#newsBody").inputValue();
  const pastedImages = assertRichFormats(pastedBody);
  assert.equal(pastedImages.length, 2);
  assert.notEqual(pastedImages[0], pastedImages[1]);
  assert.ok(
    pastedImages.every((src) => /^\/?uploads\/[a-zA-Z0-9_.-]+$/.test(src)),
  );
  assert.ok(
    pastedBody.indexOf("前段正文") < pastedBody.indexOf(pastedImages[0]) &&
      pastedBody.indexOf(pastedImages[1]) < pastedBody.indexOf("后段正文"),
  );
  assert.equal(await richImages().count(), 2);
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
  assert.equal(
    await page.locator(richEditor).getAttribute("contenteditable"),
    "true",
  );
  assert.equal(
    await page.locator("#modalBody button[type=submit]").isEnabled(),
    true,
  );
  await page.unroute("**/api/admin/media");
  await moveToEnd();
  await page.locator("#newsBodyUpload").setInputFiles({
    name: "local-file.png",
    mimeType: "image/png",
    buffer: Buffer.from(pngBase64, "base64"),
  });
  await page.waitForFunction(
    () =>
      document.querySelectorAll("#newsRichEditor .ql-editor img").length === 3,
  );
  await page.getByRole("button", { name: "从图库插入图片" }).click();
  await page.locator('[data-picker-url="assets/brand-campus.webp"]').click();
  await page.locator("#mediaPickerConfirm").click();
  await page.locator("#mediaPickerModal").waitFor({ state: "hidden" });
  await page.waitForFunction(
    () =>
      document.querySelectorAll("#newsRichEditor .ql-editor img").length === 4,
  );
  const finalBody = await page.locator("#newsBody").inputValue();
  const finalImages = assertRichFormats(finalBody);
  assert.equal(finalImages.length, 4);
  assert.equal(finalImages.filter((src) => /uploads\//.test(src)).length, 3);
  assert.ok(finalImages.some((src) => /assets\/brand-campus\.webp$/.test(src)));
  await page.screenshot({
    path: "test-results/news-editor-desktop.png",
    fullPage: true,
  });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await assertRequiredInline(page, 5);
    for (const selector of [
      "#editorModal .admin-modal",
      "#newsRichToolbar",
      richEditor,
    ]) {
      const box = await page.locator(selector).boundingBox();
      assert.ok(
        box && box.x >= 0 && box.x + box.width <= width + 1,
        `编辑弹窗控件超出手机视口 ${width} ${selector} ${JSON.stringify(box)}`,
      );
    }
    assert.ok(
      await page
        .locator("#editorModal .admin-modal")
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      `编辑弹窗内部横向溢出 ${width}`,
    );
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      `编辑器溢出 ${width}`,
    );
    if (width === 390)
      await page.screenshot({
        path: "test-results/news-editor-mobile.png",
        fullPage: true,
      });
    if (width === 320)
      await page.screenshot({
        path: "test-results/news-editor-mobile-320.png",
        fullPage: true,
      });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.locator("[name=published]").check();
  const savedResponse = page.waitForResponse(
    (r) =>
      r.url() === base + "/api/admin/news" && r.request().method() === "POST",
  );
  await page.locator("#modalBody button[type=submit]").click();
  const saved = await savedResponse;
  assert.equal(saved.status(), 201, await saved.text());
  assert.equal(saved.request().postDataJSON().data.bodyFormat, "html");
  const { id } = await saved.json();
  await page.locator("#editorModal").waitFor({ state: "hidden" });
  const record = JSON.parse(
    db.prepare("SELECT data FROM items WHERE id=?").get(id).data,
  );
  assert.equal(record.author, "博士园编辑部");
  assert.equal(record.updatedAt, "2026-12-05");
  assert.equal(record.bodyFormat, "html");
  assert.deepEqual(assertRichFormats(record.body), finalImages);
  await page.getByRole("button", { name: "编辑", exact: true }).click();
  assert.equal(
    await page.locator("[name=publishedAt]").inputValue(),
    "2026-12-01",
  );
  assert.equal(
    await page.locator("[name=updatedAt]").inputValue(),
    "2026-12-05",
  );
  assert.equal(await richImages().count(), 4);
  assert.deepEqual(
    assertRichFormats(await page.locator("#newsBody").inputValue()),
    finalImages,
  );
  await page.locator("#modalClose").click();
  await page.getByRole("button", { name: /批量导入/ }).click();
  const importText = await page.locator("#modalBody").innerText();
  for (const label of ["作者", "发布时间", "最后更新时间"])
    assert.ok(importText.includes(label));
  assert.doesNotMatch(
    importText,
    /来源账号|原文图片数|微信公众号|展示图片|发布日期/,
  );
  await assertRequiredInline(page);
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
  assert.deepEqual(
    assertRichFormats(await page.locator(".content-body").innerHTML()),
    finalImages,
  );
  assert.equal(await page.locator(".content-source-link").count(), 0);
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
  await viewerContext.route(/^https?:\/\//, localRequestsOnly);
  const viewer = await viewerContext.newPage();
  await login(viewer, "viewer", "NewsViewer!123");
  await viewer.getByRole("button", { name: "查看", exact: true }).click();
  assert.equal(await viewer.locator("[name=author]").isDisabled(), true);
  assert.equal(
    await viewer.locator(richEditor).getAttribute("contenteditable"),
    "false",
  );
  assert.equal(await viewer.locator(`${richEditor} img`).count(), 4);
  assert.equal(
    await viewer.locator("[data-action=news-upload-image]").count(),
    0,
  );
  assert.equal(
    await viewer.locator("[data-action=news-choose-image]").count(),
    0,
  );
  await viewerContext.close();
  assert.deepEqual(errors, []);
  console.log(
    "品牌资讯富文本格式、粘贴过滤、多图粘贴、文件/图库插图、上传保护、错误恢复、HTML保存回读、只读权限、必填星号同一行及电脑/手机布局检查通过",
  );
} finally {
  await browser.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  db.close();
  rmSync(dir, { recursive: true, force: true });
}
