import { useState } from "react";

const token = /\bhttps?:\/\/[^\s<>"']+|(?<![\w/#])#([1-9][0-9]*)\b/gi;

function cleanUrl(raw) {
  let url = raw.replace(/[.,;:!?]+$/, "");
  // Keep balanced parentheses in URLs such as wiki article titles.
  const extra = url.split(")").length - url.split("(").length;
  if (extra > 0) url = url.slice(0, url.length - Math.min(extra, url.match(/\)*$/)[0].length));
  return url;
}

export function hasWebLink(text = "") {
  for (const match of (text ?? "").matchAll(token)) {
    if (!match[1] && URL.canParse(cleanUrl(match[0]))) return true;
  }
  return false;
}

function descriptionLinks(text, cards, navigate) {
  const parts = [];
  const seen = new Set();
  for (const match of text.matchAll(token)) {
    if (match[1]) {
      const target = cards.get(match[1]);
      if (!target || seen.has(match[0])) continue;
      seen.add(match[0]);
      parts.push(
        <button type="button" key={match.index} className="card-reference"
          title={target.title} aria-label={`Open #${target.id} ${target.title}`}
          onClick={() => navigate(target)}>#{target.id} {target.title}</button>
      );
      continue;
    }
    const url = cleanUrl(match[0]);
    if (seen.has(url) || !URL.canParse(url)) continue;
    const label = text[match.index + url.length] === ")" && text[match.index - 1] === "("
      ? text.slice(Math.max(0, match.index - 204), match.index).match(/\[([^\[\]\n]{1,200})\]\($/)?.[1].trim()
      : null;
    seen.add(url);
    parts.push(
      <a key={match.index} className="underline text-[var(--accent)]" href={url} title={url}
        target="_blank" rel="noopener noreferrer">{label || url}</a>
    );
  }
  return parts;
}

export default function Description({ initial = "", cards, cardId, navigate }) {
  const targets = new Map(cards.filter((item) => item.id !== cardId).map((item) => [String(item.id), item]));
  const [text, setText] = useState(initial);
  const links = descriptionLinks(text, targets, navigate);
  return (
    <section className="grid gap-1 min-w-0">
      <label htmlFor="card-description">Description</label>
      <textarea id="card-description" className="field" name="description" rows={4} maxLength={100000}
        placeholder="Add details, paste links, or reference a card with #ID"
        value={text} onChange={(event) => setText(event.target.value)} />
      {links.length > 0 && <div className="flex min-w-0 flex-wrap gap-x-3 gap-y-1">{links}</div>}
    </section>
  );
}
