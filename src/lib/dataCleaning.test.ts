import { describe, expect, it } from "vitest";
import { imputeMissingValues } from "@/lib/dataCleaning";
import type { ColumnInfo } from "@/lib/dataAnalysis";

const numericColumn: ColumnInfo = {
  name: "score",
  type: "numerical",
  nonNullCount: 3,
  nullCount: 2,
  uniqueCount: 3,
};

const categoryColumn: ColumnInfo = {
  name: "city",
  type: "categorical",
  nonNullCount: 3,
  nullCount: 1,
  uniqueCount: 2,
};

describe("imputeMissingValues", () => {
  it("preserves zero and ignores blanks when calculating the mean", () => {
    const result = imputeMissingValues(
      [{ score: 0 }, { score: 10 }, { score: null }, { score: " " }],
      numericColumn,
      "mean"
    );

    expect(result.fillValue).toBe(5);
    expect(result.filledCount).toBe(2);
    expect(result.data.map((row) => row.score)).toEqual([0, 10, 5, 5]);
  });

  it("calculates the median from valid numeric values", () => {
    const result = imputeMissingValues(
      [{ score: 1 }, { score: 5 }, { score: 9 }, { score: "" }],
      numericColumn,
      "median"
    );

    expect(result.fillValue).toBe(5);
    expect(result.data[3].score).toBe(5);
  });

  it("uses the mode for a categorical column regardless of numeric strategy selection", () => {
    const result = imputeMissingValues(
      [{ city: "Lagos" }, { city: "Abuja" }, { city: "Lagos" }, { city: null }],
      categoryColumn,
      "mean"
    );

    expect(result.fillValue).toBe("Lagos");
    expect(result.data[3].city).toBe("Lagos");
  });

  it("preserves the original data", () => {
    const original = [{ score: 2 }, { score: null }];
    imputeMissingValues(original, numericColumn, "mean");

    expect(original[1].score).toBeNull();
  });

  it("rejects columns with no valid values", () => {
    expect(() =>
      imputeMissingValues([{ score: null }, { score: "" }], numericColumn, "mean")
    ).toThrow('Cannot fill "score" because it has no valid values to use.');
  });

  it("rejects columns without missing values", () => {
    expect(() =>
      imputeMissingValues([{ score: 1 }, { score: 2 }], numericColumn, "mean")
    ).toThrow('Column "score" has no missing values.');
  });
});
