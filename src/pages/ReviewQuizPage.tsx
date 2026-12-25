import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  CheckCircle2,
  GraduationCap,
  Lightbulb,
  RefreshCw,
  SlidersHorizontal,
  Volume2,
  X,
  XCircle,
} from "lucide-react";
import {
  deriveReviewRating,
  evaluateSpellingAnswer,
  generateQuizQuestion,
  QUESTION_TYPE_LABELS,
  QUIZ_MODE_OPTIONS,
  type QuizMode,
  type QuizQuestion,
  type ReviewRating,
  type SrsScheduleResult,
} from "../lib/quizEngine";
import { speakEnglish } from "../lib/tts";
import { formatDifficultyZh, type BookRow, type VocabEntryRow } from "../types/models";

interface AnswerFeedback {
  isCorrect: boolean;
  selectedOptionId?: string;
  gaveUp: boolean;
  nextReviewLabelZh: string;
  willRetryInRound: boolean;
}

interface ReviewQuizPageProps {
  books: BookRow[];
  vocab: VocabEntryRow[];
  embedded?: boolean;
  compactControls?: boolean;
  initialFreePractice?: boolean;
  onSubmitReview: (vocab: VocabEntryRow, rating: ReviewRating) => Promise<SrsScheduleResult>;
}

const OPTION_LETTERS = ["A", "B", "C", "D"];

export const ReviewQuizPage: React.FC<ReviewQuizPageProps> = ({
  books,
  vocab,
  embedded = false,
  compactControls = false,
  initialFreePractice = false,
  onSubmitReview,
}) => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialBookId = searchParams.get("bookId") || "ALL";
  const wantFreePractice = initialFreePractice || searchParams.get("practice") === "1";

  const [selectedBookId, setSelectedBookId] = useState<string>(initialBookId);
  const [quizMode, setQuizMode] = useState<QuizMode>("MIXED");
  const [isFreePractice, setIsFreePractice] = useState(wantFreePractice);
  const [showSettingsPanel, setShowSettingsPanel] = useState(false);
  const [queue, setQueue] = useState<VocabEntryRow[]>([]);
  const [currentQuestion, setCurrentQuestion] = useState<QuizQuestion | null>(null);
  const [questionCounter, setQuestionCounter] = useState(0);
  const [showHint, setShowHint] = useState(false);
  const [spellingDraft, setSpellingDraft] = useState("");
  const [feedback, setFeedback] = useState<AnswerFeedback | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [completedCount, setCompletedCount] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [isSessionFinished, setIsSessionFinished] = useState(false);

  const bookMap = useMemo(() => new Map(books.map((b) => [b.sync_id, b])), [books]);

  const scopedVocab = useMemo(
    () =>
      selectedBookId === "ALL"
        ? vocab
        : vocab.filter((v) => v.book_sync_id === selectedBookId),
    [vocab, selectedBookId]
  );

  const startSession = useCallback(
    (bookFilter: string, mode: QuizMode, freePractice: boolean) => {
      const now = Date.now();
      const inScope =
        bookFilter === "ALL" ? vocab : vocab.filter((v) => v.book_sync_id === bookFilter);
      const list = freePractice
        ? [...inScope].sort(() => Math.random() - 0.5)
        : inScope
            .filter((v) => v.next_review_at <= now)
            .sort((a, b) => a.next_review_at - b.next_review_at);

      setIsFreePractice(freePractice);
      setQueue(list);
      setQuestionCounter(0);
      setCompletedCount(0);
      setCorrectCount(0);
      setShowHint(false);
      setSpellingDraft("");
      setFeedback(null);
      setIsSessionFinished(false);
      setCurrentQuestion(
        list.length > 0 ? generateQuizQuestion(list[0], vocab, mode, 0) : null
      );
    },
    [vocab]
  );

  // 初始化或書庫初次載入完成時自動建立題目
  useEffect(() => {
    if (queue.length === 0 && !isSessionFinished && vocab.length > 0) {
      startSession(selectedBookId, quizMode, wantFreePractice);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vocab.length, wantFreePractice]);

  // 同步外部 query 參數變動（例如從書籍詳情頁帶 bookId 進入 /study?subject=english&tab=quiz&bookId=...）
  useEffect(() => {
    const qBookId = searchParams.get("bookId") || "ALL";
    const qPractice = initialFreePractice || searchParams.get("practice") === "1";
    if (qBookId !== selectedBookId || qPractice !== isFreePractice) {
      setSelectedBookId(qBookId);
      startSession(qBookId, quizMode, qPractice);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, initialFreePractice]);

  const handleBookChange = (bookId: string) => {
    setSelectedBookId(bookId);
    const nextParams = new URLSearchParams(searchParams);
    if (bookId === "ALL") {
      nextParams.delete("bookId");
    } else {
      nextParams.set("bookId", bookId);
    }
    setSearchParams(nextParams, { replace: true });
    startSession(bookId, quizMode, false);
  };

  const handleModeChange = (nextMode: QuizMode) => {
    setQuizMode(nextMode);
    if (queue.length > 0 && !feedback) {
      setCurrentQuestion(generateQuizQuestion(queue[0], vocab, nextMode, questionCounter));
      setShowHint(false);
      setSpellingDraft("");
    }
  };

  const recordAttempt = useCallback(
    async (params: {
      question: QuizQuestion;
      isCorrect: boolean;
      selectedOptionId?: string;
      gaveUp: boolean;
    }) => {
      if (submitting || feedback) return;
      setSubmitting(true);
      try {
        const rating = deriveReviewRating(params.isCorrect, showHint);
        const schedule = await onSubmitReview(params.question.target, rating);
        setCompletedCount((c) => c + 1);
        if (params.isCorrect) setCorrectCount((c) => c + 1);
        setFeedback({
          isCorrect: params.isCorrect,
          selectedOptionId: params.selectedOptionId,
          gaveUp: params.gaveUp,
          nextReviewLabelZh: schedule.intervalLabelZh,
          willRetryInRound: rating === "AGAIN",
        });
      } finally {
        setSubmitting(false);
      }
    },
    [submitting, feedback, showHint, onSubmitReview]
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

  const handleSubmitSpelling = useCallback(
    (e?: React.FormEvent) => {
      e?.preventDefault();
      if (!currentQuestion || feedback || submitting) return;
      if (!spellingDraft.trim()) return;
      const isCorrect = evaluateSpellingAnswer(spellingDraft, currentQuestion.target);
      void recordAttempt({
        question: currentQuestion,
        isCorrect,
        gaveUp: false,
      });
    },
    [currentQuestion, feedback, submitting, spellingDraft, recordAttempt]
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
    if (feedback.willRetryInRound) {
      const insertPos = Math.min(2, remaining.length);
      remaining.splice(insertPos, 0, current);
    }
    const nextIdx = questionCounter + 1;
    setQueue(remaining);
    setQuestionCounter(nextIdx);
    setShowHint(false);
    setSpellingDraft("");
    setFeedback(null);
    if (remaining.length === 0) {
      setCurrentQuestion(null);
      setIsSessionFinished(true);
    } else {
      setCurrentQuestion(generateQuizQuestion(remaining[0], vocab, quizMode, nextIdx));
    }
  }, [feedback, queue, questionCounter, vocab, quizMode]);

  // 鍵盤快捷鍵：1-4 快速選答、Enter 進下一題
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!currentQuestion) return;
      const targetTag = (e.target as HTMLElement | null)?.tagName;
      if (feedback) {
        if (e.key === "Enter") {
          e.preventDefault();
          handleNextQuestion();
        }
        return;
      }
      if (targetTag === "INPUT" || targetTag === "TEXTAREA") return;
      if (currentQuestion.type !== "SPELLING" && ["1", "2", "3", "4"].includes(e.key)) {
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

  const totalInRun = Math.max(1, completedCount + queue.length);
  const progressPct = Math.round((completedCount / totalInRun) * 100);
  const accuracyPct = completedCount > 0 ? Math.round((correctCount / completedCount) * 100) : 100;

  return (
    <div>
      {!embedded && (
        <div className="page-header">
          <div>
            <h2 className="page-title">單字測驗複習</h2>
            <p className="page-subtitle">
              出題式練習自動記錄熟練度與下次複習排程，並即時同步回 Android 手機
            </p>
          </div>
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => startSession(selectedBookId, quizMode, false)}
          >
            <RefreshCw size={15} /> 重新整理題目
          </button>
        </div>
      )}

      {/* 書籍與題型篩選列：極簡專注模式改為單列摘要＋彈出設定面板 */}
      {compactControls ? (
        <div className="study-focus-controls">
          <div className="study-focus-summary">
            <span className="study-focus-pill">
              {selectedBookId === "ALL"
                ? `全部書籍（${vocab.length}）`
                : bookMap.get(selectedBookId)?.title ?? "指定書籍"}
            </span>
            <span className="study-focus-dot" aria-hidden="true">
              ·
            </span>
            <span className="study-focus-pill">
              {QUIZ_MODE_OPTIONS.find((o) => o.value === quizMode)?.label ?? "綜合出題"}
            </span>
            {isFreePractice && <span className="badge badge-new">自由練習</span>}
          </div>

          <div className="study-focus-actions">
            <button
              type="button"
              className={`btn btn-outline study-filter-trigger ${showSettingsPanel ? "active" : ""}`}
              onClick={() => setShowSettingsPanel((v) => !v)}
            >
              <SlidersHorizontal size={14} />
              篩選／模式
            </button>
            <button
              type="button"
              className="icon-btn"
              title="重新整理題目"
              onClick={() => startSession(selectedBookId, quizMode, isFreePractice)}
            >
              <RefreshCw size={15} />
            </button>
          </div>

          {showSettingsPanel && (
            <div className="study-filter-popover" role="region" aria-label="測驗篩選與出題模式">
              <div className="study-filter-popover-head">
                <strong>測驗設定</strong>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="關閉測驗設定"
                  onClick={() => setShowSettingsPanel(false)}
                >
                  <X size={16} />
                </button>
              </div>
              <div className="study-filter-group">
                <span className="study-filter-label">測驗範圍</span>
                <div className="badge-row">
                  <button
                    type="button"
                    className={`chip ${selectedBookId === "ALL" ? "active" : ""}`}
                    onClick={() => handleBookChange("ALL")}
                  >
                    全部書籍（{vocab.length}）
                  </button>
                  {books.map((b) => (
                    <button
                      key={b.sync_id}
                      type="button"
                      className={`chip ${selectedBookId === b.sync_id ? "active" : ""}`}
                      onClick={() => handleBookChange(b.sync_id)}
                    >
                      {b.title}
                    </button>
                  ))}
                </div>
              </div>
              <div className="study-filter-group">
                <span className="study-filter-label">出題模式</span>
                <div className="badge-row">
                  {QUIZ_MODE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      className={`chip ${quizMode === opt.value ? "active" : ""}`}
                      onClick={() => handleModeChange(opt.value)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="study-filter-group">
                <span className="study-filter-label">練習類型</span>
                <div className="badge-row">
                  <button
                    type="button"
                    className={`chip ${!isFreePractice ? "active" : ""}`}
                    onClick={() => startSession(selectedBookId, quizMode, false)}
                  >
                    今日到期複習
                  </button>
                  <button
                    type="button"
                    className={`chip ${isFreePractice ? "active" : ""}`}
                    onClick={() => startSession(selectedBookId, quizMode, true)}
                  >
                    全部自由練習
                  </button>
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
              <span style={{ fontSize: "0.84rem", fontWeight: 700, color: "var(--text-muted)", marginRight: 4 }}>
                測驗範圍：
              </span>
              <button
                type="button"
                className={`chip ${selectedBookId === "ALL" ? "active" : ""}`}
                onClick={() => handleBookChange("ALL")}
              >
                全部書籍（{vocab.length}）
              </button>
              {books.map((b) => (
                <button
                  key={b.sync_id}
                  type="button"
                  className={`chip ${selectedBookId === b.sync_id ? "active" : ""}`}
                  onClick={() => handleBookChange(b.sync_id)}
                >
                  {b.title}
                </button>
              ))}
            </div>
            {embedded && (
              <button
                type="button"
                className="btn btn-outline"
                style={{ padding: "6px 12px", fontSize: "0.84rem" }}
                onClick={() => startSession(selectedBookId, quizMode, false)}
              >
                <RefreshCw size={14} /> 重新整理題目
              </button>
            )}
          </div>

          <div className="badge-row">
            <span style={{ fontSize: "0.84rem", fontWeight: 700, color: "var(--text-muted)", marginRight: 4 }}>
              出題模式：
            </span>
            {QUIZ_MODE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={`chip ${quizMode === opt.value ? "active" : ""}`}
                onClick={() => handleModeChange(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {isSessionFinished ? (
        <div className="card" style={{ textAlign: "center", padding: "48px 24px", maxWidth: 620, margin: "0 auto" }}>
          <CheckCircle2 size={56} color="var(--primary)" />
          <h3 style={{ margin: "14px 0 8px", fontSize: "1.45rem" }}>本輪測驗全部完成！</h3>
          <p style={{ color: "var(--text-muted)", marginBottom: 22 }}>
            共作答 <strong>{completedCount}</strong> 題，答對 <strong>{correctCount}</strong> 題（正確率{" "}
            <strong>{accuracyPct}%</strong>）。所有單字的熟練度與排程已同步更新至雲端。
          </p>
          <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
            {scopedVocab.length > 0 && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => startSession(selectedBookId, quizMode, true)}
              >
                <GraduationCap size={16} /> 自由練習全部單字（共 {scopedVocab.length} 題）
              </button>
            )}
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => startSession(selectedBookId, quizMode, false)}
            >
              檢查新到期單字
            </button>
          </div>
        </div>
      ) : !currentQuestion ? (
        <div className="card" style={{ textAlign: "center", padding: "48px 24px", maxWidth: 620, margin: "0 auto" }}>
          <CheckCircle2 size={52} color="var(--primary)" />
          <h3 style={{ margin: "14px 0 8px", fontSize: "1.3rem" }}>目前沒有到期的單字</h3>
          <p style={{ color: "var(--text-muted)", marginBottom: 22 }}>
            {scopedVocab.length > 0
              ? "今天排定的複習已經完成！想多刷題的話，可以直接開啟「自由練習」測驗此範圍內的全部單字。"
              : "此範圍目前還沒有收錄單字，請先上傳書頁或由手機拍照同步生字！"}
          </p>
          <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
            {scopedVocab.length > 0 ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => startSession(selectedBookId, quizMode, true)}
              >
                <GraduationCap size={16} /> 自由練習全部單字（共 {scopedVocab.length} 題）
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => navigate("/scan?target=ENGLISH")}
              >
                前往掃描與翻譯辨識書頁
              </button>
            )}
          </div>
        </div>
      ) : (
        <div style={{ maxWidth: 740, margin: "0 auto", display: "grid", gap: 16 }}>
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
                {isFreePractice ? "自由練習" : "到期測驗"} ・ 剩餘 {queue.length} 題
              </strong>
              <span style={{ color: "var(--text-muted)" }}>
                已答對 {correctCount} / {completedCount} 題
              </span>
            </div>
            <div style={{ height: 7, borderRadius: 99, background: "var(--surface-variant)", overflow: "hidden" }}>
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

          {/* 題目卡片 */}
          <div className="card" style={{ padding: "26px 24px", textAlign: "center" }}>
            <div className="badge-row" style={{ justifyContent: "center", marginBottom: 14 }}>
              <span className="badge badge-mastered">{QUESTION_TYPE_LABELS[currentQuestion.type]}</span>
              {currentQuestion.target.cefr_level && (
                <span className="badge badge-cefr">
                  {formatDifficultyZh(currentQuestion.target.cefr_level)}
                </span>
              )}
              <span className="badge" style={{ background: "var(--surface-variant)", color: "var(--text-muted)" }}>
                {bookMap.get(currentQuestion.target.book_sync_id)?.title ?? "未知書籍"}
              </span>
            </div>

            {currentQuestion.type === "EN_TO_ZH" && (
              <div style={{ display: "grid", gap: 10, justifyItems: "center" }}>
                <div style={{ fontSize: "2rem", fontWeight: 800, lineHeight: 1.2 }}>
                  {currentQuestion.target.word}
                </div>
                {(currentQuestion.target.phonetic || currentQuestion.target.part_of_speech) && (
                  <div style={{ color: "var(--text-muted)", fontSize: "0.95rem" }}>
                    {[currentQuestion.target.phonetic, currentQuestion.target.part_of_speech]
                      .filter(Boolean)
                      .join(" ・ ")}
                  </div>
                )}
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => speakEnglish(currentQuestion.target.word)}
                >
                  <Volume2 size={16} /> 聽英文發音
                </button>
                {!feedback && currentQuestion.target.context_sentence && (
                  showHint ? (
                    <div
                      style={{
                        marginTop: 6,
                        width: "100%",
                        textAlign: "left",
                        background: "var(--surface-variant)",
                        borderRadius: 12,
                        padding: "10px 14px",
                        fontSize: "0.94rem",
                      }}
                    >
                      {currentQuestion.target.context_sentence}
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-outline"
                      style={{ fontSize: "0.84rem", padding: "6px 12px" }}
                      onClick={() => setShowHint(true)}
                    >
                      <Lightbulb size={15} /> 查看書中原句提示
                    </button>
                  )
                )}
              </div>
            )}

            {currentQuestion.type === "ZH_TO_EN" && (
              <div style={{ display: "grid", gap: 10, justifyItems: "center" }}>
                <div style={{ fontSize: "1.55rem", fontWeight: 700, color: "var(--primary)" }}>
                  {currentQuestion.target.meaning_zh}
                </div>
                {currentQuestion.target.part_of_speech && (
                  <div style={{ color: "var(--text-muted)", fontSize: "0.9rem" }}>
                    詞性：{currentQuestion.target.part_of_speech}
                  </div>
                )}
                {currentQuestion.maskedContextSentence && (
                  <div
                    style={{
                      width: "100%",
                      textAlign: "left",
                      background: "var(--surface-variant)",
                      borderRadius: 12,
                      padding: "10px 14px",
                      fontSize: "0.95rem",
                    }}
                  >
                    {currentQuestion.maskedContextSentence}
                  </div>
                )}
                {!feedback && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    style={{ fontSize: "0.84rem", padding: "6px 12px" }}
                    onClick={() => {
                      setShowHint(true);
                      speakEnglish(currentQuestion.target.word);
                    }}
                  >
                    <Volume2 size={15} /> 聽發音提示
                  </button>
                )}
              </div>
            )}

            {currentQuestion.type === "SPELLING" && (
              <div style={{ display: "grid", gap: 10, justifyItems: "center" }}>
                <div style={{ fontSize: "1.55rem", fontWeight: 700, color: "var(--primary)" }}>
                  {currentQuestion.target.meaning_zh}
                </div>
                {currentQuestion.maskedContextSentence && (
                  <div
                    style={{
                      width: "100%",
                      textAlign: "left",
                      background: "var(--surface-variant)",
                      borderRadius: 12,
                      padding: "10px 14px",
                      fontSize: "0.95rem",
                    }}
                  >
                    {currentQuestion.maskedContextSentence}
                  </div>
                )}
                {currentQuestion.spellingHint && (
                  <div style={{ fontSize: "0.88rem", fontWeight: 600, color: "var(--secondary)" }}>
                    {currentQuestion.spellingHint}
                  </div>
                )}
                {!feedback && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    style={{ fontSize: "0.84rem", padding: "6px 12px" }}
                    onClick={() => {
                      setShowHint(true);
                      speakEnglish(currentQuestion.target.word);
                    }}
                  >
                    <Volume2 size={15} /> 聽發音輔助拼字
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 選項或拼字作答區 */}
          {currentQuestion.type === "SPELLING" ? (
            !feedback && (
              <form onSubmit={handleSubmitSpelling} style={{ display: "grid", gap: 10 }}>
                <input
                  className="input"
                  value={spellingDraft}
                  onChange={(e) => setSpellingDraft(e.target.value)}
                  placeholder="輸入英文單字拼法後按 Enter 送出..."
                  autoFocus
                  style={{ fontSize: "1.05rem", padding: "12px 14px" }}
                />
                <div style={{ display: "flex", gap: 10 }}>
                  <button
                    type="button"
                    className="btn btn-outline"
                    style={{ flex: 0.7 }}
                    onClick={handleGiveUp}
                    disabled={submitting}
                  >
                    看解答
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    style={{ flex: 1.3, padding: "11px 16px" }}
                    disabled={!spellingDraft.trim() || submitting}
                  >
                    送出答案
                  </button>
                </div>
              </form>
            )
          ) : (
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
                      <span style={{ flex: 1, textAlign: "left" }}>
                        <span style={{ display: "block", fontWeight: 600 }}>{opt.label}</span>
                        {opt.secondaryLabel && (
                          <span style={{ display: "block", fontSize: "0.8rem", color: "var(--text-muted)" }}>
                            {opt.secondaryLabel}
                          </span>
                        )}
                      </span>
                      {feedback && opt.isCorrect && <CheckCircle2 size={18} color="var(--primary)" />}
                      {feedback && isSelected && !opt.isCorrect && <XCircle size={18} color="var(--danger)" />}
                    </button>
                  );
                })}
              </div>

              {!feedback && (
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                    快捷鍵：按鍵盤 1～4 可直接作答
                  </span>
                  <button
                    type="button"
                    className="btn btn-outline"
                    style={{ fontSize: "0.84rem", padding: "6px 12px" }}
                    onClick={handleGiveUp}
                    disabled={submitting}
                  >
                    不太確定，直接看解答
                  </button>
                </div>
              )}
            </div>
          )}

          {/* 作答回饋與解析卡 */}
          {feedback && (
            <div
              className="card"
              style={{
                background: feedback.isCorrect ? "var(--primary-soft)" : "var(--danger-soft)",
                borderColor: feedback.isCorrect ? "var(--primary)" : "var(--danger)",
                display: "grid",
                gap: 10,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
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
                          ? "沒關係，先看解析，待會再考一次"
                          : "答錯囉，待會再考一次加強印象"}
                    </div>
                    <div style={{ fontSize: "0.84rem", color: "var(--text-muted)" }}>
                      {feedback.willRetryInRound
                        ? "本輪稍後會再次出題"
                        : `已排定下次複習：${feedback.nextReviewLabelZh}後`}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  title="朗讀單字"
                  onClick={() => speakEnglish(currentQuestion.target.word)}
                >
                  <Volume2 size={18} />
                </button>
              </div>

              <div
                style={{
                  background: "var(--surface)",
                  borderRadius: 12,
                  padding: "12px 14px",
                  display: "grid",
                  gap: 6,
                }}
              >
                <div style={{ fontWeight: 700, fontSize: "1.08rem" }}>
                  {currentQuestion.target.word}{" "}
                  {currentQuestion.target.phonetic && (
                    <span style={{ fontWeight: 400, color: "var(--text-muted)", fontSize: "0.9rem" }}>
                      {currentQuestion.target.phonetic}
                    </span>
                  )}
                  {currentQuestion.target.part_of_speech && (
                    <span style={{ fontWeight: 500, color: "var(--primary)", fontSize: "0.88rem" }}>
                      {" "}
                      ({currentQuestion.target.part_of_speech})
                    </span>
                  )}
                </div>
                <div style={{ fontWeight: 600, color: "var(--primary)" }}>
                  {currentQuestion.target.meaning_zh}
                </div>
                {currentQuestion.target.context_sentence && (
                  <div style={{ marginTop: 4, fontSize: "0.92rem" }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <span>「{currentQuestion.target.context_sentence}」</span>
                      <button
                        type="button"
                        className="icon-btn"
                        title="朗讀原句"
                        onClick={() => speakEnglish(currentQuestion.target.context_sentence)}
                      >
                        <Volume2 size={15} />
                      </button>
                    </div>
                    {currentQuestion.target.context_translation_zh && (
                      <div style={{ color: "var(--text-muted)", fontSize: "0.86rem", marginTop: 2 }}>
                        {currentQuestion.target.context_translation_zh}
                      </div>
                    )}
                  </div>
                )}
                {currentQuestion.target.nuance_note && (
                  <div style={{ fontSize: "0.88rem", color: "var(--text-muted)" }}>
                    記憶提示：{currentQuestion.target.nuance_note}
                  </div>
                )}
              </div>

              <button
                type="button"
                className="btn btn-primary"
                style={{ width: "100%", padding: "12px 18px" }}
                onClick={handleNextQuestion}
              >
                {queue.length <= 1 && !feedback.willRetryInRound
                  ? "查看本輪測驗結果"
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
