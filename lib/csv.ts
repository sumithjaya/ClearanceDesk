export function readCsv(text: string) {
  if (text.length > 512 * 1024) throw new Error("Use a CSV file under 512 KiB.");
  const rows: string[][] = [];
  let fields: string[] = [];
  let field = "";
  let quoted = false;
  const data = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  for (let i = 0; i < data.length; i += 1) {
    const char = data[i];
    if (char === '"' && quoted && data[i + 1] === '"') {
      field += '"';
      i += 1;
    } else if (char === '"' && (quoted || field === "")) {
      quoted = !quoted;
    } else if (!quoted && (char === "," || char === "\n")) {
      fields.push(field.trim());
      field = "";
      if (char === "\n") {
        if (fields.some(Boolean)) rows.push(fields);
        fields = [];
      }
    } else {
      field += char;
    }
  }
  if (quoted) throw new Error("CSV contains an unclosed quoted field.");
  fields.push(field.trim());
  if (fields.some(Boolean)) rows.push(fields);
  if (rows.length > 5001) throw new Error("Import at most 5,000 rows at a time.");
  return rows;
}
