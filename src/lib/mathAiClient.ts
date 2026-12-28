import { supabase } from "./supabase";
import { normalizeForLookup } from "./wordTokenizer";
import {
  normalizeProblemType,
  type CommDiagramBreakdown,
  type ComparisonTable,
  type ExtractedMathProblem,
  type MathAcademicTerm,
  type MathGradingResult,
  type MathLectureAnalysisResult,
  type MathMcqOption,
  type MathVariantResult,
  type SubjectType,
} from "../types/mathModels";

const mathTermLookupCache = new Map<string, MathAcademicTerm>();

export function clearWebMathLookupCache(): void {
  mathTermLookupCache.clear();
}

function buildMathTermCacheKey(
  term: string,
  contextSentence: string,
  subjectType: SubjectType = "MATH"
): string {
  return `${subjectType}|${normalizeForLookup(term)}|${contextSentence.trim().replace(/\s+/g, " ").toLowerCase()}`;
}

function buildTermOnlyKey(term: string, subjectType: SubjectType = "MATH"): string {
  return `${subjectType}|${normalizeForLookup(term)}`;
}

export function getCachedMathTermLookup(
  term: string,
  contextSentence: string,
  subjectType: SubjectType = "MATH"
): MathAcademicTerm | null {
  return (
    mathTermLookupCache.get(buildMathTermCacheKey(term, contextSentence, subjectType)) ??
    mathTermLookupCache.get(buildTermOnlyKey(term, subjectType)) ??
    null
  );
}

function normalizeTermItem(raw: Partial<MathAcademicTerm>): MathAcademicTerm {
  // 數學與通訊模式皆嚴格忠於講義原頁，不保留系統角色延伸或講義外範例公式
  return {
    acronym: typeof raw.acronym === "string" ? raw.acronym.trim() : "",
    termEn: typeof raw.termEn === "string" ? raw.termEn.trim() : "",
    termZh: typeof raw.termZh === "string" ? raw.termZh.trim() : "",
    explanationZh: typeof raw.explanationZh === "string" ? raw.explanationZh.trim() : "",
    systemRoleZh: "",
    exampleFormulaLatex: "",
  };
}

function normalizeComparisonTable(raw: unknown): ComparisonTable | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Partial<ComparisonTable>;
  const headers = Array.isArray(obj.headers)
    ? obj.headers.map((h) => String(h ?? "").trim()).filter(Boolean)
    : [];
  if (headers.length === 0) return null;
  const rows = Array.isArray(obj.rows)
    ? obj.rows
        .filter((r) => Array.isArray(r))
        .map((r) => (r as unknown[]).map((cell) => String(cell ?? "").trim()))
    : [];
  return {
    titleZh: typeof obj.titleZh === "string" ? obj.titleZh.trim() : "",
    headers,
    rows,
  };
}

function normalizeMcqOptions(raw: unknown): MathMcqOption[] {
  if (!Array.isArray(raw)) return [];
  const defaultKeys = ["A", "B", "C", "D", "E"];
  return raw
    .filter((item): item is Partial<MathMcqOption> => Boolean(item && typeof item === "object"))
    .map((item, idx) => ({
      key:
        typeof item.key === "string" && item.key.trim()
          ? item.key.trim().toUpperCase()
          : (defaultKeys[idx] ?? String(idx + 1)),
      textZhLatex: typeof item.textZhLatex === "string" ? item.textZhLatex.trim() : "",
      isCorrect: Boolean(item.isCorrect),
      rationaleZh: typeof item.rationaleZh === "string" ? item.rationaleZh.trim() : "",
    }))
    .filter((opt) => opt.textZhLatex.length > 0);
}

function normalizeDiagram(raw: Partial<CommDiagramBreakdown>): CommDiagramBreakdown {
  const steps = Array.isArray(raw.signalFlowSteps)
    ? raw.signalFlowSteps
        .filter((s): s is NonNullable<CommDiagramBreakdown["signalFlowSteps"]>[number] =>
          Boolean(s && typeof s === "object")
        )
        .map((s, idx) => ({
          stageOrder: typeof s.stageOrder === "number" ? s.stageOrder : idx + 1,
          blockNameEn: typeof s.blockNameEn === "string" ? s.blockNameEn.trim() : "",
          blockNameZh: typeof s.blockNameZh === "string" ? s.blockNameZh.trim() : "",
          inputSignalLatex: typeof s.inputSignalLatex === "string" ? s.inputSignalLatex.trim() : "",
          operationZh: typeof s.operationZh === "string" ? s.operationZh.trim() : "",
          outputSignalLatex:
            typeof s.outputSignalLatex === "string" ? s.outputSignalLatex.trim() : "",
        }))
    : [];

  return {
    diagramType:
      typeof raw.diagramType === "string" && raw.diagramType.trim()
        ? raw.diagramType.trim().toUpperCase()
        : "BLOCK_DIAGRAM",
    titleZh: typeof raw.titleZh === "string" ? raw.titleZh.trim() : "",
    titleEn: typeof raw.titleEn === "string" ? raw.titleEn.trim() : "",
    signalFlowSteps: steps,
    timeDomainNoteZh: typeof raw.timeDomainNoteZh === "string" ? raw.timeDomainNoteZh.trim() : "",
    freqDomainNoteZh: typeof raw.freqDomainNoteZh === "string" ? raw.freqDomainNoteZh.trim() : "",
    keyInsightZh: typeof raw.keyInsightZh === "string" ? raw.keyInsightZh.trim() : "",
  };
}

function normalizeProblem(raw: Partial<ExtractedMathProblem>): ExtractedMathProblem {
  const mcqOptions = normalizeMcqOptions(raw.mcqOptions);
  const rawType = normalizeProblemType(raw.problemType);
  const problemType =
    rawType === "CONCEPT_MCQ" && mcqOptions.length >= 2 ? "CONCEPT_MCQ" : "CALCULATION";

  return {
    problemLabel: typeof raw.problemLabel === "string" ? raw.problemLabel.trim() : "",
    topicTag: typeof raw.topicTag === "string" ? raw.topicTag.trim() : "",
    difficulty: raw.difficulty ?? "MEDIUM",
    problemType,
    statementEnLatex: typeof raw.statementEnLatex === "string" ? raw.statementEnLatex.trim() : "",
    statementZhLatex: typeof raw.statementZhLatex === "string" ? raw.statementZhLatex.trim() : "",
    mcqOptions,
    comparisonTable: normalizeComparisonTable(raw.comparisonTable),
    hintsZh: Array.isArray(raw.hintsZh) ? raw.hintsZh.map((h) => String(h ?? "")) : [],
    solutionSteps: Array.isArray(raw.solutionSteps) ? raw.solutionSteps : [],
    finalAnswerLatex: typeof raw.finalAnswerLatex === "string" ? raw.finalAnswerLatex.trim() : "",
    commonMistakesZh: typeof raw.commonMistakesZh === "string" ? raw.commonMistakesZh.trim() : "",
  };
}

export function primeMathTermCache(
  terms: MathAcademicTerm[],
  subjectType: SubjectType = "MATH"
): void {
  for (const item of terms) {
    const normalized = normalizeTermItem(item);
    const termKey = buildTermOnlyKey(normalized.termEn, subjectType);
    if (normalized.termEn) {
      mathTermLookupCache.set(termKey, normalized);
    }
    if (normalized.acronym) {
      const acrKey = buildTermOnlyKey(normalized.acronym, subjectType);
      mathTermLookupCache.set(acrKey, normalized);
    }
  }
}

export function updateMathTermLookupCache(
  term: MathAcademicTerm,
  contextSentence = "",
  subjectType: SubjectType = "MATH"
): void {
  const normalized = normalizeTermItem(term);
  if (normalized.termEn) {
    mathTermLookupCache.set(buildTermOnlyKey(normalized.termEn, subjectType), normalized);
    if (contextSentence.trim()) {
      mathTermLookupCache.set(
        buildMathTermCacheKey(normalized.termEn, contextSentence, subjectType),
        normalized
      );
    }
  }
  if (normalized.acronym) {
    mathTermLookupCache.set(buildTermOnlyKey(normalized.acronym, subjectType), normalized);
    if (contextSentence.trim()) {
      mathTermLookupCache.set(
        buildMathTermCacheKey(normalized.acronym, contextSentence, subjectType),
        normalized
      );
    }
  }
}

export async function analyzeMathLectureViaProxy(params: {
  imageBase64Jpeg: string;
  courseTitleHint?: string;
  subjectType?: SubjectType;
}): Promise<MathLectureAnalysisResult> {
  const subjectType: SubjectType = params.subjectType ?? "MATH";
  const { data, error } = await supabase.functions.invoke("ai-proxy", {
    body: {
      action: "analyze_math_lecture",
      imageBase64Jpeg: params.imageBase64Jpeg,
      courseTitleHint: params.courseTitleHint ?? "",
      subjectType,
    },
  });

  if (error) {
    throw new Error(
      error.message ||
        (subjectType === "COMM"
          ? "雲端 AI 通訊導論講義解析失敗，請稍後重試。"
          : "雲端 AI 數學講義解析失敗，請稍後重試。")
    );
  }
  if (data?.error) {
    throw new Error(String(data.error));
  }
  const result = data?.data as Partial<MathLectureAnalysisResult> | undefined;
  if (!result) {
    throw new Error("AI 未回傳有效講義結果，請確認圖片清晰後重試。");
  }
  const normalized: MathLectureAnalysisResult = {
    titleZh: result.titleZh ?? "",
    summaryZh: result.summaryZh ?? "",
    segments: Array.isArray(result.segments) ? result.segments : [],
    diagrams: Array.isArray(result.diagrams)
      ? result.diagrams.map((d) => normalizeDiagram(d))
      : [],
    keyFormulas: Array.isArray(result.keyFormulas)
      ? result.keyFormulas.map((f) => ({
          nameZh: typeof f?.nameZh === "string" ? f.nameZh.trim() : "",
          nameEn: typeof f?.nameEn === "string" ? f.nameEn.trim() : "",
          formulaLatex: typeof f?.formulaLatex === "string" ? f.formulaLatex.trim() : "",
          whenToUseZh: "",
          commonPitfallZh: "",
        }))
      : [],
    academicTerms: Array.isArray(result.academicTerms)
      ? result.academicTerms.map((t) => normalizeTermItem(t))
      : [],
    extractedProblems: Array.isArray(result.extractedProblems)
      ? result.extractedProblems.map((p) => normalizeProblem(p))
      : [],
  };
  primeMathTermCache(normalized.academicTerms, subjectType);
  return normalized;
}

export async function lookupMathTermViaProxy(
  term: string,
  contextSentence: string,
  subjectType: SubjectType = "MATH"
): Promise<{ result: MathAcademicTerm; fromCache: boolean }> {
  const key = buildMathTermCacheKey(term, contextSentence, subjectType);
  const cached = getCachedMathTermLookup(term, contextSentence, subjectType);
  if (cached) {
    return { result: cached, fromCache: true };
  }

  const { data, error } = await supabase.functions.invoke("ai-proxy", {
    body: {
      action: "lookup_math_term",
      term: term.trim(),
      contextSentence: contextSentence.trim(),
      subjectType,
    },
  });

  if (error) {
    throw new Error(error.message || "目前 AI 專有名詞查詢較忙，請稍後再試。");
  }
  if (data?.error) {
    throw new Error(String(data.error));
  }
  const rawResolved = data?.data as Partial<MathAcademicTerm> | undefined;
  if (!rawResolved) {
    throw new Error("未能取得專有名詞解釋，請稍後重試。");
  }

  const resolved = normalizeTermItem(rawResolved);
  mathTermLookupCache.set(key, resolved);
  if (resolved.termEn) {
    mathTermLookupCache.set(buildTermOnlyKey(resolved.termEn, subjectType), resolved);
  }
  if (resolved.acronym) {
    mathTermLookupCache.set(buildTermOnlyKey(resolved.acronym, subjectType), resolved);
  }
  return { result: resolved, fromCache: false };
}

export async function generateMathVariantViaProxy(
  originalProblem: ExtractedMathProblem,
  subjectType: SubjectType = "MATH"
): Promise<MathVariantResult> {
  const { data, error } = await supabase.functions.invoke("ai-proxy", {
    body: {
      action: "generate_math_variant",
      originalProblem,
      subjectType,
    },
  });

  if (error) {
    throw new Error(error.message || "AI 產生類似變題失敗，請稍後重試。");
  }
  if (data?.error) {
    throw new Error(String(data.error));
  }
  const result = data?.data as Partial<MathVariantResult> | undefined;
  if (!result || !result.problem) {
    throw new Error("AI 未回傳有效變題內容，請稍後再試。");
  }
  return {
    variationNoteZh: typeof result.variationNoteZh === "string" ? result.variationNoteZh : "",
    problem: normalizeProblem(result.problem),
  };
}

export async function gradeMathSolutionViaProxy(params: {
  problem: ExtractedMathProblem;
  handwrittenImageBase64Jpeg: string;
  subjectType?: SubjectType;
}): Promise<MathGradingResult> {
  const subjectType: SubjectType = params.subjectType ?? "MATH";
  const { data, error } = await supabase.functions.invoke("ai-proxy", {
    body: {
      action: "grade_math_solution",
      problem: params.problem,
      handwrittenImageBase64Jpeg: params.handwrittenImageBase64Jpeg,
      subjectType,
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
