/**
 * Converts tabular data into spreadsheet-safe CSV text.
 * The caller remains responsible for browser download behavior.
 */
export function serializeToCsv(
  rows: Record<string, unknown>[],
  columns: string[]
): string {
  const headers = columns.map(serializeCell);
  const records = rows.map((row) =>
    columns.map((column) => serializeCell(row[column]))
  );

  return [headers, ...records]
    .map((record) => record.join(","))
    .join("\r\n");
}

function serializeCell(value: unknown): string {
  if (value === null || value === undefined) {
    return "";
  }

  let text = String(value);

  // Spreadsheet applications may evaluate untrusted text as a formula.
  // Only strings are sanitized so legitimate numeric negatives stay numeric.
  if (typeof value === "string" && isPotentialFormula(text)) {
    text = `'${text}`;
  }

  return escapeCsvField(text);
}

function isPotentialFormula(value: string): boolean {
  // Also catch formulas preceded by spaces/control characters, which some
  // spreadsheet applications may ignore when interpreting a cell.
  return /^[\u0000-\u0020]*[=+\-@]/.test(value) ||
    /^[\t\r\n]/.test(value);
}

function escapeCsvField(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }

  return value;
}
