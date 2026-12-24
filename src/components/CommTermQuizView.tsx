import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  BookOpenCheck,
  CheckCircle2,
  Lightbulb,
  Radio,
  RefreshCw,
  Upload,
  Volume2,
  XCircle,
} from "lucide-react";
import { MathText } from "./MathText";
import {
  COMM_TERM_QUESTION_TYPE_LABELS,
  COMM_TERM_QUIZ_MODE_OPTIONS,
  generateCommTermQuestion,
  type CommTermQuizMode,
  type CommTermQuizQuestion,
} from "../lib/commTermQuiz";
import {
  deriveReviewRating,
  type ReviewRating,
  type SrsScheduleResult,
} from "../lib/quizEngine";
import { speakEnglish } from "../lib/tts";
import {
  MATH_MASTERY_LABELS,
  type MathCourseRow,
  type SubjectTermRow,
} from "../types/mathModels";

export type CommTermQuizScope = "DUE" | "WRONG" | "ALL";

interface TermFeedback {
  isCorrect: boolean;
  selectedOptionId?: string;
  gaveUp: boolean;
  nextReviewLabelZh: string;
  willRetryAtEnd: boolean;
}

interface CommTermQuizViewProps {
  courses: MathCourseRow[];
  terms: SubjectTermRow[];
  initialCourseId?: string;
  initialScope?: CommTermQuizScope;
  onCourseChange?: (courseId: string) => void;
  onScopeChange?: (scope: CommTermQuizScope) => void;
  onSubmitTermReview: (
    term: SubjectTermRow,
    rating: ReviewRating
  ) => Promise<{ updatedTerm: SubjectTermRow; schedule: SrsScheduleResult }>;
  onNavigateToUpload?: () => void;
}

const SCOPE_OPTIONS: Array<{ value: CommTermQuizScope; label: string }> = [
  { value: "DUE", label: "今日到期" },
  { value: "WRONG", label: "錯題專攻" },
  { value: "ALL", label: "全部自由練習" },
];

const OPTION_LETTERS = ["A", "B", "C", "D"];

export const CommTermQuizView: React.FC<CommTermQuizViewProps> = ({
  courses,
  terms,
  initialCourseId = "ALL",
  initialScope = "DUE",
  onCourseChange,
  onScopeChange,
  onSubmitTermReview,
  onNavigateToUpload,
}) => {
  const [selectedCourseId, setSelectedCourseId] = useState<string>(initialCourseId);
  const [scope, setScope] = useState<CommTermQuizScope>(initialScope);
  const [quizMode, setQuizMode] = useState<CommTermQuizMode>("MIXED");
  const [queue, setQueue] = useState<SubjectTermRow[]>([]);
  const [currentQuestion, setCurrentQuestion] = useState<CommTermQuizQuestion | null>(null);
  const [questionCounter, setQuestionCounter] = useState(0);
  const [showFormulaHint, setShowFormulaHint] = useState(false);
  const [feedback, setFeedback] = useState<TermFeedback | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [completedCount, setCompletedCount] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [requeuedCount, setRequeuedCount] = useState(0);
  const [isSessionFinished, setIsSessionFinished] = useState(false);
  const [hasInitialized, setHasInitialized] = useState(false);

  const courseMap = useMemo(() => new Map(courses.map((c) => [c.sync_id, c])), [courses]);

  const scopedTerms = useMemo(
    () =>
      selectedCourseId === "ALL"
        ? terms
        : terms.filter((t) => t.course_sync_id === selectedCourseId),
    [terms, selectedCourseId]
  );

  const startSession = useCallback(
    (courseFilter: string, targetScope: CommTermQuizScope, mode: CommTermQuizMode) => {
      const now = Date.now();
      const inScope =
        courseFilter === "ALL"
          ? terms
          : terms.filter((t) => t.course_sync_id === courseFilter);

      let list: SubjectTermRow[];
      if (targetScope === "DUE") {
        list = inScope
          .filter((t) => t.next_review_at <= now)
          .sort((a, b) => a.next_review_at - b.next_review_at);
      } else if (targetScope === "WRONG") {
        list = inScope
          .filter((t) => t.wrong_count > 0)
          .sort((a, b) => b.wrong_count - a.wrong_count || a.next_review_at - b.next_review_at);
      } else {
        list = [...inScope].sort(() => Math.random() - 0.5);
      }

      setQueue(list);
      setQuestionCounter(0);
      setCompletedCount(0);
      setCorrectCount(0);
      setRequeuedCount(0);
      setShowFormulaHint(false);
      setFeedback(null);
      setIsSessionFinished(false);
      setHasInitialized(terms.length > 0);
      setCurrentQuestion(
        list.length > 0 ? generateCommTermQuestion(list[0], terms, mode, 0) : null
      );
    },
    [terms]
  );

  useEffect(() => {
    if (!hasInitialized && terms.length > 0) {
      startSession(selectedCourseId, scope, quizMode);
    }
  }, [hasInitialized, terms.length, selectedCourseId, scope, quizMode, startSession]);

  useEffect(() => {
    if (initialCourseId !== selectedCourseId || initialScope !== scope) {
      setSelectedCourseId(initialCourseId);
      setScope(initialScope);
      startSession(initialCourseId, initialScope, quizMode);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCourseId, initialScope]);

  const handleCourseSelect = (nextCourseId: string) => {
    setSelectedCourseId(nextCourseId);
    onCourseChange?.(nextCourseId);
    startSession(nextCourseId, scope, quizMode);
  };

  const handleScopeSelect = (nextScope: CommTermQuizScope) => {
    setScope(nextScope);
    onScopeChange?.(nextScope);
    startSession(selectedCourseId, nextScope, quizMode);
  };

  const handleModeSelect = (nextMode: CommTermQuizMode) => {
    setQuizMode(nextMode);
    if (queue.length > 0 && !feedback) {
      setCurrentQuestion(generateCommTermQuestion(queue[0], terms, nextMode, questionCounter));
      setShowFormulaHint(false);
    }
  };

  const recordAttempt = useCallback(
    async (params: {
      question: CommTermQuizQuestion;
      isCorrect: boolean;
      selectedOptionId?: string;
      gaveUp: boolean;
    }) => {
      if (submitting || feedback) return;
      setSubmitting(true);
      try {
        const rating = deriveReviewRating(params.isCorrect, showFormulaHint);
        const { updatedTerm, schedule } = await onSubmitTermReview(params.question.target, rating);
        setCompletedCount((c) => c + 1);
        if (params.isCorrect) {
          setCorrectCount((c) => c + 1);
        }
        if (rating === "AGAIN") {
          setRequeuedCount((c) => c + 1);
        }
        setQueue((prev) => (prev.length > 0 ? [updatedTerm, ...prev.slice(1)] : prev));
        setFeedback({
          isCorrect: params.isCorrect,
          selectedOptionId: params.selectedOptionId,
          gaveUp: params.gaveUp,
          nextReviewLabelZh: schedule.intervalLabelZh,
          willRetryAtEnd: rating === "AGAIN",
        });
      } finally {
        setSubmitting(false);
      }
    },
    [submitting, feedback, showFormulaHint, onSubmitTermReview]
  );

  const handleSelectOption = useCallback(
    (optionId: string) => {
      if (!currentQuestion || feedback || submitting) return;
      const picked = currentQuestion.options.find((o) => o.id === optionId);
      if (!picked) return;
      void recordAttempt({
        question: currentQuestion,
        isCorrect: picked.isCorrect,
        selectedOptionId: optionId,
        gaveUp: false,
      });
    },
    [currentQuestion, feedback, submitting, recordAttempt]
  );

  const handleGiveUp = useCallback(() => {
    if (!currentQuestion || feedback || submitting) return;
    void recordAttempt({
      question: currentQuestion,
      isCorrect: false,
      gaveUp: true,
    });
  }, [currentQuestion, feedback, submitting, recordAttempt]);

  const handleNextQuestion = useCallback(() => {
    if (!feedback || queue.length === 0) return;
    const current = queue[0];
    const remaining = queue.slice(1);
    if (feedback.willRetryAtEnd) {
      // 答錯排回本輪尾端重考
      remaining.push(current);
    }
    const nextIdx = questionCounter + 1;
    setQueue(remaining);
    setQuestionCounter(nextIdx);
    setShowFormulaHint(false);
    setFeedback(null);
    if (remaining.length === 0) {
      setCurrentQuestion(null);
      setIsSessionFinished(true);
    } else {
      setCurrentQuestion(generateCommTermQuestion(remaining[0], terms, quizMode, nextIdx));
    }
  }, [feedback, queue, questionCounter, terms, quizMode]);

  // 鍵盤快捷鍵：1-4 快速選答，Enter 進下一題
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!currentQuestion) return;
      const targetTag = (e.target as HTMLElement | null)?.tagName;
      if (targetTag === "INPUT" || targetTag === "TEXTAREA" || targetTag === "SELECT") return;
      if (feedback) {
        if (e.key === "Enter") {
          e.preventDefault();
          handleNextQuestion();
        }
        return;
      }
      if (["1", "2", "3", "4"].includes(e.key)) {
        const opt = currentQuestion.options[Number(e.key) - 1];
        if (opt) {
          e.preventDefault();
          handleSelectOption(opt.id);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [currentQuestion, feedback, handleNextQuestion, handleSelectOption]);

  const now = Date.now();
  const dueInScope = scopedTerms.filter((t) => t.next_review_at <= now).length;
  const wrongInScope = scopedTerms.filter((t) => t.wrong_count > 0).length;
  const totalInRun = Math.max(1, completedCount + queue.length);
  const progressPct = Math.round((completedCount / totalInRun) * 100);
  const accuracyPct = completedCount > 0 ? Math.round((correctCount / completedCount) * 100) : 100;

  return (
    <div style={{ display: "grid", gap: 18 }}>
      {/* 篩選列：練習範圍 + 課程 + 出題模式 */}
      <div className="card" style={{ display: "grid", gap: 12 }}>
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
            <span style={{ fontSize: "0.84rem", fontWeight: 700, color: "var(--text-muted)", marginRight: 4 }}>
              練習範圍：
            </span>
            {SCOPE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={`chip ${scope === opt.value ? "active" : ""}`}
                onClick={() => handleScopeSelect(opt.value)}
              >
                {opt.label}
                {opt.value === "DUE" && dueInScope > 0 ? `（${dueInScope}）` : ""}
                {opt.value === "WRONG" && wrongInScope > 0 ? `（${wrongInScope}）` : ""}
                {opt.value === "ALL" && scopedTerms.length > 0 ? `（${scopedTerms.length}）` : ""}
              </button>
            ))}
          </div>

          <button
            type="button"
            className="btn btn-outline"
            style={{ padding: "6px 12px", fontSize: "0.84rem" }}
            onClick={() => startSession(selectedCourseId, scope, quizMode)}
          >
            <RefreshCw size={14} /> 重新洗牌出題
          </button>
        </div>

        <div className="badge-row">
          <span style={{ fontSize: "0.84rem", fontWeight: 700, color: "var(--text-muted)", marginRight: 4 }}>
            出題模式：
          </span>
          {COMM_TERM_QUIZ_MODE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className={`chip ${quizMode === opt.value ? "active" : ""}`}
              onClick={() => handleModeSelect(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="badge-row">
          <span style={{ fontSize: "0.84rem", fontWeight: 700, color: "var(--text-muted)", marginRight: 4 }}>
            課程範圍：
          </span>
          <button
            type="button"
            className={`chip ${selectedCourseId === "ALL" ? "active" : ""}`}
            onClick={() => handleCourseSelect("ALL")}
          >
            全部通訊課程（{terms.length}）
          </button>
          {courses.map((c) => (
            <button
              key={c.sync_id}
              type="button"
              className={`chip ${selectedCourseId === c.sync_id ? "active" : ""}`}
              onClick={() => handleCourseSelect(c.sync_id)}
            >
              {c.title}
            </button>
          ))}
        </div>
      </div>

      {isSessionFinished ? (
        <div
          className="card"
          style={{ textAlign: "center", padding: "48px 24px", maxWidth: 640, margin: "0 auto" }}
        >
          <CheckCircle2 size={56} color="var(--primary)" />
          <h3 style={{ margin: "14px 0 8px", fontSize: "1.45rem" }}>本輪縮寫術語測驗完成！</h3>
          <p style={{ color: "var(--text-muted)", marginBottom: 22 }}>
            共作答 <strong>{completedCount}</strong> 題，答對 <strong>{correctCount}</strong> 題（正確率{" "}
            <strong>{accuracyPct}%</strong>）
            {requeuedCount > 0 ? `，另有 ${requeuedCount} 次錯題重考已完成強化` : ""}
            。SM-2 排程已即時同步至雲端與手機端。
          </p>
          <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
            {wrongInScope > 0 && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => handleScopeSelect("WRONG")}
              >
                <AlertCircle size={16} /> 繼續錯題專攻（{wrongInScope}）
              </button>
            )}
            {scopedTerms.length > 0 && (
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => handleScopeSelect("ALL")}
              >
                <BookOpenCheck size={16} /> 全部自由練習（{scopedTerms.length} 張）
              </button>
            )}
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => handleScopeSelect("DUE")}
            >
              檢查新到期術語
            </button>
          </div>
        </div>
      ) : !currentQuestion ? (
        <div
          className="card"
          style={{ textAlign: "center", padding: "48px 24px", maxWidth: 640, margin: "0 auto" }}
        >
          {scopedTerms.length > 0 ? (
            <CheckCircle2 size={52} color="var(--primary)" />
          ) : (
            <Radio size={52} color="var(--primary)" />
          )}
          <h3 style={{ margin: "14px 0 8px", fontSize: "1.3rem" }}>
            {scope === "DUE"
              ? scopedTerms.length > 0
                ? "今日到期的通訊縮寫術語已全數複習完成"
                : "尚未收錄通訊縮寫與術語卡"
              : scope === "WRONG"
                ? "此範圍目前沒有未消化的縮寫錯題"
                : "此範圍尚未收錄任何通訊縮寫術語卡"}
          </h3>
          <p style={{ color: "var(--text-muted)", marginBottom: 22 }}>
            {scopedTerms.length > 0
              ? "想多刷幾遍加深印象？只要 1 張卡即可開啟「全部自由練習」，系統會自動補齊通訊工程干擾選項！"
              : "匯入通訊導論講義照片或 PDF 後，AI 會自動整理縮寫與系統角色，勾選即可一鍵收錄進卡庫開考！"}
          </p>
          <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
            {scopedTerms.length > 0 ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => handleScopeSelect("ALL")}
              >
                <BookOpenCheck size={16} /> 開啟全部自由練習（{scopedTerms.length} 張）
              </button>
            ) : (
              onNavigateToUpload && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={onNavigateToUpload}
                >
                  <Upload size={16} /> 前往匯入通訊講義／PDF
                </button>
              )
            )}
          </div>
        </div>
      ) : (
        <div style={{ maxWidth: 780, margin: "0 auto", width: "100%", display: "grid", gap: 16 }}>
          {/* 進度列 */}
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
                {SCOPE_OPTIONS.find((s) => s.value === scope)?.label} ・ 剩餘 {queue.length} 題
              </strong>
              <span style={{ color: "var(--text-muted)" }}>
                已答對 {correctCount} / {completedCount} 題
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

          {/* 題目主卡 */}
          <div className="card" style={{ padding: "26px 24px", textAlign: "center", display: "grid", gap: 12 }}>
            <div className="badge-row" style={{ justifyContent: "center" }}>
              <span className="badge badge-mastered">
                {COMM_TERM_QUESTION_TYPE_LABELS[currentQuestion.type]}
              </span>
              <span
                className={`badge ${
                  currentQuestion.target.mastery_state === "MASTERED"
                    ? "badge-mastered"
                    : currentQuestion.target.mastery_state === "LEARNING"
                      ? "badge-learning"
                      : "badge-new"
                }`}
              >
                {MATH_MASTERY_LABELS[currentQuestion.target.mastery_state]}
              </span>
              {currentQuestion.target.wrong_count > 0 && (
                <span className="badge badge-danger-soft">
                  錯 {currentQuestion.target.wrong_count} 次
                </span>
              )}
              <span
                className="badge"
                style={{ background: "var(--surface-variant)", color: "var(--text-muted)" }}
              >
                {courseMap.get(currentQuestion.target.course_sync_id)?.title ?? "通訊課程"}
              </span>
            </div>

            <div style={{ fontSize: "0.86rem", color: "var(--text-muted)" }}>
              {currentQuestion.promptTitleZh}
            </div>

            <div
              style={{
                fontSize:
                  currentQuestion.type === "ROLE_TO_TERM"
                    ? "1.08rem"
                    : currentQuestion.type === "ACRONYM_TO_MEANING"
                      ? "2rem"
                      : "1.45rem",
                fontWeight: currentQuestion.type === "ROLE_TO_TERM" ? 600 : 800,
                color: currentQuestion.type === "ROLE_TO_TERM" ? "var(--text)" : "var(--primary)",
                lineHeight: 1.5,
                textAlign: currentQuestion.type === "ROLE_TO_TERM" ? "left" : "center",
                background:
                  currentQuestion.type === "ROLE_TO_TERM" ? "var(--surface-low)" : "transparent",
                padding: currentQuestion.type === "ROLE_TO_TERM" ? "14px 16px" : 0,
                borderRadius: currentQuestion.type === "ROLE_TO_TERM" ? 12 : 0,
              }}
            >
              <MathText text={currentQuestion.promptPrimary} />
            </div>

            {/* 輔助工具列：發音（限不洩題時）與代表公式提示 */}
            <div style={{ display: "flex", justifyContent: "center", gap: 8, flexWrap: "wrap" }}>
              {currentQuestion.type === "ACRONYM_TO_MEANING" && (
                <button
                  type="button"
                  className="btn btn-outline"
                  style={{ fontSize: "0.84rem", padding: "6px 12px" }}
                  onClick={() => speakEnglish(currentQuestion.promptPrimary)}
                >
                  <Volume2 size={15} /> 聽英文朗讀
                </button>
              )}
              {!feedback &&
                currentQuestion.target.example_formula_latex &&
                (showFormulaHint ? (
                  <div style={{ width: "100%", textAlign: "left" }} className="math-sub-box">
                    <div className="math-sub-label">代表公式提示（答對將記為 HARD）</div>
                    <MathText
                      text={currentQuestion.target.example_formula_latex}
                      displayMode="formula-block"
                    />
                  </div>
                ) : (
                  <button
                    type="button"
                    className="btn btn-outline"
                    style={{ fontSize: "0.84rem", padding: "6px 12px" }}
                    onClick={() => setShowFormulaHint(true)}
                  >
                    <Lightbulb size={15} /> 查看代表公式提示
                  </button>
                ))}
            </div>
          </div>

          {/* 四選一選項格 */}
          <div style={{ display: "grid", gap: 10 }}>
            <div className="quiz-options-grid">
              {currentQuestion.options.map((opt, idx) => {
                const isSelected = feedback?.selectedOptionId === opt.id;
                let stateClass = "";
                if (feedback) {
                  if (opt.isCorrect) stateClass = "correct";
                  else if (isSelected) stateClass = "wrong";
                  else stateClass = "dimmed";
                }
                return (
                  <button
                    key={opt.id}
                    type="button"
                    className={`quiz-option ${stateClass}`}
                    disabled={Boolean(feedback) || submitting}
                    onClick={() => handleSelectOption(opt.id)}
                  >
                    <span className="quiz-option-letter">{OPTION_LETTERS[idx] ?? idx + 1}</span>
                    <span style={{ flex: 1, textAlign: "left", minWidth: 0 }}>
                      <span style={{ display: "block", fontWeight: 700 }}>
                        <MathText text={opt.primaryText} />
                      </span>
                      {opt.secondaryText && (
                        <span
                          style={{
                            display: "block",
                            fontSize: "0.82rem",
                            color: "var(--text-muted)",
                            marginTop: 2,
                          }}
                        >
                          <MathText text={opt.secondaryText} />
                        </span>
                      )}
                    </span>
                    {feedback && opt.isCorrect && <CheckCircle2 size={18} color="var(--primary)" />}
                    {feedback && isSelected && !opt.isCorrect && (
                      <XCircle size={18} color="var(--danger)" />
                    )}
                  </button>
                );
              })}
            </div>

            {!feedback && (
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 8,
                }}
              >
                <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                  快捷鍵：按鍵盤 1～4 快速作答，答完按 Enter 進下一題
                </span>
                <button
                  type="button"
                  className="btn btn-outline"
                  style={{ fontSize: "0.84rem", padding: "6px 12px" }}
                  onClick={handleGiveUp}
                  disabled={submitting}
                >
                  不太確定，直接看解析
                </button>
              </div>
            )}
          </div>

          {/* 作答後完整解析卡（全稱 + 台灣譯名 + 系統角色 + 代表公式 + SM-2 下次複習間隔） */}
          {feedback && (
            <div
              className="card"
              style={{
                background: feedback.isCorrect ? "var(--primary-soft)" : "var(--danger-soft)",
                borderColor: feedback.isCorrect ? "var(--primary)" : "var(--danger)",
                display: "grid",
                gap: 12,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  {feedback.isCorrect ? (
                    <CheckCircle2 size={24} color="var(--primary)" />
                  ) : (
                    <XCircle size={24} color="var(--danger)" />
                  )}
                  <div>
                    <div
                      style={{
                        fontWeight: 700,
                        fontSize: "1.05rem",
                        color: feedback.isCorrect ? "var(--primary-on-soft)" : "var(--danger)",
                      }}
                    >
                      {feedback.isCorrect
                        ? "答對了！"
                        : feedback.gaveUp
                          ? "已顯示完整解析，本輪尾端將再次重考"
                          : "答錯囉，已累計錯題並排回本輪尾端重考！"}
                    </div>
                    <div style={{ fontSize: "0.84rem", color: "var(--text-muted)" }}>
                      SM-2 下次排程複習：{feedback.nextReviewLabelZh}後
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  title="朗讀英文術語"
                  onClick={() => speakEnglish(currentQuestion.target.term_en)}
                >
                  <Volume2 size={18} />
                </button>
              </div>

              <div
                style={{
                  background: "var(--surface)",
                  borderRadius: 12,
                  padding: "14px 16px",
                  display: "grid",
                  gap: 8,
                }}
              >
                <div className="badge-row">
                  {currentQuestion.target.acronym && (
                    <span className="badge comm-acronym-badge">
                      {currentQuestion.target.acronym}
                    </span>
                  )}
                  <strong style={{ fontSize: "1.08rem" }}>{currentQuestion.target.term_en}</strong>
                </div>

                {currentQuestion.target.term_zh && (
                  <div style={{ fontWeight: 700, color: "var(--primary)", fontSize: "1rem" }}>
                    {currentQuestion.target.term_zh}
                  </div>
                )}

                {currentQuestion.target.system_role_zh && (
                  <div className="comm-role-box">
                    <div className="math-sub-label">系統角色與物理意義</div>
                    <MathText text={currentQuestion.target.system_role_zh} />
                  </div>
                )}

                {currentQuestion.target.example_formula_latex && (
                  <div className="math-formula-box">
                    <div className="math-sub-label">代表公式</div>
                    <MathText
                      text={currentQuestion.target.example_formula_latex}
                      displayMode="formula-block"
                    />
                  </div>
                )}
              </div>

              <button
                type="button"
                className="btn btn-primary"
                style={{ width: "100%", padding: "12px 18px" }}
                onClick={handleNextQuestion}
              >
                {queue.length <= 1 && !feedback.willRetryAtEnd
                  ? "查看本輪測驗成果"
                  : "下一題（按 Enter）"}
                <ArrowRight size={17} />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
