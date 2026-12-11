const { parseHTML } = require("linkedom");
const { renderText } = require("./content-text");

const allowedTags = new Set([
  "p",
  "br",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "s",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "blockquote",
  "ul",
  "ol",
  "li",
  "a",
  "img",
  "div",
  "span",
]);
const dropTags = new Set([
  "base",
  "embed",
  "form",
  "iframe",
  "input",
  "link",
  "meta",
  "math",
  "object",
  "script",
  "style",
  "svg",
  "template",
  "textarea",
  "video",
]);
const alignClasses = new Set([
  "ql-align-center",
  "ql-align-right",
  "ql-align-justify",
]);
const indentClasses = new Set(
  Array.from({ length: 8 }, (_value, index) => `ql-indent-${index + 1}`),
);
const safeImage = /^(?:assets|uploads)\/[a-zA-Z0-9_.-]+$/;
const safeHref = /^(?:https?:\/\/|mailto:|tel:|\/(?!\/)|#)/i;

function escapeText(value) {
  return String(value ?? "").replace(
    /[&<>]/g,
    (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[char],
  );
}

function escapeAttribute(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (char) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[char],
  );
}

function classValue(element) {
  return String(element.getAttribute("class") || "")
    .split(/\s+/)
    .filter((value) => alignClasses.has(value) || indentClasses.has(value))
    .join(" ");
}

function safeStyle(element) {
  const value = String(element.getAttribute("style") || "").trim();
  const match = value.match(
    /^text-align\s*:\s*(left|center|right|justify)\s*;?$/i,
  );
  return match ? `text-align:${match[1].toLowerCase()}` : "";
}

function serialize(node) {
  if (node.nodeType === 3) return escapeText(node.textContent);
  if (node.nodeType !== 1) return "";
  let tag = String(node.localName || "").toLowerCase();
  if (dropTags.has(tag)) return "";
  const children = [...(node.childNodes || [])].map(serialize).join("");
  if (!allowedTags.has(tag)) return children;
  if (tag === "br") return "<br>";
  if (
    tag === "ol" &&
    node.children.length &&
    [...node.children].every(
      (child) =>
        child.localName === "li" &&
        child.getAttribute("data-list") === "bullet",
    )
  )
    tag = "ul";
  if (tag === "img") {
    const src = String(node.getAttribute("src") || "").replace(/^\//, "");
    if (!safeImage.test(src)) return "";
    const alt = node.getAttribute("alt") || "";
    return `<img src="/${escapeAttribute(src)}" alt="${escapeAttribute(alt)}" loading="lazy">`;
  }
  const attrs = [];
  const classes = classValue(node);
  const style = safeStyle(node);
  if (classes) attrs.push(`class="${escapeAttribute(classes)}"`);
  if (style) attrs.push(`style="${escapeAttribute(style)}"`);
  if (tag === "a") {
    const href = String(node.getAttribute("href") || "");
    if (safeHref.test(href) && !/[\\\u0000-\u001f\u007f]/.test(href)) {
      attrs.push(`href="${escapeAttribute(href)}"`);
      if (/^https?:\/\//i.test(href)) {
        attrs.push('target="_blank"', 'rel="noopener noreferrer"');
      }
    }
  }
  if (tag === "li") {
    const list = node.getAttribute("data-list");
    if (list === "ordered" || list === "bullet")
      attrs.push(`data-list="${list}"`);
  }
  return `<${tag}${attrs.length ? ` ${attrs.join(" ")}` : ""}>${children}</${tag}>`;
}

function sanitizeNewsHtml(value) {
  const { document } = parseHTML(
    `<html><body>${String(value || "")}</body></html>`,
  );
  return [...document.body.childNodes].map(serialize).join("");
}

function hasNewsHtmlContent(value) {
  const { document } = parseHTML(`<html><body>${value}</body></html>`);
  return !!document.body.textContent.trim() || !!document.querySelector("img");
}

function stripLegacyNotes(value) {
  return String(value || "")
    .replace(/^本文收录自“[^”]+”微信公众号文章清单。\s*$/m, "")
    .replace(/^## 原文信息\s*$/m, "")
    .replace(/^- 发布账号：.*$/gm, "")
    .replace(/^- 发布时间：.*$/gm, "")
    .replace(/^- 原文图片：.*$/gm, "")
    .replace(/^\[在微信公众号中阅读原文\]\([^\n]+\)\s*$/m, "")
    .replace(
      /^本文为博士园官网历史文章索引，正文与图片以微信公众号原文为准。\s*$/m,
      "",
    )
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function newsBodyHtml(data) {
  return data.bodyFormat === "html"
    ? sanitizeNewsHtml(data.body)
    : renderText(stripLegacyNotes(data.body));
}

module.exports = {
  hasNewsHtmlContent,
  newsBodyHtml,
  sanitizeNewsHtml,
  stripLegacyNotes,
};
