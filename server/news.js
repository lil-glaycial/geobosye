const { parseHTML } = require("linkedom");
const { newsBodyHtml } = require("./news-html");
const { normalizeNewsData } = require("./news-data");
const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
function publishedNews(db) {
  return db
    .prepare("SELECT * FROM items WHERE type='news' AND published=1")
    .all()
    .map((row) => ({
      ...normalizeNewsData(JSON.parse(row.data), row),
      id: row.id,
      recordUpdatedAt: row.updated_at,
    }))
    .sort(
      (a, b) =>
        (Number(a.sort) || 0) - (Number(b.sort) || 0) ||
        b.publishedAt.localeCompare(a.publishedAt) ||
        b.updatedAt.localeCompare(a.updatedAt) ||
        b.recordUpdatedAt.localeCompare(a.recordUpdatedAt) ||
        a.id.localeCompare(b.id),
    );
}

function newsCover(item) {
  const { document } = parseHTML(
    `<html><body>${newsBodyHtml(item)}</body></html>`,
  );
  const image = document.querySelector("img[src]")?.getAttribute("src");
  if (/^\/?(?:assets|uploads)\/[a-zA-Z0-9_.-]+$/.test(image || ""))
    return image.replace(/^\//, "");
  return /^\/?(?:assets|uploads)\/[a-zA-Z0-9_.-]+$/.test(item.image || "")
    ? item.image.replace(/^\//, "")
    : "";
}
function newsPages(db) {
  return [
    {
      path: "/news",
      title: "品牌资讯",
      description: "了解博士园品牌动态与最新资讯。",
      news: true,
      showSources: false,
      body: "",
    },
    ...publishedNews(db).map((item) => ({
      path: "/news/" + item.id,
      title: item.title,
      description: "博士园品牌资讯。",
      showDescription: false,
      article: true,
      news: true,
      showSources: false,
      newsMeta: {
        author: String(item.author || "").trim() || "博士园",
        publishedAt: item.publishedAt,
        updatedAt: item.updatedAt,
      },
      publishedAt: item.publishedAt,
      modifiedAt: item.updatedAt,
      body:
        '<div class="news-rich-body">' +
        newsBodyHtml(item).replace(/src="(assets|uploads)\//g, 'src="/$1/') +
        '</div><p><a href="/news">← 返回品牌资讯</a></p>',
    })),
  ];
}
function newsListing(db, value) {
  if (
    value !== undefined &&
    (typeof value !== "string" || !/^[1-9]\d*$/.test(value))
  )
    return null;
  const page = Number(value || 1),
    items = publishedNews(db),
    pages = Math.max(1, Math.ceil(items.length / 12));
  if (!Number.isSafeInteger(page) || page > pages) return null;
  const url = (n) => (n === 1 ? "/news" : "/news?page=" + n);
  const links = [];
  if (page > 1)
    links.push(`<a href="${url(page - 1)}" aria-label="上一页">← 上一页</a>`);
  for (let n = 1; n <= pages; n++) {
    if (n === 1 || n === pages || Math.abs(n - page) <= 2)
      links.push(
        `<a href="${url(n)}" ${n === page ? 'aria-current="page"' : ""}>${n}</a>`,
      );
    else if (n === page - 3 || n === page + 3) links.push("<span>…</span>");
  }
  if (page < pages)
    links.push(`<a href="${url(page + 1)}" aria-label="下一页">下一页 →</a>`);
  return {
    path: url(page),
    listing: `<main id="main" class="brand-news-main"><section class="brand-news-heading"><div class="brand-news-container"><nav class="content-breadcrumb" aria-label="面包屑"><a href="/">首页</a><span> / </span>${page > 1 ? `<a href="/news">品牌资讯</a><span> / </span><span aria-current="page">第 ${page} 页</span>` : '<span aria-current="page">品牌资讯</span>'}</nav><p class="eyebrow">BOSYE JOURNAL / 品牌记录</p><h1>品牌 <strong>资讯</strong></h1><p class="brand-news-intro">与博士园一起，探索毛发健康与美好生活。<br>记录品牌故事，分享科研探索与专业养护理念。</p><p class="brand-news-count">第 ${page} / ${pages} 页，共 ${items.length} 篇。</p></div></section><div class="brand-news-container brand-news-results"><div class="brand-news-section-title"><div><p class="eyebrow">LATEST STORIES</p><h2>品牌新知 · 与你分享</h2></div><span>关于品牌的每一步，都在这里</span></div><div class="brand-news-grid">${
      items
        .slice((page - 1) * 12, page * 12)
        .map((item) => {
          const cover = newsCover(item);
          return `<a class="brand-news-card" href="/news/${esc(item.id)}">${cover ? `<div class="brand-news-cover"><img src="/${esc(cover)}" alt="" loading="lazy"><span>品牌资讯</span></div>` : ""}<div class="brand-news-card-body"><h2>${esc(item.title)}</h2><span class="brand-news-read">阅读全文 <span aria-hidden="true"><svg class="icon-arrow-up-right" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><use href="/assets/icons.svg#arrow-up-right"></use></svg></span></span></div></a>`;
        })
        .join("") ||
      '<div class="brand-news-empty"><h2>暂无品牌资讯</h2><p>更多品牌动态，敬请期待。</p></div>'
    }</div>${pages > 1 ? `<nav class="brand-news-pagination" aria-label="资讯分页">${links.join("")}</nav>` : ""}</div></main>`,
  };
}
module.exports = { newsPages, newsListing };
