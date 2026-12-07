import { describe, expect, it } from "vitest";
import { serializeToCsv } from "@/lib/csvExport";

describe("serializeToCsv", () => {
  it("writes headers and rows using CRLF record separators", () => {
    expect(serializeToCsv([{ name: "Ada", score: 10 }], ["name", "score"]))
      .toBe("name,score\\r\\nAda,10");
  });

  it("escapes commas, quotes, and line breaks according to CSV rules", () => {
    const csv = serializeToCsv(
      [{ note: 'hello, "world"\\nnext line' }],
      ["note"]
    );

    expect(csv).toBe('note\\r\\n"hello, ""world""\\nnext line"');
  });

  it("represents null and undefined values as empty cells", () => {
    expect(serializeToCsv([{ first: null, second: undefined }], ["first", "second"]))
      .toBe("first,second\\r\\n,");
  });

  it.each(["=1+1", "+SUM(A1:A2)", "-1+2", "@SUM(A1)", "  =1+1", "\\t=1+1", "\\r=1+1"])(
    "neutralizes formula-like string values: %s",
    (value) => {
      expect(serializeToCsv([{ value }], ["value"])).toContain(`'${value}`);
    }
  );

  it("does not alter actual numeric negative values", () => {
    expect(serializeToCsv([{ amount: -42 }], ["amount"]))
      .toBe("amount\\r\\n-42");
  });

  it("protects formula-like column headers too", () => {
    expect(serializeToCsv([{ safe: "value" }], ['=HYPERLINK("x")']))
      .toBe(`'=HYPERLINK(""x"")\\r\\nvalue`);
  });

  it("supports empty datasets while retaining headers", () => {
    expect(serializeToCsv([], ["name", "score"])).toBe("name,score");
  });
});
