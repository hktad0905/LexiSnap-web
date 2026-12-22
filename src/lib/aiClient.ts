import { supabase } from "./supabase";
import { normalizeForLookup } from "./wordTokenizer";
import type {
  PageAnalysisResult,
  SuggestedVocab,
  TargetDifficulty,
} from "../types/models";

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
  return result;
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
