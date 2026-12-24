import type { MasteryState } from "./models";
import type { ReviewRating } from "../lib/quizEngine";

export type MathSegmentKind =
  | "HEADING"
  | "DEFINITION"
  | "THEOREM"
  | "PROOF"
  | "PARAGRAPH"
  | "FORMULA"
  | "EXAMPLE";

export type MathProblemDifficulty = "BASIC" | "MEDIUM" | "CHALLENGE";

export type MathGradingVerdict = "CORRECT" | "PARTIAL" | "INCORRECT" | "UNREADABLE";

export type MathSuggestedRating = "GOOD" | "HARD" | "AGAIN";

export const MATH_COURSE_PALETTE = [
  "#213037",
  "#1E5245",
  "#2B4C7E",
  "#6E3B5E",
  "#8C4A27",
  "#3A4F41",
  "#4A4E69",
  "#7A2E2E",
];

export const MATH_SEGMENT_KIND_LABELS: Record<MathSegmentKind, string> = {
  HEADING: "標題",
  DEFINITION: "定義",
  THEOREM: "定理",
  PROOF: "證明",
  PARAGRAPH: "說明",
  FORMULA: "公式",
  EXAMPLE: "例題",
};

export const MATH_DIFFICULTY_LABELS: Record<MathProblemDifficulty, string> = {
  BASIC: "基礎觀念",
  MEDIUM: "進階應用",
  CHALLENGE: "挑戰題",
};

export const MATH_MASTERY_LABELS: Record<MasteryState, string> = {
  NEW: "未練習",
  LEARNING: "複習中",
  MASTERED: "已掌握",
};

export const MATH_VERDICT_LABELS: Record<MathGradingVerdict, string> = {
  CORRECT: "完全正確",
  PARTIAL: "部分正確",
  INCORRECT: "步驟有誤",
  UNREADABLE: "字跡較模糊",
};

export interface MathSegment {
  kind: MathSegmentKind;
  titleEn: string;
  titleZh: string;
  englishLatex: string;
  chineseZhLatex: string;
}

export interface MathFormulaCard {
  nameZh: string;
  nameEn: string;
  formulaLatex: string;
  whenToUseZh: string;
  commonPitfallZh: string;
}

export interface MathAcademicTerm {
  termEn: string;
  termZh: string;
  explanationZh: string;
  exampleFormulaLatex: string;
}

export interface MathSolutionStep {
  stepNumber: number;
  titleZh: string;
  mathLatex: string;
  explanationZh: string;
}

export interface ExtractedMathProblem {
  problemLabel: string;
  topicTag: string;
  difficulty: MathProblemDifficulty;
  statementEnLatex: string;
  statementZhLatex: string;
  hintsZh: string[];
  solutionSteps: MathSolutionStep[];
  finalAnswerLatex: string;
  commonMistakesZh: string;
}

export interface MathLectureAnalysisResult {
  titleZh: string;
  summaryZh: string;
  segments: MathSegment[];
  keyFormulas: MathFormulaCard[];
  academicTerms: MathAcademicTerm[];
  extractedProblems: ExtractedMathProblem[];
}

export interface MathVariantResult {
  variationNoteZh: string;
  problem: ExtractedMathProblem;
}

export interface MathGradingResult {
  verdict: MathGradingVerdict;
  transcribedWorkLatex: string;
  firstErrorStep: string;
  diagnosisZh: string;
  correctionSteps: MathSolutionStep[];
  tipZh: string;
  suggestedRating: MathSuggestedRating;
}

/* ===== Supabase Table Rows ===== */

export interface MathCourseRow {
  sync_id: string;
  user_id: string;
  title: string;
  subtitle: string;
  cover_color_hex: string;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

export interface MathLectureRow {
  sync_id: string;
  user_id: string;
  course_sync_id: string;
  chapter: string;
  page_label: string;
  remote_image_path: string;
  title_zh: string;
  summary_zh: string;
  segments_json: string;
  formulas_json: string;
  terms_json: string;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

export interface MathProblemRow {
  sync_id: string;
  user_id: string;
  course_sync_id: string;
  lecture_sync_id: string | null;
  source_problem_sync_id: string | null;
  problem_label: string;
  topic_tag: string;
  difficulty: MathProblemDifficulty;
  statement_en_latex: string;
  statement_zh_latex: string;
  hints_json: string;
  solution_steps_json: string;
  final_answer_latex: string;
  common_mistakes_zh: string;
  is_starred: boolean;
  wrong_count: number;
  ease_factor: number;
  interval_days: number;
  repetitions: number;
  next_review_at: number;
  last_reviewed_at: number | null;
  mastery_state: MasteryState;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

export interface MathReviewLogRow {
  sync_id: string;
  user_id: string;
  problem_sync_id: string;
  rating: ReviewRating;
  hints_used: number;
  grading_verdict: string;
  error_summary_zh: string;
  reviewed_at: number;
  updated_at: number;
  deleted_at: number | null;
}
