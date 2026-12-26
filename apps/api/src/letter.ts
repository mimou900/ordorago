// Every ORDORAGO email from one layout: a plain text and an HTML version of the same words.
// Brand tokens (docs/design.md) as inline styles and tables, because email programs drop
// <style> and Outlook ignores most of the rest. No pictures and no tracking: the logo is text.

/** One part of an email, in reading order. Words are plain text; the layout escapes them. */
export type Part =
  | { p: string }
  | { code: string }
  | { list: string[] }
  | { facts: [label: string, value: string][] }
  | { button: { label: string; url: string } }
  | { note: string };

export interface Letter {
  lang: string;
  subject: string;
  /** What the inbox shows after the subject. */
  preview: string;
  title: string;
  parts: Part[];
  /** The last line, under the logo's colours. */
  footer: string;
}

const INK = "#14161F";
const PEARL = "#F6F4EE";
const LIME = "#C8F031"; // the logo's last O only (rule 8)
const GREY = "#5B5F6E";
const LINE = "#E3DFD4";
const HEAD = "Outfit,'Helvetica Neue',Arial,sans-serif";
const BODY = "Inter,'Helvetica Neue',Arial,sans-serif";

export const escapeHtml = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string,
  );

/** Our own https address (http in development); anything else is a bug. */
function href(url: string) {
  const { protocol } = new URL(url);
  if (protocol !== "https:" && protocol !== "http:") throw new Error("not a web address");
  return escapeHtml(url);
}

function toText(part: Part): string {
  if ("p" in part) return part.p;
  if ("code" in part) return part.code;
  if ("list" in part) return part.list.map((item) => `- ${item}`).join("\n");
  if ("facts" in part) return part.facts.map(([label, value]) => `${label}: ${value}`).join("\n");
  if ("button" in part) return `${part.button.label}:\n${part.button.url}`;
  return part.note;
}

function toHtml(part: Part): string {
  if ("p" in part) return `<p style="margin:0 0 20px">${escapeHtml(part.p)}</p>`;
  if ("code" in part) {
    // Spaced by style, not by characters, so it copies as one number
    return `<p style="margin:0 0 20px;padding:20px 8px 20px 18px;border-radius:18px;background:${PEARL};font:700 40px/1.1 ${HEAD};letter-spacing:10px;text-align:center">${escapeHtml(part.code)}</p>`;
  }
  if ("list" in part) {
    const items = part.list.map((item) => `<li style="margin:0 0 6px">${escapeHtml(item)}</li>`);
    return `<ul style="margin:0 0 20px;padding:0 0 0 22px;font-weight:600">${items.join("")}</ul>`;
  }
  if ("facts" in part) {
    const rows = part.facts.map(
      ([label, value]) =>
        `<tr><td style="padding:10px 0;border-top:1px solid ${LINE}"><span style="display:block;color:${GREY};font-size:14px">${escapeHtml(label)}</span><span style="font-weight:600;word-break:break-word">${escapeHtml(value)}</span></td></tr>`,
    );
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;border-collapse:collapse">${rows.join("")}</table>`;
  }
  if ("button" in part) {
    const { label, url } = part.button;
    // The colour is on the cell too: Outlook paints no padding on a link
    return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 24px"><tr><td style="border-radius:99px;background:${INK}"><a href="${href(url)}" style="display:inline-block;padding:16px 30px;border-radius:99px;background:${INK};color:${PEARL};font:700 17px/1.2 ${BODY};text-decoration:none">${escapeHtml(label)}</a></td></tr></table>`;
  }
  return `<p style="margin:0 0 12px;color:${GREY};font-size:14px">${escapeHtml(part.note)}</p>`;
}

export function renderLetter(letter: Letter) {
  const { lang, subject, title, parts } = letter;
  const html =
    `<!doctype html><html lang="${escapeHtml(lang)}"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta name="color-scheme" content="light"><title>${escapeHtml(subject)}</title></head>` +
    `<body style="margin:0;padding:0;background:${PEARL}">` +
    `<div style="display:none;max-height:0;overflow:hidden">${escapeHtml(letter.preview)}</div>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${PEARL}"><tr><td align="center" style="padding:24px 12px">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;border-collapse:separate">` +
    `<tr><td style="padding:22px 28px;border-radius:24px 24px 0 0;background:${INK};color:${PEARL};font:700 22px/1 ${HEAD};letter-spacing:1px">ORDORAG<span style="color:${LIME}">O</span></td></tr>` +
    `<tr><td style="padding:32px 28px 20px;border-radius:0 0 24px 24px;background:#FFFFFF;color:${INK};font:400 16px/1.55 ${BODY}">` +
    `<h1 style="margin:0 0 16px;font:700 28px/1.15 ${HEAD};letter-spacing:-0.4px">${escapeHtml(title)}</h1>` +
    parts.map(toHtml).join("") +
    `</td></tr>` +
    `<tr><td style="padding:20px 28px;color:${GREY};font:400 14px/1.5 ${BODY}">${escapeHtml(letter.footer)}</td></tr>` +
    `</table></td></tr></table></body></html>`;
  return { subject, text: parts.map(toText).join("\n\n"), html };
}
