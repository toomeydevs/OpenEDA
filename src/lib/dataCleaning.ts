import type { ColumnInfo } from "@/lib/dataAnalysis";

export type ImputationStrategy = "mean" | "median" | "mode";

export interface ImputationResult {
  data: Record<string, unknown>[];
  filledCount: number;
  fillValue: unknown;
}

function isMissing(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    (typeof value === "string" && value.trim() === "")
  );
}

function parseFiniteNumber(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }

  if (typeof value !== "string" || value.trim() === "") {
    return null;
  }

  const parsed = Number(value.trim());
  return Number.isFinite(parsed) ? parsed : null;
}

function calculateMode(values: unknown[]): unknown {
  const frequencies = new Map<string, { value: unknown; count: number }>();

  for (const value of values) {
    if (isMissing(value)) continue;

    const key = String(value);
    const current = frequencies.get(key);
    frequencies.set(key, {
      value,
      count: (current?.count ?? 0) + 1,
    });
  }

  let mode: unknown;
  let highestCount = 0;

  for (const entry of frequencies.values()) {
    if (entry.count > highestCount) {
      mode = entry.value;
      highestCount = entry.count;
    }
  }

  return mode;
}

function calculateNumericFill(
  values: unknown[],
  strategy: Exclude<ImputationStrategy, "mode">
): number | null {
  const numbers = values
    .map(parseFiniteNumber)
    .filter((value): value is number => value !== null)
    .sort((a, b) => a - b);

  if (numbers.length === 0) return null;

  if (strategy === "mean") {
    return numbers.reduce((sum, value) => sum + value, 0) / numbers.length;
  }

  const middle = Math.floor(numbers.length / 2);
  return numbers.length % 2 === 1
    ? numbers[middle]
    : (numbers[middle - 1] + numbers[middle]) / 2;
}

/**
 * Fills missing values in one column without mutating the original rows.
 * Numeric columns support mean, median, or mode. Non-numeric columns use mode.
 */
export function imputeMissingValues(
  data: Record<string, unknown>[],
  column: ColumnInfo,
  strategy: ImputationStrategy
): ImputationResult {
  const values = data.map((row) => row[column.name]);
  const fillValue =
    column.type === "numerical" && strategy !== "mode"
      ? calculateNumericFill(values, strategy)
      : calculateMode(values);

  if (fillValue === null || fillValue === undefined) {
    throw new Error(
      `Cannot fill "${column.name}" because it has no valid values to use.`
    );
  }

  let filledCount = 0;
  const cleanedData = data.map((row) => {
    if (!isMissing(row[column.name])) return row;

    filledCount++;
    return { ...row, [column.name]: fillValue };
  });

  if (filledCount === 0) {
    throw new Error(`Column "${column.name}" has no missing values.`);
  }

  return { data: cleanedData, filledCount, fillValue };
}
