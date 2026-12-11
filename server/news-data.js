function isNewsDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const [year, month, day] = value.split("-").map(Number);
  if (year < 1 || month < 1 || month > 12 || day < 1) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return (
    day <=
    [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
  );
}

function newsDate(value) {
  if (typeof value !== "string") return "";
  const match = value.match(
    /^(\d{4}-\d{2}-\d{2})(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?$/,
  );
  return match && isNewsDate(match[1]) ? match[1] : "";
}

function shanghaiDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const fields = Object.fromEntries(
    parts.map((part) => [part.type, part.value]),
  );
  return `${fields.year}-${fields.month}-${fields.day}`;
}

// Keep legacy metadata in storage while presenting one set of editable fields.
function normalizeNewsData(data, row = {}) {
  const publishedAt =
    newsDate(data.publishedAt) || newsDate(data.publishedDate);
  return {
    ...data,
    bodyFormat: data.bodyFormat === "html" ? "html" : "markdown",
    author: data.author ?? data.account ?? "",
    publishedAt,
    updatedAt:
      newsDate(data.updatedAt) || shanghaiDate(row.updated_at) || publishedAt,
  };
}

module.exports = { isNewsDate, normalizeNewsData };
