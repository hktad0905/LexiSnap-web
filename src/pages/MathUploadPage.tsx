import React, { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  FileText,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { MathCourseModal } from "../components/MathCourseModal";
import { MathText } from "../components/MathText";
import { compressBookImageFile, type CompressedBookImage } from "../lib/imageCompressor";
import { analyzeMathLectureViaProxy } from "../lib/mathAiClient";
import { isPdfFile, loadPdfDocument, type LoadedPdfHandle } from "../lib/pdfRenderer";
import {
  MATH_DIFFICULTY_LABELS,
  MATH_SEGMENT_KIND_LABELS,
  type ExtractedMathProblem,
  type MathCourseRow,
  type MathLectureAnalysisResult,
} from "../types/mathModels";

interface SelectableMathProblem {
  id: string;
  problem: ExtractedMathProblem;
  selected: boolean;
}

interface MathUploadPageProps {
  userId: string;
  courses: MathCourseRow[];
  onCreateCourse: (title: string, subtitle: string, colorHex: string) => Promise<MathCourseRow>;
  onSaveRemote: (params: {
    userId: string;
    courseSyncId: string;
    chapter: string;
    pageLabel: string;
    thumbnailBlob: Blob | null;
    titleZh: string;
    summaryZh: string;
    segments: MathLectureAnalysisResult["segments"];
    formulas: MathLectureAnalysisResult["keyFormulas"];
    terms: MathLectureAnalysisResult["academicTerms"];
    selectedProblems: ExtractedMathProblem[];
  }) => Promise<{ lectureSyncId: string; addedProblemCount: number }>;
  onSaved: (courseSyncId: string, lectureSyncId: string, addedProblemCount: number) => Promise<void>;
}

export const MathUploadPage: React.FC<MathUploadPageProps> = ({
  userId,
  courses,
  onCreateCourse,
  onSaveRemote,
  onSaved,
}) => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedCourseId, setSelectedCourseId] = useState<string>(
    () => searchParams.get("courseId") || courses[0]?.sync_id || ""
  );
  const [chapter, setChapter] = useState("");
  const [pageLabel, setPageLabel] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [compressed, setCompressed] = useState<CompressedBookImage | null>(null);
  const [pdfHandle, setPdfHandle] = useState<LoadedPdfHandle | null>(null);
  const [pdfPageNumber, setPdfPageNumber] = useState(1);
  const [pdfPageInput, setPdfPageInput] = useState("1");
  const [isRenderingPdf, setIsRenderingPdf] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showCreateCourse, setShowCreateCourse] = useState(false);

  const [analysis, setAnalysis] = useState<MathLectureAnalysisResult | null>(null);
  const [titleDraft, setTitleDraft] = useState("");
  const [summaryDraft, setSummaryDraft] = useState("");
  const [editingMeta, setEditingMeta] = useState(false);
  const [problemItems, setProblemItems] = useState<SelectableMathProblem[]>([]);
  const [reviewTab, setReviewTab] = useState<"segments" | "formulas" | "problems">("segments");

  useEffect(() => {
    if (!selectedCourseId && courses.length > 0) {
      setSelectedCourseId(courses[0].sync_id);
    }
  }, [courses, selectedCourseId]);

  useEffect(() => {
    return () => {
      if (pdfHandle) {
        void pdfHandle.destroy();
      }
    };
  }, [pdfHandle]);

  const renderPdfPage = async (handle: LoadedPdfHandle, targetPage: number) => {
    const safePage = Math.min(Math.max(1, Math.round(targetPage)), handle.pageCount);
    setIsRenderingPdf(true);
    setErrorMsg(null);
    setPdfPageNumber(safePage);
    setPdfPageInput(String(safePage));
    try {
      const processed = await handle.renderPage(safePage);
      setCompressed(processed);
      setPageLabel(`p. ${safePage}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : `無法渲染 PDF 第 ${safePage} 頁`);
    } finally {
      setIsRenderingPdf(false);
    }
  };

  const handleSelectedFile = async (blob: Blob) => {
    setErrorMsg(null);
    setAnalysis(null);
    if (isPdfFile(blob)) {
      setIsRenderingPdf(true);
      try {
        if (pdfHandle) {
          await pdfHandle.destroy();
        }
        const pdfFile =
          blob instanceof File
            ? blob
            : new File([blob], "lecture.pdf", { type: "application/pdf" });
        const loaded = await loadPdfDocument(pdfFile);
        setPdfHandle(loaded);
        await renderPdfPage(loaded, 1);
      } catch (err) {
        setPdfHandle(null);
        setCompressed(null);
        setIsRenderingPdf(false);
        setErrorMsg(
          err instanceof Error
            ? `無法開啟 PDF 檔案：${err.message}`
            : "無法開啟 PDF 檔案，請確認檔案未加密或未損毀。"
        );
      }
      return;
    }

    if (pdfHandle) {
      void pdfHandle.destroy();
      setPdfHandle(null);
    }
    try {
      const processed = await compressBookImageFile(blob, null);
      setCompressed(processed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "無法處理講義圖片");
    }
  };

  // 支援直接按 Ctrl+V 貼上講義截圖
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (analysis) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith("image/")) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            void handleSelectedFile(blob);
            return;
          }
        }
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdfHandle, analysis]);

  const handleStartAnalyze = async () => {
    if (!compressed || isAnalyzing) return;
    setIsAnalyzing(true);
    setErrorMsg(null);
    try {
      const courseTitle = courses.find((c) => c.sync_id === selectedCourseId)?.title;
      const result = await analyzeMathLectureViaProxy({
        imageBase64Jpeg: compressed.aiBase64Jpeg,
        courseTitleHint: courseTitle,
      });
      setAnalysis(result);
      setTitleDraft(result.titleZh || "");
      setSummaryDraft(result.summaryZh || "");
      setProblemItems(
        (result.extractedProblems ?? []).map((p) => ({
          id: crypto.randomUUID(),
          problem: p,
          selected: true,
        }))
      );
      setReviewTab("segments");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "AI 數學講義解析失敗，請稍後重試。");
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleSave = async () => {
    if (!analysis || isSaving) return;
    setIsSaving(true);
    setErrorMsg(null);
    try {
      let targetCourseId = selectedCourseId;
      if (!targetCourseId) {
        const created = await onCreateCourse("微積分與數學講義", "預設課程", "#213037");
        targetCourseId = created.sync_id;
        setSelectedCourseId(targetCourseId);
      }

      const { lectureSyncId, addedProblemCount } = await onSaveRemote({
        userId,
        courseSyncId: targetCourseId,
        chapter,
        pageLabel,
        thumbnailBlob: compressed?.thumbnailBlob ?? null,
        titleZh: titleDraft.trim() || analysis.titleZh || "數學講義筆記",
        summaryZh: summaryDraft.trim(),
        segments: analysis.segments,
        formulas: analysis.keyFormulas,
        terms: analysis.academicTerms,
        selectedProblems: problemItems.filter((i) => i.selected).map((i) => i.problem),
      });

      await onSaved(targetCourseId, lectureSyncId, addedProblemCount);
      navigate(`/math/courses/${targetCourseId}/lectures/${lectureSyncId}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "儲存講義失敗，請稍後重試。");
    } finally {
      setIsSaving(false);
    }
  };

  const selectedProblemCount = problemItems.filter((i) => i.selected).length;

  return (
    <div>
      <div className="page-header">
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <button type="button" className="icon-btn" onClick={() => navigate("/math")}>
            <ArrowLeft size={20} />
          </button>
          <div>
            <h2 className="page-title">匯入數學講義圖片／PDF AI 翻譯與題庫整理</h2>
            <p className="page-subtitle">
              支援拖放講義照片、<strong>PDF 多頁自由預覽</strong>，或按 <strong>Ctrl + V</strong> 貼上投影片／課本截圖
            </p>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="auth-feedback is-error" style={{ marginBottom: 16 }}>
          {errorMsg}
        </div>
      )}

      {!analysis ? (
        <div style={{ display: "grid", gap: 18 }}>
          <div
            className={`dropzone ${isDragging ? "dragging" : ""}`}
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const file = e.dataTransfer.files?.[0];
              if (file) void handleSelectedFile(file);
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,application/pdf,.pdf"
              style={{ display: "none" }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleSelectedFile(file);
                e.target.value = "";
              }}
            />
            {isRenderingPdf ? (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: 10,
                  padding: "24px 0",
                }}
              >
                <div className="spinner" />
                <span>正在渲染 PDF 第 {pdfPageNumber} 頁...</span>
              </div>
            ) : compressed ? (
              <div>
                <img
                  src={compressed.previewDataUrl}
                  alt="待解析數學講義預覽"
                  style={{
                    maxWidth: "100%",
                    maxHeight: 420,
                    borderRadius: 12,
                    display: "block",
                    margin: "0 auto 12px",
                    background: "#fff",
                  }}
                />
                <span style={{ fontSize: "0.86rem", color: "var(--text-muted)" }}>
                  點擊更換講義圖片或 PDF，或直接按 Ctrl+V 貼上新截圖
                </span>
              </div>
            ) : (
              <div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "center",
                    gap: 14,
                    color: "var(--primary)",
                  }}
                >
                  <Upload size={34} />
                  <FileText size={34} />
                  <ClipboardPaste size={34} />
                </div>
                <h3 style={{ margin: "12px 0 6px" }}>
                  拖拉數學原文講義照片或 PDF 至此、點擊選檔，或按 Ctrl+V 貼上截圖
                </h3>
                <p style={{ margin: 0, fontSize: "0.88rem", color: "var(--text-muted)" }}>
                  自動保留 LaTeX 數學公式、逐段翻譯成台灣微積分繁體術語、彙整重點公式並擷取例題／習題與分步詳解
                </p>
              </div>
            )}
          </div>

          {pdfHandle && (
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
                <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                  <FileText size={18} color="var(--primary)" />
                  <strong
                    style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                  >
                    {pdfHandle.fileName}
                  </strong>
                  <span className="badge badge-mastered">共 {pdfHandle.pageCount} 頁</span>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={pdfPageNumber <= 1 || isRenderingPdf}
                    onClick={() => void renderPdfPage(pdfHandle, pdfPageNumber - 1)}
                  >
                    <ChevronLeft size={16} /> 上一頁
                  </button>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const parsed = Number.parseInt(pdfPageInput, 10);
                      if (!Number.isNaN(parsed)) {
                        void renderPdfPage(pdfHandle, parsed);
                      }
                    }}
                    style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                  >
                    <input
                      type="number"
                      min={1}
                      max={pdfHandle.pageCount}
                      className="input"
                      value={pdfPageInput}
                      onChange={(e) => setPdfPageInput(e.target.value)}
                      style={{ width: 74, textAlign: "center", padding: "7px 8px" }}
                    />
                    <span style={{ fontSize: "0.86rem", color: "var(--text-muted)" }}>
                      / {pdfHandle.pageCount}
                    </span>
                    <button
                      type="submit"
                      className="btn btn-outline"
                      disabled={isRenderingPdf}
                      style={{ padding: "7px 11px" }}
                    >
                      跳頁
                    </button>
                  </form>
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={pdfPageNumber >= pdfHandle.pageCount || isRenderingPdf}
                    onClick={() => void renderPdfPage(pdfHandle, pdfPageNumber + 1)}
                  >
                    下一頁 <ChevronRight size={16} />
                  </button>
                </div>
              </div>

              {pdfHandle.pageCount > 2 && (
                <input
                  type="range"
                  min={1}
                  max={pdfHandle.pageCount}
                  value={pdfPageNumber}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setPdfPageNumber(next);
                    setPdfPageInput(String(next));
                  }}
                  onMouseUp={(e) =>
                    void renderPdfPage(pdfHandle, Number((e.target as HTMLInputElement).value))
                  }
                  onTouchEnd={(e) =>
                    void renderPdfPage(pdfHandle, Number((e.target as HTMLInputElement).value))
                  }
                  style={{ width: "100%" }}
                />
              )}
            </div>
          )}

          <div className="card" style={{ display: "grid", gap: 14 }}>
            <div style={{ fontWeight: 700 }}>歸檔課程與頁次資訊</div>

            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
              <select
                className="select"
                value={selectedCourseId}
                onChange={(e) => setSelectedCourseId(e.target.value)}
                style={{ flex: "1 1 220px" }}
              >
                {courses.length === 0 && (
                  <option value="">（將自動建立「微積分與數學講義」）</option>
                )}
                {courses.map((c) => (
                  <option key={c.sync_id} value={c.sync_id}>
                    {c.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setShowCreateCourse(true)}
              >
                <Plus size={16} /> 新建課程
              </button>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1.3fr 0.7fr", gap: 10 }}>
              <input
                className="input"
                value={chapter}
                onChange={(e) => setChapter(e.target.value)}
                placeholder="章節名稱（選填，例如 Ch.3 微分法與鏈鎖律）"
              />
              <input
                className="input"
                value={pageLabel}
                onChange={(e) => setPageLabel(e.target.value)}
                placeholder="頁碼（例如 p. 12）"
              />
            </div>

            <button
              type="button"
              className="btn btn-primary"
              disabled={!compressed || isAnalyzing || isRenderingPdf}
              onClick={() => void handleStartAnalyze()}
              style={{ padding: "12px 18px" }}
            >
              {isAnalyzing ? (
                <>
                  <div className="spinner" style={{ width: 16, height: 16, borderWidth: 2 }} />
                  AI 正在翻譯數學講義、解析公式與擷取題目...
                </>
              ) : (
                <>
                  <Sparkles size={17} /> 開始 AI 講義翻譯與解題整理
                </>
              )}
            </button>
          </div>
        </div>
      ) : (
        <div style={{ display: "grid", gap: 16 }}>
          <div
            className="card"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: 12,
            }}
          >
            <div className="badge-row">
              <button
                type="button"
                className={`chip ${reviewTab === "segments" ? "active" : ""}`}
                onClick={() => setReviewTab("segments")}
              >
                逐段翻譯（{analysis.segments.length}）
              </button>
              <button
                type="button"
                className={`chip ${reviewTab === "formulas" ? "active" : ""}`}
                onClick={() => setReviewTab("formulas")}
              >
                重點公式與專有名詞（{analysis.keyFormulas.length + analysis.academicTerms.length}）
              </button>
              <button
                type="button"
                className={`chip ${reviewTab === "problems" ? "active" : ""}`}
                onClick={() => setReviewTab("problems")}
              >
                偵測到的題目（已選 {selectedProblemCount} / {problemItems.length}）
              </button>
            </div>

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setAnalysis(null)}
              >
                {pdfHandle ? "回 PDF 切換他頁" : "重新選擇圖片／PDF"}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={isSaving}
                onClick={() => void handleSave()}
              >
                <Check size={16} />
                {isSaving
                  ? "同步儲存中..."
                  : `儲存講義＋收錄 ${selectedProblemCount} 題`}
              </button>
            </div>
          </div>

          {reviewTab === "segments" && (
            <div style={{ display: "grid", gap: 14 }}>
              <div className="card" style={{ display: "grid", gap: 12 }}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                  }}
                >
                  <strong style={{ fontSize: "1.05rem", color: "var(--primary)" }}>
                    {titleDraft || "本頁核心觀念"}
                  </strong>
                  <button
                    type="button"
                    className="btn btn-outline"
                    style={{ padding: "5px 10px", fontSize: "0.82rem" }}
                    onClick={() => setEditingMeta((v) => !v)}
                  >
                    {editingMeta ? "完成編輯" : "編輯標題／摘要"}
                  </button>
                </div>

                {editingMeta ? (
                  <>
                    <label>
                      <div style={{ fontSize: "0.84rem", fontWeight: 700, marginBottom: 6 }}>
                        講義中文標題
                      </div>
                      <input
                        className="input"
                        value={titleDraft}
                        onChange={(e) => setTitleDraft(e.target.value)}
                      />
                    </label>
                    <label>
                      <div style={{ fontSize: "0.84rem", fontWeight: 700, marginBottom: 6 }}>
                        本頁核心觀念摘要（支援 $...$ 公式）
                      </div>
                      <textarea
                        className="textarea"
                        rows={3}
                        value={summaryDraft}
                        onChange={(e) => setSummaryDraft(e.target.value)}
                      />
                    </label>
                  </>
                ) : (
                  summaryDraft && <MathText text={summaryDraft} />
                )}
              </div>

              {analysis.segments.map((seg, idx) => (
                <div key={idx} className={`card math-segment-card kind-${seg.kind.toLowerCase()}`}>
                  <div className="badge-row" style={{ marginBottom: 8 }}>
                    <span className={`badge math-kind-badge kind-${seg.kind.toLowerCase()}`}>
                      {MATH_SEGMENT_KIND_LABELS[seg.kind] ?? seg.kind}
                    </span>
                    {seg.titleZh && <strong>{seg.titleZh}</strong>}
                    {seg.titleEn && (
                      <span style={{ fontSize: "0.84rem", color: "var(--text-muted)" }}>
                        {seg.titleEn}
                      </span>
                    )}
                  </div>
                  {seg.englishLatex && (
                    <div className="math-en-block">
                      <MathText text={seg.englishLatex} />
                    </div>
                  )}
                  {seg.chineseZhLatex && (
                    <div className="math-zh-block">
                      <MathText text={seg.chineseZhLatex} />
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {reviewTab === "formulas" && (
            <div style={{ display: "grid", gap: 16 }}>
              <div className="card" style={{ display: "grid", gap: 12 }}>
                <div style={{ fontWeight: 700, fontSize: "1.02rem" }}>
                  重點公式卡片（{analysis.keyFormulas.length}）
                </div>
                {analysis.keyFormulas.length === 0 ? (
                  <p style={{ margin: 0, color: "var(--text-muted)" }}>本頁未偵測到獨立重點公式。</p>
                ) : (
                  analysis.keyFormulas.map((f, idx) => (
                    <div key={idx} className="math-formula-card">
                      <div className="badge-row" style={{ marginBottom: 6 }}>
                        <strong style={{ color: "var(--primary)" }}>{f.nameZh}</strong>
                        {f.nameEn && (
                          <span style={{ fontSize: "0.84rem", color: "var(--text-muted)" }}>
                            {f.nameEn}
                          </span>
                        )}
                      </div>
                      <div className="math-formula-box">
                        <MathText text={f.formulaLatex} displayMode="formula-block" />
                      </div>
                      {f.whenToUseZh && (
                        <div style={{ fontSize: "0.88rem", marginTop: 6 }}>
                          <strong>使用時機：</strong>
                          <MathText text={f.whenToUseZh} />
                        </div>
                      )}
                      {f.commonPitfallZh && (
                        <div className="math-pitfall-box" style={{ marginTop: 6 }}>
                          <strong>易錯提醒：</strong>
                          <MathText text={f.commonPitfallZh} />
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>

              <div className="card" style={{ display: "grid", gap: 12 }}>
                <div style={{ fontWeight: 700, fontSize: "1.02rem" }}>
                  本頁數理專有名詞（{analysis.academicTerms.length}，閱讀時點擊即享 0 Token 秒查）
                </div>
                {analysis.academicTerms.length === 0 ? (
                  <p style={{ margin: 0, color: "var(--text-muted)" }}>本頁無額外專有名詞清單。</p>
                ) : (
                  analysis.academicTerms.map((t, idx) => (
                    <div key={idx} className="math-sub-box">
                      <div className="badge-row">
                        <strong style={{ color: "var(--primary)" }}>{t.termEn}</strong>
                        <span className="badge badge-mastered">{t.termZh}</span>
                      </div>
                      {t.explanationZh && (
                        <div style={{ fontSize: "0.9rem", marginTop: 4 }}>
                          <MathText text={t.explanationZh} />
                        </div>
                      )}
                      {t.exampleFormulaLatex && (
                        <div style={{ marginTop: 6 }}>
                          <MathText text={t.exampleFormulaLatex} displayMode="formula-block" />
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {reviewTab === "problems" && (
            <div style={{ display: "grid", gap: 12 }}>
              {problemItems.length === 0 ? (
                <div className="card" style={{ textAlign: "center", padding: 32, color: "var(--text-muted)" }}>
                  本頁講義未偵測到獨立例題或習題，您仍可直接儲存逐段翻譯與重點公式。
                </div>
              ) : (
                <>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={() =>
                        setProblemItems((list) => list.map((i) => ({ ...i, selected: true })))
                      }
                    >
                      全選收錄
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={() =>
                        setProblemItems((list) => list.map((i) => ({ ...i, selected: false })))
                      }
                    >
                      全部取消
                    </button>
                  </div>

                  {problemItems.map((item) => (
                    <div
                      key={item.id}
                      className="card"
                      style={{
                        opacity: item.selected ? 1 : 0.6,
                        borderColor: item.selected ? "var(--primary)" : "var(--border)",
                        display: "grid",
                        gap: 10,
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 8,
                        }}
                      >
                        <label
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 10,
                            cursor: "pointer",
                            flex: 1,
                            flexWrap: "wrap",
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={item.selected}
                            onChange={() =>
                              setProblemItems((list) =>
                                list.map((x) =>
                                  x.id === item.id ? { ...x, selected: !x.selected } : x
                                )
                              )
                            }
                          />
                          <strong>{item.problem.problemLabel || "擷取題目"}</strong>
                          {item.problem.topicTag && (
                            <span className="badge badge-new">{item.problem.topicTag}</span>
                          )}
                          <span className="badge badge-cefr">
                            {MATH_DIFFICULTY_LABELS[item.problem.difficulty] ??
                              item.problem.difficulty}
                          </span>
                        </label>
                        <button
                          type="button"
                          className="icon-btn"
                          title="移除此題"
                          onClick={() =>
                            setProblemItems((list) => list.filter((x) => x.id !== item.id))
                          }
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>

                      {item.problem.statementEnLatex && (
                        <div className="math-en-block">
                          <MathText text={item.problem.statementEnLatex} />
                        </div>
                      )}
                      {item.problem.statementZhLatex && (
                        <div className="math-zh-block">
                          <MathText text={item.problem.statementZhLatex} />
                        </div>
                      )}
                      {item.problem.finalAnswerLatex && (
                        <div className="math-sub-box">
                          <div className="math-sub-label">參考答案（附 {item.problem.hintsZh.length} 層提示與 {item.problem.solutionSteps.length} 步詳解）</div>
                          <MathText text={item.problem.finalAnswerLatex} displayMode="formula-block" />
                        </div>
                      )}
                    </div>
                  ))}
                </>
              )}
            </div>
          )}
        </div>
      )}

      {showCreateCourse && (
        <MathCourseModal
          titleText="新建數學課程"
          confirmLabel="建立並選取"
          onClose={() => setShowCreateCourse(false)}
          onSubmit={async (title, subtitle, color) => {
            const created = await onCreateCourse(title, subtitle, color);
            setSelectedCourseId(created.sync_id);
          }}
        />
      )}
    </div>
  );
};
