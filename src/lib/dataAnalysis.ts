export interface ColumnInfo {
  name: string;
  type: "numerical" | "categorical" | "date" | "unknown";
  nonNullCount: number;
  nullCount: number;
  uniqueCount: number;
}

export interface SummaryStats {
  column: string;
  count: number;
  mean: number;
  std: number;
  min: number;
  q25: number;
  median: number;
  q75: number;
  max: number;
}

export interface MissingValueInfo {
  column: string;
  missing: number;
  total: number;
  percentage: number;
}

export interface DatasetInfo {
  rows: number;
  columns: number;
  columnInfos: ColumnInfo[];
  data: Record<string, unknown>[];
}

/**
 * Converts a supported numeric value to a finite number.
 * Empty values, booleans, non-numeric strings, NaN and infinities are invalid.
 */
function parseNumericValue(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }

  if (typeof value !== "string") {
    return null;
  }

  const normalizedValue = value.trim();
  if (normalizedValue === "") {
    return null;
  }

  const parsedValue = Number(normalizedValue);
  return Number.isFinite(parsedValue) ? parsedValue : null;
}

function isMissingValue(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    (typeof value === "string" && value.trim() === "")
  );
}

function getNumericValues(
  data: Record<string, unknown>[],
  column: string
): number[] {
  return data
    .map((row) => parseNumericValue(row[column]))
    .filter((value): value is number => value !== null);
}

function percentile(sortedValues: number[], percentage: number): number {
  const index = (percentage / 100) * (sortedValues.length - 1);
  const lowerIndex = Math.floor(index);
  const fraction = index - lowerIndex;
  const lowerValue = sortedValues[lowerIndex];
  const upperValue = sortedValues[Math.min(lowerIndex + 1, sortedValues.length - 1)];

  return lowerValue + (upperValue - lowerValue) * fraction;
}

export function detectColumnType(values: unknown[]): ColumnInfo["type"] {
  const nonMissingValues = values.filter((value) => !isMissingValue(value));
  if (nonMissingValues.length === 0) return "unknown";

  let numericCount = 0;
  let dateCount = 0;

  for (const value of nonMissingValues.slice(0, 100)) {
    if (parseNumericValue(value) !== null) {
      numericCount++;
      continue;
    }

    if (typeof value === "string") {
      const normalizedValue = value.trim();
      if (normalizedValue.length > 4 && !Number.isNaN(Date.parse(normalizedValue))) {
        dateCount++;
      }
    }
  }

  const sampleSize = Math.min(nonMissingValues.length, 100);
  if (numericCount / sampleSize > 0.8) return "numerical";
  if (dateCount / sampleSize > 0.8) return "date";
  return "categorical";
}

export function analyzeDataset(data: Record<string, unknown>[]): DatasetInfo {
  if (data.length === 0) {
    return { rows: 0, columns: 0, columnInfos: [], data: [] };
  }

  // Use the union of keys so columns appearing after the first row are not lost.
  const columns = [...new Set(data.flatMap((row) => Object.keys(row)))];
  const columnInfos: ColumnInfo[] = columns.map((column) => {
    const values = data.map((row) => row[column]);
    const nonMissingValues = values.filter((value) => !isMissingValue(value));

    return {
      name: column,
      type: detectColumnType(values),
      nonNullCount: nonMissingValues.length,
      nullCount: values.length - nonMissingValues.length,
      uniqueCount: new Set(nonMissingValues.map(String)).size,
    };
  });

  return { rows: data.length, columns: columns.length, columnInfos, data };
}

export function computeSummaryStats(
  data: Record<string, unknown>[],
  columnInfos: ColumnInfo[]
): SummaryStats[] {
  return columnInfos
    .filter((column) => column.type === "numerical")
    .map((column) => {
      const nums = getNumericValues(data, column.name).sort((a, b) => a - b);

      // Keep the existing numeric return contract. A count of zero identifies
      // an empty column; the other zeroes are placeholders, not measured values.
      if (nums.length === 0) {
        return {
          column: column.name,
          count: 0,
          mean: 0,
          std: 0,
          min: 0,
          q25: 0,
          median: 0,
          q75: 0,
          max: 0,
        };
      }

      const mean = nums.reduce((sum, value) => sum + value, 0) / nums.length;
      const variance =
        nums.reduce((sum, value) => sum + (value - mean) ** 2, 0) / nums.length;

      return {
        column: column.name,
        count: nums.length,
        mean,
        std: Math.sqrt(variance),
        min: nums[0],
        q25: percentile(nums, 25),
        median: percentile(nums, 50),
        q75: percentile(nums, 75),
        max: nums[nums.length - 1],
      };
    });
}

export function computeMissingValues(
  data: Record<string, unknown>[],
  columnInfos: ColumnInfo[]
): MissingValueInfo[] {
  return columnInfos.map((column) => ({
    column: column.name,
    missing: column.nullCount,
    total: data.length,
    percentage: data.length > 0 ? (column.nullCount / data.length) * 100 : 0,
  }));
}

export function computeCorrelation(
  data: Record<string, unknown>[],
  columnInfos: ColumnInfo[]
): { columns: string[]; matrix: number[][] } {
  const numericColumns = columnInfos
    .filter((column) => column.type === "numerical")
    .map((column) => column.name);

  const vectors = numericColumns.map((column) =>
    data.map((row) => parseNumericValue(row[column]))
  );

  const matrix = numericColumns.map((_, rowIndex) =>
    numericColumns.map((_, columnIndex) => {
      const x = vectors[rowIndex];
      const y = vectors[columnIndex];
      const validPairs: [number, number][] = [];

      for (let index = 0; index < x.length; index++) {
        const xValue = x[index];
        const yValue = y[index];

        if (xValue !== null && yValue !== null) {
          validPairs.push([xValue, yValue]);
        }
      }

      if (validPairs.length < 2) return 0;

      const meanX =
        validPairs.reduce((sum, [value]) => sum + value, 0) / validPairs.length;
      const meanY =
        validPairs.reduce((sum, [, value]) => sum + value, 0) / validPairs.length;

      let numerator = 0;
      let squaredDeviationX = 0;
      let squaredDeviationY = 0;

      for (const [xValue, yValue] of validPairs) {
        numerator += (xValue - meanX) * (yValue - meanY);
        squaredDeviationX += (xValue - meanX) ** 2;
        squaredDeviationY += (yValue - meanY) ** 2;
      }

      const denominator = Math.sqrt(squaredDeviationX * squaredDeviationY);
      return denominator === 0 ? 0 : numerator / denominator;
    })
  );

  return { columns: numericColumns, matrix };
}

export function getDistributionData(
  data: Record<string, unknown>[],
  column: string,
  bins = 20
): { bin: string; count: number }[] {
  const nums = getNumericValues(data, column);
  if (nums.length === 0) return [];

  const minimum = Math.min(...nums);
  const maximum = Math.max(...nums);
  if (minimum === maximum) {
    return [{ bin: String(minimum), count: nums.length }];
  }

  // Prevent invalid or excessively large bucket arrays from breaking rendering.
  const bucketCount =
    Number.isInteger(bins) && bins > 0 ? Math.min(bins, 100) : 20;
  const binWidth = (maximum - minimum) / bucketCount;
  const buckets = Array(bucketCount).fill(0);

  for (const value of nums) {
    const bucketIndex = Math.min(
      Math.floor((value - minimum) / binWidth),
      bucketCount - 1
    );
    buckets[bucketIndex]++;
  }

  return buckets.map((count, index) => ({
    bin: (minimum + index * binWidth).toFixed(1),
    count,
  }));
}

export interface BoxPlotData {
  column: string;
  min: number;
  q1: number;
  median: number;
  q3: number;
  max: number;
  outliers: number[];
}

export function getBoxPlotData(
  data: Record<string, unknown>[],
  column: string
): BoxPlotData | null {
  const nums = getNumericValues(data, column).sort((a, b) => a - b);
  if (nums.length === 0) return null;

  const q1 = percentile(nums, 25);
  const median = percentile(nums, 50);
  const q3 = percentile(nums, 75);
  const interquartileRange = q3 - q1;
  const lowerFence = q1 - 1.5 * interquartileRange;
  const upperFence = q3 + 1.5 * interquartileRange;

  const whiskerMin = nums.find((value) => value >= lowerFence) ?? nums[0];
  const whiskerMax =
    [...nums].reverse().find((value) => value <= upperFence) ??
    nums[nums.length - 1];
  const outliers = nums.filter(
    (value) => value < lowerFence || value > upperFence
  );

  return {
    column,
    min: whiskerMin,
    q1,
    median,
    q3,
    max: whiskerMax,
    outliers,
  };
}

export function getCategoricalDistribution(
  data: Record<string, unknown>[],
  column: string
): { category: string; count: number }[] {
  const counts: Record<string, number> = {};

  for (const row of data) {
    const value = String(row[column] ?? "N/A");
    counts[value] = (counts[value] || 0) + 1;
  }

  return Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20)
    .map(([category, count]) => ({ category, count }));
}

export function getRadarData(
  data: Record<string, unknown>[],
  categoryCol: string,
  valueCols: string[]
): Record<string, unknown>[] {
  const aggregated: Record<
    string,
    Record<string, { sum: number; count: number }>
  > = {};

  for (const row of data) {
    const categoryValue = row[categoryCol];
    const category = isMissingValue(categoryValue)
      ? "Unknown"
      : String(categoryValue);

    for (const valueColumn of valueCols) {
      const value = parseNumericValue(row[valueColumn]);
      if (value === null) continue;

      if (!aggregated[category]) aggregated[category] = {};
      if (!aggregated[category][valueColumn]) {
        aggregated[category][valueColumn] = { sum: 0, count: 0 };
      }

      aggregated[category][valueColumn].sum += value;
      aggregated[category][valueColumn].count++;
    }
  }

  return Object.entries(aggregated)
    .slice(0, 8)
    .map(([category, values]) => {
      const result: Record<string, unknown> = { category };

      for (const valueColumn of valueCols) {
        const metric = values[valueColumn];
        result[valueColumn] = metric ? metric.sum / metric.count : 0;
      }

      return result;
    });
}

export function getMapData(
  data: Record<string, unknown>[],
  locationCol: string,
  valueCol: string
): { location: string; value: number }[] {
  const aggregated: Record<string, number> = {};

  for (const row of data) {
    const locationValue = row[locationCol];
    const value = parseNumericValue(row[valueCol]);

    if (isMissingValue(locationValue) || value === null) continue;

    const location = String(locationValue).trim().toUpperCase();
    if (!location) continue;

    aggregated[location] = (aggregated[location] || 0) + value;
  }

  return Object.entries(aggregated).map(([location, value]) => ({
    location,
    value,
  }));
}
