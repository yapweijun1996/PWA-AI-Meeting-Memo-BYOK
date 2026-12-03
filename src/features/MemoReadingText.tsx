const FIELD_LINE = /^([^:：\n]{2,32})[:：]\s*(.+)$/;

/** Plain note text; for action items, "Label: value" lines become an aligned field grid. */
export function MemoReadingText({ text, structured }: { text: string; structured: boolean }) {
  if (!structured) return <p className="memo-reading-text">{text}</p>;
  const lines = text.split("\n").map(line => line.trim()).filter(Boolean);
  const split = lines.findIndex(line => FIELD_LINE.test(line));
  const fields = split < 0 ? [] : lines.slice(split).map(line => FIELD_LINE.exec(line));
  if (split < 0 || fields.some(match => !match)) return <p className="memo-reading-text">{text}</p>;
  const lead = lines.slice(0, split).join("\n");
  return <>
    {lead && <p className="memo-reading-text">{lead}</p>}
    <dl className="memo-field-grid">
      {fields.map((match, index) => <div key={index}><dt>{match![1]}</dt><dd>{match![2]}</dd></div>)}
    </dl>
  </>;
}
