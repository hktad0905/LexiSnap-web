import { describe, expect, it } from "vitest";
import {
  compareChapterAndPage,
  normalizePageLabel,
  stepPageLabel,
  suggestNextPageMeta,
} from "./pageLabel";

describe("pageLabel utilities", () => {
  it("normalizes bare numbers, spaced p., and Chinese page labels consistently", () => {
    expect(normalizePageLabel("4")).toBe("p.4");
    expect(normalizePageLabel("p. 5")).toBe("p.5");
    expect(normalizePageLabel("P12")).toBe("p.12");
    expect(normalizePageLabel("第 8 頁")).toBe("p.8");
    expect(normalizePageLabel("4-6")).toBe("p.4-6");
    expect(normalizePageLabel("p. 10 ~ 12")).toBe("p.10-12");
    expect(normalizePageLabel("附錄 A")).toBe("附錄 A");
    expect(normalizePageLabel("   ")).toBe("");
  });

  it("steps page numbers up and down safely", () => {
    expect(stepPageLabel("4", 1)).toBe("p.5");
    expect(stepPageLabel("p.5", -1)).toBe("p.4");
    expect(stepPageLabel("p.1", -1)).toBe("p.1");
    expect(stepPageLabel("", 1)).toBe("p.1");
  });

  it("suggests next chapter and page number from latest record", () => {
    const empty = suggestNextPageMeta([]);
    expect(empty.hasHistory).toBe(false);
    expect(empty.nextPageLabel).toBe("p.1");

    const suggestion = suggestNextPageMeta([
      { chapter: "Ch.3-1", page_label: "4", created_at: 1000 },
      { chapter: "Ch.3-1", page_label: "p.5", created_at: 2000 },
    ]);
    expect(suggestion.hasHistory).toBe(true);
    expect(suggestion.chapter).toBe("Ch.3-1");
    expect(suggestion.lastPageLabel).toBe("p.5");
    expect(suggestion.nextPageLabel).toBe("p.6");
  });

  it("sorts chapters and pages in ascending natural order", () => {
    const items = [
      { id: "p6", chapter: "Ch.3-1", page_label: "p.6", created_at: 300 },
      { id: "c10", chapter: "Ch.3-10", page_label: "p.1", created_at: 400 },
      { id: "p4", chapter: "Ch.3-1", page_label: "4", created_at: 100 },
      { id: "p10", chapter: "Ch.3-1", page_label: "p.10", created_at: 250 },
      { id: "p5", chapter: "Ch.3-1", page_label: "p.5", created_at: 200 },
      { id: "c2", chapter: "Ch.3-2", page_label: "p.1", created_at: 350 },
      { id: "none", chapter: "", page_label: "", created_at: 50 },
    ];
    const sortedIds = [...items].sort(compareChapterAndPage).map((i) => i.id);
    expect(sortedIds).toEqual(["p4", "p5", "p6", "p10", "c2", "c10", "none"]);
  });
});
