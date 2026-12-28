export type MasteryState = "NEW" | "LEARNING" | "MASTERED";

export type TargetDifficulty = "ALL_USEFUL" | "B1_PLUS" | "B2_PLUS" | "C1_PLUS";

export const DIFFICULTY_OPTIONS: Array<{
  value: TargetDifficulty;
  label: string;
  description: string;
}> = [
  { value: "ALL_USEFUL", label: "所有實用字彙", description: "不限程度，挑出最核心的單字與片語" },
  { value: "B1_PLUS", label: "中級以上（日常進階・推薦）", description: "略過基礎常見字，專注實用字彙" },
  { value: "B2_PLUS", label: "中高級以上（原文書進階）", description: "原文書常見的精準詞彙與道地表達" },
  { value: "C1_PLUS", label: "高級以上（學術／文學進階）", description: "僅挑選高階生難字詞與精鍊詞彙" },
];

const DIFFICULTY_LABEL_MAP: Record<string, string> = {
  A1: "入門",
  A2: "初級",
  B1: "中級",
  B2: "中高級",
  C1: "高級",
  C2: "精通",
};

export function formatDifficultyZh(rawLevel: string | null | undefined): string {
  const cleaned = (rawLevel ?? "").trim();
  if (!cleaned) return "";
  const upper = cleaned.toUpperCase();
  const match = upper.match(/\b(A1|A2|B1|B2|C1|C2)\b/) ?? upper.match(/(A1|A2|B1|B2|C1|C2)/);
  if (match && DIFFICULTY_LABEL_MAP[match[1]]) {
    return DIFFICULTY_LABEL_MAP[match[1]];
  }
  return cleaned;
}

export const MASTERY_LABELS: Record<MasteryState, string> = {
  NEW: "新單字",
  LEARNING: "學習中",
  MASTERED: "已熟記",
};

export const BOOK_COVER_PALETTE = [
  "#1E5245",
  "#2B4C7E",
  "#8C4A27",
  "#6E3B5E",
  "#3E5C3E",
  "#9E6B24",
  "#4A4E69",
  "#7A2E2E",
];

export interface PhraseNote {
  phrase: string;
  meaningZh: string;
  explanationZh?: string;
  exampleSentence?: string;
}

export interface SuggestedVocab {
  word: string;
  surfaceForm: string;
  phonetic: string;
  partOfSpeech: string;
  meaningZh: string;
  contextSentence: string;
  contextTranslationZh: string;
  cefrLevel: string;
  nuanceNote: string;
}

export interface PageAnalysisResult {
  extractedText: string;
  translatedTextZh?: string;
  pageSummaryZh: string;
  keyTakeaways: string[];
  grammarAndPhrases: PhraseNote[];
  suggestedVocabulary: SuggestedVocab[];
}

export interface BookRow {
  sync_id: string;
  user_id: string;
  title: string;
  author: string;
  cover_color_hex: string;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

export interface ReadingNoteRow {
  sync_id: string;
  user_id: string;
  book_sync_id: string;
  chapter: string;
  page_label: string;
  remote_image_path: string;
  extracted_text: string;
  translated_text_zh?: string;
  summary_zh: string;
  key_points_json: string;
  phrases_json: string;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

export interface VocabEntryRow {
  sync_id: string;
  user_id: string;
  book_sync_id: string;
  note_sync_id: string | null;
  word: string;
  surface_form: string;
  phonetic: string;
  part_of_speech: string;
  meaning_zh: string;
  context_sentence: string;
  context_translation_zh: string;
  cefr_level: string;
  nuance_note: string;
  is_starred: boolean;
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
