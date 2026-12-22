import type { MasteryState, VocabEntryRow } from "../types/models";

export type ReviewRating = "AGAIN" | "HARD" | "GOOD" | "EASY";
export type QuizMode = "MIXED" | "EN_TO_ZH" | "ZH_TO_EN" | "SPELLING";
export type QuizQuestionType = "EN_TO_ZH" | "ZH_TO_EN" | "SPELLING";

export const QUIZ_MODE_OPTIONS: Array<{ value: QuizMode; label: string }> = [
  { value: "MIXED", label: "綜合出題" },
  { value: "EN_TO_ZH", label: "看英選中" },
  { value: "ZH_TO_EN", label: "看中選英" },
  { value: "SPELLING", label: "拼字填空" },
];

export const QUESTION_TYPE_LABELS: Record<QuizQuestionType, string> = {
  EN_TO_ZH: "看英選中",
  ZH_TO_EN: "看中選英",
  SPELLING: "拼字填空",
};

export interface QuizOption {
  id: string;
  label: string;
  secondaryLabel?: string;
  isCorrect: boolean;
}

export interface QuizQuestion {
  target: VocabEntryRow;
  type: QuizQuestionType;
  options: QuizOption[];
  maskedContextSentence: string;
  spellingHint: string;
}

export interface SrsScheduleResult {
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  nextReviewAt: number;
  masteryState: MasteryState;
  intervalLabelZh: string;
}

const MIN_EASE_FACTOR = 1.3;
const TEN_MINUTES_MS = 10 * 60 * 1000;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

const FALLBACK_DISTRACTORS: Array<{ word: string; meaningZh: string }> = [
  { word: "resilient", meaningZh: "有韌性的、能迅速恢復的" },
  { word: "inevitable", meaningZh: "不可避免的、必然發生的" },
  { word: "substantial", meaningZh: "大量的、實質性的" },
  { word: "ambiguous", meaningZh: "模稜兩可的、含糊不清的" },
  { word: "allocate", meaningZh: "分配、撥出（資源或時間）" },
  { word: "coherent", meaningZh: "連貫的、有條理的" },
  { word: "deteriorate", meaningZh: "惡化、變壞" },
  { word: "fluctuate", meaningZh: "波動、起伏不定" },
  { word: "incentive", meaningZh: "誘因、激勵措施" },
  { word: "pragmatic", meaningZh: "務實的、講求實際的" },
  { word: "scrutinize", meaningZh: "仔細檢查、嚴格審查" },
  { word: "tangible", meaningZh: "有形的、切實可見的" },
  { word: "undermine", meaningZh: "逐漸削弱、暗中破壞" },
  { word: "versatile", meaningZh: "多才多藝的、多用途的" },
  { word: "catalyst", meaningZh: "催化劑、促成變化的關鍵" },
  { word: "equilibrium", meaningZh: "平衡狀態、均衡" },
  { word: "perspective", meaningZh: "觀點、看待事情的角度" },
  { word: "threshold", meaningZh: "門檻、臨界點" },
  { word: "plausible", meaningZh: "看似合理的、可信的" },
  { word: "reluctant", meaningZh: "不情願的、勉強的" },
];

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

export function formatDaysZh(days: number): string {
  if (days <= 0) return "10 分鐘後";
  if (days < 30) return `${days} 天`;
  if (days < 365) return `${Math.round((days / 30) * 10) / 10} 個月`;
  return `${Math.round((days / 365) * 10) / 10} 年`;
}

/**
 * 與 Android SpacedRepetitionEngine 完全對齊的 SM-2 演算法。
 */
export function calculateNextSrs(
  vocab: Pick<VocabEntryRow, "ease_factor" | "interval_days" | "repetitions">,
  rating: ReviewRating,
  nowMillis = Date.now()
): SrsScheduleResult {
  const ef = Math.max(MIN_EASE_FACTOR, vocab.ease_factor || 2.5);
  const reps = vocab.repetitions || 0;
  const interval = vocab.interval_days || 0;

  if (rating === "AGAIN") {
    const newEf = Math.max(MIN_EASE_FACTOR, ef - 0.2);
    return {
      easeFactor: round2(newEf),
      intervalDays: 0,
      repetitions: 0,
      nextReviewAt: nowMillis + TEN_MINUTES_MS,
      masteryState: "LEARNING",
      intervalLabelZh: "10 分鐘後",
    };
  }

  if (rating === "HARD") {
    const newEf = Math.max(MIN_EASE_FACTOR, ef - 0.15);
    const newInterval =
      reps === 0 ? 1 : interval <= 1 ? 2 : Math.max(interval + 1, Math.round(interval * 1.2));
    const newReps = Math.max(1, reps);
    return {
      easeFactor: round2(newEf),
      intervalDays: newInterval,
      repetitions: newReps,
      nextReviewAt: nowMillis + newInterval * ONE_DAY_MS,
      masteryState: newInterval >= 21 ? "MASTERED" : "LEARNING",
      intervalLabelZh: formatDaysZh(newInterval),
    };
  }

  if (rating === "GOOD") {
    const newReps = reps + 1;
    const newInterval =
      reps === 0 ? 1 : reps === 1 ? 6 : Math.max(interval + 1, Math.round(interval * ef));
    return {
      easeFactor: round2(ef),
      intervalDays: newInterval,
      repetitions: newReps,
      nextReviewAt: nowMillis + newInterval * ONE_DAY_MS,
      masteryState: newInterval >= 21 ? "MASTERED" : "LEARNING",
      intervalLabelZh: formatDaysZh(newInterval),
    };
  }

  // EASY
  const newEf = ef + 0.15;
  const newReps = reps + 1;
  const newInterval =
    reps === 0
      ? 4
      : reps === 1
        ? 10
        : Math.max(interval + 2, Math.round(interval * newEf * 1.3));
  return {
    easeFactor: round2(newEf),
    intervalDays: newInterval,
    repetitions: newReps,
    nextReviewAt: nowMillis + newInterval * ONE_DAY_MS,
    masteryState: newInterval >= 14 ? "MASTERED" : "LEARNING",
    intervalLabelZh: formatDaysZh(newInterval),
  };
}

export function deriveReviewRating(isCorrect: boolean, usedHint: boolean): ReviewRating {
  if (!isCorrect) return "AGAIN";
  if (usedHint) return "HARD";
  return "GOOD";
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function maskWordInSentence(sentence: string, word: string, surfaceForm: string): string {
  const cleaned = (sentence || "").trim();
  if (!cleaned) return "";
  const candidates = Array.from(
    new Set(
      [surfaceForm.trim(), word.trim()]
        .filter((s) => s.length >= 2)
        .sort((a, b) => b.length - a.length)
    )
  );

  for (const cand of candidates) {
    const regex = new RegExp(`\\b${escapeRegExp(cand)}\\b`, "gi");
    if (regex.test(cleaned)) {
      return cleaned.replace(regex, "________");
    }
  }
  return cleaned;
}

export function buildSpellingHint(word: string): string {
  const cleaned = word.trim();
  if (!cleaned) return "";
  const letterCount = (cleaned.match(/[a-zA-Z]/g) ?? []).length;
  const first = cleaned[0];
  const last = cleaned.length >= 4 ? cleaned[cleaned.length - 1] : null;
  if (last) {
    return `提示：以「${first}」開頭、「${last}」結尾，共 ${letterCount} 個字母`;
  }
  return `提示：以「${first}」開頭，共 ${letterCount} 個字母`;
}

function normalizeSpelling(input: string): string {
  return input.trim().replace(/\s+/g, " ").toLowerCase();
}

export function evaluateSpellingAnswer(userInput: string, target: VocabEntryRow): boolean {
  const norm = normalizeSpelling(userInput);
  if (!norm) return false;
  const wordNorm = normalizeSpelling(target.word);
  const surfaceNorm = normalizeSpelling(target.surface_form || "");
  return norm === wordNorm || (surfaceNorm.length > 0 && norm === surfaceNorm);
}

function shuffle<T>(items: T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function isGoodForSpelling(word: string): boolean {
  const cleaned = word.trim();
  return cleaned.length >= 3 && cleaned.length <= 20 && /^[a-zA-Z\- ]+$/.test(cleaned);
}

function resolveQuestionType(
  target: VocabEntryRow,
  mode: QuizMode,
  questionIndex: number
): QuizQuestionType {
  if (mode !== "MIXED") return mode;
  const mod = questionIndex % 3;
  if (mod === 0) return "EN_TO_ZH";
  if (mod === 1) return "ZH_TO_EN";
  return isGoodForSpelling(target.word) ? "SPELLING" : "EN_TO_ZH";
}

export function generateQuizQuestion(
  target: VocabEntryRow,
  distractorPool: VocabEntryRow[],
  mode: QuizMode,
  questionIndex: number,
  rng: () => number = Math.random
): QuizQuestion {
  const type = resolveQuestionType(target, mode, questionIndex);
  const maskedContextSentence = maskWordInSentence(
    target.context_sentence,
    target.word,
    target.surface_form
  );

  if (type === "SPELLING") {
    return {
      target,
      type,
      options: [],
      maskedContextSentence,
      spellingHint: buildSpellingHint(target.word),
    };
  }

  const targetWordNorm = target.word.trim().toLowerCase();
  const targetMeaningNorm = target.meaning_zh.trim().toLowerCase();
  const targetPos = (target.part_of_speech || "").trim().toLowerCase();

  if (type === "EN_TO_ZH") {
    const seenMeaning = new Set<string>([targetMeaningNorm]);
    const filtered: VocabEntryRow[] = [];
    for (const item of distractorPool) {
      const mNorm = item.meaning_zh.trim().toLowerCase();
      const wNorm = item.word.trim().toLowerCase();
      if (
        item.sync_id !== target.sync_id &&
        wNorm !== targetWordNorm &&
        mNorm &&
        !seenMeaning.has(mNorm)
      ) {
        seenMeaning.add(mNorm);
        filtered.push(item);
      }
    }

    const samePos = shuffle(
      filtered.filter((i) => targetPos && i.part_of_speech.trim().toLowerCase() === targetPos),
      rng
    );
    const otherPos = shuffle(
      filtered.filter((i) => !samePos.includes(i)),
      rng
    );

    const options: QuizOption[] = [...samePos, ...otherPos].slice(0, 3).map((item) => ({
      id: `v_${item.sync_id}`,
      label: item.meaning_zh.trim(),
      isCorrect: false,
    }));

    if (options.length < 3) {
      for (const fb of shuffle(FALLBACK_DISTRACTORS, rng)) {
        if (options.length >= 3) break;
        const mNorm = fb.meaningZh.toLowerCase();
        if (!seenMeaning.has(mNorm) && fb.word.toLowerCase() !== targetWordNorm) {
          seenMeaning.add(mNorm);
          options.push({ id: `fb_${fb.word}`, label: fb.meaningZh, isCorrect: false });
        }
      }
    }

    options.push({
      id: `target_${target.sync_id}`,
      label: target.meaning_zh.trim(),
      isCorrect: true,
    });

    return {
      target,
      type,
      options: shuffle(options, rng),
      maskedContextSentence,
      spellingHint: "",
    };
  }

  // ZH_TO_EN
  const seenWord = new Set<string>([targetWordNorm]);
  const filtered: VocabEntryRow[] = [];
  for (const item of distractorPool) {
    const wNorm = item.word.trim().toLowerCase();
    const mNorm = item.meaning_zh.trim().toLowerCase();
    if (
      item.sync_id !== target.sync_id &&
      wNorm &&
      !seenWord.has(wNorm) &&
      mNorm !== targetMeaningNorm
    ) {
      seenWord.add(wNorm);
      filtered.push(item);
    }
  }

  const samePos = shuffle(
    filtered.filter((i) => targetPos && i.part_of_speech.trim().toLowerCase() === targetPos),
    rng
  );
  const otherPos = shuffle(
    filtered.filter((i) => !samePos.includes(i)),
    rng
  );

  const options: QuizOption[] = [...samePos, ...otherPos].slice(0, 3).map((item) => ({
    id: `v_${item.sync_id}`,
    label: item.word.trim(),
    secondaryLabel: item.part_of_speech.trim(),
    isCorrect: false,
  }));

  if (options.length < 3) {
    for (const fb of shuffle(FALLBACK_DISTRACTORS, rng)) {
      if (options.length >= 3) break;
      if (!seenWord.has(fb.word.toLowerCase())) {
        seenWord.add(fb.word.toLowerCase());
        options.push({ id: `fb_${fb.word}`, label: fb.word, isCorrect: false });
      }
    }
  }

  options.push({
    id: `target_${target.sync_id}`,
    label: target.word.trim(),
    secondaryLabel: target.part_of_speech.trim(),
    isCorrect: true,
  });

  return {
    target,
    type,
    options: shuffle(options, rng),
    maskedContextSentence,
    spellingHint: "",
  };
}
