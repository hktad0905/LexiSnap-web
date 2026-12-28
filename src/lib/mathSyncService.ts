import { normalizePageLabel } from "./pageLabel";
import { calculateNextSrs, type ReviewRating, type SrsScheduleResult } from "./quizEngine";
import { supabase, uploadPageThumbnail } from "./supabase";
import {
  normalizeProblemType,
  normalizeSubjectType,
  type CommDiagramBreakdown,
  type ComparisonTable,
  type ExtractedMathProblem,
  type MathAcademicTerm,
  type MathCourseRow,
  type MathFormulaCard,
  type MathLectureRow,
  type MathMcqOption,
  type MathProblemRow,
  type MathSegment,
  type MathSolutionStep,
  type SubjectTermRow,
  type SubjectType,
} from "../types/mathModels";

export interface MathLibrarySnapshot {
  courses: MathCourseRow[];
  lectures: MathLectureRow[];
  problems: MathProblemRow[];
  terms: SubjectTermRow[];
}

export function decodeMathSegments(jsonStr: string): MathSegment[] {
  try {
    const parsed = JSON.parse(jsonStr);
    return Array.isArray(parsed) ? (parsed as MathSegment[]) : [];
  } catch {
    return [];
  }
}

export function decodeCommDiagrams(jsonStr: string | null | undefined): CommDiagramBreakdown[] {
  if (!jsonStr) return [];
  try {
    const parsed = JSON.parse(jsonStr);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((d): d is CommDiagramBreakdown => Boolean(d && typeof d === "object"));
  } catch {
    return [];
  }
}

export function decodeMathFormulas(jsonStr: string): MathFormulaCard[] {
  try {
    const parsed = JSON.parse(jsonStr);
    return Array.isArray(parsed) ? (parsed as MathFormulaCard[]) : [];
  } catch {
    return [];
  }
}

export function decodeMathTerms(jsonStr: string): MathAcademicTerm[] {
  try {
    const parsed = JSON.parse(jsonStr);
    return Array.isArray(parsed) ? (parsed as MathAcademicTerm[]) : [];
  } catch {
    return [];
  }
}

export function decodeMathHints(jsonStr: string): string[] {
  try {
    const parsed = JSON.parse(jsonStr);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function decodeMathSolutionSteps(jsonStr: string): MathSolutionStep[] {
  try {
    const parsed = JSON.parse(jsonStr);
    return Array.isArray(parsed) ? (parsed as MathSolutionStep[]) : [];
  } catch {
    return [];
  }
}

export function decodeMathMcqOptions(jsonStr: string | null | undefined): MathMcqOption[] {
  if (!jsonStr) return [];
  try {
    const parsed = JSON.parse(jsonStr);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is Partial<MathMcqOption> => Boolean(item && typeof item === "object"))
      .map((item, idx) => ({
        key:
          typeof item.key === "string" && item.key.trim()
            ? item.key.trim().toUpperCase()
            : ["A", "B", "C", "D"][idx] ?? String(idx + 1),
        textZhLatex: typeof item.textZhLatex === "string" ? item.textZhLatex : "",
        isCorrect: Boolean(item.isCorrect),
        rationaleZh: typeof item.rationaleZh === "string" ? item.rationaleZh : "",
      }))
      .filter((opt) => opt.textZhLatex.trim().length > 0);
  } catch {
    return [];
  }
}

export function decodeComparisonTable(jsonStr: string | null | undefined): ComparisonTable | null {
  if (!jsonStr || !jsonStr.trim()) return null;
  try {
    const parsed = JSON.parse(jsonStr) as Partial<ComparisonTable> | null;
    if (!parsed || typeof parsed !== "object") return null;
    const headers = Array.isArray(parsed.headers)
      ? parsed.headers.map((h) => String(h ?? "").trim()).filter(Boolean)
      : [];
    if (headers.length === 0) return null;
    const rows = Array.isArray(parsed.rows)
      ? parsed.rows
          .filter((r) => Array.isArray(r))
          .map((r) => (r as unknown[]).map((cell) => String(cell ?? "").trim()))
      : [];
    return {
      titleZh: typeof parsed.titleZh === "string" ? parsed.titleZh.trim() : "",
      headers,
      rows,
    };
  } catch {
    return null;
  }
}

export function encodeComparisonTable(table: ComparisonTable | null | undefined): string {
  if (!table || !Array.isArray(table.headers) || table.headers.length === 0) {
    return "";
  }
  return JSON.stringify(table);
}

export function normalizeSubjectTermKey(termEn: string, acronym = ""): string {
  const normEn = termEn.trim().replace(/\s+/g, " ").toLowerCase();
  const normAcr = acronym.trim().replace(/\s+/g, " ").toUpperCase();
  return `${normEn}||${normAcr}`;
}

export function problemRowToExtracted(row: MathProblemRow): ExtractedMathProblem {
  const mcqOptions = decodeMathMcqOptions(row.mcq_options_json);
  const rawType = normalizeProblemType(row.problem_type);
  const problemType =
    rawType === "CONCEPT_MCQ" && mcqOptions.length >= 2 ? "CONCEPT_MCQ" : "CALCULATION";

  return {
    problemLabel: row.problem_label,
    topicTag: row.topic_tag,
    difficulty: row.difficulty,
    problemType,
    statementEnLatex: row.statement_en_latex,
    statementZhLatex: row.statement_zh_latex,
    mcqOptions,
    comparisonTable: decodeComparisonTable(row.comparison_table_json),
    hintsZh: decodeMathHints(row.hints_json),
    solutionSteps: decodeMathSolutionSteps(row.solution_steps_json),
    finalAnswerLatex: row.final_answer_latex,
    commonMistakesZh: row.common_mistakes_zh,
  };
}

export async function fetchLatestMathUpdatedAt(userId: string): Promise<number> {
  const [courseRes, lectureRes, problemRes, logRes, termRes] = await Promise.all([
    supabase
      .from("math_courses")
      .select("updated_at")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .limit(1),
    supabase
      .from("math_lectures")
      .select("updated_at")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .limit(1),
    supabase
      .from("math_problems")
      .select("updated_at")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .limit(1),
    supabase
      .from("math_review_logs")
      .select("updated_at")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .limit(1),
    supabase
      .from("subject_terms")
      .select("updated_at")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .limit(1),
  ]);

  return Math.max(
    0,
    courseRes.error ? 0 : Number(courseRes.data?.[0]?.updated_at ?? 0),
    lectureRes.error ? 0 : Number(lectureRes.data?.[0]?.updated_at ?? 0),
    problemRes.error ? 0 : Number(problemRes.data?.[0]?.updated_at ?? 0),
    logRes.error ? 0 : Number(logRes.data?.[0]?.updated_at ?? 0),
    termRes.error ? 0 : Number(termRes.data?.[0]?.updated_at ?? 0)
  );
}

export async function fetchMathLibrary(userId: string): Promise<MathLibrarySnapshot> {
  const [coursesRes, lecturesRes, problemsRes, termsRes] = await Promise.all([
    supabase
      .from("math_courses")
      .select("*")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false }),
    supabase
      .from("math_lectures")
      .select("*")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
    supabase
      .from("math_problems")
      .select("*")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
    supabase
      .from("subject_terms")
      .select("*")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
  ]);

  if (coursesRes.error) throw new Error(coursesRes.error.message);
  if (lecturesRes.error) throw new Error(lecturesRes.error.message);
  if (problemsRes.error) throw new Error(problemsRes.error.message);
  if (termsRes.error) throw new Error(termsRes.error.message);

  const courses = ((coursesRes.data ?? []) as Array<Partial<MathCourseRow>>).map((c) => ({
    ...(c as MathCourseRow),
    subject_type: normalizeSubjectType(c.subject_type),
  }));

  const lectures = ((lecturesRes.data ?? []) as Array<Partial<MathLectureRow>>).map((l) => ({
    ...(l as MathLectureRow),
    diagrams_json: typeof l.diagrams_json === "string" ? l.diagrams_json : "[]",
  }));

  const problems = ((problemsRes.data ?? []) as Array<Partial<MathProblemRow>>).map((p) => ({
    ...(p as MathProblemRow),
    problem_type: normalizeProblemType(p.problem_type),
    mcq_options_json: typeof p.mcq_options_json === "string" ? p.mcq_options_json : "[]",
    comparison_table_json:
      typeof p.comparison_table_json === "string" ? p.comparison_table_json : "",
  }));

  const terms = ((termsRes.data ?? []) as Array<Partial<SubjectTermRow>>).map((t) => ({
    ...(t as SubjectTermRow),
    subject_type: normalizeSubjectType(t.subject_type),
    acronym: typeof t.acronym === "string" ? t.acronym : "",
    term_zh: typeof t.term_zh === "string" ? t.term_zh : "",
    system_role_zh: typeof t.system_role_zh === "string" ? t.system_role_zh : "",
    example_formula_latex:
      typeof t.example_formula_latex === "string" ? t.example_formula_latex : "",
  }));

  return { courses, lectures, problems, terms };
}

export async function createMathCourseRemote(params: {
  userId: string;
  title: string;
  subtitle: string;
  coverColorHex: string;
  subjectType?: SubjectType;
}): Promise<MathCourseRow> {
  const now = Date.now();
  const row: MathCourseRow = {
    sync_id: crypto.randomUUID(),
    user_id: params.userId,
    subject_type: params.subjectType ?? "MATH",
    title: params.title.trim(),
    subtitle: params.subtitle.trim(),
    cover_color_hex: params.coverColorHex,
    created_at: now,
    updated_at: now,
    deleted_at: null,
  };
  const { error } = await supabase.from("math_courses").insert(row);
  if (error) throw new Error(`建立課程失敗：${error.message}`);
  return row;
}

export async function updateMathCourseRemote(
  syncId: string,
  patch: { title: string; subtitle: string; coverColorHex: string }
): Promise<void> {
  const { error } = await supabase
    .from("math_courses")
    .update({
      title: patch.title.trim(),
      subtitle: patch.subtitle.trim(),
      cover_color_hex: patch.coverColorHex,
      updated_at: Date.now(),
    })
    .eq("sync_id", syncId);
  if (error) throw new Error(`更新課程失敗：${error.message}`);
}

export async function updateMathLectureMetaRemote(
  lectureSyncId: string,
  patch: { titleZh: string; chapter: string; pageLabel: string }
): Promise<void> {
  const { error } = await supabase
    .from("math_lectures")
    .update({
      title_zh: patch.titleZh.trim(),
      chapter: patch.chapter.trim(),
      page_label: normalizePageLabel(patch.pageLabel),
      updated_at: Date.now(),
    })
    .eq("sync_id", lectureSyncId);
  if (error) throw new Error(`更新講義章節與頁數失敗：${error.message}`);
}

export async function updateMathLectureContentRemote(
  lectureSyncId: string,
  patch: Partial<
    Pick<MathLectureRow, "title_zh" | "summary_zh" | "segments_json" | "terms_json">
  >
): Promise<number> {
  const now = Date.now();
  const { error } = await supabase
    .from("math_lectures")
    .update({
      ...patch,
      updated_at: now,
    })
    .eq("sync_id", lectureSyncId);
  if (error) throw new Error(`更新講義翻譯與名詞設定失敗：${error.message}`);
  return now;
}

export async function softDeleteMathCourseRemote(courseSyncId: string): Promise<void> {
  const now = Date.now();
  await supabase
    .from("subject_terms")
    .update({ deleted_at: now, updated_at: now })
    .eq("course_sync_id", courseSyncId)
    .is("deleted_at", null);

  await supabase
    .from("math_problems")
    .update({ deleted_at: now, updated_at: now })
    .eq("course_sync_id", courseSyncId)
    .is("deleted_at", null);

  await supabase
    .from("math_lectures")
    .update({ deleted_at: now, updated_at: now })
    .eq("course_sync_id", courseSyncId)
    .is("deleted_at", null);

  const { error } = await supabase
    .from("math_courses")
    .update({ deleted_at: now, updated_at: now })
    .eq("sync_id", courseSyncId);
  if (error) throw new Error(`刪除課程失敗：${error.message}`);
}

export async function softDeleteMathLectureRemote(lectureSyncId: string): Promise<void> {
  const now = Date.now();
  await supabase
    .from("math_problems")
    .update({ lecture_sync_id: null, updated_at: now })
    .eq("lecture_sync_id", lectureSyncId)
    .is("deleted_at", null);

  await supabase
    .from("subject_terms")
    .update({ lecture_sync_id: null, updated_at: now })
    .eq("lecture_sync_id", lectureSyncId)
    .is("deleted_at", null);

  const { error } = await supabase
    .from("math_lectures")
    .update({ deleted_at: now, updated_at: now })
    .eq("sync_id", lectureSyncId);
  if (error) throw new Error(`刪除講義失敗：${error.message}`);
}

export async function batchAddSubjectTermsRemote(params: {
  userId: string;
  courseSyncId: string;
  lectureSyncId?: string | null;
  subjectType: SubjectType;
  terms: MathAcademicTerm[];
}): Promise<SubjectTermRow[]> {
  const candidates = params.terms.filter(
    (t) => t.termEn.trim().length > 0 || (t.acronym ?? "").trim().length > 0
  );
  if (candidates.length === 0) return [];

  const { data: existingRows, error: fetchErr } = await supabase
    .from("subject_terms")
    .select("term_en, acronym")
    .eq("user_id", params.userId)
    .eq("course_sync_id", params.courseSyncId)
    .is("deleted_at", null);

  if (fetchErr) {
    throw new Error(`檢查現有術語卡庫失敗：${fetchErr.message}`);
  }

  const seenKeys = new Set<string>();
  for (const row of (existingRows ?? []) as Array<{ term_en?: string; acronym?: string }>) {
    seenKeys.add(normalizeSubjectTermKey(row.term_en ?? "", row.acronym ?? ""));
  }

  const now = Date.now();
  const rowsToInsert: SubjectTermRow[] = [];

  for (let idx = 0; idx < candidates.length; idx++) {
    const item = candidates[idx];
    const acronym = (item.acronym ?? "").trim();
    const termEn = item.termEn.trim() || acronym;
    const dedupKey = normalizeSubjectTermKey(termEn, acronym);
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);

    const roleZh = (item.systemRoleZh ?? "").trim() || item.explanationZh.trim();
    rowsToInsert.push({
      sync_id: crypto.randomUUID(),
      user_id: params.userId,
      course_sync_id: params.courseSyncId,
      lecture_sync_id: params.lectureSyncId ?? null,
      subject_type: params.subjectType,
      acronym,
      term_en: termEn,
      term_zh: item.termZh.trim(),
      system_role_zh: roleZh,
      example_formula_latex: (item.exampleFormulaLatex ?? "").trim(),
      is_starred: false,
      wrong_count: 0,
      ease_factor: 2.5,
      interval_days: 0,
      repetitions: 0,
      next_review_at: now + idx,
      last_reviewed_at: null,
      mastery_state: "NEW",
      created_at: now + idx,
      updated_at: now + idx,
      deleted_at: null,
    });
  }

  if (rowsToInsert.length === 0) return [];

  const { error: insertErr } = await supabase.from("subject_terms").insert(rowsToInsert);
  if (insertErr) {
    throw new Error(`收錄縮寫與術語卡失敗：${insertErr.message}`);
  }

  return rowsToInsert;
}

export async function addSingleSubjectTermRemote(params: {
  userId: string;
  courseSyncId: string;
  lectureSyncId?: string | null;
  subjectType: SubjectType;
  term: MathAcademicTerm;
}): Promise<SubjectTermRow | null> {
  const inserted = await batchAddSubjectTermsRemote({
    userId: params.userId,
    courseSyncId: params.courseSyncId,
    lectureSyncId: params.lectureSyncId ?? null,
    subjectType: params.subjectType,
    terms: [params.term],
  });
  return inserted[0] ?? null;
}

export async function updateSubjectTermRemote(
  syncId: string,
  patch: Partial<
    Pick<
      SubjectTermRow,
      | "is_starred"
      | "acronym"
      | "term_en"
      | "term_zh"
      | "system_role_zh"
      | "example_formula_latex"
    >
  >
): Promise<void> {
  const { error } = await supabase
    .from("subject_terms")
    .update({ ...patch, updated_at: Date.now() })
    .eq("sync_id", syncId);
  if (error) throw new Error(`更新縮寫術語失敗：${error.message}`);
}

export async function softDeleteSubjectTermRemote(syncId: string): Promise<void> {
  const now = Date.now();
  const { error } = await supabase
    .from("subject_terms")
    .update({ deleted_at: now, updated_at: now })
    .eq("sync_id", syncId);
  if (error) throw new Error(`刪除縮寫術語失敗：${error.message}`);
}

export async function submitTermReviewRemote(params: {
  userId: string;
  term: SubjectTermRow;
  rating: ReviewRating;
}): Promise<{ updatedTerm: SubjectTermRow; schedule: SrsScheduleResult }> {
  const now = Date.now();
  const schedule = calculateNextSrs(params.term, params.rating, now);
  const nextWrongCount =
    params.rating === "AGAIN"
      ? (params.term.wrong_count || 0) + 1
      : params.term.wrong_count || 0;

  const patch = {
    wrong_count: nextWrongCount,
    ease_factor: schedule.easeFactor,
    interval_days: schedule.intervalDays,
    repetitions: schedule.repetitions,
    next_review_at: schedule.nextReviewAt,
    last_reviewed_at: now,
    mastery_state: schedule.masteryState,
    updated_at: now,
  };

  const { error } = await supabase
    .from("subject_terms")
    .update(patch)
    .eq("sync_id", params.term.sync_id)
    .eq("user_id", params.userId);

  if (error) throw new Error(`更新縮寫術語複習進度失敗：${error.message}`);

  return {
    updatedTerm: { ...params.term, ...patch },
    schedule,
  };
}

export async function saveAnalyzedMathLectureRemote(params: {
  userId: string;
  courseSyncId: string;
  subjectType?: SubjectType;
  chapter: string;
  pageLabel: string;
  thumbnailBlob: Blob | null;
  titleZh: string;
  summaryZh: string;
  segments: MathSegment[];
  diagrams?: CommDiagramBreakdown[];
  formulas: MathFormulaCard[];
  terms: MathAcademicTerm[];
  selectedTerms?: MathAcademicTerm[];
  selectedProblems: ExtractedMathProblem[];
}): Promise<{ lectureSyncId: string; addedProblemCount: number; addedTermCount: number }> {
  const now = Date.now();
  const lectureSyncId = crypto.randomUUID();
  const subjectType: SubjectType = params.subjectType ?? "MATH";
  let remoteImagePath = "";

  if (params.thumbnailBlob) {
    remoteImagePath = await uploadPageThumbnail(
      params.userId,
      `math_${lectureSyncId}`,
      params.thumbnailBlob
    );
  }

  const lectureRow: MathLectureRow = {
    sync_id: lectureSyncId,
    user_id: params.userId,
    course_sync_id: params.courseSyncId,
    chapter: params.chapter.trim(),
    page_label: normalizePageLabel(params.pageLabel),
    remote_image_path: remoteImagePath,
    title_zh: params.titleZh.trim(),
    summary_zh: params.summaryZh.trim(),
    segments_json: JSON.stringify(params.segments),
    diagrams_json: JSON.stringify(params.diagrams ?? []),
    formulas_json: JSON.stringify(params.formulas),
    terms_json: JSON.stringify(params.terms),
    created_at: now,
    updated_at: now,
    deleted_at: null,
  };

  const { error: lectureError } = await supabase.from("math_lectures").insert(lectureRow);
  if (lectureError) throw new Error(`儲存講義失敗：${lectureError.message}`);

  const problemRows: MathProblemRow[] = params.selectedProblems
    .filter((p) => p.statementEnLatex.trim() || p.statementZhLatex.trim())
    .map((p, idx) => {
      const mcqOptions = Array.isArray(p.mcqOptions) ? p.mcqOptions : [];
      const problemType =
        normalizeProblemType(p.problemType) === "CONCEPT_MCQ" && mcqOptions.length >= 2
          ? "CONCEPT_MCQ"
          : "CALCULATION";
      return {
        sync_id: crypto.randomUUID(),
        user_id: params.userId,
        course_sync_id: params.courseSyncId,
        lecture_sync_id: lectureSyncId,
        source_problem_sync_id: null,
        problem_label: p.problemLabel.trim() || `題目 ${idx + 1}`,
        topic_tag: p.topicTag.trim(),
        difficulty: p.difficulty || "MEDIUM",
        problem_type: problemType,
        statement_en_latex: p.statementEnLatex.trim(),
        statement_zh_latex: p.statementZhLatex.trim(),
        mcq_options_json: JSON.stringify(mcqOptions),
        comparison_table_json: encodeComparisonTable(p.comparisonTable),
        hints_json: JSON.stringify(p.hintsZh ?? []),
        solution_steps_json: JSON.stringify(p.solutionSteps ?? []),
        final_answer_latex: p.finalAnswerLatex.trim(),
        common_mistakes_zh: p.commonMistakesZh.trim(),
        is_starred: false,
        wrong_count: 0,
        ease_factor: 2.5,
        interval_days: 0,
        repetitions: 0,
        next_review_at: now + idx,
        last_reviewed_at: null,
        mastery_state: "NEW",
        created_at: now + idx,
        updated_at: now + idx,
        deleted_at: null,
      };
    });

  if (problemRows.length > 0) {
    const { error: probError } = await supabase.from("math_problems").insert(problemRows);
    if (probError) throw new Error(`儲存題目失敗：${probError.message}`);
  }

  let addedTermCount = 0;
  if (params.selectedTerms && params.selectedTerms.length > 0) {
    const insertedTerms = await batchAddSubjectTermsRemote({
      userId: params.userId,
      courseSyncId: params.courseSyncId,
      lectureSyncId,
      subjectType,
      terms: params.selectedTerms,
    });
    addedTermCount = insertedTerms.length;
  }

  await supabase
    .from("math_courses")
    .update({ updated_at: now })
    .eq("sync_id", params.courseSyncId);

  return {
    lectureSyncId,
    addedProblemCount: problemRows.length,
    addedTermCount,
  };
}

export async function saveStandaloneMathProblemRemote(params: {
  userId: string;
  courseSyncId: string;
  lectureSyncId?: string | null;
  sourceProblemSyncId?: string | null;
  problem: ExtractedMathProblem;
}): Promise<MathProblemRow> {
  const now = Date.now();
  const mcqOptions = Array.isArray(params.problem.mcqOptions) ? params.problem.mcqOptions : [];
  const problemType =
    normalizeProblemType(params.problem.problemType) === "CONCEPT_MCQ" && mcqOptions.length >= 2
      ? "CONCEPT_MCQ"
      : "CALCULATION";

  const row: MathProblemRow = {
    sync_id: crypto.randomUUID(),
    user_id: params.userId,
    course_sync_id: params.courseSyncId,
    lecture_sync_id: params.lectureSyncId ?? null,
    source_problem_sync_id: params.sourceProblemSyncId ?? null,
    problem_label: params.problem.problemLabel.trim() || "AI 變題練習",
    topic_tag: params.problem.topicTag.trim(),
    difficulty: params.problem.difficulty || "MEDIUM",
    problem_type: problemType,
    statement_en_latex: params.problem.statementEnLatex.trim(),
    statement_zh_latex: params.problem.statementZhLatex.trim(),
    mcq_options_json: JSON.stringify(mcqOptions),
    comparison_table_json: encodeComparisonTable(params.problem.comparisonTable),
    hints_json: JSON.stringify(params.problem.hintsZh ?? []),
    solution_steps_json: JSON.stringify(params.problem.solutionSteps ?? []),
    final_answer_latex: params.problem.finalAnswerLatex.trim(),
    common_mistakes_zh: params.problem.commonMistakesZh.trim(),
    is_starred: false,
    wrong_count: 0,
    ease_factor: 2.5,
    interval_days: 0,
    repetitions: 0,
    next_review_at: now,
    last_reviewed_at: null,
    mastery_state: "NEW",
    created_at: now,
    updated_at: now,
    deleted_at: null,
  };

  const { error } = await supabase.from("math_problems").insert(row);
  if (error) throw new Error(`收藏題目失敗：${error.message}`);

  await supabase
    .from("math_courses")
    .update({ updated_at: now })
    .eq("sync_id", params.courseSyncId);

  return row;
}

export async function updateMathProblemRemote(
  syncId: string,
  patch: Partial<Pick<MathProblemRow, "is_starred" | "topic_tag" | "problem_label">>
): Promise<void> {
  const { error } = await supabase
    .from("math_problems")
    .update({ ...patch, updated_at: Date.now() })
    .eq("sync_id", syncId);
  if (error) throw new Error(`更新題目失敗：${error.message}`);
}

export async function softDeleteMathProblemRemote(syncId: string): Promise<void> {
  const now = Date.now();
  const { error } = await supabase
    .from("math_problems")
    .update({ deleted_at: now, updated_at: now })
    .eq("sync_id", syncId);
  if (error) throw new Error(`刪除題目失敗：${error.message}`);
}

export async function submitMathProblemReviewRemote(params: {
  userId: string;
  problem: MathProblemRow;
  rating: ReviewRating;
  hintsUsed: number;
  gradingVerdict?: string;
  errorSummaryZh?: string;
}): Promise<{ updatedProblem: MathProblemRow; schedule: SrsScheduleResult }> {
  const now = Date.now();
  const schedule = calculateNextSrs(params.problem, params.rating, now);
  const nextWrongCount =
    params.rating === "AGAIN"
      ? (params.problem.wrong_count || 0) + 1
      : params.problem.wrong_count || 0;

  const patch = {
    wrong_count: nextWrongCount,
    ease_factor: schedule.easeFactor,
    interval_days: schedule.intervalDays,
    repetitions: schedule.repetitions,
    next_review_at: schedule.nextReviewAt,
    last_reviewed_at: now,
    mastery_state: schedule.masteryState,
    updated_at: now,
  };

  const { error: probError } = await supabase
    .from("math_problems")
    .update(patch)
    .eq("sync_id", params.problem.sync_id)
    .eq("user_id", params.userId);
  if (probError) throw new Error(`更新複習排程失敗：${probError.message}`);

  const { error: logError } = await supabase.from("math_review_logs").insert({
    sync_id: crypto.randomUUID(),
    user_id: params.userId,
    problem_sync_id: params.problem.sync_id,
    rating: params.rating,
    hints_used: Math.max(0, Math.round(params.hintsUsed)),
    grading_verdict: (params.gradingVerdict ?? "").trim(),
    error_summary_zh: (params.errorSummaryZh ?? "").trim(),
    reviewed_at: now,
    updated_at: now,
    deleted_at: null,
  });
  if (logError) throw new Error(`寫入複習紀錄失敗：${logError.message}`);

  return {
    updatedProblem: { ...params.problem, ...patch },
    schedule,
  };
}
