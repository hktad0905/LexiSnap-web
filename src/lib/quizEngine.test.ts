import { describe, expect, it } from "vitest";
import { formatDifficultyZh, type VocabEntryRow } from "../types/models";
import {
  calculateNextSrs,
  deriveReviewRating,
  evaluateSpellingAnswer,
  generateQuizQuestion,
  maskWordInSentence,
} from "./quizEngine";

function makeVocab(overrides: Partial<VocabEntryRow> = {}): VocabEntryRow {
  return {
    sync_id: "v-1",
    user_id: "u-1",
    book_sync_id: "b-1",
    note_sync_id: null,
    word: "magnify",
    surface_form: "magnifies",
    phonetic: "/ˈmæɡ.nə.faɪ/",
    part_of_speech: "v.",
    meaning_zh: "放大、加劇",
    context_sentence: "Time magnifies the margin between success and failure.",
    context_translation_zh: "時間會放大成功與失敗之間的差距。",
    cefr_level: "B2",
    nuance_note: "",
    is_starred: false,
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

describe("formatDifficultyZh", () => {
  it("converts CEFR A1-C2 labels to intuitive Traditional Chinese", () => {
    expect(formatDifficultyZh("A1")).toBe("入門");
    expect(formatDifficultyZh("a2")).toBe("初級");
    expect(formatDifficultyZh("B1")).toBe("中級");
    expect(formatDifficultyZh("B2")).toBe("中高級");
    expect(formatDifficultyZh("C1")).toBe("高級");
    expect(formatDifficultyZh("C2")).toBe("精通");
    expect(formatDifficultyZh("CEFR B1+")).toBe("中級");
    expect(formatDifficultyZh("")).toBe("");
  });
});

describe("quizEngine", () => {
  it("generates 4 unique choices even when library has only 1 word", () => {
    const target = makeVocab();
    const q = generateQuizQuestion(target, [target], "EN_TO_ZH", 0, () => 0.42);
    expect(q.type).toBe("EN_TO_ZH");
    expect(q.options).toHaveLength(4);
    expect(q.options.filter((o) => o.isCorrect)).toHaveLength(1);
    expect(new Set(q.options.map((o) => o.label)).size).toBe(4);
  });

  it("masks target word in context sentence and checks spelling case-insensitively", () => {
    const target = makeVocab();
    expect(maskWordInSentence(target.context_sentence, target.word, target.surface_form)).toBe(
      "Time ________ the margin between success and failure."
    );
    expect(evaluateSpellingAnswer("  Magnify ", target)).toBe(true);
    expect(evaluateSpellingAnswer("MAGNIFIES", target)).toBe(true);
    expect(evaluateSpellingAnswer("magnified", target)).toBe(false);
  });

  it("derives SM-2 rating and updates intervals accurately", () => {
    expect(deriveReviewRating(true, false)).toBe("GOOD");
    expect(deriveReviewRating(true, true)).toBe("HARD");
    expect(deriveReviewRating(false, false)).toBe("AGAIN");

    const now = 1_700_000_000_000;
    const goodFirst = calculateNextSrs(makeVocab(), "GOOD", now);
    expect(goodFirst.intervalDays).toBe(1);
    expect(goodFirst.repetitions).toBe(1);
    expect(goodFirst.masteryState).toBe("LEARNING");

    const again = calculateNextSrs(makeVocab({ repetitions: 2, interval_days: 6 }), "AGAIN", now);
    expect(again.intervalDays).toBe(0);
    expect(again.repetitions).toBe(0);
    expect(again.intervalLabelZh).toBe("10 分鐘後");
  });
});
