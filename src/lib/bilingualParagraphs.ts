export interface BilingualParagraph {
  english: string;
  chinese: string;
}

/**
 * 將英文原文與對應繁體中文翻譯拆成逐段對照陣列，
 * 支援以空行（\n\n）分段，並在單一換行行數完全一致時自動退回逐行對齊。
 */
export function pairBilingualParagraphs(
  englishText: string | null | undefined,
  chineseText: string | null | undefined
): BilingualParagraph[] {
  const enNorm = (englishText ?? "").replace(/\r\n/g, "\n").trim();
  const zhNorm = (chineseText ?? "").replace(/\r\n/g, "\n").trim();
  if (!enNorm && !zhNorm) return [];

  let enParts = enNorm
    ? enNorm
        .split(/\n{2,}/)
        .map((p) => p.trim())
        .filter(Boolean)
    : [];
  let zhParts = zhNorm
    ? zhNorm
        .split(/\n{2,}/)
        .map((p) => p.trim())
        .filter(Boolean)
    : [];

  // 若有一側漏打空行而只用單換行分隔，但行數與另一側段數剛好相符，則自動對齊
  if (enParts.length > 1 && zhParts.length === 1) {
    const zhLines = zhNorm
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (zhLines.length === enParts.length) {
      zhParts = zhLines;
    }
  } else if (zhParts.length > 1 && enParts.length === 1) {
    const enLines = enNorm
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (enLines.length === zhParts.length) {
      enParts = enLines;
    }
  } else if (enParts.length === 1 && zhParts.length === 1) {
    const enLines = enNorm
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    const zhLines = zhNorm
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (enLines.length > 1 && enLines.length === zhLines.length) {
      enParts = enLines;
      zhParts = zhLines;
    }
  }

  if (zhParts.length === 0) {
    return enParts.map((english) => ({ english, chinese: "" }));
  }
  if (enParts.length === 0) {
    return zhParts.map((chinese) => ({ english: "", chinese }));
  }

  const count = Math.max(enParts.length, zhParts.length);
  const pairs: BilingualParagraph[] = [];
  for (let i = 0; i < count; i++) {
    pairs.push({
      english: enParts[i] ?? "",
      chinese: zhParts[i] ?? "",
    });
  }
  return pairs;
}
