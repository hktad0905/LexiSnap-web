import { describe, expect, it } from "vitest";
import { pairBilingualParagraphs } from "./bilingualParagraphs";

describe("pairBilingualParagraphs", () => {
  it("pairs paragraphs split by double newlines in order", () => {
    const pairs = pairBilingualParagraphs(
      "First paragraph.\n\nSecond paragraph.",
      "第一段翻譯。\n\n第二段翻譯。"
    );
    expect(pairs).toEqual([
      { english: "First paragraph.", chinese: "第一段翻譯。" },
      { english: "Second paragraph.", chinese: "第二段翻譯。" },
    ]);
  });

  it("aligns single-newline translation when line count matches English paragraphs", () => {
    const pairs = pairBilingualParagraphs(
      "Paragraph one.\n\nParagraph two.",
      "第一段。\n第二段。"
    );
    expect(pairs).toEqual([
      { english: "Paragraph one.", chinese: "第一段。" },
      { english: "Paragraph two.", chinese: "第二段。" },
    ]);
  });

  it("preserves English paragraphs when Chinese translation is missing", () => {
    const pairs = pairBilingualParagraphs("Only English.\n\nSecond block.", "");
    expect(pairs).toEqual([
      { english: "Only English.", chinese: "" },
      { english: "Second block.", chinese: "" },
    ]);
  });
});
