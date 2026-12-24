import { calculateNextSrs, type ReviewRating, type SrsScheduleResult } from "./quizEngine";
import { supabase, uploadPageThumbnail } from "./supabase";
import type {
  ExtractedMathProblem,
  MathAcademicTerm,
  MathCourseRow,
  MathFormulaCard,
  MathLectureRow,
  MathProblemRow,
  MathSegment,
  MathSolutionStep,
} from "../types/mathModels";

export interface MathLibrarySnapshot {
  courses: MathCourseRow[];
  lectures: MathLectureRow[];
  problems: MathProblemRow[];
}

export function decodeMathSegments(jsonStr: string): MathSegment[] {
  try {
    const parsed = JSON.parse(jsonStr);
    return Array.isArray(parsed) ? (parsed as MathSegment[]) : [];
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

export function problemRowToExtracted(row: MathProblemRow): ExtractedMathProblem {
  return {
    problemLabel: row.problem_label,
    topicTag: row.topic_tag,
    difficulty: row.difficulty,
    statementEnLatex: row.statement_en_latex,
    statementZhLatex: row.statement_zh_latex,
    hintsZh: decodeMathHints(row.hints_json),
    solutionSteps: decodeMathSolutionSteps(row.solution_steps_json),
    finalAnswerLatex: row.final_answer_latex,
    commonMistakesZh: row.common_mistakes_zh,
  };
}

export async function fetchLatestMathUpdatedAt(userId: string): Promise<number> {
  const [courseRes, lectureRes, problemRes, logRes] = await Promise.all([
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
  ]);

  if (courseRes.error || lectureRes.error || problemRes.error || logRes.error) {
    return 0;
  }

  return Math.max(
    0,
    Number(courseRes.data?.[0]?.updated_at ?? 0),
    Number(lectureRes.data?.[0]?.updated_at ?? 0),
    Number(problemRes.data?.[0]?.updated_at ?? 0),
    Number(logRes.data?.[0]?.updated_at ?? 0)
  );
}

export async function fetchMathLibrary(userId: string): Promise<MathLibrarySnapshot> {
  const [coursesRes, lecturesRes, problemsRes] = await Promise.all([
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
  ]);

  if (coursesRes.error) throw new Error(coursesRes.error.message);
  if (lecturesRes.error) throw new Error(lecturesRes.error.message);
  if (problemsRes.error) throw new Error(problemsRes.error.message);

  return {
    courses: (coursesRes.data ?? []) as MathCourseRow[],
    lectures: (lecturesRes.data ?? []) as MathLectureRow[],
    problems: (problemsRes.data ?? []) as MathProblemRow[],
  };
}

export async function createMathCourseRemote(params: {
  userId: string;
  title: string;
  subtitle: string;
  coverColorHex: string;
}): Promise<MathCourseRow> {
  const now = Date.now();
  const row: MathCourseRow = {
    sync_id: crypto.randomUUID(),
    user_id: params.userId,
    title: params.title.trim(),
    subtitle: params.subtitle.trim(),
    cover_color_hex: params.coverColorHex,
    created_at: now,
    updated_at: now,
    deleted_at: null,
  };
  const { error } = await supabase.from("math_courses").insert(row);
  if (error) throw new Error(`建立數學課程失敗：${error.message}`);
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
  if (error) throw new Error(`更新數學課程失敗：${error.message}`);
}

export async function softDeleteMathCourseRemote(courseSyncId: string): Promise<void> {
  const now = Date.now();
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
  if (error) throw new Error(`刪除數學課程失敗：${error.message}`);
}

export async function softDeleteMathLectureRemote(lectureSyncId: string): Promise<void> {
  const now = Date.now();
  await supabase
    .from("math_problems")
    .update({ lecture_sync_id: null, updated_at: now })
    .eq("lecture_sync_id", lectureSyncId)
    .is("deleted_at", null);

  const { error } = await supabase
    .from("math_lectures")
    .update({ deleted_at: now, updated_at: now })
    .eq("sync_id", lectureSyncId);
  if (error) throw new Error(`刪除數學講義失敗：${error.message}`);
}

export async function saveAnalyzedMathLectureRemote(params: {
  userId: string;
  courseSyncId: string;
  chapter: string;
  pageLabel: string;
  thumbnailBlob: Blob | null;
  titleZh: string;
  summaryZh: string;
  segments: MathSegment[];
  formulas: MathFormulaCard[];
  terms: MathAcademicTerm[];
  selectedProblems: ExtractedMathProblem[];
}): Promise<{ lectureSyncId: string; addedProblemCount: number }> {
  const now = Date.now();
  const lectureSyncId = crypto.randomUUID();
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
    page_label: params.pageLabel.trim(),
    remote_image_path: remoteImagePath,
    title_zh: params.titleZh.trim(),
    summary_zh: params.summaryZh.trim(),
    segments_json: JSON.stringify(params.segments),
    formulas_json: JSON.stringify(params.formulas),
    terms_json: JSON.stringify(params.terms),
    created_at: now,
    updated_at: now,
    deleted_at: null,
  };

  const { error: lectureError } = await supabase.from("math_lectures").insert(lectureRow);
  if (lectureError) throw new Error(`儲存數學講義失敗：${lectureError.message}`);

  const problemRows: MathProblemRow[] = params.selectedProblems
    .filter((p) => p.statementEnLatex.trim() || p.statementZhLatex.trim())
    .map((p, idx) => ({
      sync_id: crypto.randomUUID(),
      user_id: params.userId,
      course_sync_id: params.courseSyncId,
      lecture_sync_id: lectureSyncId,
      source_problem_sync_id: null,
      problem_label: p.problemLabel.trim() || `題目 ${idx + 1}`,
      topic_tag: p.topicTag.trim(),
      difficulty: p.difficulty || "MEDIUM",
      statement_en_latex: p.statementEnLatex.trim(),
      statement_zh_latex: p.statementZhLatex.trim(),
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
    }));

  if (problemRows.length > 0) {
    const { error: probError } = await supabase.from("math_problems").insert(problemRows);
    if (probError) throw new Error(`儲存數學題目失敗：${probError.message}`);
  }

  await supabase
    .from("math_courses")
    .update({ updated_at: now })
    .eq("sync_id", params.courseSyncId);

  return { lectureSyncId, addedProblemCount: problemRows.length };
}

export async function saveStandaloneMathProblemRemote(params: {
  userId: string;
  courseSyncId: string;
  lectureSyncId?: string | null;
  sourceProblemSyncId?: string | null;
  problem: ExtractedMathProblem;
}): Promise<MathProblemRow> {
  const now = Date.now();
  const row: MathProblemRow = {
    sync_id: crypto.randomUUID(),
    user_id: params.userId,
    course_sync_id: params.courseSyncId,
    lecture_sync_id: params.lectureSyncId ?? null,
    source_problem_sync_id: params.sourceProblemSyncId ?? null,
    problem_label: params.problem.problemLabel.trim() || "AI 變題練習",
    topic_tag: params.problem.topicTag.trim(),
    difficulty: params.problem.difficulty || "MEDIUM",
    statement_en_latex: params.problem.statementEnLatex.trim(),
    statement_zh_latex: params.problem.statementZhLatex.trim(),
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
  if (error) throw new Error(`更新數學題目失敗：${error.message}`);
}

export async function softDeleteMathProblemRemote(syncId: string): Promise<void> {
  const now = Date.now();
  const { error } = await supabase
    .from("math_problems")
    .update({ deleted_at: now, updated_at: now })
    .eq("sync_id", syncId);
  if (error) throw new Error(`刪除數學題目失敗：${error.message}`);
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
  if (probError) throw new Error(`更新數學複習排程失敗：${probError.message}`);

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
  if (logError) throw new Error(`寫入數學複習紀錄失敗：${logError.message}`);

  return {
    updatedProblem: { ...params.problem, ...patch },
    schedule,
  };
}
