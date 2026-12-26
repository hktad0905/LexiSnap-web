/**
 * 頁碼正規化、自動接續推算與微調工具：
 * 解決手動輸入 "4"、"P 4"、"第4頁" 與 PDF 自動填入 "p. 5" 格式不一致或忘記填頁數的問題。
 */

export function normalizePageLabel(raw: string | null | undefined): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return "";

  // 單一純數字或帶 p./P./第...頁 前後綴，例如 "4"、"p. 4"、"P4"、"第 4 頁"、"4頁"
  const singleMatch = trimmed.match(/^(?:p\.?\s*|第\s*)?(\d+)\s*(?:頁)?$/i);
  if (singleMatch) {
    return `p.${Number.parseInt(singleMatch[1], 10)}`;
  }

  // 頁碼區間，例如 "4-5"、"p. 4 - 5"、"第4-5頁"、"4~5"
  const rangeMatch = trimmed.match(/^(?:pp?\.?\s*|第\s*)?(\d+)\s*[-–~～]\s*(?:p\.?\s*)?(\d+)\s*(?:頁)?$/i);
  if (rangeMatch) {
    const start = Number.parseInt(rangeMatch[1], 10);
    const end = Number.parseInt(rangeMatch[2], 10);
    return `p.${start}-${end}`;
  }

  // 其他自訂標籤（如 "封面"、"附錄 A"）保留原樣
  return trimmed;
}

/**
 * 抽出頁碼中第一個或最後一個數字（供自動遞增下一頁使用）。
 */
export function extractLastPageNumber(raw: string | null | undefined): number | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return null;
  const matches = trimmed.match(/\d+/g);
  if (!matches || matches.length === 0) return null;
  const last = Number.parseInt(matches[matches.length - 1], 10);
  return Number.isFinite(last) && last > 0 ? last : null;
}

/**
 * 對頁碼執行 +1 / -1 微調；若原本為空白則回傳 p.1。
 */
export function stepPageLabel(raw: string | null | undefined, delta: number): string {
  const currentNum = extractLastPageNumber(raw);
  if (currentNum === null) {
    return delta >= 0 ? "p.1" : "";
  }
  const next = Math.max(1, currentNum + delta);
  return `p.${next}`;
}

export interface SuggestedPageMeta {
  chapter: string;
  nextPageLabel: string;
  lastChapter: string;
  lastPageLabel: string;
  hasHistory: boolean;
}

/**
 * 根據該書／該課程現有的筆記或講義紀錄，智慧推算「下一頁」建議章節與頁碼，
 * 避免使用者連續掃描時忘記輸入頁數或打錯格式。
 */
export function suggestNextPageMeta(
  records: Array<{ chapter?: string | null; page_label?: string | null; created_at?: number | null }>
): SuggestedPageMeta {
  if (!records || records.length === 0) {
    return {
      chapter: "",
      nextPageLabel: "p.1",
      lastChapter: "",
      lastPageLabel: "",
      hasHistory: false,
    };
  }

  const sorted = [...records].sort((a, b) => (b.created_at ?? 0) - (a.created_at ?? 0));
  const latest = sorted[0];
  const lastChapter = (latest.chapter ?? "").trim();
  const lastPageLabel = normalizePageLabel(latest.page_label);

  // 先看最新一筆有沒有頁碼；若最新那筆忘記填頁碼，往同章節或整體最大頁碼推算
  const latestNum = extractLastPageNumber(latest.page_label);
  if (latestNum !== null) {
    return {
      chapter: lastChapter,
      nextPageLabel: `p.${latestNum + 1}`,
      lastChapter,
      lastPageLabel,
      hasHistory: true,
    };
  }

  let maxNum = 0;
  for (const r of sorted) {
    const num = extractLastPageNumber(r.page_label);
    if (num !== null && num > maxNum) {
      maxNum = num;
    }
  }

  return {
    chapter: lastChapter,
    nextPageLabel: maxNum > 0 ? `p.${maxNum + 1}` : `p.${records.length + 1}`,
    lastChapter,
    lastPageLabel,
    hasHistory: true,
  };
}
