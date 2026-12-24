import type { MasteryState } from "./models";
import type { ReviewRating } from "../lib/quizEngine";

export type SubjectType = "MATH" | "COMM";

export function normalizeSubjectType(raw?: string | null): SubjectType {
  return raw?.trim().toUpperCase() === "COMM" ? "COMM" : "MATH";
}

export interface SubjectMeta {
  code: SubjectType;
  title: string;
  shortTitle: string;
  hubTitle: string;
  hubSubtitle: string;
  reviewTitle: string;
  reviewSubtitle: string;
  uploadTitle: string;
  uploadSubtitle: string;
  routePrefix: "/math" | "/comm";
  defaultCoverHex: string;
  defaultCourseTitle: string;
  coursePlaceholderTitle: string;
  coursePlaceholderSubtitle: string;
  chapterPlaceholder: string;
  description: string;
}

export const SUBJECT_META: Record<SubjectType, SubjectMeta> = {
  MATH: {
    code: "MATH",
    title: "數學專區",
    shortTitle: "數學",
    hubTitle: "數學講義與解題複習",
    hubSubtitle:
      "忠實逐段翻譯原文微積分／數學講義、完整保留原頁符號與核心內容，並支援原頁題目練習與複習",
    reviewTitle: "數學解題與錯題複習",
    reviewSubtitle: "依 SM-2 記憶曲線安排數學題複習，支援手寫算式 AI 批改與即時類似變題強化",
    uploadTitle: "匯入數學講義圖片／PDF 忠實翻譯與核心整理",
    uploadSubtitle:
      "忠實呈現本頁中英翻譯、原頁公式與核心摘要（不延伸講義外公式與用法），支援圖片、PDF 與 Ctrl + V 截圖",
    routePrefix: "/math",
    defaultCoverHex: "#213037",
    defaultCourseTitle: "微積分與數學講義",
    coursePlaceholderTitle: "例如：微積分 (一) Calculus I",
    coursePlaceholderSubtitle: "例如：Stewart 9e ・ 114 上學期教授講義",
    chapterPlaceholder: "章節名稱（選填，例如 Ch.3 微分法與鏈鎖律）",
    description: "適用微積分、線性代數、微分方程與工程數學等數理原文講義",
  },
  COMM: {
    code: "COMM",
    title: "通訊導論",
    shortTitle: "通訊導論",
    hubTitle: "通訊導論專區",
    hubSubtitle:
      "忠實翻譯原文通訊系統講義與核心內容（不延伸講義外公式），支援原頁方塊圖整理與英文縮寫卡庫測驗",
    reviewTitle: "通訊導論複習與縮寫測驗",
    reviewSubtitle:
      "結合觀念比較選擇題、工程計算手寫批改與通訊縮寫術語 SM-2 記憶曲線，即時同步手機端",
    uploadTitle: "匯入通訊導論講義圖片／PDF 忠實翻譯與核心整理",
    uploadSubtitle:
      "忠實呈現本頁中英翻譯、原頁圖表與核心摘要（絕不延伸講義未出現的公式或補充用法），支援圖片與 PDF 單頁／範圍翻譯",
    routePrefix: "/comm",
    defaultCoverHex: "#163328",
    defaultCourseTitle: "通訊導論講義本",
    coursePlaceholderTitle: "例如：通訊系統導論 Communication Systems",
    coursePlaceholderSubtitle: "例如：Haykin 5e / Proakis ・ 114 下學期教授講義",
    chapterPlaceholder: "章節名稱（選填，例如 Ch.3 AM / DSB-SC 振幅調變）",
    description: "適用類比與數位通訊系統（Haykin / Proakis / Lathi / Carlson）原文講義與簡報",
  },
};

export type MathSegmentKind =
  | "HEADING"
  | "DEFINITION"
  | "THEOREM"
  | "PROOF"
  | "PARAGRAPH"
  | "FORMULA"
  | "EXAMPLE";

export type MathProblemDifficulty = "BASIC" | "MEDIUM" | "CHALLENGE";

export type MathProblemType = "CALCULATION" | "CONCEPT_MCQ";

export function normalizeProblemType(raw?: string | null): MathProblemType {
  return raw?.trim().toUpperCase() === "CONCEPT_MCQ" ? "CONCEPT_MCQ" : "CALCULATION";
}

export type CommDiagramType =
  | "BLOCK_DIAGRAM"
  | "SPECTRUM"
  | "WAVEFORM"
  | "CONSTELLATION"
  | "COMPARISON";

export type MathGradingVerdict = "CORRECT" | "PARTIAL" | "INCORRECT" | "UNREADABLE";

export type MathSuggestedRating = "GOOD" | "HARD" | "AGAIN";

export const MATH_COURSE_PALETTE = [
  "#213037",
  "#163328",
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

export const MATH_PROBLEM_TYPE_LABELS: Record<MathProblemType, string> = {
  CALCULATION: "工程計算／證明",
  CONCEPT_MCQ: "觀念選擇題",
};

export const COMM_DIAGRAM_TYPE_LABELS: Record<string, string> = {
  BLOCK_DIAGRAM: "系統方塊圖",
  SPECTRUM: "頻譜圖",
  WAVEFORM: "時域波形",
  CONSTELLATION: "星座圖",
  COMPARISON: "系統比較圖",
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
  acronym?: string;
  termEn: string;
  termZh: string;
  explanationZh: string;
  systemRoleZh?: string;
  exampleFormulaLatex: string;
}

export interface CommSignalStage {
  stageOrder: number;
  blockNameEn: string;
  blockNameZh: string;
  inputSignalLatex: string;
  operationZh: string;
  outputSignalLatex: string;
}

export interface CommDiagramBreakdown {
  diagramType: CommDiagramType | string;
  titleZh: string;
  titleEn: string;
  signalFlowSteps: CommSignalStage[];
  timeDomainNoteZh: string;
  freqDomainNoteZh: string;
  keyInsightZh: string;
}

export interface MathMcqOption {
  key: string;
  textZhLatex: string;
  isCorrect: boolean;
  rationaleZh: string;
}

export interface ComparisonTable {
  titleZh: string;
  headers: string[];
  rows: string[][];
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
  problemType?: MathProblemType;
  statementEnLatex: string;
  statementZhLatex: string;
  mcqOptions?: MathMcqOption[];
  comparisonTable?: ComparisonTable | null;
  hintsZh: string[];
  solutionSteps: MathSolutionStep[];
  finalAnswerLatex: string;
  commonMistakesZh: string;
}

export interface MathLectureAnalysisResult {
  titleZh: string;
  summaryZh: string;
  segments: MathSegment[];
  diagrams: CommDiagramBreakdown[];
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
  subject_type: SubjectType;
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
  diagrams_json: string;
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
  problem_type: MathProblemType;
  statement_en_latex: string;
  statement_zh_latex: string;
  mcq_options_json: string;
  comparison_table_json: string;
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

export interface SubjectTermRow {
  sync_id: string;
  user_id: string;
  course_sync_id: string;
  lecture_sync_id: string | null;
  subject_type: SubjectType;
  acronym: string;
  term_en: string;
  term_zh: string;
  system_role_zh: string;
  example_formula_latex: string;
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
