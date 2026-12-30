// Markdown to HTML for the digests: headings, lists, paragraphs, links, bold, italics, code.
// Everything is escaped first, and only http and https links become links.
const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => ESCAPES[c]);

function inline(text) {
  // Links and code are set aside, so that a * or _ inside an address stays as it is.
  const kept = [];
  const keep = (html) => `\u0000${kept.push(html) - 1}\u0000`;
  const link = (url, label) =>
    keep(`<a href="${escapeHtml(url)}" rel="noopener noreferrer" target="_blank">${label}</a>`);
  const marked = text
    .replaceAll("\u0000", "")
    .replace(/`([^`]+)`/g, (_, code) => keep(`<code>${escapeHtml(code)}</code>`))
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+(?:\([^\s)]*\)[^\s)]*)?)\)/g, (_, label, url) =>
      link(url, emphasis(escapeHtml(label)))
    )
    .replace(/https?:\/\/[^\s<>")\]]+[^\s<>")\].,;:!?]/g, (url) => link(url, escapeHtml(url)));
  let html = emphasis(escapeHtml(marked));
  while (html.includes("\u0000")) html = html.replace(/\u0000(\d+)\u0000/g, (_, i) => kept[i]);
  return html;
}

const emphasis = (html) =>
  html.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/\*([^*\s][^*]*)\*/g, "<em>$1</em>");

export function toHtml(markdown) {
  const out = [];
  let list = null;
  let paragraph = [];
  const flush = () => {
    if (paragraph.length) out.push(`<p>${inline(paragraph.join(" "))}</p>`);
    paragraph = [];
    if (list) out.push(`<${list.tag}>${list.items.map((i) => `<li>${inline(i)}</li>`).join("")}</${list.tag}>`);
    list = null;
  };
  for (const line of String(markdown).split(/\r?\n/)) {
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    const item = /^\s*(?:([-*+])|\d+[.)])\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      const level = Math.min(heading[1].length + 1, 4);
      out.push(`<h${level}>${inline(heading[2])}</h${level}>`);
    } else if (item) {
      const tag = item[1] ? "ul" : "ol";
      if (list?.tag !== tag) {
        flush();
        list = { tag, items: [] };
      }
      list.items.push(item[2]);
    } else if (!line.trim()) {
      if (paragraph.length) flush();
    } else if (list && /^\s+/.test(line)) {
      list.items[list.items.length - 1] += ` ${line.trim()}`;
    } else {
      if (list) flush();
      paragraph.push(line.trim());
    }
  }
  flush();
  return out.join("\n");
}
