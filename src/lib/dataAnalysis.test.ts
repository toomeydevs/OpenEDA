import { describe, expect, it } from "vitest";
import {
  analyzeDataset,
  computeCorrelation,
  computeMissingValues,
  computeSummaryStats,
  detectColumnType,
  getBoxPlotData,
  getDistributionData,
  getMapData,
  getRadarData,
} from "@/lib/dataAnalysis";

describe("detectColumnType", () => {
  it("recognizes numeric strings and zero as numerical values", () => {
    expect(detectColumnType(["0", "12", "-3.5"])).toBe("numerical");
  });

  it("treats whitespace-only values as missing", () => {
    expect(detectColumnType([" ", "", null])).toBe("unknown");
  });

  it("recognizes an entirely missing column", () => {
    expect(detectColumnType([null, undefined, ""])).toBe("unknown");
  });
});

describe("analyzeDataset", () => {
  it("counts null, empty and whitespace-only values as missing", () => {
    const result = analyzeDataset([
      { score: 10 },
      { score: null },
      { score: "" },
      { score: "   " },
      { score: 0 },
    ]);

    expect(result.columnInfos[0]).toMatchObject({
      name: "score",
      type: "numerical",
      nonNullCount: 2,
      nullCount: 3,
      uniqueCount: 2,
    });
  });

  it("includes columns that first appear after the first row", () => {
    const result = analyzeDataset([
      { first: 1 },
      { first: 2, later: "value" },
    ]);

    expect(result.columnInfos.map((column) => column.name)).toEqual([
      "first",
      "later",
    ]);
    expect(result.columnInfos[1].nullCount).toBe(1);
  });

  it("handles an empty dataset", () => {
    expect(analyzeDataset([])).toEqual({
      rows: 0,
      columns: 0,
      columnInfos: [],
      data: [],
    });
  });
});

describe("computeSummaryStats", () => {
  it("excludes missing and invalid values but preserves valid zeroes", () => {
    const data = [
      { score: 0 },
      { score: "10" },
      { score: null },
      { score: "" },
      { score: " " },
      { score: "not a number" },
      { score: Number.POSITIVE_INFINITY },
    ];
    const [stats] = computeSummaryStats(data, [
      {
        name: "score",
        type: "numerical",
        nonNullCount: 2,
        nullCount: 5,
        uniqueCount: 2,
      },
    ]);

    expect(stats).toMatchObject({
      count: 2,
      mean: 5,
      min: 0,
      median: 5,
      max: 10,
    });
  });

  it("keeps the existing empty-column result contract", () => {
    const [stats] = computeSummaryStats([{ score: null }], [
      {
        name: "score",
        type: "numerical",
        nonNullCount: 0,
        nullCount: 1,
        uniqueCount: 0,
      },
    ]);

    expect(stats).toMatchObject({
      count: 0,
      mean: 0,
      min: 0,
      max: 0,
    });
  });
});

describe("computeMissingValues", () => {
  it("returns zero missing percentage for an empty dataset", () => {
    expect(
      computeMissingValues([], [
        {
          name: "score",
          type: "unknown",
          nonNullCount: 0,
          nullCount: 0,
          uniqueCount: 0,
        },
      ])
    ).toEqual([
      { column: "score", missing: 0, total: 0, percentage: 0 },
    ]);
  });
});

describe("computeCorrelation", () => {
  it("uses pairwise complete numeric observations instead of converting blanks to zero", () => {
    const result = computeCorrelation(
      [
        { x: 0, y: 0 },
        { x: 10, y: 20 },
        { x: null, y: 100 },
        { x: "", y: 200 },
      ],
      [
        {
          name: "x",
          type: "numerical",
          nonNullCount: 2,
          nullCount: 2,
          uniqueCount: 2,
        },
        {
          name: "y",
          type: "numerical",
          nonNullCount: 4,
          nullCount: 0,
          uniqueCount: 4,
        },
      ]
    );

    expect(result.columns).toEqual(["x", "y"]);
    expect(result.matrix[0][1]).toBeCloseTo(1);
    expect(result.matrix[1][0]).toBeCloseTo(1);
  });

  it("returns zero when there are too few valid pairs or no variation", () => {
    const result = computeCorrelation(
      [{ x: 1, y: 2 }, { x: null, y: 3 }],
      [
        {
          name: "x",
          type: "numerical",
          nonNullCount: 1,
          nullCount: 1,
          uniqueCount: 1,
        },
        {
          name: "y",
          type: "numerical",
          nonNullCount: 2,
          nullCount: 0,
          uniqueCount: 2,
        },
      ]
    );

    expect(result.matrix[0][1]).toBe(0);
  });
});

describe("getDistributionData", () => {
  it("does not count null or blank values as zero", () => {
    expect(
      getDistributionData(
        [{ amount: 0 }, { amount: 10 }, { amount: null }, { amount: "" }],
        "amount",
        2
      )
    ).toEqual([
      { bin: "0.0", count: 1 },
      { bin: "5.0", count: 1 },
    ]);
  });

  it("handles constant values and invalid bin counts", () => {
    expect(
      getDistributionData([{ amount: 4 }, { amount: "4" }], "amount", 0)
    ).toEqual([{ bin: "4", count: 2 }]);
  });

  it("returns no buckets when there are no numeric values", () => {
    expect(getDistributionData([{ amount: null }, { amount: " " }], "amount"))
      .toEqual([]);
  });
});

describe("getBoxPlotData", () => {
  it("excludes missing values and keeps zero as a valid observation", () => {
    expect(
      getBoxPlotData(
        [{ score: 0 }, { score: 10 }, { score: null }, { score: "" }],
        "score"
      )
    ).toMatchObject({ min: 0, median: 5, max: 10, outliers: [] });
  });

  it("returns null when no valid numeric values exist", () => {
    expect(getBoxPlotData([{ score: null }, { score: "invalid" }], "score"))
      .toBeNull();
  });
});

describe("getRadarData", () => {
  it("ignores missing values instead of averaging them as zero", () => {
    expect(
      getRadarData(
        [
          { group: "A", score: 10 },
          { group: "A", score: null },
          { group: "B", score: "" },
        ],
        "group",
        ["score"]
      )
    ).toEqual([{ category: "A", score: 10 }]);
  });

  it("keeps a real zero in the category average", () => {
    expect(
      getRadarData([{ group: "A", score: 0 }, { group: "A", score: 10 }], "group", [
        "score",
      ])
    ).toEqual([{ category: "A", score: 5 }]);
  });
});

describe("getMapData", () => {
  it("preserves zero values and excludes missing or invalid numeric values", () => {
    expect(
      getMapData(
        [
          { location: "Lagos", amount: 0 },
          { location: "lagos", amount: 10 },
          { location: "Abuja", amount: null },
          { location: "Kano", amount: "" },
          { location: "", amount: 20 },
        ],
        "location",
        "amount"
      )
    ).toEqual([{ location: "LAGOS", value: 10 }]);
  });
});
