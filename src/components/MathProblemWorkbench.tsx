import React, { useEffect, useMemo, useRef, useState } from "react";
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
import { MathText } from "./MathText";
import { compressBookImageFile, type CompressedBookImage } from "../lib/imageCompressor";
import { generateMathVariantViaProxy, gradeMathSolutionViaProxy } from "../lib/mathAiClient";
import { calculateNextSrs, type ReviewRating } from "../lib/quizEngine";
import {
  MATH_DIFFICULTY_LABELS,
  MATH_MASTERY_LABELS,
  MATH_VERDICT_LABELS,
  type ExtractedMathProblem,
  type MathGradingResult,
  type MathProblemRow,
  type MathSuggestedRating,
  type MathVariantResult,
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

const SUGGESTED_LABEL: Record<MathSuggestedRating, string> = {
  AGAIN: "不會／算錯（AGAIN）",
  HARD: "看提示才對（HARD）",
  GOOD: "獨立算對（GOOD）",
};

export const MathProblemWorkbench: React.FC<MathProblemWorkbenchProps> = ({
  problem,
  problemRow,
  courseTitle,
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

  // 換題時自動重設展開與批改狀態
  useEffect(() => {
    setHintsShown(0);
    setStepsShown(0);
    setShowFinalAnswer(false);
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
      const res = await generateMathVariantViaProxy(problem);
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

  const triggerRate = async (rating: ReviewRating) => {
    if (!onRate || isRatingSubmitting) return;
    await onRate({
      rating,
      hintsUsed: hintsShown,
      gradingVerdict: gradingResult?.verdict,
      errorSummaryZh: gradingResult
        ? [gradingResult.firstErrorStep, gradingResult.diagnosisZh].filter(Boolean).join("：")
        : "",
    });
  };

  const allSolutionRevealed =
    (steps.length === 0 || stepsShown >= steps.length) && showFinalAnswer;

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {/* 題幹卡 */}
      <div className="card" style={{ padding: compact ? "16px 18px" : "22px 24px", display: "grid", gap: 14 }}>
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
              {problem.problemLabel || "數學練習題"}
            </strong>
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

        {/* 互動控制列：提示、逐步解答、手寫批改、變題 */}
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
          {enableVariantGenerator && (
            <button
              type="button"
              className="btn btn-outline"
              disabled={isGeneratingVariant}
              onClick={() => void handleGenerateVariant()}
            >
              <Sparkles size={16} />
              {isGeneratingVariant ? "AI 出題中..." : "AI 出類似變題"}
            </button>
          )}
        </div>
      </div>

      {/* 漸進提示區 */}
      {hintsShown > 0 && (
        <div className="card math-hints-card">
          <div style={{ fontWeight: 700, marginBottom: 10, display: "flex", alignItems: "center", gap: 6 }}>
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

      {/* 手寫算式 AI 批改面板 */}
      {showGrader && (
        <div className="card" style={{ display: "grid", gap: 14 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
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
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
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

          {gradingError && (
            <div className="auth-feedback is-error">{gradingError}</div>
          )}

          {gradingResult && (
            <div
              className={`math-grading-card verdict-${gradingResult.verdict.toLowerCase()}`}
              style={{ display: "grid", gap: 12 }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  {gradingResult.verdict === "CORRECT" ? (
                    <CheckCircle2 size={22} color="var(--primary)" />
                  ) : gradingResult.verdict === "INCORRECT" ? (
                    <XCircle size={22} color="var(--danger)" />
                  ) : (
                    <AlertTriangle size={22} color="var(--secondary)" />
                  )}
                  <strong style={{ fontSize: "1.05rem" }}>
                    批改結果：{MATH_VERDICT_LABELS[gradingResult.verdict] ?? gradingResult.verdict}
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
                        <span className="badge badge-mastered">步驟 {step.stepNumber || i + 1}</span>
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
              {problem.commonMistakesZh && (
                <div className="math-pitfall-box">
                  <div style={{ fontWeight: 700, marginBottom: 4, display: "flex", alignItems: "center", gap: 6 }}>
                    <AlertTriangle size={16} /> 常見易錯點提醒
                  </div>
                  <MathText text={problem.commonMistakesZh} />
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* 底部 SM-2 熟練度評分按鈕 */}
      {onRate && (
        <div className="card" style={{ display: "grid", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
            <strong style={{ fontSize: "0.95rem", display: "flex", alignItems: "center", gap: 6 }}>
              <HelpCircle size={16} color="var(--primary)" />
              記錄本次作答熟練度（自動計算 SM-2 下次複習時間）
            </strong>
            {hintsShown > 0 && (
              <span style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>
                本次已使用 {hintsShown} 層提示
              </span>
            )}
          </div>
          <div className="math-rating-grid">
            {(["AGAIN", "HARD", "GOOD", "EASY"] as ReviewRating[]).map((rating) => {
              const info = RATING_LABELS[rating];
              const preview = ratingPreviews?.[rating];
              return (
                <button
                  key={rating}
                  type="button"
                  disabled={isRatingSubmitting}
                  className={`math-rating-btn tone-${info.tone}`}
                  onClick={() => void triggerRate(rating)}
                >
                  <strong>{info.label}</strong>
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
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
            <div className="badge-row">
              <Sparkles size={18} color="var(--secondary)" />
              <strong style={{ fontSize: "1.05rem" }}>AI 延伸類似變題</strong>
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
                    <BookmarkPlus size={16} /> {isSavingVariant ? "收藏中..." : "收藏此變題進課程題庫"}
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
            enableVariantGenerator={false}
            compact
            resetKey={variantData.problem.statementEnLatex || variantData.problem.statementZhLatex}
          />
        </div>
      )}
    </div>
  );
};
