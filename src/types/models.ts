export type MasteryState = "NEW" | "LEARNING" | "MASTERED";

export type TargetDifficulty = "ALL_USEFUL" | "B1_PLUS" | "B2_PLUS" | "C1_PLUS";

export const DIFFICULTY_OPTIONS: Array<{
  value: TargetDifficulty;
  label: string;
  description: string;
}> = [
  { value: "ALL_USEFUL", label: "所有實用字彙", description: "不限程度，挑出最核心的單字與片語" },
  { value: "B1_PLUS", label: "中級以上（CEFR B1+）", description: "略過基礎常見字，專注實用字彙（推薦）" },
  { value: "B2_PLUS", label: "中高級以上（CEFR B2+）", description: "原文書常見的精準詞彙與道地表達" },
  { value: "C1_PLUS", label: "高階學術／文學（CEFR C1+）", description: "僅挑選高階生難字詞與精鍊詞彙" },
];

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
