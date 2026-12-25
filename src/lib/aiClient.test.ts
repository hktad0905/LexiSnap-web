import { describe, expect, it } from "vitest";
import { parsePageClassificationPayload } from "./aiClient";

describe("parsePageClassificationPayload", () => {
  it("正確解析標準 ENGLISH / MATH / COMM 判斷結果", () => {
    expect(
      parsePageClassificationPayload({
        category: "comm",
        confidence: "high",
        reasonZh: "頁面包含 DSB-SC 調變方塊圖與頻譜分析",
      })
    ).toEqual({
      category: "COMM",
      confidence: "HIGH",
      reasonZh: "頁面包含 DSB-SC 調變方塊圖與頻譜分析",
    });

    expect(
      parsePageClassificationPayload({
        category: "MATH",
        confidence: "LOW",
        reasonZh: "包含積分與極限定理推導",
      })
    ).toEqual({
      category: "MATH",
      confidence: "LOW",
      reasonZh: "包含積分與極限定理推導",
    });
  });

  it("信心度缺漏或異常時安全降級為 MEDIUM 並補上預設理由", () => {
    expect(
      parsePageClassificationPayload({
        category: " ENGLISH ",
        confidence: "UNKNOWN",
        reasonZh: "   ",
      })
    ).toEqual({
      category: "ENGLISH",
      confidence: "MEDIUM",
      reasonZh: "已依據頁面版面與關鍵內容自動分派。",
    });
  });

  it("科目無效或空回傳時拋出友善繁體錯誤", () => {
    expect(() => parsePageClassificationPayload(null)).toThrow(/手動點選科目/);
    expect(() =>
      parsePageClassificationPayload({ category: "PHYSICS", confidence: "HIGH" })
    ).toThrow(/手動點選科目/);
  });
});
