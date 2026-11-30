// The KVKK texts use a tiny Markdown subset: "# " and "## " headings, "- "
// bullets, **bold**, blank lines between paragraphs. Rendered as React
// elements (never as HTML), so an admin's own text can't inject anything.

function inline(text) {
  return text.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part));
}

function blocks(text) {
  const out = [];
  let list = null;
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trimEnd();
    if (/^\s*[-•] /.test(line)) {
      list ??= [];
      list.push(line.replace(/^\s*[-•] /, ''));
      continue;
    }
    if (list) {
      out.push({ type: 'ul', items: list });
      list = null;
    }
    if (!line.trim()) continue;
    if (line.startsWith('## ')) out.push({ type: 'h4', text: line.slice(3) });
    else if (line.startsWith('# ')) out.push({ type: 'h3', text: line.slice(2) });
    else out.push({ type: 'p', text: line });
  }
  if (list) out.push({ type: 'ul', items: list });
  return out;
}

export default function DocText({ text, className = '' }) {
  return (
    <div className={`flex flex-col gap-2.5 text-sm leading-relaxed ${className}`}>
      {blocks(text).map((b, i) => {
        if (b.type === 'h3') return <h3 key={i} className="text-base font-semibold">{inline(b.text)}</h3>;
        if (b.type === 'h4') return <h4 key={i} className="mt-1 font-semibold">{inline(b.text)}</h4>;
        if (b.type === 'ul')
          return (
            <ul key={i} className="flex list-disc flex-col gap-1 pl-5">
              {b.items.map((x, j) => (
                <li key={j}>{inline(x)}</li>
              ))}
            </ul>
          );
        return <p key={i}>{inline(b.text)}</p>;
      })}
    </div>
  );
}
