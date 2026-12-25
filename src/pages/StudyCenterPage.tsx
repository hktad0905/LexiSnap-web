import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BookMarked,
  BookOpen,
  BookOpenCheck,
  CheckCircle2,
  GraduationCap,
  Radio,
  Sigma,
  Sparkles,
  Upload,
} from "lucide-react";
import type { MathProblemRatingPayload } from "../components/MathProblemWorkbench";
import type { ReviewRating, SrsScheduleResult } from "../lib/quizEngine";
import { MathReviewPage } from "./MathReviewPage";
import { ReviewQuizPage } from "./ReviewQuizPage";
import { VocabPage } from "./VocabPage";
import {
  normalizeSubjectType,
  type ExtractedMathProblem,
  type MathCourseRow,
  type MathProblemRow,
  type SubjectTermRow,
} from "../types/mathModels";
import type { BookRow, VocabEntryRow } from "../types/models";

export type StudySubject = "english" | "math" | "comm";
export type StudyTab = "quiz" | "vocab" | "problems" | "terms";

interface ActiveStudyView {
  subject: StudySubject;
  tab: StudyTab;
  freePractice?: boolean;
  termViewMode?: "quiz" | "library";
}

function parseStudySubject(raw: string | null): StudySubject | null {
  const cleaned = (raw ?? "").trim().toLowerCase();
  if (cleaned === "math" || cleaned === "comm" || cleaned === "english") {
    return cleaned;
  }
  return null;
}

function normalizeStudyTab(subject: StudySubject, raw: string | null): StudyTab {
  const cleaned = (raw ?? "").trim().toLowerCase();
  if (subject === "english") {
    return cleaned === "vocab" ? "vocab" : "quiz";
  }
  if (subject === "math") {
    return "problems";
  }
  return cleaned === "terms" ? "terms" : "problems";
}

function resolveViewFromParams(params: URLSearchParams): ActiveStudyView | null {
  const subject = parseStudySubject(params.get("subject"));
  const hasExplicitAction =
    params.has("tab") ||
    params.has("mode") ||
    params.has("bookId") ||
    params.has("courseId") ||
    params.has("practice") ||
    params.get("open") === "1";

  if (!subject || !hasExplicitAction) {
    return null;
  }
  const tab = normalizeStudyTab(subject, params.get("tab"));
  return {
    subject,
    tab,
    freePractice: params.get("practice") === "1",
    termViewMode: params.get("view") === "library" ? "library" : "quiz",
  };
}

interface StudyCenterPageProps {
  books: BookRow[];
  vocab: VocabEntryRow[];
  mathCourses: MathCourseRow[];
  mathProblems: MathProblemRow[];
  subjectTerms: SubjectTermRow[];
  onSubmitVocabReview: (
    vocab: VocabEntryRow,
    rating: ReviewRating
  ) => Promise<SrsScheduleResult>;
  onToggleVocabStar: (v: VocabEntryRow) => Promise<void>;
  onUpdateVocab: (syncId: string, meaningZh: string, nuanceNote: string) => Promise<void>;
  onDeleteVocab: (syncId: string) => Promise<void>;
  onToggleProblemStar: (problem: MathProblemRow) => Promise<void>;
  onSaveVariant: (
    courseSyncId: string,
    sourceProblemSyncId: string,
    variant: ExtractedMathProblem
  ) => Promise<void>;
  onSubmitProblemReview: (
    problem: MathProblemRow,
    payload: MathProblemRatingPayload
  ) => Promise<{ updatedProblem: MathProblemRow; schedule: SrsScheduleResult }>;
  onSubmitTermReview: (
    term: SubjectTermRow,
    rating: ReviewRating
  ) => Promise<{ updatedTerm: SubjectTermRow; schedule: SrsScheduleResult }>;
  onToggleTermStar: (term: SubjectTermRow) => Promise<void>;
  onDeleteTerm: (termSyncId: string) => Promise<void>;
}

export const StudyCenterPage: React.FC<StudyCenterPageProps> = ({
  books,
  vocab,
  mathCourses,
  mathProblems,
  subjectTerms,
  onSubmitVocabReview,
  onToggleVocabStar,
  onUpdateVocab,
  onDeleteVocab,
  onToggleProblemStar,
  onSaveVariant,
  onSubmitProblemReview,
  onSubmitTermReview,
  onToggleTermStar,
  onDeleteTerm,
}) => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeView, setActiveView] = useState<ActiveStudyView | null>(() =>
    resolveViewFromParams(searchParams)
  );
  const [drawingDeck, setDrawingDeck] = useState<StudySubject | null>(null);
  const drawTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (drawTimerRef.current !== null) {
        window.clearTimeout(drawTimerRef.current);
      }
    };
  }, []);

  // 當使用者點擊側邊欄回到乾淨 /study 或由詳情頁帶參數進入時同步視圖
  useEffect(() => {
    if (drawingDeck) return;
    const fromParams = resolveViewFromParams(searchParams);
    if (!fromParams) {
      if (activeView !== null) setActiveView(null);
    } else if (
      !activeView ||
      activeView.subject !== fromParams.subject ||
      activeView.tab !== fromParams.tab ||
      Boolean(activeView.freePractice) !== Boolean(fromParams.freePractice)
    ) {
      setActiveView(fromParams);
    }
  }, [searchParams, activeView, drawingDeck]);

  const stats = useMemo(() => {
    const now = Date.now();
    const courseSubjectMap = new Map(
      mathCourses.map((c) => [c.sync_id, normalizeSubjectType(c.subject_type)])
    );

    const englishTotal = vocab.length;
    const englishDue = vocab.filter((v) => v.next_review_at <= now).length;
    const englishMastered = vocab.filter((v) => v.mastery_state === "MASTERED").length;

    const mathList = mathProblems.filter(
      (p) => (courseSubjectMap.get(p.course_sync_id) ?? "MATH") === "MATH"
    );
    const mathTotal = mathList.length;
    const mathDue = mathList.filter((p) => p.next_review_at <= now).length;
    const mathWrong = mathList.filter((p) => p.wrong_count > 0).length;

    const commProblemList = mathProblems.filter(
      (p) => courseSubjectMap.get(p.course_sync_id) === "COMM"
    );
    const commProblemTotal = commProblemList.length;
    const commProblemDue = commProblemList.filter((p) => p.next_review_at <= now).length;
    const commProblemWrong = commProblemList.filter((p) => p.wrong_count > 0).length;

    const commTermList = subjectTerms.filter(
      (t) =>
        normalizeSubjectType(t.subject_type) === "COMM" &&
        courseSubjectMap.get(t.course_sync_id) === "COMM"
    );
    const commTermTotal = commTermList.length;
    const commTermDue = commTermList.filter((t) => t.next_review_at <= now).length;

    const totalDue = englishDue + mathDue + commProblemDue + commTermDue;

    return {
      englishTotal,
      englishDue,
      englishMastered,
      mathTotal,
      mathDue,
      mathWrong,
      commProblemTotal,
      commProblemDue,
      commProblemWrong,
      commTermTotal,
      commTermDue,
      commDue: commProblemDue + commTermDue,
      totalDue,
    };
  }, [vocab, mathCourses, mathProblems, subjectTerms]);

  const launchDeckView = (
    deck: StudySubject,
    target: ActiveStudyView,
    extraParams?: Record<string, string>,
    withDrawAnimation = true
  ) => {
    if (drawingDeck) return;

    const commit = () => {
      setDrawingDeck(null);
      setActiveView(target);
      const next = new URLSearchParams();
      next.set("subject", target.subject);
      next.set("tab", target.tab);
      next.set("open", "1");
      if (target.freePractice) next.set("practice", "1");
      if (target.termViewMode === "library") next.set("view", "library");
      if (extraParams) {
        Object.entries(extraParams).forEach(([k, v]) => next.set(k, v));
      }
      setSearchParams(next, { replace: false });
    };

    if (!withDrawAnimation) {
      commit();
      return;
    }

    setDrawingDeck(deck);
    if (drawTimerRef.current !== null) {
      window.clearTimeout(drawTimerRef.current);
    }
    drawTimerRef.current = window.setTimeout(commit, 340);
  };

  const handleBackToDecks = () => {
    setActiveView(null);
    setSearchParams(new URLSearchParams(), { replace: true });
  };

  // ===== 進入專注複習／字詞庫模式 =====
  if (activeView) {
    const viewTitle =
      activeView.subject === "english"
        ? activeView.tab === "vocab"
          ? `英文單字庫（${stats.englishTotal}）`
          : activeView.freePractice
            ? "英文單字自由練習"
            : "英文單字測驗"
        : activeView.subject === "math"
          ? "微積分題目複習"
          : activeView.tab === "terms"
            ? "通訊縮寫術語庫與測驗"
            : "通訊導論題目複習";

    const themeClass =
      activeView.subject === "english"
        ? "theme-english"
        : activeView.subject === "math"
          ? "theme-math"
          : "theme-comm";

    return (
      <div className="study-focus-shell">
        <div className="study-focus-header">
          <div className="study-focus-header-left">
            <button type="button" className="btn btn-outline" onClick={handleBackToDecks}>
              <ArrowLeft size={16} />
              返回卡組
            </button>
            <div className="study-focus-title-group">
              <span className={`study-focus-badge ${themeClass}`} aria-hidden="true">
                {activeView.subject === "english" ? (
                  <BookOpen size={16} />
                ) : activeView.subject === "math" ? (
                  <Sigma size={16} />
                ) : (
                  <Radio size={16} />
                )}
              </span>
              <h2 className="study-focus-title">{viewTitle}</h2>
            </div>
          </div>

          <div className="study-focus-header-right">
            {activeView.subject === "english" && (
              <button
                type="button"
                className="btn btn-outline"
                onClick={() =>
                  launchDeckView(
                    "english",
                    {
                      subject: "english",
                      tab: activeView.tab === "vocab" ? "quiz" : "vocab",
                      freePractice: activeView.tab === "vocab" && stats.englishDue === 0 && stats.englishTotal > 0,
                    },
                    undefined,
                    false
                  )
                }
              >
                {activeView.tab === "vocab" ? (
                  <>
                    <GraduationCap size={15} /> 切換單字測驗
                  </>
                ) : (
                  <>
                    <BookMarked size={15} /> 查看單字庫（{stats.englishTotal}）
                  </>
                )}
              </button>
            )}

            {activeView.subject === "comm" && (
              <button
                type="button"
                className="btn btn-outline"
                onClick={() =>
                  launchDeckView(
                    "comm",
                    {
                      subject: "comm",
                      tab: activeView.tab === "terms" ? "problems" : "terms",
                    },
                    undefined,
                    false
                  )
                }
              >
                {activeView.tab === "terms" ? (
                  <>
                    <BookOpenCheck size={15} /> 切換題目複習
                  </>
                ) : (
                  <>
                    <Sparkles size={15} /> 縮寫術語庫（{stats.commTermTotal}）
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {activeView.subject === "english" &&
          (activeView.tab === "vocab" ? (
            <VocabPage
              embedded
              books={books}
              vocab={vocab}
              onToggleStar={onToggleVocabStar}
              onUpdateVocab={onUpdateVocab}
              onDeleteVocab={onDeleteVocab}
            />
          ) : (
            <ReviewQuizPage
              embedded
              compactControls
              initialFreePractice={Boolean(activeView.freePractice)}
              books={books}
              vocab={vocab}
              onSubmitReview={onSubmitVocabReview}
            />
          ))}

        {activeView.subject === "math" && (
          <MathReviewPage
            embedded
            compactControls
            forcedSection="problems"
            subjectType="MATH"
            courses={mathCourses}
            problems={mathProblems}
            terms={subjectTerms}
            onToggleStar={onToggleProblemStar}
            onSaveVariant={onSaveVariant}
            onSubmitReview={onSubmitProblemReview}
            onSubmitTermReview={onSubmitTermReview}
          />
        )}

        {activeView.subject === "comm" && (
          <MathReviewPage
            embedded
            compactControls
            forcedSection={activeView.tab === "terms" ? "terms" : "problems"}
            initialTermViewMode={activeView.termViewMode ?? "quiz"}
            subjectType="COMM"
            courses={mathCourses}
            problems={mathProblems}
            terms={subjectTerms}
            onToggleStar={onToggleProblemStar}
            onToggleTermStar={onToggleTermStar}
            onDeleteTerm={onDeleteTerm}
            onSaveVariant={onSaveVariant}
            onSubmitReview={onSubmitProblemReview}
            onSubmitTermReview={onSubmitTermReview}
          />
        )}
      </div>
    );
  }

  // ===== 預設進場畫面：三科實體疊放閃卡盒（Deck） =====
  const highlightedSubject = parseStudySubject(searchParams.get("subject"));

  return (
    <div className="study-deck-root">
      <div className="page-header">
        <div>
          <h2 className="page-title">複習與字詞庫</h2>
          <p className="page-subtitle">
            挑選一組學習卡盒開始專注練習，或翻閱各科專屬單字與縮寫術語庫
          </p>
        </div>
        <div className={`study-today-chip ${stats.totalDue > 0 ? "has-due" : ""}`}>
          {stats.totalDue > 0 ? (
            <>
              <Sparkles size={15} />
              <span>今日共 {stats.totalDue} 項待複習</span>
            </>
          ) : (
            <>
              <CheckCircle2 size={15} />
              <span>今日待複習皆已清空</span>
            </>
          )}
        </div>
      </div>

      <section className="study-deck-grid" aria-label="各科實體複習卡組">
        {/* 卡組 1：英文閱讀 */}
        <article
          className={`study-deck-slot theme-english ${
            drawingDeck === "english" ? "is-drawing" : ""
          } ${drawingDeck && drawingDeck !== "english" ? "is-dimmed" : ""} ${
            highlightedSubject === "english" ? "is-highlighted" : ""
          }`}
        >
          <div className="deck-stack-layer layer-back" aria-hidden="true" />
          <div className="deck-stack-layer layer-mid" aria-hidden="true" />
          <div className="study-deck-card">
            <div className="study-deck-top">
              <div className="study-deck-icon">
                <BookOpen size={20} />
              </div>
              <span
                className={`study-deck-status ${
                  stats.englishDue > 0
                    ? "is-due"
                    : stats.englishTotal > 0
                      ? "is-clear"
                      : "is-empty"
                }`}
              >
                {stats.englishDue > 0
                  ? `${stats.englishDue} 待複習`
                  : stats.englishTotal > 0
                    ? "今日已清空"
                    : "尚無單字"}
              </span>
            </div>

            <div className="study-deck-body">
              <div className="study-deck-kicker">ENGLISH VOCABULARY</div>
              <h3 className="study-deck-title">英文單字卡組</h3>
              <p className="study-deck-desc">
                從閱讀書頁累積的語境生字，支援聽讀選答與拼字填空複習
              </p>
            </div>

            <div className="study-deck-metrics">
              <div>
                <strong>{stats.englishDue}</strong>
                <span>今日待複習</span>
              </div>
              <div>
                <strong>{stats.englishTotal}</strong>
                <span>累積單字</span>
              </div>
              <div>
                <strong>{stats.englishMastered}</strong>
                <span>已熟記</span>
              </div>
            </div>

            <div className="study-deck-actions">
              {stats.englishDue > 0 ? (
                <button
                  type="button"
                  className="btn btn-primary study-deck-primary-btn"
                  onClick={() =>
                    launchDeckView("english", { subject: "english", tab: "quiz", freePractice: false })
                  }
                >
                  開始複習（{stats.englishDue}）
                  <ArrowRight size={16} />
                </button>
              ) : stats.englishTotal > 0 ? (
                <button
                  type="button"
                  className="btn btn-primary study-deck-primary-btn"
                  onClick={() =>
                    launchDeckView("english", { subject: "english", tab: "quiz", freePractice: true })
                  }
                >
                  自由練習
                  <ArrowRight size={16} />
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary study-deck-primary-btn"
                  onClick={() => navigate("/scan?target=ENGLISH")}
                >
                  <Upload size={15} />
                  前往掃描建立
                </button>
              )}

              <button
                type="button"
                className="btn btn-outline study-deck-secondary-btn"
                onClick={() =>
                  launchDeckView("english", { subject: "english", tab: "vocab" }, undefined, false)
                }
              >
                <BookMarked size={15} />
                單字庫（{stats.englishTotal}）
              </button>
            </div>
          </div>
        </article>

        {/* 卡組 2：微積分 */}
        <article
          className={`study-deck-slot theme-math ${
            drawingDeck === "math" ? "is-drawing" : ""
          } ${drawingDeck && drawingDeck !== "math" ? "is-dimmed" : ""} ${
            highlightedSubject === "math" ? "is-highlighted" : ""
          }`}
        >
          <div className="deck-stack-layer layer-back" aria-hidden="true" />
          <div className="deck-stack-layer layer-mid" aria-hidden="true" />
          <div className="study-deck-card">
            <div className="study-deck-top">
              <div className="study-deck-icon">
                <Sigma size={20} />
              </div>
              <span
                className={`study-deck-status ${
                  stats.mathDue > 0
                    ? "is-due"
                    : stats.mathTotal > 0
                      ? "is-clear"
                      : "is-empty"
                }`}
              >
                {stats.mathDue > 0
                  ? `${stats.mathDue} 待複習`
                  : stats.mathTotal > 0
                    ? "今日已清空"
                    : "尚無題目"}
              </span>
            </div>

            <div className="study-deck-body">
              <div className="study-deck-kicker">CALCULUS DRILLS</div>
              <h3 className="study-deck-title">微積分練習卡組</h3>
              <p className="study-deck-desc">
                針對講義收錄的微積分例題與錯題，支援分步提示與手寫拍照批改
              </p>
            </div>

            <div className="study-deck-metrics">
              <div>
                <strong>{stats.mathDue}</strong>
                <span>今日待複習</span>
              </div>
              <div>
                <strong>{stats.mathWrong}</strong>
                <span>錯題累積</span>
              </div>
              <div>
                <strong>{stats.mathTotal}</strong>
                <span>題庫總數</span>
              </div>
            </div>

            <div className="study-deck-actions">
              {stats.mathDue > 0 ? (
                <button
                  type="button"
                  className="btn btn-primary study-deck-primary-btn"
                  onClick={() =>
                    launchDeckView("math", { subject: "math", tab: "problems" }, { mode: "DUE" })
                  }
                >
                  開始複習（{stats.mathDue}）
                  <ArrowRight size={16} />
                </button>
              ) : stats.mathTotal > 0 ? (
                <button
                  type="button"
                  className="btn btn-primary study-deck-primary-btn"
                  onClick={() =>
                    launchDeckView("math", { subject: "math", tab: "problems" }, { mode: "ALL" })
                  }
                >
                  自由練習
                  <ArrowRight size={16} />
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary study-deck-primary-btn"
                  onClick={() => navigate("/scan?target=MATH")}
                >
                  <Upload size={15} />
                  前往掃描建立
                </button>
              )}

              <button
                type="button"
                className="btn btn-outline study-deck-secondary-btn"
                disabled={stats.mathTotal === 0}
                onClick={() =>
                  launchDeckView(
                    "math",
                    { subject: "math", tab: "problems" },
                    { mode: stats.mathWrong > 0 ? "WRONG" : "ALL" },
                    false
                  )
                }
              >
                <AlertCircle size={15} />
                {stats.mathWrong > 0
                  ? `錯題專攻（${stats.mathWrong}）`
                  : `題庫總覽（${stats.mathTotal}）`}
              </button>
            </div>
          </div>
        </article>

        {/* 卡組 3：通訊導論 */}
        <article
          className={`study-deck-slot theme-comm ${
            drawingDeck === "comm" ? "is-drawing" : ""
          } ${drawingDeck && drawingDeck !== "comm" ? "is-dimmed" : ""} ${
            highlightedSubject === "comm" ? "is-highlighted" : ""
          }`}
        >
          <div className="deck-stack-layer layer-back" aria-hidden="true" />
          <div className="deck-stack-layer layer-mid" aria-hidden="true" />
          <div className="study-deck-card">
            <div className="study-deck-top">
              <div className="study-deck-icon">
                <Radio size={20} />
              </div>
              <span
                className={`study-deck-status ${
                  stats.commDue > 0
                    ? "is-due"
                    : stats.commProblemTotal + stats.commTermTotal > 0
                      ? "is-clear"
                      : "is-empty"
                }`}
              >
                {stats.commDue > 0
                  ? `${stats.commDue} 待複習`
                  : stats.commProblemTotal + stats.commTermTotal > 0
                    ? "今日已清空"
                    : "尚無項目"}
              </span>
            </div>

            <div className="study-deck-body">
              <div className="study-deck-kicker">COMMUNICATION DECK</div>
              <h3 className="study-deck-title">通訊導論卡組</h3>
              <p className="study-deck-desc">
                整合通訊系統觀念／計算題演練，以及原文縮寫術語速記卡測驗
              </p>
            </div>

            <div className="study-deck-metrics">
              <div>
                <strong>{stats.commDue}</strong>
                <span>今日待複習</span>
              </div>
              <div>
                <strong>{stats.commProblemTotal}</strong>
                <span>題庫數</span>
              </div>
              <div>
                <strong>{stats.commTermTotal}</strong>
                <span>縮寫術語</span>
              </div>
            </div>

            <div className="study-deck-actions">
              {stats.commProblemDue > 0 ? (
                <button
                  type="button"
                  className="btn btn-primary study-deck-primary-btn"
                  onClick={() =>
                    launchDeckView("comm", { subject: "comm", tab: "problems" }, { mode: "DUE" })
                  }
                >
                  開始複習（{stats.commProblemDue}）
                  <ArrowRight size={16} />
                </button>
              ) : stats.commTermDue > 0 ? (
                <button
                  type="button"
                  className="btn btn-primary study-deck-primary-btn"
                  onClick={() =>
                    launchDeckView(
                      "comm",
                      { subject: "comm", tab: "terms", termViewMode: "quiz" },
                      { mode: "DUE" }
                    )
                  }
                >
                  開始術語測驗（{stats.commTermDue}）
                  <ArrowRight size={16} />
                </button>
              ) : stats.commProblemTotal > 0 ? (
                <button
                  type="button"
                  className="btn btn-primary study-deck-primary-btn"
                  onClick={() =>
                    launchDeckView("comm", { subject: "comm", tab: "problems" }, { mode: "ALL" })
                  }
                >
                  自由練習
                  <ArrowRight size={16} />
                </button>
              ) : stats.commTermTotal > 0 ? (
                <button
                  type="button"
                  className="btn btn-primary study-deck-primary-btn"
                  onClick={() =>
                    launchDeckView(
                      "comm",
                      { subject: "comm", tab: "terms", termViewMode: "quiz" },
                      { mode: "ALL" }
                    )
                  }
                >
                  自由練習術語
                  <ArrowRight size={16} />
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary study-deck-primary-btn"
                  onClick={() => navigate("/scan?target=COMM")}
                >
                  <Upload size={15} />
                  前往掃描建立
                </button>
              )}

              <button
                type="button"
                className="btn btn-outline study-deck-secondary-btn"
                onClick={() =>
                  launchDeckView(
                    "comm",
                    {
                      subject: "comm",
                      tab: "terms",
                      termViewMode: stats.commTermTotal > 0 ? "library" : "quiz",
                    },
                    undefined,
                    false
                  )
                }
              >
                <Sparkles size={15} />
                縮寫術語庫（{stats.commTermTotal}）
              </button>
            </div>
          </div>
        </article>
      </section>
    </div>
  );
};
