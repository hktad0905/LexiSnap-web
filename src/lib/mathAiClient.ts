import { supabase } from "./supabase";
import { normalizeForLookup } from "./wordTokenizer";
import type {
  ExtractedMathProblem,
  MathAcademicTerm,
  MathGradingResult,
  MathLectureAnalysisResult,
  MathVariantResult,
} from "../types/mathModels";

const mathTermLookupCache = new Map<string, MathAcademicTerm>();

export function clearWebMathLookupCache(): void {
  mathTermLookupCache.clear();
}

function buildMathTermCacheKey(term: string, contextSentence: string): string {
  return `${normalizeForLookup(term)}|${contextSentence.trim().replace(/\s+/g, " ").toLowerCase()}`;
}

export function getCachedMathTermLookup(
  term: string,
  contextSentence: string
): MathAcademicTerm | null {
  return (
    mathTermLookupCache.get(buildMathTermCacheKey(term, contextSentence)) ??
    mathTermLookupCache.get(normalizeForLookup(term)) ??
    null
  );
}

export function primeMathTermCache(terms: MathAcademicTerm[]): void {
  for (const item of terms) {
    const key = normalizeForLookup(item.termEn);
    if (key) {
      mathTermLookupCache.set(key, item);
    }
  }
}

export async function analyzeMathLectureViaProxy(params: {
  imageBase64Jpeg: string;
  courseTitleHint?: string;
}): Promise<MathLectureAnalysisResult> {
  const { data, error } = await supabase.functions.invoke("ai-proxy", {
    body: {
      action: "analyze_math_lecture",
      imageBase64Jpeg: params.imageBase64Jpeg,
      courseTitleHint: params.courseTitleHint ?? "",
    },
  });

  if (error) {
    throw new Error(error.message || "雲端 AI 數學講義解析失敗，請稍後重試。");
  }
  if (data?.error) {
    throw new Error(String(data.error));
  }
  const result = data?.data as MathLectureAnalysisResult | undefined;
  if (!result) {
    throw new Error("AI 未回傳有效講義結果，請確認圖片清晰後重試。");
  }
  const normalized: MathLectureAnalysisResult = {
    titleZh: result.titleZh ?? "",
    summaryZh: result.summaryZh ?? "",
    segments: Array.isArray(result.segments) ? result.segments : [],
    keyFormulas: Array.isArray(result.keyFormulas) ? result.keyFormulas : [],
    academicTerms: Array.isArray(result.academicTerms) ? result.academicTerms : [],
    extractedProblems: Array.isArray(result.extractedProblems) ? result.extractedProblems : [],
  };
  primeMathTermCache(normalized.academicTerms);
  return normalized;
}

export async function lookupMathTermViaProxy(
  term: string,
  contextSentence: string
): Promise<{ result: MathAcademicTerm; fromCache: boolean }> {
  const key = buildMathTermCacheKey(term, contextSentence);
  const cached = getCachedMathTermLookup(term, contextSentence);
  if (cached) {
    return { result: cached, fromCache: true };
  }

  const { data, error } = await supabase.functions.invoke("ai-proxy", {
    body: {
      action: "lookup_math_term",
      term: term.trim(),
      contextSentence: contextSentence.trim(),
    },
  });

  if (error) {
    throw new Error(error.message || "目前 AI 專有名詞查詢較忙，請稍後再試。");
  }
  if (data?.error) {
    throw new Error(String(data.error));
  }
  const resolved = data?.data as MathAcademicTerm | undefined;
  if (!resolved) {
    throw new Error("未能取得數理專有名詞解釋，請稍後重試。");
  }

  mathTermLookupCache.set(key, resolved);
  if (resolved.termEn) {
    mathTermLookupCache.set(normalizeForLookup(resolved.termEn), resolved);
  }
  return { result: resolved, fromCache: false };
}

export async function generateMathVariantViaProxy(
  originalProblem: ExtractedMathProblem
): Promise<MathVariantResult> {
  const { data, error } = await supabase.functions.invoke("ai-proxy", {
    body: {
      action: "generate_math_variant",
      originalProblem,
    },
  });

  if (error) {
    throw new Error(error.message || "AI 產生類似變題失敗，請稍後重試。");
  }
  if (data?.error) {
    throw new Error(String(data.error));
  }
  const result = data?.data as MathVariantResult | undefined;
  if (!result || !result.problem) {
    throw new Error("AI 未回傳有效變題內容，請稍後再試。");
  }
  return result;
}

export async function gradeMathSolutionViaProxy(params: {
  problem: ExtractedMathProblem;
  handwrittenImageBase64Jpeg: string;
}): Promise<MathGradingResult> {
  const { data, error } = await supabase.functions.invoke("ai-proxy", {
    body: {
      action: "grade_math_solution",
      problem: params.problem,
      handwrittenImageBase64Jpeg: params.handwrittenImageBase64Jpeg,
    },
  });

  if (error) {
    throw new Error(error.message || "AI 批改手寫算式失敗，請稍後重試。");
  }
  if (data?.error) {
    throw new Error(String(data.error));
  }
  const result = data?.data as MathGradingResult | undefined;
  if (!result) {
    throw new Error("AI 未回傳批改診斷，請確認手寫字跡清晰後重試。");
  }
  return {
    ...result,
    correctionSteps: Array.isArray(result.correctionSteps) ? result.correctionSteps : [],
  };
}
