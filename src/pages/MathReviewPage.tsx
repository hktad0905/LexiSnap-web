import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  ArrowRight,
  BookMarked,
  BookOpenCheck,
  CheckCircle2,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trash2,
  Upload,
  Volume2,
  X,
} from "lucide-react";
import { CommTermQuizView, type CommTermQuizScope } from "../components/CommTermQuizView";
import {
  MathProblemWorkbench,
  type MathProblemRatingPayload,
} from "../components/MathProblemWorkbench";
import { MathText } from "../components/MathText";
import { problemRowToExtracted } from "../lib/mathSyncService";
import type { ReviewRating, SrsScheduleResult } from "../lib/quizEngine";
import { speakEnglish } from "../lib/tts";
import {
  MATH_MASTERY_LABELS,
  normalizeProblemType,
  normalizeSubjectType,
  SUBJECT_META,
  type ExtractedMathProblem,
  type MathCourseRow,
  type MathProblemRow,
  type SubjectTermRow,
  type SubjectType,
} from "../types/mathModels";

type MathReviewMode = "DUE" | "WRONG" | "ALL";
type ProblemTypeFilter = "ALL" | "CONCEPT_MCQ" | "CALCULATION";
type ReviewSection = "problems" | "terms";
type TermViewMode = "quiz" | "library";
type TermLibraryFilter = "ALL" | "DUE" | "WRONG" | "STARRED";

interface RoundFeedback {
  rating: ReviewRating;
  nextReviewLabelZh: string;
  willRetryAtEnd: boolean;
}

interface MathReviewPageProps {
  subjectType: SubjectType;
  courses: MathCourseRow[];
  problems: MathProblemRow[];
  terms: SubjectTermRow[];
  embedded?: boolean;
  compactControls?: boolean;
  forcedSection?: ReviewSection;
  initialTermViewMode?: TermViewMode;
  onToggleStar: (problem: MathProblemRow) => Promise<void>;
  onToggleTermStar?: (term: SubjectTermRow) => Promise<void>;
  onDeleteTerm?: (termSyncId: string) => Promise<void>;
  onSaveVariant: (
    courseSyncId: string,
    sourceProblemSyncId: string,
    variant: ExtractedMathProblem
  ) => Promise<void>;
  onSubmitReview: (
    problem: MathProblemRow,
    payload: MathProblemRatingPayload
  ) => Promise<{ updatedProblem: MathProblemRow; schedule: SrsScheduleResult }>;
  onSubmitTermReview: (
    term: SubjectTermRow,
    rating: ReviewRating
  ) => Promise<{ updatedTerm: SubjectTermRow; schedule: SrsScheduleResult }>;
}

const MODE_OPTIONS: Array<{ value: MathReviewMode; label: string }> = [
  { value: "DUE", label: "今日待複習" },
  { value: "WRONG", label: "錯題專攻" },
  { value: "ALL", label: "全部自由練習" },
];

const PROBLEM_TYPE_OPTIONS: Array<{ value: ProblemTypeFilter; label: string }> = [
  { value: "ALL", label: "全部混合" },
  { value: "CONCEPT_MCQ", label: "觀念選擇題" },
  { value: "CALCULATION", label: "工程計算題" },
];

function parseMode(raw: string | null): MathReviewMode {
  if (raw === "WRONG" || raw === "ALL" || raw === "DUE") return raw;
  return "DUE";
}

function parseProblemTypeFilter(raw: string | null): ProblemTypeFilter {
  if (raw === "CONCEPT_MCQ" || raw === "CALCULATION" || raw === "ALL") return raw;
  return "ALL";
}

function parseSection(raw: string | null, isComm: boolean): ReviewSection {
  if (isComm && raw === "terms") return "terms";
  return "problems";
}

export const MathReviewPage: React.FC<MathReviewPageProps> = ({
  subjectType,
  courses,
  problems,
  terms,
  embedded = false,
  compactControls = false,
  forcedSection,
  initialTermViewMode = "quiz",
  onToggleStar,
  onToggleTermStar,
  onDeleteTerm,
  onSaveVariant,
  onSubmitReview,
  onSubmitTermReview,
}) => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const meta = SUBJECT_META[subjectType];
  const isComm = subjectType === "COMM";
  const librarySubject = isComm ? "comm" : "math";

  const subjectCourses = useMemo(
    () => courses.filter((c) => normalizeSubjectType(c.subject_type) === subjectType),
    [courses, subjectType]
  );

  const courseIdSet = useMemo(
    () => new Set(subjectCourses.map((c) => c.sync_id)),
    [subjectCourses]
  );

  const subjectProblems = useMemo(
    () => problems.filter((p) => courseIdSet.has(p.course_sync_id)),
    [problems, courseIdSet]
  );

  const subjectTerms = useMemo(
    () =>
      terms.filter(
        (t) =>
          normalizeSubjectType(t.subject_type) === subjectType &&
          courseIdSet.has(t.course_sync_id)
      ),
    [terms, subjectType, courseIdSet]
  );

  const [section, setSection] = useState<ReviewSection>(() =>
    forcedSection ?? parseSection(searchParams.get("tab"), isComm)
  );
  const [termViewMode, setTermViewMode] = useState<TermViewMode>(initialTermViewMode);
  const [showFilterPopover, setShowFilterPopover] = useState(false);
  const [termLibraryFilter, setTermLibraryFilter] = useState<TermLibraryFilter>("ALL");
  const [termLibraryQuery, setTermLibraryQuery] = useState("");
  const [selectedCourseId, setSelectedCourseId] = useState<string>(
    () => searchParams.get("courseId") || "ALL"
  );
  const [mode, setMode] = useState<MathReviewMode>(() => parseMode(searchParams.get("mode")));
  const [problemTypeFilter, setProblemTypeFilter] = useState<ProblemTypeFilter>(() =>
    parseProblemTypeFilter(searchParams.get("ptype"))
  );

  const [queue, setQueue] = useState<MathProblemRow[]>([]);
  const [attemptIndex, setAttemptIndex] = useState(0);
  const [completedCount, setCompletedCount] = useState(0);
  const [masteredCount, setMasteredCount] = useState(0);
  const [requeuedCount, setRequeuedCount] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<RoundFeedback | null>(null);
  const [isSessionFinished, setIsSessionFinished] = useState(false);
  const [hasInitialized, setHasInitialized] = useState(false);

  // 保存本題作答前的原始資料列，讓 CONCEPT_MCQ 手動調整 SM-2 評分時不會重複累計次數
  const attemptBaseRowRef = useRef<MathProblemRow | null>(null);

  const courseMap = useMemo(
    () => new Map(subjectCourses.map((c) => [c.sync_id, c])),
    [subjectCourses]
  );

  const scopedByCourseProblems = useMemo(
    () =>
      selectedCourseId === "ALL"
        ? subjectProblems
        : subjectProblems.filter((p) => p.course_sync_id === selectedCourseId),
    [subjectProblems, selectedCourseId]
  );

  const scopedProblems = useMemo(() => {
    if (problemTypeFilter === "ALL") return scopedByCourseProblems;
    return scopedByCourseProblems.filter(
      (p) => normalizeProblemType(p.problem_type) === problemTypeFilter
    );
  }, [scopedByCourseProblems, problemTypeFilter]);

  const startSession = useCallback(
    (
      courseFilter: string,
      targetMode: MathReviewMode,
      targetProblemType: ProblemTypeFilter
    ) => {
      const now = Date.now();
      let inScope =
        courseFilter === "ALL"
          ? subjectProblems
          : subjectProblems.filter((p) => p.course_sync_id === courseFilter);

      if (targetProblemType !== "ALL") {
        inScope = inScope.filter(
          (p) => normalizeProblemType(p.problem_type) === targetProblemType
        );
      }

      let list: MathProblemRow[];
      if (targetMode === "DUE") {
        list = inScope
          .filter((p) => p.next_review_at <= now)
          .sort((a, b) => a.next_review_at - b.next_review_at);
      } else if (targetMode === "WRONG") {
        list = inScope
          .filter((p) => p.wrong_count > 0)
          .sort((a, b) => b.wrong_count - a.wrong_count || a.next_review_at - b.next_review_at);
      } else {
        list = [...inScope].sort(() => Math.random() - 0.5);
      }

      attemptBaseRowRef.current = null;
      setQueue(list);
      setAttemptIndex(0);
      setCompletedCount(0);
      setMasteredCount(0);
      setRequeuedCount(0);
      setFeedback(null);
      setIsSessionFinished(false);
      setHasInitialized(subjectProblems.length > 0);
    },
    [subjectProblems]
  );

  // 切換學科（例如從微積分切換到通訊導論）時重新初始化
  useEffect(() => {
    const qSection = forcedSection ?? parseSection(searchParams.get("tab"), isComm);
    const qCourse = searchParams.get("courseId") || "ALL";
    const safeCourse =
      qCourse === "ALL" || courseIdSet.size === 0 || courseIdSet.has(qCourse)
        ? qCourse
        : "ALL";
    const qMode = parseMode(searchParams.get("mode"));
    const qPtype = parseProblemTypeFilter(searchParams.get("ptype"));
    setSection(qSection);
    setSelectedCourseId(safeCourse);
    setMode(qMode);
    setProblemTypeFilter(qPtype);
    startSession(safeCourse, qMode, qPtype);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subjectType, forcedSection]);

  useEffect(() => {
    if (!hasInitialized && subjectProblems.length > 0) {
      startSession(selectedCourseId, mode, problemTypeFilter);
    }
  }, [
    hasInitialized,
    subjectProblems.length,
    selectedCourseId,
    mode,
    problemTypeFilter,
    startSession,
  ]);

  // 同步外部 query 參數變動
  useEffect(() => {
    const qSection = forcedSection ?? parseSection(searchParams.get("tab"), isComm);
    const qCourse = searchParams.get("courseId") || "ALL";
    const safeCourse =
      qCourse === "ALL" || courseIdSet.size === 0 || courseIdSet.has(qCourse)
        ? qCourse
        : "ALL";
    const qMode = parseMode(searchParams.get("mode"));
    const qPtype = parseProblemTypeFilter(searchParams.get("ptype"));
    if (
      qSection !== section ||
      safeCourse !== selectedCourseId ||
      qMode !== mode ||
      qPtype !== problemTypeFilter
    ) {
      setSection(qSection);
      setSelectedCourseId(safeCourse);
      setMode(qMode);
      setProblemTypeFilter(qPtype);
      startSession(safeCourse, qMode, qPtype);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, isComm, forcedSection]);

  const syncSearchParams = (
    nextSection: ReviewSection,
    nextCourse: string,
    nextMode: MathReviewMode,
    nextPtype: ProblemTypeFilter
  ) => {
    const next = new URLSearchParams(searchParams);
    next.set("mode", nextMode);
    if (embedded) {
      next.set("subject", librarySubject);
      next.set("tab", isComm && nextSection === "terms" ? "terms" : "problems");
    } else if (isComm && nextSection === "terms") {
      next.set("tab", "terms");
    } else {
      next.delete("tab");
    }
    if (nextCourse !== "ALL") {
      next.set("courseId", nextCourse);
    } else {
      next.delete("courseId");
    }
    if (nextPtype !== "ALL") {
      next.set("ptype", nextPtype);
    } else {
      next.delete("ptype");
    }
    setSearchParams(next, { replace: true });
  };

  const updateFilterAndRestart = (
    nextCourse: string,
    nextMode: MathReviewMode,
    nextPtype: ProblemTypeFilter = problemTypeFilter
  ) => {
    setSelectedCourseId(nextCourse);
    setMode(nextMode);
    setProblemTypeFilter(nextPtype);
    syncSearchParams(section, nextCourse, nextMode, nextPtype);
    startSession(nextCourse, nextMode, nextPtype);
  };

  const handleSwitchSection = (nextSection: ReviewSection) => {
    setSection(nextSection);
    syncSearchParams(nextSection, selectedCourseId, mode, problemTypeFilter);
  };

  const currentProblem = queue[0] ?? null;
  const latestCurrentRow = useMemo(() => {
    if (!currentProblem) return null;
    return subjectProblems.find((p) => p.sync_id === currentProblem.sync_id) ?? currentProblem;
  }, [currentProblem, subjectProblems]);

  const currentExtracted = useMemo(
    () => (latestCurrentRow ? problemRowToExtracted(latestCurrentRow) : null),
    [latestCurrentRow]
  );

  const isCurrentMcq = Boolean(
    currentExtracted &&
      normalizeProblemType(currentExtracted.problemType) === "CONCEPT_MCQ" &&
      (currentExtracted.mcqOptions?.length ?? 0) >= 2
  );

  const handleRateCurrent = async (payload: MathProblemRatingPayload) => {
    if (!latestCurrentRow || submitting) return;
    if (feedback && !isCurrentMcq) return;

    setSubmitting(true);
    try {
      const isAdjustment = Boolean(feedback);
      const baseRow =
        isAdjustment && attemptBaseRowRef.current
          ? attemptBaseRowRef.current
          : latestCurrentRow;

      if (!isAdjustment) {
        attemptBaseRowRef.current = latestCurrentRow;
      }

      const { updatedProblem, schedule } = await onSubmitReview(baseRow, payload);

      if (!isAdjustment) {
        setCompletedCount((c) => c + 1);
        if (payload.rating === "GOOD" || payload.rating === "EASY") {
          setMasteredCount((c) => c + 1);
        }
        if (payload.rating === "AGAIN") {
          setRequeuedCount((c) => c + 1);
        }
      } else if (feedback) {
        const prevGood = feedback.rating === "GOOD" || feedback.rating === "EASY";
        const nextGood = payload.rating === "GOOD" || payload.rating === "EASY";
        if (prevGood !== nextGood) {
          setMasteredCount((c) => Math.max(0, c + (nextGood ? 1 : -1)));
        }
        const prevAgain = feedback.rating === "AGAIN";
        const nextAgain = payload.rating === "AGAIN";
        if (prevAgain !== nextAgain) {
          setRequeuedCount((c) => Math.max(0, c + (nextAgain ? 1 : -1)));
        }
      }

      setQueue((prev) => (prev.length > 0 ? [updatedProblem, ...prev.slice(1)] : prev));
      setFeedback({
        rating: payload.rating,
        nextReviewLabelZh: schedule.intervalLabelZh,
        willRetryAtEnd: payload.rating === "AGAIN",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleNext = useCallback(() => {
    if (!feedback || queue.length === 0) return;
    const current = queue[0];
    const remaining = queue.slice(1);
    if (feedback.willRetryAtEnd) {
      remaining.push(current);
    }
    attemptBaseRowRef.current = null;
    setQueue(remaining);
    setAttemptIndex((i) => i + 1);
    setFeedback(null);
    if (remaining.length === 0) {
      setIsSessionFinished(true);
    }
  }, [feedback, queue]);

  // 鍵盤 Enter 快速進下一題（題目複習已評分時）
  useEffect(() => {
    if (section !== "problems" || !feedback) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const targetTag = (e.target as HTMLElement | null)?.tagName;
      if (targetTag === "INPUT" || targetTag === "TEXTAREA" || targetTag === "SELECT") return;
      if (e.key === "Enter") {
        e.preventDefault();
        handleNext();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [section, feedback, handleNext]);

  const scopedCommTerms = useMemo(
    () =>
      selectedCourseId === "ALL"
        ? subjectTerms
        : subjectTerms.filter((t) => t.course_sync_id === selectedCourseId),
    [subjectTerms, selectedCourseId]
  );

  const filteredCommTerms = useMemo(() => {
    const ts = Date.now();
    const q = termLibraryQuery.trim().toLowerCase();
    return scopedCommTerms.filter((t) => {
      if (termLibraryFilter === "DUE" && t.next_review_at > ts) return false;
      if (termLibraryFilter === "WRONG" && t.wrong_count <= 0) return false;
      if (termLibraryFilter === "STARRED" && !t.is_starred) return false;
      if (!q) return true;
      const courseName = (courseMap.get(t.course_sync_id)?.title ?? "").toLowerCase();
      return (
        t.acronym.toLowerCase().includes(q) ||
        t.term_en.toLowerCase().includes(q) ||
        t.term_zh.toLowerCase().includes(q) ||
        t.system_role_zh.toLowerCase().includes(q) ||
        courseName.includes(q)
      );
    });
  }, [scopedCommTerms, termLibraryFilter, termLibraryQuery, courseMap]);

  const now = Date.now();
  const dueProblemTotal = subjectProblems.filter((p) => p.next_review_at <= now).length;
  const dueTermTotal = subjectTerms.filter((t) => t.next_review_at <= now).length;
  const totalInRun = Math.max(1, completedCount + queue.length);
  const progressPct = Math.round((completedCount / totalInRun) * 100);
  const passRate = completedCount > 0 ? Math.round((masteredCount / completedCount) * 100) : 100;
  const wrongInScope = scopedProblems.filter((p) => p.wrong_count > 0).length;
  const mcqCountInCourse = scopedByCourseProblems.filter(
    (p) => normalizeProblemType(p.problem_type) === "CONCEPT_MCQ"
  ).length;
  const calcCountInCourse = scopedByCourseProblems.filter(
    (p) => normalizeProblemType(p.problem_type) === "CALCULATION"
  ).length;

  const commTermLibCounts = useMemo(() => {
    const ts = Date.now();
    return {
      ALL: scopedCommTerms.length,
      DUE: scopedCommTerms.filter((t) => t.next_review_at <= ts).length,
      WRONG: scopedCommTerms.filter((t) => t.wrong_count > 0).length,
      STARRED: scopedCommTerms.filter((t) => t.is_starred).length,
    };
  }, [scopedCommTerms]);

  return (
    <div>
      {!embedded && (
        <div className="page-header">
          <div>
            <h2 className="page-title">{meta.reviewTitle}</h2>
            <p className="page-subtitle">{meta.reviewSubtitle}</p>
          </div>
          {section === "problems" && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => startSession(selectedCourseId, mode, problemTypeFilter)}
            >
              <RefreshCw size={15} /> 重新載入本輪題目
            </button>
          )}
        </div>
      )}

      {/* 通訊導論專屬：獨立頁面模式下的題目複習 vs 縮寫術語切換（內嵌 StudyCenterPage 時由上層次分頁控制） */}
      {isComm && !forcedSection && (
        <div className="subject-tab-bar" style={{ marginBottom: 18 }}>
          <button
            type="button"
            className={`subject-tab-btn ${section === "problems" ? "active" : ""}`}
            onClick={() => handleSwitchSection("problems")}
          >
            <BookOpenCheck size={17} />
            <span>題目複習（觀念選擇／工程計算）</span>
            {dueProblemTotal > 0 && <span className="badge badge-cefr">{dueProblemTotal}</span>}
          </button>
          <button
            type="button"
            className={`subject-tab-btn ${section === "terms" ? "active" : ""}`}
            onClick={() => handleSwitchSection("terms")}
          >
            <Sparkles size={17} />
            <span>縮寫術語庫與測驗</span>
            {dueTermTotal > 0 && <span className="badge badge-cefr">{dueTermTotal}</span>}
          </button>
        </div>
      )}

      {isComm && section === "terms" ? (
        <div style={{ display: "grid", gap: 16 }}>
          <div className="badge-row">
            <button
              type="button"
              className={`chip ${termViewMode === "quiz" ? "active" : ""}`}
              onClick={() => setTermViewMode("quiz")}
            >
              <Sparkles size={14} style={{ marginRight: 5, verticalAlign: "-2px" }} />
              縮寫術語測驗{dueTermTotal > 0 ? `（${dueTermTotal} 待複習）` : ""}
            </button>
            <button
              type="button"
              className={`chip ${termViewMode === "library" ? "active" : ""}`}
              onClick={() => setTermViewMode("library")}
            >
              <BookMarked size={14} style={{ marginRight: 5, verticalAlign: "-2px" }} />
              全部通訊縮寫術語庫（{subjectTerms.length}）
            </button>
          </div>

          {termViewMode === "quiz" ? (
            <CommTermQuizView
              courses={subjectCourses}
              terms={subjectTerms}
              initialCourseId={selectedCourseId}
              initialScope={mode as CommTermQuizScope}
              onCourseChange={(nextCourse) => {
                setSelectedCourseId(nextCourse);
                syncSearchParams("terms", nextCourse, mode, problemTypeFilter);
              }}
              onScopeChange={(nextScope) => {
                setMode(nextScope);
                syncSearchParams("terms", selectedCourseId, nextScope, problemTypeFilter);
              }}
              onSubmitTermReview={onSubmitTermReview}
              onNavigateToUpload={() => navigate("/scan?target=COMM")}
            />
          ) : (
            <div style={{ display: "grid", gap: 14 }}>
              <div className="card" style={{ display: "grid", gap: 12 }}>
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                  <div style={{ position: "relative", flex: "1 1 260px" }}>
                    <Search
                      size={16}
                      style={{
                        position: "absolute",
                        left: 12,
                        top: "50%",
                        transform: "translateY(-50%)",
                        color: "var(--text-muted)",
                      }}
                    />
                    <input
                      className="input"
                      value={termLibraryQuery}
                      onChange={(e) => setTermLibraryQuery(e.target.value)}
                      placeholder="搜尋縮寫（如 DSB-SC / AWGN）、英文全稱、中文譯名或課程..."
                      style={{ paddingLeft: 36 }}
                    />
                  </div>
                  {subjectCourses.length > 0 && (
                    <select
                      className="select"
                      value={selectedCourseId}
                      onChange={(e) => {
                        setSelectedCourseId(e.target.value);
                        syncSearchParams("terms", e.target.value, mode, problemTypeFilter);
                      }}
                      style={{ width: "auto", minWidth: 180 }}
                    >
                      <option value="ALL">全部通訊課程（{subjectTerms.length}）</option>
                      {subjectCourses.map((c) => (
                        <option key={c.sync_id} value={c.sync_id}>
                          {c.title}
                        </option>
                      ))}
                    </select>
                  )}
                  {scopedCommTerms.length > 0 && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => setTermViewMode("quiz")}
                    >
                      <Sparkles size={15} /> 切換術語測驗
                    </button>
                  )}
                </div>

                <div className="badge-row">
                  {(
                    [
                      { id: "ALL", label: `全部（${commTermLibCounts.ALL}）` },
                      { id: "DUE", label: `待複習（${commTermLibCounts.DUE}）` },
                      { id: "WRONG", label: `錯題（${commTermLibCounts.WRONG}）` },
                      { id: "STARRED", label: `星號收藏（${commTermLibCounts.STARRED}）` },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      className={`chip ${termLibraryFilter === f.id ? "active" : ""}`}
                      onClick={() => setTermLibraryFilter(f.id)}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {filteredCommTerms.length === 0 ? (
                <div
                  className="card"
                  style={{ textAlign: "center", padding: 36, color: "var(--text-muted)" }}
                >
                  {subjectTerms.length === 0 ? (
                    <div style={{ display: "grid", gap: 12, justifyItems: "center" }}>
                      <span>
                        尚未收錄任何通訊縮寫術語卡。匯入通訊導論講義後勾選縮寫即可自動建立卡庫！
                      </span>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => navigate("/scan?target=COMM")}
                      >
                        <Upload size={16} /> 前往掃描與翻譯通訊講義
                      </button>
                    </div>
                  ) : (
                    "目前篩選條件下沒有符合的通訊縮寫術語。"
                  )}
                </div>
              ) : (
                <div style={{ display: "grid", gap: 12 }}>
                  {filteredCommTerms.map((term) => (
                    <div key={term.sync_id} className="card" style={{ display: "grid", gap: 8 }}>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "flex-start",
                          justifyContent: "space-between",
                          gap: 10,
                        }}
                      >
                        <div className="badge-row">
                          {term.acronym && (
                            <span className="badge comm-acronym-badge">{term.acronym}</span>
                          )}
                          <strong style={{ fontSize: "1.05rem" }}>{term.term_en}</strong>
                          {term.term_zh && (
                            <span className="badge badge-mastered">{term.term_zh}</span>
                          )}
                          <span
                            className={`badge ${
                              term.mastery_state === "MASTERED"
                                ? "badge-mastered"
                                : term.mastery_state === "LEARNING"
                                  ? "badge-learning"
                                  : "badge-new"
                            }`}
                          >
                            {MATH_MASTERY_LABELS[term.mastery_state]}
                          </span>
                          {term.wrong_count > 0 && (
                            <span className="badge badge-danger-soft">
                              錯 {term.wrong_count} 次
                            </span>
                          )}
                        </div>

                        <div style={{ display: "flex", gap: 4, flexShrink: 0 }}>
                          <button
                            type="button"
                            className="icon-btn"
                            title="朗讀英文術語"
                            onClick={() => speakEnglish(term.term_en)}
                          >
                            <Volume2 size={16} />
                          </button>
                          {onToggleTermStar && (
                            <button
                              type="button"
                              className="icon-btn"
                              title={term.is_starred ? "取消星號收藏" : "加入星號收藏"}
                              onClick={() => void onToggleTermStar(term)}
                            >
                              <Star
                                size={17}
                                fill={term.is_starred ? "var(--secondary)" : "none"}
                                color={term.is_starred ? "var(--secondary)" : "currentColor"}
                              />
                            </button>
                          )}
                          {onDeleteTerm && (
                            <button
                              type="button"
                              className="icon-btn"
                              title="刪除術語卡"
                              onClick={async () => {
                                if (
                                  !window.confirm(
                                    `確定刪除縮寫術語「${term.acronym || term.term_en}」？`
                                  )
                                ) {
                                  return;
                                }
                                await onDeleteTerm(term.sync_id);
                              }}
                            >
                              <Trash2 size={16} />
                            </button>
                          )}
                        </div>
                      </div>

                      {term.system_role_zh && (
                        <div className="comm-role-box">
                          <MathText text={term.system_role_zh} />
                        </div>
                      )}

                      <div style={{ fontSize: "0.8rem", color: "var(--primary)", fontWeight: 600 }}>
                        課程：{courseMap.get(term.course_sync_id)?.title ?? "通訊導論課程"}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <>
          {/* 篩選列：極簡專注模式收進單列摘要＋右上角篩選浮層 */}
          {compactControls ? (
            <div className="study-focus-controls">
              <div className="study-focus-summary">
                <span className="study-focus-pill">
                  {MODE_OPTIONS.find((o) => o.value === mode)?.label ?? "今日待複習"}
                </span>
                <span className="study-focus-dot" aria-hidden="true">
                  ·
                </span>
                <span className="study-focus-pill">
                  {selectedCourseId === "ALL"
                    ? `全部${meta.shortTitle}課程（${subjectProblems.length}）`
                    : courseMap.get(selectedCourseId)?.title ?? "指定課程"}
                </span>
                {isComm && problemTypeFilter !== "ALL" && (
                  <>
                    <span className="study-focus-dot" aria-hidden="true">
                      ·
                    </span>
                    <span className="study-focus-pill">
                      {PROBLEM_TYPE_OPTIONS.find((o) => o.value === problemTypeFilter)?.label}
                    </span>
                  </>
                )}
              </div>

              <div className="study-focus-actions">
                <button
                  type="button"
                  className={`btn btn-outline study-filter-trigger ${showFilterPopover ? "active" : ""}`}
                  onClick={() => setShowFilterPopover((v) => !v)}
                >
                  <SlidersHorizontal size={14} />
                  篩選／模式
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  title="重新載入本輪題目"
                  onClick={() => startSession(selectedCourseId, mode, problemTypeFilter)}
                >
                  <RefreshCw size={15} />
                </button>
              </div>

              {showFilterPopover && (
                <div className="study-filter-popover" role="region" aria-label="複習篩選與模式">
                  <div className="study-filter-popover-head">
                    <strong>複習篩選與模式</strong>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label="關閉篩選設定"
                      onClick={() => setShowFilterPopover(false)}
                    >
                      <X size={16} />
                    </button>
                  </div>

                  <div className="study-filter-group">
                    <span className="study-filter-label">複習模式</span>
                    <div className="badge-row">
                      {MODE_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          className={`chip ${mode === opt.value ? "active" : ""}`}
                          onClick={() => updateFilterAndRestart(selectedCourseId, opt.value)}
                        >
                          {opt.label}
                          {opt.value === "WRONG" && wrongInScope > 0 ? `（${wrongInScope}）` : ""}
                        </button>
                      ))}
                    </div>
                  </div>

                  {isComm && (
                    <div className="study-filter-group">
                      <span className="study-filter-label">題型篩選</span>
                      <div className="badge-row">
                        {PROBLEM_TYPE_OPTIONS.map((opt) => {
                          const count =
                            opt.value === "ALL"
                              ? scopedByCourseProblems.length
                              : opt.value === "CONCEPT_MCQ"
                                ? mcqCountInCourse
                                : calcCountInCourse;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              className={`chip ${problemTypeFilter === opt.value ? "active" : ""}`}
                              onClick={() =>
                                updateFilterAndRestart(selectedCourseId, mode, opt.value)
                              }
                            >
                              {opt.label}（{count}）
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="study-filter-group">
                    <span className="study-filter-label">課程範圍</span>
                    <div className="badge-row">
                      <button
                        type="button"
                        className={`chip ${selectedCourseId === "ALL" ? "active" : ""}`}
                        onClick={() => updateFilterAndRestart("ALL", mode)}
                      >
                        全部{meta.shortTitle}課程（{subjectProblems.length}）
                      </button>
                      {subjectCourses.map((c) => (
                        <button
                          key={c.sync_id}
                          type="button"
                          className={`chip ${selectedCourseId === c.sync_id ? "active" : ""}`}
                          onClick={() => updateFilterAndRestart(c.sync_id, mode)}
                        >
                          {c.title}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="card" style={{ marginBottom: 18, display: "grid", gap: 12 }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                  flexWrap: "wrap",
                }}
              >
                <div className="badge-row">
                  <span
                    style={{
                      fontSize: "0.84rem",
                      fontWeight: 700,
                      color: "var(--text-muted)",
                      marginRight: 4,
                    }}
                  >
                    複習模式：
                  </span>
                  {MODE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      className={`chip ${mode === opt.value ? "active" : ""}`}
                      onClick={() => updateFilterAndRestart(selectedCourseId, opt.value)}
                    >
                      {opt.label}
                      {opt.value === "WRONG" && wrongInScope > 0 ? `（${wrongInScope}）` : ""}
                    </button>
                  ))}
                </div>
                {embedded && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    style={{ padding: "6px 12px", fontSize: "0.84rem" }}
                    onClick={() => startSession(selectedCourseId, mode, problemTypeFilter)}
                  >
                    <RefreshCw size={14} /> 重新載入本輪題目
                  </button>
                )}
              </div>

              {isComm && (
                <div className="badge-row">
                  <span
                    style={{
                      fontSize: "0.84rem",
                      fontWeight: 700,
                      color: "var(--text-muted)",
                      marginRight: 4,
                    }}
                  >
                    題型篩選：
                  </span>
                  {PROBLEM_TYPE_OPTIONS.map((opt) => {
                    const count =
                      opt.value === "ALL"
                        ? scopedByCourseProblems.length
                        : opt.value === "CONCEPT_MCQ"
                          ? mcqCountInCourse
                          : calcCountInCourse;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        className={`chip ${problemTypeFilter === opt.value ? "active" : ""}`}
                        onClick={() => updateFilterAndRestart(selectedCourseId, mode, opt.value)}
                      >
                        {opt.label}（{count}）
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="badge-row">
                <span
                  style={{
                    fontSize: "0.84rem",
                    fontWeight: 700,
                    color: "var(--text-muted)",
                    marginRight: 4,
                  }}
                >
                  課程範圍：
                </span>
                <button
                  type="button"
                  className={`chip ${selectedCourseId === "ALL" ? "active" : ""}`}
                  onClick={() => updateFilterAndRestart("ALL", mode)}
                >
                  全部{meta.shortTitle}課程（{subjectProblems.length}）
                </button>
                {subjectCourses.map((c) => (
                  <button
                    key={c.sync_id}
                    type="button"
                    className={`chip ${selectedCourseId === c.sync_id ? "active" : ""}`}
                    onClick={() => updateFilterAndRestart(c.sync_id, mode)}
                  >
                    {c.title}
                  </button>
                ))}
              </div>
            </div>
          )}

          {isSessionFinished ? (
            <div
              className="card"
              style={{
                textAlign: "center",
                padding: "48px 24px",
                maxWidth: 640,
                margin: "0 auto",
              }}
            >
              <CheckCircle2 size={56} color="var(--primary)" />
              <h3 style={{ margin: "14px 0 8px", fontSize: "1.45rem" }}>
                本輪{meta.shortTitle}複習完成！
              </h3>
              <p style={{ color: "var(--text-muted)", marginBottom: 22 }}>
                共完成 <strong>{completedCount}</strong> 次作答，獨立答對／熟練率{" "}
                <strong>{passRate}%</strong>
                {requeuedCount > 0 ? `，另有 ${requeuedCount} 次錯題重練已完成加強` : ""}
                。所有進度已即時同步回雲端與手機端。
              </p>
              <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
                {wrongInScope > 0 && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => updateFilterAndRestart(selectedCourseId, "WRONG")}
                  >
                    <AlertCircle size={16} /> 繼續錯題專攻（{wrongInScope}）
                  </button>
                )}
                {scopedProblems.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => updateFilterAndRestart(selectedCourseId, "ALL")}
                  >
                    <BookOpenCheck size={16} /> 全部自由練習（{scopedProblems.length}）
                  </button>
                )}
                {isComm && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => handleSwitchSection("terms")}
                  >
                    <Sparkles size={16} /> 切換縮寫術語測驗
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => navigate(`/?subject=${librarySubject}`)}
                >
                  返回{meta.shortTitle}書庫
                </button>
              </div>
            </div>
          ) : !latestCurrentRow || !currentExtracted ? (
            <div
              className="card"
              style={{
                textAlign: "center",
                padding: "48px 24px",
                maxWidth: 640,
                margin: "0 auto",
              }}
            >
              <CheckCircle2 size={52} color="var(--primary)" />
              <h3 style={{ margin: "14px 0 8px", fontSize: "1.3rem" }}>
                {mode === "DUE"
                  ? `今日到期的${meta.shortTitle}題目已全部複習完成`
                  : mode === "WRONG"
                    ? "目前此範圍沒有未消化的錯題"
                    : `此範圍尚未收錄${meta.shortTitle}題目`}
              </h3>
              <p style={{ color: "var(--text-muted)", marginBottom: 22 }}>
                {scopedProblems.length > 0
                  ? "你可以切換為「全部自由練習」多練幾題，或前往匯入新的講義與習題！"
                  : isComm
                    ? "請先上傳通訊導論原文講義照片或 PDF，AI 會自動拆解方塊圖並設計觀念比較選擇題與工程計算題！"
                    : "請先上傳英文數學講義照片或 PDF，AI 會自動擷取例題與分步詳解。"}
              </p>
              <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
                {scopedProblems.length > 0 ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => updateFilterAndRestart(selectedCourseId, "ALL")}
                  >
                    <BookOpenCheck size={16} /> 開啟全部自由練習（{scopedProblems.length} 題）
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => navigate(`/scan?target=${subjectType}`)}
                  >
                    <Upload size={16} /> 前往掃描與翻譯{meta.shortTitle}講義
                  </button>
                )}
                {isComm && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => handleSwitchSection("terms")}
                  >
                    <Sparkles size={16} /> 去做縮寫術語測驗
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div style={{ maxWidth: 880, margin: "0 auto", display: "grid", gap: 16 }}>
              {/* 進度條 */}
              <div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: "0.86rem",
                    marginBottom: 6,
                  }}
                >
                  <strong style={{ color: "var(--primary)" }}>
                    {MODE_OPTIONS.find((m) => m.value === mode)?.label} ・ 剩餘 {queue.length} 題
                  </strong>
                  <span style={{ color: "var(--text-muted)" }}>
                    本輪已完成 {completedCount} 次作答（熟練 {masteredCount} 次）
                  </span>
                </div>
                <div
                  style={{
                    height: 7,
                    borderRadius: 99,
                    background: "var(--surface-variant)",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      height: "100%",
                      width: `${progressPct}%`,
                      background: "var(--primary)",
                      transition: "width 0.25s ease",
                    }}
                  />
                </div>
              </div>

              <MathProblemWorkbench
                problem={currentExtracted}
                problemRow={latestCurrentRow}
                courseTitle={courseMap.get(latestCurrentRow.course_sync_id)?.title}
                subjectType={subjectType}
                enableVariantGenerator
                resetKey={`${latestCurrentRow.sync_id}_${attemptIndex}`}
                onToggleStar={() => onToggleStar(latestCurrentRow)}
                onSaveVariantToCourse={(variant) =>
                  onSaveVariant(latestCurrentRow.course_sync_id, latestCurrentRow.sync_id, variant)
                }
                onRate={feedback && !isCurrentMcq ? undefined : handleRateCurrent}
                isRatingSubmitting={submitting}
              />

              {/* 評分後回饋與下一題按鈕 */}
              {feedback && (
                <div
                  className="card"
                  style={{
                    background: feedback.willRetryAtEnd
                      ? "var(--danger-soft)"
                      : "var(--primary-soft)",
                    borderColor: feedback.willRetryAtEnd ? "var(--danger)" : "var(--primary)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 14,
                    flexWrap: "wrap",
                  }}
                >
                  <div>
                    <div
                      style={{
                        fontWeight: 700,
                        fontSize: "1.02rem",
                        color: feedback.willRetryAtEnd
                          ? "var(--danger)"
                          : "var(--primary-on-soft)",
                      }}
                    >
                      {feedback.willRetryAtEnd
                        ? "已累計至錯題本，此題會排回本輪尾端再練一次！"
                        : `已完成紀錄！下次排程複習：${feedback.nextReviewLabelZh}後`}
                    </div>
                    <div style={{ fontSize: "0.84rem", color: "var(--text-muted)", marginTop: 2 }}>
                      {isCurrentMcq
                        ? "可先閱讀各選項詳解、系統比較表或點「AI 出同觀念選擇題變題」，按 Enter 可直接進下一題。"
                        : "可先檢視詳解或點「AI 出類似變題」趁熱加練，按 Enter 可直接進下一題。"}
                    </div>
                  </div>
                  <button type="button" className="btn btn-primary" onClick={handleNext}>
                    {queue.length <= 1 && !feedback.willRetryAtEnd
                      ? "查看本輪複習成果"
                      : "下一題（Enter）"}
                    <ArrowRight size={16} />
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};
