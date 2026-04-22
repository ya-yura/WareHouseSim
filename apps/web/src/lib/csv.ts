export interface CsvParsedRow {
  lineNumber: number;
  values: Record<string, string>;
}

export function parseCsvWithMeta(text: string): CsvParsedRow[] {
  const rows: string[][] = [];
  let current = "";
  let row: string[] = [];
  let inQuotes = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];

    if (char === "\"") {
      if (inQuotes && next === "\"") {
        current += "\"";
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (char === "," && !inQuotes) {
      row.push(current.trim());
      current = "";
      continue;
    }

    if ((char === "\n" || char === "\r") && !inQuotes) {
      if (char === "\r" && next === "\n") {
        index += 1;
      }

      row.push(current.trim());
      current = "";
      if (row.some((cell) => cell.length > 0)) {
        rows.push(row);
      }
      row = [];
      continue;
    }

    current += char;
  }

  if (current.length > 0 || row.length > 0) {
    row.push(current.trim());
    rows.push(row);
  }

  const [headerRow, ...valueRows] = rows;
  if (!headerRow) {
    return [];
  }

  return valueRows
    .filter((valueRow) => valueRow.some(Boolean))
    .map((valueRow, index) => ({
      lineNumber: index + 2,
      values: headerRow.reduce<Record<string, string>>((accumulator, header, cellIndex) => {
        accumulator[header.trim()] = valueRow[cellIndex] ?? "";
        return accumulator;
      }, {})
    }));
}

export function parseCsv(text: string) {
  return parseCsvWithMeta(text).map((row) => row.values);
}

export function stringifyCsv(rows: Array<Record<string, string | number>>) {
  if (rows.length === 0) {
    return "";
  }

  const headers = Object.keys(rows[0]);
  const escape = (value: string | number) => `"${String(value).replaceAll("\"", "\"\"")}"`;

  return [
    headers.join(","),
    ...rows.map((row) => headers.map((header) => escape(row[header] ?? "")).join(","))
  ].join("\n");
}
