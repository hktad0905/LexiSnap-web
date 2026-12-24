import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BookmarkCheck,
  BookmarkPlus,
  Camera,
  CheckCircle2,
  ClipboardPaste,
  Eye,
  EyeOff,
  HelpCircle,
  Lightbulb,
  Sparkles,
  Star,
  Upload,
  XCircle,
} from "lucide-react";
import { ComparisonTableCard } from "./CommDiagramCard";
import { MathText } from "./MathText";
import { compressBookImageFile, type CompressedBookImage } from "../lib/imageCompressor";
import { generateMathVariantViaProxy, gradeMathSolutionViaProxy } from "../lib/mathAiClient";
import {
  calculateNextSrs,
  deriveReviewRating,
  type ReviewRating,
} from "../lib/quizEngine";
import {
  MATH_DIFFICULTY_LABELS,
  MATH_MASTERY_LABELS,
  MATH_PROBLEM_TYPE_LABELS,
  MATH_VERDICT_LABELS,
  normalizeProblemType,
  type ExtractedMathProblem,
  type MathGradingResult,
  type MathProblemRow,
  type MathSuggestedRating,
  type MathVariantResult,
  type SubjectType,
} from "../types/mathModels";

export interface MathProblemRatingPayload {
  rating: ReviewRating;
  hintsUsed: number;
  gradingVerdict?: string;
  errorSummaryZh?: string;
}

interface MathProblemWorkbenchProps {
  problem: ExtractedMathProblem;
  problemRow?: MathProblemRow;
  courseTitle?: string;
  subjectType?: SubjectType;
  enableVariantGenerator?: boolean;
  onSaveVariantToCourse?: (variant: ExtractedMathProblem) => Promise<void>;
  onToggleStar?: () => Promise<void>;
  onRate?: (payload: MathProblemRatingPayload) => Promise<void>;
  isRatingSubmitting?: boolean;
  resetKey?: string;
  compact?: boolean;
}

const RATING_LABELS: Record<ReviewRating, { label: string; desc: string; tone: string }> = {
  AGAIN: { label: "不會／算錯", desc: "加入錯題重練", tone: "danger" },
  HARD: { label: "看提示才對", desc: "縮短間隔再複習", tone: "secondary" },
  GOOD: { label: "獨立算對", desc: "依 SM-2 正常排程", tone: "primary" },
  EASY: { label: "非常熟練", desc: "拉長複習間隔", tone: "soft" },
};

const MCQ_RATING_LABELS: Record<ReviewRating, { label: string; desc: string; tone: string }> = {
  AGAIN: { label: "答錯／再加強", desc: "加入錯題重練", tone: "danger" },
  HARD: { label: "有疑慮／看提示", desc: "縮短間隔再複習", tone: "secondary" },
  GOOD: { label: "獨立答對", desc: "依 SM-2 正常排程", tone: "primary" },
  EASY: { label: "觀念非常熟練", desc: "拉長複習間隔", tone: "soft" },
};

const SUGGESTED_LABEL: Record<MathSuggestedRating, string> = {
  AGAIN: "不會／算錯（AGAIN）",
  HARD: "看提示才對（HARD）",
  GOOD: "獨立算對（GOOD）",
};

export const MathProblemWorkbench: React.FC<MathProblemWorkbenchProps> = ({
  problem,
  problemRow,
  courseTitle,
  subjectType = "MATH",
  enableVariantGenerator = true,
  onSaveVariantToCourse,
  onToggleStar,
  onRate,
  isRatingSubmitting = false,
  resetKey,
  compact = false,
}) => {
  const [langView, setLangView] = useState<"bilingual" | "zh" | "en">("bilingual");
  const [hintsShown, setHintsShown] = useState(0);
  const [stepsShown, setStepsShown] = useState(0);
  const [showFinalAnswer, setShowFinalAnswer] = useState(false);

  // 觀念比較選擇題（CONCEPT_MCQ）狀態
  const [mcqSelectedKey, setMcqSelectedKey] = useState<string | null>(null);
  const [mcqGaveUp, setMcqGaveUp] = useState(false);
  const [mcqAppliedRating, setMcqAppliedRating] = useState<ReviewRating | null>(null);

  // 手寫算式 AI 批改狀態
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [showGrader, setShowGrader] = useState(false);
  const [isDraggingWork, setIsDraggingWork] = useState(false);
  const [workImage, setWorkImage] = useState<CompressedBookImage | null>(null);
  const [isGrading, setIsGrading] = useState(false);
  const [gradingError, setGradingError] = useState<string | null>(null);
  const [gradingResult, setGradingResult] = useState<MathGradingResult | null>(null);

  // AI 類似變題狀態
  const [isGeneratingVariant, setIsGeneratingVariant] = useState(false);
  const [variantError, setVariantError] = useState<string | null>(null);
  const [variantData, setVariantData] = useState<MathVariantResult | null>(null);
  const [isSavingVariant, setIsSavingVariant] = useState(false);
  const [variantSaved, setVariantSaved] = useState(false);

  const mcqOptions = problem.mcqOptions ?? [];
  const isConceptMcq =
    normalizeProblemType(problem.problemType) === "CONCEPT_MCQ" && mcqOptions.length >= 2;
  const mcqAnswered = mcqSelectedKey !== null || mcqGaveUp;
  const selectedMcqOption = mcqOptions.find((o) => o.key === mcqSelectedKey);
  const isMcqCorrect = Boolean(selectedMcqOption?.isCorrect && !mcqGaveUp);

  // 換題時自動重設展開與批改狀態
  useEffect(() => {
    setHintsShown(0);
    setStepsShown(0);
    setShowFinalAnswer(false);
    setMcqSelectedKey(null);
    setMcqGaveUp(false);
    setMcqAppliedRating(null);
    setWorkImage(null);
    setGradingError(null);
    setGradingResult(null);
    setShowGrader(false);
    setVariantError(null);
    setVariantData(null);
    setVariantSaved(false);
  }, [resetKey, problemRow?.sync_id]);

  // 手寫批改區開啟時支援 Ctrl+V 貼上算式截圖／照片
  useEffect(() => {
    if (!showGrader) return;
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith("image/")) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            void handlePickHandwrittenFile(blob);
            return;
          }
        }
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [showGrader]);

  const hints = problem.hintsZh ?? [];
  const steps = problem.solutionSteps ?? [];

  const ratingPreviews = useMemo(() => {
    if (!problemRow) return null;
    const now = Date.now();
    return {
      AGAIN: calculateNextSrs(problemRow, "AGAIN", now).intervalLabelZh,
      HARD: calculateNextSrs(problemRow, "HARD", now).intervalLabelZh,
      GOOD: calculateNextSrs(problemRow, "GOOD", now).intervalLabelZh,
      EASY: calculateNextSrs(problemRow, "EASY", now).intervalLabelZh,
    };
  }, [problemRow]);

  const handlePickHandwrittenFile = async (blob: Blob) => {
    setGradingError(null);
    setGradingResult(null);
    try {
      const processed = await compressBookImageFile(blob, null);
      setWorkImage(processed);
    } catch (err) {
      setGradingError(err instanceof Error ? err.message : "無法讀取手寫圖片，請換一張試試。");
    }
  };

  const handleRunGrading = async () => {
    if (!workImage || isGrading) return;
    setIsGrading(true);
    setGradingError(null);
    try {
      const result = await gradeMathSolutionViaProxy({
        problem,
        handwrittenImageBase64Jpeg: workImage.aiBase64Jpeg,
        subjectType,
      });
      setGradingResult(result);
    } catch (err) {
      setGradingError(err instanceof Error ? err.message : "手寫批改失敗，請稍後重試。");
    } finally {
      setIsGrading(false);
    }
  };

  const handleGenerateVariant = async () => {
    if (isGeneratingVariant) return;
    setIsGeneratingVariant(true);
    setVariantError(null);
    setVariantSaved(false);
    try {
      const res = await generateMathVariantViaProxy(problem, subjectType);
      setVariantData(res);
    } catch (err) {
      setVariantError(err instanceof Error ? err.message : "無法產生類似變題，請稍後再試。");
    } finally {
      setIsGeneratingVariant(false);
    }
  };

  const handleSaveVariant = async () => {
    if (!variantData || !onSaveVariantToCourse || isSavingVariant || variantSaved) return;
    setIsSavingVariant(true);
    try {
      await onSaveVariantToCourse(variantData.problem);
      setVariantSaved(true);
    } finally {
      setIsSavingVariant(false);
    }
  };

  const triggerRate = useCallback(
    async (rating: ReviewRating, overrideVerdict?: string, overrideErrorSummary?: string) => {
      if (!onRate || isRatingSubmitting) return;
      if (isConceptMcq) {
        setMcqAppliedRating(rating);
      }
      await onRate({
        rating,
        hintsUsed: hintsShown,
        gradingVerdict: overrideVerdict ?? gradingResult?.verdict,
        errorSummaryZh:
          overrideErrorSummary ??
          (gradingResult
            ? [gradingResult.firstErrorStep, gradingResult.diagnosisZh].filter(Boolean).join("：")
            : ""),
      });
    },
    [onRate, isRatingSubmitting, isConceptMcq, hintsShown, gradingResult]
  );

  const handlePickMcqOption = useCallback(
    (optionKey: string) => {
      if (!isConceptMcq || mcqAnswered || isRatingSubmitting) return;
      const opt = mcqOptions.find((o) => o.key === optionKey);
      if (!opt) return;
      setMcqSelectedKey(optionKey);
      setMcqGaveUp(false);
      const autoRating = deriveReviewRating(opt.isCorrect, hintsShown > 0);
      setMcqAppliedRating(autoRating);
      if (onRate) {
        void onRate({
          rating: autoRating,
          hintsUsed: hintsShown,
          gradingVerdict: opt.isCorrect ? "CORRECT" : "INCORRECT",
          errorSummaryZh: opt.isCorrect ? "" : `誤選 (${opt.key})：${opt.rationaleZh || ""}`,
        });
      }
    },
    [isConceptMcq, mcqAnswered, isRatingSubmitting, mcqOptions, hintsShown, onRate]
  );

  const handleMcqGiveUp = useCallback(() => {
    if (!isConceptMcq || mcqAnswered || isRatingSubmitting) return;
    setMcqSelectedKey(null);
    setMcqGaveUp(true);
    setMcqAppliedRating("AGAIN");
    if (onRate) {
      void onRate({
        rating: "AGAIN",
        hintsUsed: hintsShown,
        gradingVerdict: "INCORRECT",
        errorSummaryZh: "未作答，直接查看觀念選擇題解析",
      });
    }
  }, [isConceptMcq, mcqAnswered, isRatingSubmitting, hintsShown, onRate]);

  // CONCEPT_MCQ 鍵盤快捷鍵：1-4 快速選答（僅作用於主工作區，避免與下方變題卡衝突）
  useEffect(() => {
    if (!isConceptMcq || compact || mcqAnswered) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const targetTag = (e.target as HTMLElement | null)?.tagName;
      if (targetTag === "INPUT" || targetTag === "TEXTAREA" || targetTag === "SELECT") return;
      if (["1", "2", "3", "4"].includes(e.key)) {
        const opt = mcqOptions[Number(e.key) - 1];
        if (opt) {
          e.preventDefault();
          handlePickMcqOption(opt.key);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isConceptMcq, compact, mcqAnswered, mcqOptions, handlePickMcqOption]);

  const allSolutionRevealed =
    (steps.length === 0 || stepsShown >= steps.length) && showFinalAnswer;

  const activeRatingLabels = isConceptMcq ? MCQ_RATING_LABELS : RATING_LABELS;

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {/* 題幹卡 */}
      <div
        className="card"
        style={{ padding: compact ? "16px 18px" : "22px 24px", display: "grid", gap: 14 }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: 10,
            flexWrap: "wrap",
          }}
        >
          <div className="badge-row">
            <strong style={{ fontSize: compact ? "1rem" : "1.14rem" }}>
              {problem.problemLabel || (subjectType === "COMM" ? "通訊練習題" : "數學練習題")}
            </strong>
            {(isConceptMcq || subjectType === "COMM") && (
              <span className={`badge ${isConceptMcq ? "badge-comm-mcq" : "badge-new"}`}>
                {MATH_PROBLEM_TYPE_LABELS[isConceptMcq ? "CONCEPT_MCQ" : "CALCULATION"]}
              </span>
            )}
            {problem.topicTag && <span className="badge badge-new">{problem.topicTag}</span>}
            <span className="badge badge-cefr">
              {MATH_DIFFICULTY_LABELS[problem.difficulty] ?? problem.difficulty}
            </span>
            {problemRow && (
              <span
                className={`badge ${
                  problemRow.mastery_state === "MASTERED"
                    ? "badge-mastered"
                    : problemRow.mastery_state === "LEARNING"
                      ? "badge-learning"
                      : "badge-new"
                }`}
              >
                {MATH_MASTERY_LABELS[problemRow.mastery_state]}
              </span>
            )}
            {problemRow && problemRow.wrong_count > 0 && (
              <span className="badge badge-danger-soft">錯題 {problemRow.wrong_count} 次</span>
            )}
            {courseTitle && (
              <span
                className="badge"
                style={{ background: "var(--surface-variant)", color: "var(--text-muted)" }}
              >
                {courseTitle}
              </span>
            )}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <div className="badge-row" style={{ gap: 4 }}>
              {(
                [
                  { id: "bilingual", label: "中英" },
                  { id: "zh", label: "中文" },
                  { id: "en", label: "英文" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`chip ${langView === opt.id ? "active" : ""}`}
                  style={{ padding: "3px 9px", fontSize: "0.78rem" }}
                  onClick={() => setLangView(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {problemRow && onToggleStar && (
              <button
                type="button"
                className="icon-btn"
                title={problemRow.is_starred ? "取消星號收藏" : "加入星號收藏"}
                onClick={() => void onToggleStar()}
              >
                <Star
                  size={18}
                  fill={problemRow.is_starred ? "var(--secondary)" : "none"}
                  color={problemRow.is_starred ? "var(--secondary)" : "currentColor"}
                />
              </button>
            )}
          </div>
        </div>

        {/* 題目敘述 */}
        <div className="math-statement-box">
          {(langView === "bilingual" || langView === "en") && problem.statementEnLatex && (
            <div className="math-en-block">
              <div className="math-lang-tag">EN 英文原題</div>
              <MathText text={problem.statementEnLatex} />
            </div>
          )}
          {(langView === "bilingual" || langView === "zh") && problem.statementZhLatex && (
            <div className="math-zh-block">
              <div className="math-lang-tag">中文題意</div>
              <MathText text={problem.statementZhLatex} />
            </div>
          )}
        </div>

        {/* 互動控制列 */}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          {hints.length > 0 && hintsShown < hints.length && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => setHintsShown((n) => Math.min(hints.length, n + 1))}
            >
              <Lightbulb size={16} />
              顯示提示 {hintsShown + 1} / {hints.length}
            </button>
          )}

          {!isConceptMcq && (
            <>
              {steps.length > 0 && stepsShown < steps.length && (
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setStepsShown((n) => Math.min(steps.length, n + 1))}
                >
                  <Eye size={16} />
                  展開第 {stepsShown + 1} 步詳解（共 {steps.length} 步）
                </button>
              )}
              {!allSolutionRevealed ? (
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => {
                    setStepsShown(steps.length);
                    setShowFinalAnswer(true);
                  }}
                >
                  <Eye size={16} />
                  顯示完整詳解與答案
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => {
                    setStepsShown(0);
                    setShowFinalAnswer(false);
                  }}
                >
                  <EyeOff size={16} />
                  收起詳解重想一次
                </button>
              )}
              <button
                type="button"
                className={`btn ${showGrader ? "btn-primary" : "btn-outline"}`}
                onClick={() => setShowGrader((v) => !v)}
              >
                <Camera size={16} />
                {showGrader ? "收起手寫算式批改" : "上傳／貼上手寫算式 AI 批改"}
              </button>
            </>
          )}

          {enableVariantGenerator && (
            <button
              type="button"
              className="btn btn-outline"
              disabled={isGeneratingVariant}
              onClick={() => void handleGenerateVariant()}
            >
              <Sparkles size={16} />
              {isGeneratingVariant
                ? "AI 出題中..."
                : isConceptMcq
                  ? "AI 出同觀念選擇題變題"
                  : "AI 出類似變題"}
            </button>
          )}
        </div>
      </div>

      {/* 漸進提示區 */}
      {hintsShown > 0 && (
        <div className="card math-hints-card">
          <div
            style={{
              fontWeight: 700,
              marginBottom: 10,
              display: "flex",
              alignItems: "center",
              gap: 6,
            }}
          >
            <Lightbulb size={17} color="var(--secondary)" />
            漸進式解題提示（已開啟 {hintsShown} / {hints.length}）
          </div>
          <div style={{ display: "grid", gap: 8 }}>
            {hints.slice(0, hintsShown).map((hint, idx) => (
              <div key={idx} className="math-hint-item">
                <span className="badge badge-cefr">提示 {idx + 1}</span>
                <div style={{ flex: 1 }}>
                  <MathText text={hint} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ===== 觀念比較選擇題互動模式（CONCEPT_MCQ） ===== */}
      {isConceptMcq && (
        <div style={{ display: "grid", gap: 14 }}>
          <div className="mcq-options-list">
            {mcqOptions.map((opt) => {
              const isSelected = mcqSelectedKey === opt.key;
              let stateClass = "";
              if (mcqAnswered) {
                if (opt.isCorrect) stateClass = "correct";
                else if (isSelected) stateClass = "wrong";
                else stateClass = "revealed";
              }
              return (
                <button
                  key={opt.key}
                  type="button"
                  className={`mcq-option-card ${stateClass}`}
                  disabled={mcqAnswered || isRatingSubmitting}
                  onClick={() => handlePickMcqOption(opt.key)}
                >
                  <div className="mcq-option-head">
                    <span className="quiz-option-letter">{opt.key}</span>
                    <div className="mcq-option-body">
                      <MathText text={opt.textZhLatex} />
                    </div>
                    {mcqAnswered && opt.isCorrect && (
                      <CheckCircle2 size={20} color="var(--primary)" style={{ flexShrink: 0 }} />
                    )}
                    {mcqAnswered && isSelected && !opt.isCorrect && (
                      <XCircle size={20} color="var(--danger)" style={{ flexShrink: 0 }} />
                    )}
                  </div>

                  {mcqAnswered && opt.rationaleZh && (
                    <div
                      className={`mcq-rationale-box ${opt.isCorrect ? "is-correct" : "is-wrong"}`}
                    >
                      <span className="mcq-rationale-tag">
                        {opt.isCorrect ? "正確解析" : "選項剖析"}
                      </span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <MathText text={opt.rationaleZh} />
                      </div>
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {!mcqAnswered && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                flexWrap: "wrap",
              }}
            >
              <span style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>
                {!compact
                  ? "快捷鍵：按鍵盤 1～4 直接選答（可先點上方「顯示提示」輔助判斷）"
                  : "點選上方選項立即檢視每個選項的詳細對錯解析"}
              </span>
              <button
                type="button"
                className="btn btn-outline"
                style={{ fontSize: "0.84rem", padding: "6px 12px" }}
                disabled={isRatingSubmitting}
                onClick={handleMcqGiveUp}
              >
                不太確定，直接看各選項解析
              </button>
            </div>
          )}

          {mcqAnswered && (
            <div style={{ display: "grid", gap: 14 }}>
              {/* 答對／答錯摘要條 */}
              <div
                className={`card mcq-verdict-banner ${isMcqCorrect ? "is-correct" : "is-wrong"}`}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  {isMcqCorrect ? (
                    <CheckCircle2 size={22} color="var(--primary)" />
                  ) : (
                    <XCircle size={22} color="var(--danger)" />
                  )}
                  <div>
                    <strong style={{ fontSize: "1.02rem" }}>
                      {isMcqCorrect
                        ? hintsShown > 0
                          ? `答對了！（使用了 ${hintsShown} 層提示，建議記為「看提示才對」）`
                          : "答對了！觀念判斷精準！"
                        : mcqGaveUp
                          ? "已展開完整選項對錯解析與系統比較表"
                          : `答錯了，正確答案為 (${mcqOptions.find((o) => o.isCorrect)?.key ?? "-"})`}
                    </strong>
                    {mcqAppliedRating && onRate && (
                      <div style={{ fontSize: "0.84rem", opacity: 0.9, marginTop: 2 }}>
                        已自動依本次作答對應 SM-2 評分：
                        <strong>{MCQ_RATING_LABELS[mcqAppliedRating].label}</strong>
                        （下方可隨時手動調整）
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* 系統比較矩陣表 */}
              <ComparisonTableCard table={problem.comparisonTable} />

              {/* 若有觀念推導步驟或最終重點 */}
              {steps.length > 0 && (
                <div className="card" style={{ display: "grid", gap: 10 }}>
                  <div style={{ fontWeight: 700, fontSize: "0.96rem" }}>核心推導與觀念整理</div>
                  {steps.map((step, idx) => (
                    <div key={idx} className="math-step-card">
                      <div className="math-step-head">
                        <span className="badge badge-mastered">重點 {step.stepNumber || idx + 1}</span>
                        <strong>{step.titleZh}</strong>
                      </div>
                      {step.mathLatex && (
                        <div className="math-formula-box">
                          <MathText text={step.mathLatex} displayMode="formula-block" />
                        </div>
                      )}
                      {step.explanationZh && <MathText text={step.explanationZh} />}
                    </div>
                  ))}
                </div>
              )}

              {problem.commonMistakesZh && (
                <div className="math-pitfall-box">
                  <div
                    style={{
                      fontWeight: 700,
                      marginBottom: 4,
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                    }}
                  >
                    <AlertTriangle size={16} /> 常見觀念陷阱提醒
                  </div>
                  <MathText text={problem.commonMistakesZh} />
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ===== 工程計算／證明模式（CALCULATION） ===== */}
      {!isConceptMcq && (
        <>
          {/* 手寫算式 AI 批改面板 */}
          {showGrader && (
            <div className="card" style={{ display: "grid", gap: 14 }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  flexWrap: "wrap",
                }}
              >
                <div>
                  <div style={{ fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
                    <Camera size={17} color="var(--primary)" />
                    手寫算式拍照／截圖 AI 批改
                  </div>
                  <div style={{ fontSize: "0.84rem", color: "var(--text-muted)" }}>
                    拖放圖片、點擊選取，或直接按 <strong>Ctrl + V</strong> 貼上你的紙筆計算過程，AI 會逐行診斷第幾步開始出錯
                  </div>
                </div>
              </div>

              <div
                className={`dropzone ${isDraggingWork ? "dragging" : ""}`}
                style={{ padding: "20px 16px" }}
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingWork(true);
                }}
                onDragLeave={() => setIsDraggingWork(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDraggingWork(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) void handlePickHandwrittenFile(file);
                }}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  style={{ display: "none" }}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handlePickHandwrittenFile(file);
                    e.target.value = "";
                  }}
                />
                {workImage ? (
                  <div>
                    <img
                      src={workImage.previewDataUrl}
                      alt="手寫算式預覽"
                      style={{
                        maxWidth: "100%",
                        maxHeight: 280,
                        borderRadius: 12,
                        display: "block",
                        margin: "0 auto 8px",
                        background: "#fff",
                      }}
                    />
                    <span style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>
                      點擊更換圖片或按 Ctrl+V 重新貼上
                    </span>
                  </div>
                ) : (
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      gap: 6,
                    }}
                  >
                    <div style={{ display: "flex", gap: 10, color: "var(--primary)" }}>
                      <Upload size={26} />
                      <ClipboardPaste size={26} />
                    </div>
                    <strong style={{ fontSize: "0.94rem" }}>
                      上傳手寫紙本照片／電子白板截圖，或按 Ctrl+V 貼上
                    </strong>
                  </div>
                )}
              </div>

              <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!workImage || isGrading}
                  onClick={() => void handleRunGrading()}
                >
                  {isGrading ? (
                    <>
                      <div className="spinner" style={{ width: 15, height: 15, borderWidth: 2 }} />
                      AI 正在辨識手寫步驟與診斷...
                    </>
                  ) : (
                    <>
                      <Sparkles size={16} /> 開始 AI 批改手寫算式
                    </>
                  )}
                </button>
                {workImage && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => {
                      setWorkImage(null);
                      setGradingResult(null);
                      setGradingError(null);
                    }}
                  >
                    清除圖片
                  </button>
                )}
              </div>

              {gradingError && <div className="auth-feedback is-error">{gradingError}</div>}

              {gradingResult && (
                <div
                  className={`math-grading-card verdict-${gradingResult.verdict.toLowerCase()}`}
                  style={{ display: "grid", gap: 12 }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      flexWrap: "wrap",
                      gap: 8,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      {gradingResult.verdict === "CORRECT" ? (
                        <CheckCircle2 size={22} color="var(--primary)" />
                      ) : gradingResult.verdict === "INCORRECT" ? (
                        <XCircle size={22} color="var(--danger)" />
                      ) : (
                        <AlertTriangle size={22} color="var(--secondary)" />
                      )}
                      <strong style={{ fontSize: "1.05rem" }}>
                        批改結果：
                        {MATH_VERDICT_LABELS[gradingResult.verdict] ?? gradingResult.verdict}
                      </strong>
                    </div>

                    {onRate && (
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={isRatingSubmitting}
                        onClick={() => void triggerRate(gradingResult.suggestedRating)}
                      >
                        一鍵套用建議評分：{SUGGESTED_LABEL[gradingResult.suggestedRating]}
                      </button>
                    )}
                  </div>

                  {gradingResult.firstErrorStep && (
                    <div className="math-error-step-banner">
                      <strong>第一個出錯位置：</strong>
                      <MathText text={gradingResult.firstErrorStep} />
                    </div>
                  )}

                  {gradingResult.transcribedWorkLatex && (
                    <div className="math-sub-box">
                      <div className="math-sub-label">辨識出的手寫算式</div>
                      <MathText text={gradingResult.transcribedWorkLatex} />
                    </div>
                  )}

                  {gradingResult.diagnosisZh && (
                    <div className="math-sub-box">
                      <div className="math-sub-label">診斷與原因分析</div>
                      <MathText text={gradingResult.diagnosisZh} />
                    </div>
                  )}

                  {gradingResult.correctionSteps.length > 0 && (
                    <div style={{ display: "grid", gap: 8 }}>
                      <div className="math-sub-label">接續修正步驟</div>
                      {gradingResult.correctionSteps.map((step, i) => (
                        <div key={i} className="math-step-card">
                          <div className="math-step-head">
                            <span className="badge badge-mastered">
                              步驟 {step.stepNumber || i + 1}
                            </span>
                            <strong>{step.titleZh}</strong>
                          </div>
                          {step.mathLatex && (
                            <MathText text={step.mathLatex} displayMode="formula-block" />
                          )}
                          {step.explanationZh && <MathText text={step.explanationZh} />}
                        </div>
                      ))}
                    </div>
                  )}

                  {gradingResult.tipZh && (
                    <div className="math-pitfall-box">
                      <strong>考場防錯提醒：</strong>
                      <MathText text={gradingResult.tipZh} />
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 分步詳解與最終答案 */}
          {(stepsShown > 0 || showFinalAnswer) && (
            <div className="card" style={{ display: "grid", gap: 14 }}>
              <div style={{ fontWeight: 700, fontSize: "1.02rem" }}>
                分步詳解（已展開 {Math.min(stepsShown, steps.length)} / {steps.length} 步）
              </div>

              {steps.slice(0, stepsShown).map((step, idx) => (
                <div key={idx} className="math-step-card">
                  <div className="math-step-head">
                    <span className="badge badge-mastered">Step {step.stepNumber || idx + 1}</span>
                    <strong>{step.titleZh}</strong>
                  </div>
                  {step.mathLatex && (
                    <div className="math-formula-box">
                      <MathText text={step.mathLatex} displayMode="formula-block" />
                    </div>
                  )}
                  {step.explanationZh && (
                    <div style={{ fontSize: "0.94rem" }}>
                      <MathText text={step.explanationZh} />
                    </div>
                  )}
                </div>
              ))}

              {stepsShown < steps.length && (
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setStepsShown((n) => Math.min(steps.length, n + 1))}
                >
                  展開下一步（Step {stepsShown + 1}）
                </button>
              )}

              {(showFinalAnswer || (steps.length > 0 && stepsShown >= steps.length)) && (
                <>
                  {problem.finalAnswerLatex && (
                    <div className="card-soft" style={{ display: "grid", gap: 6 }}>
                      <div style={{ fontWeight: 700, fontSize: "0.9rem" }}>最終答案</div>
                      <MathText text={problem.finalAnswerLatex} displayMode="formula-block" />
                    </div>
                  )}
                  <ComparisonTableCard table={problem.comparisonTable} />
                  {problem.commonMistakesZh && (
                    <div className="math-pitfall-box">
                      <div
                        style={{
                          fontWeight: 700,
                          marginBottom: 4,
                          display: "flex",
                          alignItems: "center",
                          gap: 6,
                        }}
                      >
                        <AlertTriangle size={16} /> 常見易錯點提醒
                      </div>
                      <MathText text={problem.commonMistakesZh} />
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </>
      )}

      {/* 底部 SM-2 熟練度評分按鈕（CALCULATION 常駐顯示；CONCEPT_MCQ 作答後顯示供手動調整） */}
      {onRate && (!isConceptMcq || mcqAnswered) && (
        <div className="card" style={{ display: "grid", gap: 10 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: 8,
            }}
          >
            <strong style={{ fontSize: "0.95rem", display: "flex", alignItems: "center", gap: 6 }}>
              <HelpCircle size={16} color="var(--primary)" />
              {isConceptMcq
                ? "手動調整本次 SM-2 熟練度評分（已自動依作答結果記錄）"
                : "記錄本次作答熟練度（自動計算 SM-2 下次複習時間）"}
            </strong>
            {hintsShown > 0 && (
              <span style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>
                本次已使用 {hintsShown} 層提示
              </span>
            )}
          </div>
          <div className="math-rating-grid">
            {(["AGAIN", "HARD", "GOOD", "EASY"] as ReviewRating[]).map((rating) => {
              const info = activeRatingLabels[rating];
              const preview = ratingPreviews?.[rating];
              const isSelectedRating = isConceptMcq && mcqAppliedRating === rating;
              return (
                <button
                  key={rating}
                  type="button"
                  disabled={isRatingSubmitting}
                  className={`math-rating-btn tone-${info.tone} ${isSelectedRating ? "is-selected-rating" : ""}`}
                  onClick={() =>
                    void triggerRate(
                      rating,
                      isConceptMcq ? (isMcqCorrect ? "CORRECT" : "INCORRECT") : undefined
                    )
                  }
                >
                  <strong>
                    {info.label}
                    {isSelectedRating ? " ✓" : ""}
                  </strong>
                  <span style={{ fontSize: "0.78rem", opacity: 0.85 }}>
                    {preview ? `下次：${preview}` : info.desc}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* AI 變題錯誤訊息 */}
      {variantError && <div className="auth-feedback is-error">{variantError}</div>}

      {/* AI 類似變題互動區 */}
      {variantData && (
        <div className="card math-variant-wrapper" style={{ display: "grid", gap: 14 }}>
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
              <Sparkles size={18} color="var(--secondary)" />
              <strong style={{ fontSize: "1.05rem" }}>
                {normalizeProblemType(variantData.problem.problemType) === "CONCEPT_MCQ"
                  ? "AI 同觀念新情境選擇題變題"
                  : "AI 延伸類似變題"}
              </strong>
            </div>
            {onSaveVariantToCourse && (
              <button
                type="button"
                className={`btn ${variantSaved ? "btn-outline" : "btn-primary"}`}
                disabled={isSavingVariant || variantSaved}
                onClick={() => void handleSaveVariant()}
              >
                {variantSaved ? (
                  <>
                    <BookmarkCheck size={16} /> 已收藏至課程題庫
                  </>
                ) : (
                  <>
                    <BookmarkPlus size={16} />{" "}
                    {isSavingVariant ? "收藏中..." : "收藏此變題進課程題庫"}
                  </>
                )}
              </button>
            )}
          </div>

          {variantData.variationNoteZh && (
            <div className="math-sub-box">
              <div className="math-sub-label">變題設計與觀念連結</div>
              <MathText text={variantData.variationNoteZh} />
            </div>
          )}

          <MathProblemWorkbench
            problem={variantData.problem}
            subjectType={subjectType}
            enableVariantGenerator={false}
            compact
            resetKey={variantData.problem.statementEnLatex || variantData.problem.statementZhLatex}
          />
        </div>
      )}
    </div>
  );
};
