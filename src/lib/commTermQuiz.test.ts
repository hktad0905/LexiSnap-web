import { describe, expect, it } from "vitest";
import type { SubjectTermRow } from "../types/mathModels";
import {
  BUILTIN_COMM_TERM_DISTRACTORS,
  generateCommTermQuestion,
  type CommTermQuizMode,
} from "./commTermQuiz";
import {
  decodeCommDiagrams,
  decodeComparisonTable,
  decodeMathMcqOptions,
  normalizeSubjectTermKey,
} from "./mathSyncService";

function makeTerm(overrides: Partial<SubjectTermRow> = {}): SubjectTermRow {
  return {
    sync_id: "t-1",
    user_id: "u-1",
    course_sync_id: "c-1",
    lecture_sync_id: "l-1",
    subject_type: "COMM",
    acronym: "DSB-SC",
    term_en: "Double-Sideband Suppressed-Carrier",
    term_zh: "雙邊帶抑制載波調變",
    system_role_zh: "省略載波分量以提升功率效率，接收端需同調解調",
    example_formula_latex: "s(t) = A_c m(t) \\cos(2\\pi f_c t)",
    is_starred: false,
    wrong_count: 0,
    ease_factor: 2.5,
    interval_days: 0,
    repetitions: 0,
    next_review_at: 0,
    last_reviewed_at: null,
    mastery_state: "NEW",
    created_at: 1000,
    updated_at: 1000,
    deleted_at: null,
    ...overrides,
  };
}

function makeSeededRng(seed = 42): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe("commTermQuiz", () => {
  it("卡庫僅有 1 張卡時，4 種模式皆能補入內建通訊干擾項並產出 4 個不重複選項", () => {
    const target = makeTerm();
    const modes: CommTermQuizMode[] = [
      "MIXED",
      "ACRONYM_TO_MEANING",
      "ZH_TO_TERM",
      "ROLE_TO_TERM",
    ];

    for (const mode of modes) {
      const q = generateCommTermQuestion(target, [target], mode, 0, makeSeededRng(7));
      expect(q.options).toHaveLength(4);
      expect(q.options.filter((o) => o.isCorrect)).toHaveLength(1);
      expect(new Set(q.options.map((o) => o.primaryText)).size).toBe(4);
    }
  });

  it("MIXED 模式依題號輪換 ACRONYM_TO_MEANING / ZH_TO_TERM / ROLE_TO_TERM", () => {
    const target = makeTerm();
    expect(generateCommTermQuestion(target, [target], "MIXED", 0, makeSeededRng(1)).type).toBe(
      "ACRONYM_TO_MEANING"
    );
    expect(generateCommTermQuestion(target, [target], "MIXED", 1, makeSeededRng(1)).type).toBe(
      "ZH_TO_TERM"
    );
    expect(generateCommTermQuestion(target, [target], "MIXED", 2, makeSeededRng(1)).type).toBe(
      "ROLE_TO_TERM"
    );
  });

  it("卡庫有足夠使用者卡片時，優先從使用者卡庫抽取干擾選項而不重複答案", () => {
    const pool: SubjectTermRow[] = [
      makeTerm({
        sync_id: "t-1",
        acronym: "COSTAS",
        term_en: "Costas Loop",
        term_zh: "科斯塔斯迴路",
        system_role_zh: "用於 DSB-SC 訊號的載波相位恢復與同調解調",
      }),
      makeTerm({
        sync_id: "t-2",
        acronym: "HILBERT",
        term_en: "Hilbert Transform",
        term_zh: "希爾伯特轉換",
        system_role_zh: "將訊號所有正頻率分量相移 -90 度以產生單邊帶訊號",
      }),
      makeTerm({
        sync_id: "t-3",
        acronym: "CARSON",
        term_en: "Carson's Rule",
        term_zh: "卡森法則",
        system_role_zh: "估算寬頻角度調變訊號涵蓋 98% 功率所需之傳輸頻寬",
      }),
      makeTerm({
        sync_id: "t-4",
        acronym: "NYQUIST",
        term_en: "Nyquist Criterion",
        term_zh: "奈奎斯特準則",
        system_role_zh: "確保基頻脈衝在取樣瞬間達成零符元間干擾的頻譜條件",
      }),
    ];

    const q = generateCommTermQuestion(pool[0], pool, "ZH_TO_TERM", 0, makeSeededRng(99));
    expect(q.promptPrimary).toBe("科斯塔斯迴路");
    expect(q.options).toHaveLength(4);
    expect(q.options.every((o) => !o.id.startsWith("fb_"))).toBe(true);
    const correct = q.options.find((o) => o.isCorrect);
    expect(correct?.primaryText).toBe("COSTAS");
    expect(correct?.secondaryText).toBe("Costas Loop");
  });

  it("無縮寫且無系統角色之術語仍可正常出題且不崩潰", () => {
    const target = makeTerm({
      sync_id: "t-plain",
      acronym: "",
      term_en: "Envelope Detector",
      term_zh: "包絡檢測器",
      system_role_zh: "",
    });

    const q1 = generateCommTermQuestion(
      target,
      [target],
      "ACRONYM_TO_MEANING",
      0,
      makeSeededRng(12)
    );
    expect(q1.promptPrimary).toBe("Envelope Detector");
    expect(q1.options).toHaveLength(4);
    expect(q1.options.find((o) => o.isCorrect)?.primaryText).toBe("包絡檢測器");

    // 缺少 system_role_zh 時，ROLE_TO_TERM 安全降級為 ZH_TO_TERM
    const q2 = generateCommTermQuestion(target, [target], "ROLE_TO_TERM", 2, makeSeededRng(12));
    expect(q2.type).toBe("ZH_TO_TERM");
    expect(q2.options).toHaveLength(4);
  });

  it("內建干擾項使用台灣通訊工程慣用繁體術語", () => {
    const allText = BUILTIN_COMM_TERM_DISTRACTORS.map(
      (d) => `${d.termZh} ${d.systemRoleZh}`
    ).join(" ");
    expect(allText).toContain("調變");
    expect(allText).toContain("雜訊");
    expect(allText).toContain("位元");
    expect(allText).toContain("符元間干擾");
    expect(allText).not.toContain("调制");
    expect(allText).not.toContain("噪声");
    expect(allText).not.toContain("比特");
  });
});

describe("comm sync decoders & dedup", () => {
  it("正確去重 key 與解碼 comparisonTable（headers 為空視為無表）、mcqOptions、diagrams", () => {
    expect(normalizeSubjectTermKey("  Additive White  Gaussian Noise ", " awgn ")).toBe(
      "additive white gaussian noise||AWGN"
    );
    expect(
      decodeComparisonTable(JSON.stringify({ titleZh: "", headers: [], rows: [] }))
    ).toBeNull();
    expect(
      decodeComparisonTable(
        JSON.stringify({
          titleZh: "AM 與 DSB-SC 比較",
          headers: ["項目", "AM", "DSB-SC"],
          rows: [["功率效率", "低（含載波）", "高（無載波）"]],
        })
      )
    ).toEqual({
      titleZh: "AM 與 DSB-SC 比較",
      headers: ["項目", "AM", "DSB-SC"],
      rows: [["功率效率", "低（含載波）", "高（無載波）"]],
    });

    const opts = decodeMathMcqOptions(
      JSON.stringify([
        { key: "a", textZhLatex: "$B_T = 2W$", isCorrect: true, rationaleZh: "雙邊帶頻寬" },
        { key: "b", textZhLatex: "$B_T = W$", isCorrect: false, rationaleZh: "單邊帶頻寬" },
      ])
    );
    expect(opts).toHaveLength(2);
    expect(opts[0].key).toBe("A");
    expect(opts[0].isCorrect).toBe(true);

    const diagrams = decodeCommDiagrams(
      JSON.stringify([
        {
          diagramType: "BLOCK_DIAGRAM",
          titleZh: "DSB-SC 調變器",
          titleEn: "DSB-SC Modulator",
          signalFlowSteps: [],
          timeDomainNoteZh: "時域相乘",
          freqDomainNoteZh: "頻域搬移至 $\\pm f_c$",
          keyInsightZh: "需要同調解調",
        },
      ])
    );
    expect(diagrams).toHaveLength(1);
    expect(diagrams[0].titleZh).toBe("DSB-SC 調變器");
  });
});
