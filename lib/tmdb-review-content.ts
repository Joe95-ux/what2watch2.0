import DOMPurify from "isomorphic-dompurify";

const ALLOWED_TAGS = [
  "p",
  "br",
  "strong",
  "em",
  "b",
  "i",
  "u",
  "s",
  "blockquote",
  "ul",
  "ol",
  "li",
  "h1",
  "h2",
  "h3",
  "h4",
  "a",
  "code",
  "pre",
];

const BLOCK_TAG = /<(p|div|ul|ol|blockquote|h[1-6]|pre)\b/i;
const HTML_TAG = /<\/?[a-z][\s\S]*>/i;

function escapeHtml(text: string) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function applySimpleMarkdown(text: string) {
  return text
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/__(.+?)__/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*(?!\*)([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>")
    .replace(
      /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,
      '<a href="$2">$1</a>'
    );
}

function toParagraphs(text: string) {
  return text
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map((paragraph) => `<p>${paragraph.replace(/\n/g, "<br>")}</p>`)
    .join("");
}

function hardenLinks(html: string) {
  return html.replace(/<a\b([^>]*)>/gi, (_match, attrs: string) => {
    let next = attrs;
    if (!/\brel=/i.test(next)) next += ' rel="noopener noreferrer"';
    if (!/\btarget=/i.test(next)) next += ' target="_blank"';
    return `<a${next}>`;
  });
}

/** Turn a TMDB review into safe HTML and a plain-text copy for length checks. */
export function processTmdbReview(content: string) {
  const normalized = content.replace(/\r\n/g, "\n").trim();
  if (!normalized) return { html: "", text: "" };

  let html: string;
  if (HTML_TAG.test(normalized)) {
    html = BLOCK_TAG.test(normalized)
      ? normalized.replace(/\n/g, "<br>")
      : toParagraphs(normalized);
  } else {
    html = toParagraphs(applySimpleMarkdown(escapeHtml(normalized)));
  }

  const sanitized = hardenLinks(
    DOMPurify.sanitize(html, {
      ALLOWED_TAGS,
      ALLOWED_ATTR: ["href", "target", "rel"],
      ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|tel:|\/|#)/i,
    })
  );

  const text = sanitized
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return { html: sanitized, text };
}
