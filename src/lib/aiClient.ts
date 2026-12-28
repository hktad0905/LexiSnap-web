import { supabase } from "./supabase";
import { normalizeForLookup } from "./wordTokenizer";
import type {
  PageAnalysisResult,
  SuggestedVocab,
  TargetDifficulty,
} from "../types/models";

export type ScanTargetCategory = "ENGLISH" | "MATH" | "COMM";
export type ScanDispatchSelection = "AUTO" | ScanTargetCategory;
export type ClassificationConfidence = "HIGH" | "MEDIUM" | "LOW";
export type CustomTranslationVerdict =
  | "APPROVED"
  | "NEEDS_REFINEMENT"
  | "NOT_RECOMMENDED";

export interface CustomTranslationReviewResult {
  verdict: CustomTranslationVerdict;
  reasonZh: string;
  suggestedMeaningZh: string;
  nuanceTipZh: string;
}

export interface PageClassificationResult {
  category: ScanTargetCategory;
  confidence: ClassificationConfidence;
  reasonZh: string;
}

const VALID_SCAN_CATEGORIES = new Set<ScanTargetCategory>(["ENGLISH", "MATH", "COMM"]);
const VALID_CONFIDENCES = new Set<ClassificationConfidence>(["HIGH", "MEDIUM", "LOW"]);

export function parsePageClassificationPayload(raw: unknown): PageClassificationResult {
  if (!raw || typeof raw !== "object") {
    throw new Error("AI 未回傳有效的科目判斷結果，請手動點選科目。");
  }
  const obj = raw as Record<string, unknown>;
  const rawCategory =
    typeof obj.category === "string" ? obj.category.trim().toUpperCase() : "";
  if (!VALID_SCAN_CATEGORIES.has(rawCategory as ScanTargetCategory)) {
    throw new Error("AI 無法明確辨識此頁所屬科目，請手動點選科目。");
  }
  const rawConfidence =
    typeof obj.confidence === "string" ? obj.confidence.trim().toUpperCase() : "";
  const confidence: ClassificationConfidence = VALID_CONFIDENCES.has(
    rawConfidence as ClassificationConfidence
  )
    ? (rawConfidence as ClassificationConfidence)
    : "MEDIUM";
  const reasonZh =
    typeof obj.reasonZh === "string" && obj.reasonZh.trim()
      ? obj.reasonZh.trim()
      : "已依據頁面版面與關鍵內容自動分派。";

  return {
    category: rawCategory as ScanTargetCategory,
    confidence,
    reasonZh,
  };
}

export async function classifyPageViaProxy(
  imageBase64Jpeg: string
): Promise<PageClassificationResult> {
  const { data, error } = await supabase.functions.invoke("ai-proxy", {
    body: {
      action: "classify_page",
      imageBase64Jpeg,
    },
  });

  if (error) {
    throw new Error(error.message || "AI 科目自動判斷失敗，請手動點選科目。");
  }
  if (data?.error) {
    throw new Error(String(data.error));
  }
  return parsePageClassificationPayload(data?.data);
}

const wordLookupCache = new Map<string, SuggestedVocab>();

export function clearWebLookupCache(): void {
  wordLookupCache.clear();
}

function buildCacheKey(word: string, sentence: string): string {
  return `${normalizeForLookup(word)}|${sentence.trim().replace(/\s+/g, " ").toLowerCase()}`;
}

export function getCachedWebLookup(word: string, sentence: string): SuggestedVocab | null {
  return wordLookupCache.get(buildCacheKey(word, sentence)) ?? null;
}

export function updateWebLookupCache(vocab: SuggestedVocab, contextSentence = ""): void {
  const ctx = contextSentence || vocab.contextSentence;
  if (vocab.word) {
    wordLookupCache.set(buildCacheKey(vocab.word, ctx), vocab);
  }
  if (vocab.surfaceForm) {
    wordLookupCache.set(buildCacheKey(vocab.surfaceForm, ctx), vocab);
  }
}

export function primeLookupCache(items: SuggestedVocab[]): void {
  for (const v of items) {
    if (v.word && v.contextSentence) {
      wordLookupCache.set(buildCacheKey(v.word, v.contextSentence), v);
      if (v.surfaceForm) {
        wordLookupCache.set(buildCacheKey(v.surfaceForm, v.contextSentence), v);
      }
    }
  }
}

export async function analyzeBookPageViaProxy(params: {
  imageBase64Jpeg: string;
  targetDifficulty: TargetDifficulty;
  bookTitleHint?: string;
}): Promise<PageAnalysisResult> {
  const { data, error } = await supabase.functions.invoke("ai-proxy", {
    body: {
      action: "analyze_page",
      imageBase64Jpeg: params.imageBase64Jpeg,
      targetDifficulty: params.targetDifficulty,
      bookTitleHint: params.bookTitleHint ?? "",
    },
  });

  if (error) {
    throw new Error(error.message || "雲端 AI 書頁辨識失敗，請稍後重試。");
  }
  if (data?.error) {
    throw new Error(String(data.error));
  }
  const result = data?.data as PageAnalysisResult | undefined;
  if (!result) {
    throw new Error("AI 未回傳有效結果，請確認圖片文字清晰後重試。");
  }
  primeLookupCache(result.suggestedVocabulary ?? []);
  return {
    ...result,
    translatedTextZh: typeof result.translatedTextZh === "string" ? result.translatedTextZh.trim() : "",
  };
}

export async function translateEnglishPassageViaProxy(extractedText: string): Promise<string> {
  const cleaned = extractedText.trim();
  if (!cleaned) {
    throw new Error("本頁缺少英文原文，無法補齊翻譯。");
  }
  const { data, error } = await supabase.functions.invoke("ai-proxy", {
    body: {
      action: "translate_english_passage",
      extractedText: cleaned,
    },
  });

  if (error) {
    throw new Error(error.message || "雲端 AI 翻譯暫時失敗，請稍後再試。");
  }
  if (data?.error) {
    throw new Error(String(data.error));
  }
  const translated =
    typeof data?.data?.translatedTextZh === "string" ? data.data.translatedTextZh.trim() : "";
  if (!translated) {
    throw new Error("AI 未回傳有效的中文翻譯內容，請稍後再試。");
  }
  return translated;
}

export async function verifyCustomTranslationViaProxy(params: {
  englishTerm: string;
  currentMeaningZh?: string;
  proposedMeaningZh: string;
  contextSentence?: string;
  subjectCategory: ScanTargetCategory;
}): Promise<CustomTranslationReviewResult> {
  const englishTerm = params.englishTerm.trim();
  const proposedMeaningZh = params.proposedMeaningZh.trim();
  if (!englishTerm) {
    throw new Error("缺少要檢核的英文詞彙。");
  }
  if (!proposedMeaningZh) {
    throw new Error("請先輸入您想更改的中文意思。");
  }

  const { data, error } = await supabase.functions.invoke("ai-proxy", {
    body: {
      action: "verify_custom_translation",
      englishTerm,
      currentMeaningZh: (params.currentMeaningZh ?? "").trim(),
      proposedMeaningZh,
      contextSentence: (params.contextSentence ?? "").trim(),
      subjectCategory: params.subjectCategory,
    },
  });

  if (error) {
    throw new Error(error.message || "AI 譯名審核暫時失敗，請稍後重試。");
  }
  if (data?.error) {
    throw new Error(String(data.error));
  }
  const raw = data?.data as Partial<CustomTranslationReviewResult> | undefined;
  if (!raw) {
    throw new Error("AI 未回傳有效的譯名審核結果，請稍後重試。");
  }
  const verdict: CustomTranslationVerdict =
    raw.verdict === "APPROVED" ||
    raw.verdict === "NEEDS_REFINEMENT" ||
    raw.verdict === "NOT_RECOMMENDED"
      ? raw.verdict
      : "NEEDS_REFINEMENT";

  return {
    verdict,
    reasonZh:
      typeof raw.reasonZh === "string" && raw.reasonZh.trim()
        ? raw.reasonZh.trim()
        : "已完成語境評估，請參考下方建議。",
    suggestedMeaningZh:
      typeof raw.suggestedMeaningZh === "string" && raw.suggestedMeaningZh.trim()
        ? raw.suggestedMeaningZh.trim()
        : proposedMeaningZh,
    nuanceTipZh: typeof raw.nuanceTipZh === "string" ? raw.nuanceTipZh.trim() : "",
  };
}

export async function lookupWordViaProxy(
  word: string,
  contextSentence: string
): Promise<{ vocab: SuggestedVocab; fromCache: boolean }> {
  const key = buildCacheKey(word, contextSentence);
  const cached = wordLookupCache.get(key);
  if (cached) {
    return { vocab: cached, fromCache: true };
  }

  const { data, error } = await supabase.functions.invoke("ai-proxy", {
    body: {
      action: "lookup_word",
      word: word.trim(),
      contextSentence: contextSentence.trim(),
    },
  });

  if (error) {
    throw new Error(error.message || "目前 AI 查詢較為忙碌，請稍候再點選一次。");
  }
  if (data?.error) {
    throw new Error(String(data.error));
  }
  const vocab = data?.data as SuggestedVocab | undefined;
  if (!vocab) {
    throw new Error("未能取得單字語境釋義，請稍後再試。");
  }

  wordLookupCache.set(key, vocab);
  if (vocab.word) {
    wordLookupCache.set(buildCacheKey(vocab.word, contextSentence), vocab);
  }
  return { vocab, fromCache: false };
}
