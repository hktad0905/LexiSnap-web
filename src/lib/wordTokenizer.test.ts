import { describe, expect, it } from "vitest";
import {
  extractSurroundingSentence,
  normalizeForLookup,
  tokenizeParagraph,
} from "./wordTokenizer";

describe("wordTokenizer", () => {
  it("保留連字號單字、縮寫與所有標點符號", () => {
    const paragraph = "Don't overlook self-improvement! It's 3.14 times better.";
    const tokens = tokenizeParagraph(paragraph);
    const words = tokens.filter((t) => t.isWord).map((t) => t.text);

    expect(words).toEqual([
      "Don't",
      "overlook",
      "self-improvement",
      "It's",
      "times",
      "better",
    ]);
    expect(tokens.map((t) => t.text).join("")).toBe(paragraph);
  });

  it("抽取出正確語境原句且不會在小數點處誤斷句", () => {
    const text =
      "First sentence ends here. Our model gained 2.5x accuracy through compound habits! Third follows.";
    const idx = text.indexOf("compound");
    expect(extractSurroundingSentence(text, idx)).toBe(
      "Our model gained 2.5x accuracy through compound habits!"
    );
  });

  it("統一彎引號與大小寫格式", () => {
    expect(normalizeForLookup("  Don’t ")).toBe("don't");
    expect(normalizeForLookup("Magnify")).toBe("magnify");
  });
});
