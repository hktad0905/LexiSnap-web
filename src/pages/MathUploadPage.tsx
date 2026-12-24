import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  FileText,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { CommDiagramCard, ComparisonTableCard } from "../components/CommDiagramCard";
import { MathCourseModal } from "../components/MathCourseModal";
import { MathText } from "../components/MathText";
import { compressBookImageFile, type CompressedBookImage } from "../lib/imageCompressor";
import { analyzeMathLectureViaProxy } from "../lib/mathAiClient";
import { isPdfFile, loadPdfDocument, type LoadedPdfHandle } from "../lib/pdfRenderer";
import {
  MATH_DIFFICULTY_LABELS,
  MATH_PROBLEM_TYPE_LABELS,
  MATH_SEGMENT_KIND_LABELS,
  normalizeProblemType,
  normalizeSubjectType,
  SUBJECT_META,
  type CommDiagramBreakdown,
  type ExtractedMathProblem,
  type MathAcademicTerm,
  type MathCourseRow,
  type MathLectureAnalysisResult,
  type SubjectType,
} from "../types/mathModels";

interface SelectableMathProblem {
  id: string;
  problem: ExtractedMathProblem;
  selected: boolean;
}

interface SelectableAcademicTerm {
  id: string;
  term: MathAcademicTerm;
  selected: boolean;
}

interface MathUploadPageProps {
  userId: string;
  subjectType: SubjectType;
  courses: MathCourseRow[];
  onCreateCourse: (title: string, subtitle: string, colorHex: string) => Promise<MathCourseRow>;
  onSaveRemote: (params: {
    userId: string;
    courseSyncId: string;
    subjectType: SubjectType;
    chapter: string;
    pageLabel: string;
    thumbnailBlob: Blob | null;
    titleZh: string;
    summaryZh: string;
    segments: MathLectureAnalysisResult["segments"];
    diagrams: CommDiagramBreakdown[];
    formulas: MathLectureAnalysisResult["keyFormulas"];
    terms: MathLectureAnalysisResult["academicTerms"];
    selectedTerms: MathAcademicTerm[];
    selectedProblems: ExtractedMathProblem[];
  }) => Promise<{ lectureSyncId: string; addedProblemCount: number; addedTermCount: number }>;
  onSaved: (
    courseSyncId: string,
    lectureSyncId: string,
    addedProblemCount: number,
    addedTermCount: number
  ) => Promise<void>;
}

type ReviewTab = "segments" | "diagrams" | "formulas" | "problems";

export const MathUploadPage: React.FC<MathUploadPageProps> = ({
  userId,
  subjectType,
  courses,
  onCreateCourse,
  onSaveRemote,
  onSaved,
}) => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const meta = SUBJECT_META[subjectType];
  const prefix = meta.routePrefix;
  const isComm = subjectType === "COMM";

  const subjectCourses = useMemo(
    () => courses.filter((c) => normalizeSubjectType(c.subject_type) === subjectType),
    [courses, subjectType]
  );

  const [selectedCourseId, setSelectedCourseId] = useState<string>(() => {
    const fromQuery = searchParams.get("courseId");
    if (fromQuery && subjectCourses.some((c) => c.sync_id === fromQuery)) {
      return fromQuery;
    }
    return subjectCourses[0]?.sync_id || "";
  });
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
  const [termItems, setTermItems] = useState<SelectableAcademicTerm[]>([]);
  const [reviewTab, setReviewTab] = useState<ReviewTab>("segments");

  // 切換學科時重設課程選取與審閱狀態
  useEffect(() => {
    const fromQuery = searchParams.get("courseId");
    if (fromQuery && subjectCourses.some((c) => c.sync_id === fromQuery)) {
      setSelectedCourseId(fromQuery);
    } else if (!subjectCourses.some((c) => c.sync_id === selectedCourseId)) {
      setSelectedCourseId(subjectCourses[0]?.sync_id || "");
    }
  }, [subjectType, subjectCourses, searchParams, selectedCourseId]);

  useEffect(() => {
    setAnalysis(null);
    setProblemItems([]);
    setTermItems([]);
    setEditingMeta(false);
    setErrorMsg(null);
  }, [subjectType]);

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
      const courseTitle = subjectCourses.find((c) => c.sync_id === selectedCourseId)?.title;
      const result = await analyzeMathLectureViaProxy({
        imageBase64Jpeg: compressed.aiBase64Jpeg,
        courseTitleHint: courseTitle,
        subjectType,
      });
      setAnalysis(result);
      setTitleDraft(result.titleZh || "");
      setSummaryDraft(result.summaryZh || "");
      setEditingMeta(false);
      setProblemItems(
        (result.extractedProblems ?? []).map((p) => ({
          id: crypto.randomUUID(),
          problem: p,
          selected: true,
        }))
      );
      setTermItems(
        (result.academicTerms ?? []).map((t) => ({
          id: crypto.randomUUID(),
          term: t,
          selected: isComm,
        }))
      );
      setReviewTab("segments");
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : `AI ${meta.shortTitle}講義解析失敗，請稍後重試。`
      );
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
      if (!targetCourseId || !subjectCourses.some((c) => c.sync_id === targetCourseId)) {
        const created = await onCreateCourse(
          meta.defaultCourseTitle,
          "預設課程",
          meta.defaultCoverHex
        );
        targetCourseId = created.sync_id;
        setSelectedCourseId(targetCourseId);
      }

      const { lectureSyncId, addedProblemCount, addedTermCount } = await onSaveRemote({
        userId,
        courseSyncId: targetCourseId,
        subjectType,
        chapter,
        pageLabel,
        thumbnailBlob: compressed?.thumbnailBlob ?? null,
        titleZh: titleDraft.trim() || analysis.titleZh || `${meta.shortTitle}講義筆記`,
        summaryZh: summaryDraft.trim(),
        segments: analysis.segments,
        diagrams: analysis.diagrams ?? [],
        formulas: analysis.keyFormulas,
        terms: analysis.academicTerms,
        selectedTerms: termItems.filter((i) => i.selected).map((i) => i.term),
        selectedProblems: problemItems.filter((i) => i.selected).map((i) => i.problem),
      });

      await onSaved(targetCourseId, lectureSyncId, addedProblemCount, addedTermCount);
      navigate(`${prefix}/courses/${targetCourseId}/lectures/${lectureSyncId}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "儲存講義失敗，請稍後重試。");
    } finally {
      setIsSaving(false);
    }
  };

  const selectedProblemCount = problemItems.filter((i) => i.selected).length;
  const selectedTermCount = termItems.filter((i) => i.selected).length;
  const showDiagramsTab = isComm;

  return (
    <div>
      <div className="page-header">
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <button type="button" className="icon-btn" onClick={() => navigate(prefix)}>
            <ArrowLeft size={20} />
          </button>
          <div>
            <h2 className="page-title">{meta.uploadTitle}</h2>
            <p className="page-subtitle">{meta.uploadSubtitle}</p>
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
                  alt={`待解析${meta.shortTitle}講義預覽`}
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
                  拖拉{meta.shortTitle}原文講義照片或 PDF 至此、點擊選檔，或按 Ctrl+V 貼上截圖
                </h3>
                <p style={{ margin: 0, fontSize: "0.88rem", color: "var(--text-muted)" }}>
                  {isComm
                    ? "自動拆解系統方塊圖／波形／頻譜／星座圖、整理台灣通訊工程標準縮寫與系統角色，並主動產出觀念比較選擇題與工程計算題"
                    : "忠實逐段翻譯並保留講義原頁公式與符號，僅整理本頁核心摘要與原頁例題，不做講義外延伸"}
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
                {subjectCourses.length === 0 && (
                  <option value="">（將自動建立「{meta.defaultCourseTitle}」）</option>
                )}
                {subjectCourses.map((c) => (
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
                placeholder={meta.chapterPlaceholder}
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
                  {isComm
                    ? "AI 正在翻譯通訊講義、拆解方塊圖與頻譜並設計觀念選擇題..."
                    : "AI 正在忠實翻譯數學講義並整理本頁核心內容..."}
                </>
              ) : (
                <>
                  <Sparkles size={17} />
                  {isComm ? "開始 AI 通訊講義拆解與題庫整理" : "開始 AI 講義忠實翻譯與核心整理"}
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
              {showDiagramsTab && (
                <button
                  type="button"
                  className={`chip ${reviewTab === "diagrams" ? "active" : ""}`}
                  onClick={() => setReviewTab("diagrams")}
                >
                  方塊圖與頻譜（{analysis.diagrams.length}）
                </button>
              )}
              <button
                type="button"
                className={`chip ${reviewTab === "formulas" ? "active" : ""}`}
                onClick={() => setReviewTab("formulas")}
              >
                {isComm
                  ? `公式與縮寫（${analysis.keyFormulas.length} 公式 / 選 ${selectedTermCount} 縮寫）`
                  : `本頁核心公式與名詞（${analysis.keyFormulas.length + analysis.academicTerms.length}）`}
              </button>
              <button
                type="button"
                className={`chip ${reviewTab === "problems" ? "active" : ""}`}
                onClick={() => setReviewTab("problems")}
              >
                偵測題目（已選 {selectedProblemCount} / {problemItems.length}）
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
                  : `儲存講義＋收錄 ${selectedProblemCount} 題${selectedTermCount > 0 ? `＋${selectedTermCount} 張縮寫卡` : ""}`}
              </button>
            </div>
          </div>

          {/* Tab 1: 逐段翻譯（摘要預設 MathText 預覽卡片 + 編輯切換） */}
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

          {/* Tab 2: 方塊圖與頻譜 */}
          {reviewTab === "diagrams" && (
            <div style={{ display: "grid", gap: 14 }}>
              {analysis.diagrams.length === 0 ? (
                <div
                  className="card"
                  style={{ textAlign: "center", padding: 36, color: "var(--text-muted)" }}
                >
                  本頁講義未偵測到系統方塊圖、波形圖、頻譜圖或星座圖，可切換其他分頁檢視逐段翻譯與觀念題。
                </div>
              ) : (
                analysis.diagrams.map((diagram, idx) => (
                  <CommDiagramCard key={idx} diagram={diagram} index={idx} />
                ))
              )}
            </div>
          )}

          {/* Tab 3: 公式與縮寫（支援勾選收錄至術語卡庫） */}
          {reviewTab === "formulas" && (
            <div style={{ display: "grid", gap: 16 }}>
              <div className="card" style={{ display: "grid", gap: 12 }}>
                <div style={{ fontWeight: 700, fontSize: "1.02rem" }}>
                  {isComm
                    ? `重點公式卡片（${analysis.keyFormulas.length}）`
                    : `本頁核心公式（${analysis.keyFormulas.length}）`}
                </div>
                {analysis.keyFormulas.length === 0 ? (
                  <p style={{ margin: 0, color: "var(--text-muted)" }}>本頁未偵測到獨立核心公式。</p>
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
                      {isComm && f.whenToUseZh && (
                        <div style={{ fontSize: "0.88rem", marginTop: 6 }}>
                          <strong>使用時機：</strong>
                          <MathText text={f.whenToUseZh} />
                        </div>
                      )}
                      {isComm && f.commonPitfallZh && (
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
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    flexWrap: "wrap",
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: "1.02rem" }}>
                      {isComm
                        ? `通訊英文縮寫與專有名詞（已勾選 ${selectedTermCount} / ${termItems.length} 張收錄至縮寫卡庫）`
                        : `本頁核心名詞對照（${termItems.length}，閱讀時點擊即享 0 Token 秒查）`}
                    </div>
                    {isComm && termItems.length > 0 && (
                      <div style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>
                        勾選的項目會自動去重並收錄進本課程的「縮寫與術語卡庫」，可直接開啟 4 模式測驗！
                      </div>
                    )}
                  </div>
                  {isComm && termItems.length > 0 && (
                    <div style={{ display: "flex", gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-outline"
                        style={{ padding: "5px 10px", fontSize: "0.82rem" }}
                        onClick={() =>
                          setTermItems((list) => list.map((x) => ({ ...x, selected: true })))
                        }
                      >
                        全選收錄
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline"
                        style={{ padding: "5px 10px", fontSize: "0.82rem" }}
                        onClick={() =>
                          setTermItems((list) => list.map((x) => ({ ...x, selected: false })))
                        }
                      >
                        全部取消
                      </button>
                    </div>
                  )}
                </div>

                {termItems.length === 0 ? (
                  <p style={{ margin: 0, color: "var(--text-muted)" }}>本頁無額外專有名詞清單。</p>
                ) : (
                  termItems.map((item) => {
                    const t = item.term;
                    const roleText = isComm
                      ? (t.systemRoleZh || t.explanationZh || "").trim()
                      : (t.explanationZh || "").trim();
                    return (
                      <div
                        key={item.id}
                        className="math-sub-box"
                        style={{
                          border: isComm
                            ? `1.5px solid ${item.selected ? "var(--primary)" : "var(--border)"}`
                            : "none",
                          opacity: isComm && !item.selected ? 0.6 : 1,
                          display: "grid",
                          gap: 6,
                        }}
                      >
                        <div className="badge-row">
                          {isComm && (
                            <input
                              type="checkbox"
                              checked={item.selected}
                              onChange={() =>
                                setTermItems((list) =>
                                  list.map((x) =>
                                    x.id === item.id ? { ...x, selected: !x.selected } : x
                                  )
                                )
                              }
                              style={{ cursor: "pointer" }}
                            />
                          )}
                          {t.acronym && (
                            <span className="badge comm-acronym-badge">{t.acronym}</span>
                          )}
                          <strong style={{ color: "var(--primary)" }}>{t.termEn}</strong>
                          {t.termZh && <span className="badge badge-mastered">{t.termZh}</span>}
                        </div>
                        {roleText && (
                          <div style={{ fontSize: "0.9rem" }}>
                            <MathText text={roleText} />
                          </div>
                        )}
                        {isComm && t.exampleFormulaLatex && (
                          <div style={{ marginTop: 2 }}>
                            <MathText text={t.exampleFormulaLatex} displayMode="formula-block" />
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* Tab 4: 偵測題目（標記計算題／觀念選擇題） */}
          {reviewTab === "problems" && (
            <div style={{ display: "grid", gap: 12 }}>
              {problemItems.length === 0 ? (
                <div
                  className="card"
                  style={{ textAlign: "center", padding: 32, color: "var(--text-muted)" }}
                >
                  本頁講義未偵測到獨立例題或習題，您仍可直接儲存逐段翻譯、方塊圖與重點公式。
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

                  {problemItems.map((item) => {
                    const pType = normalizeProblemType(item.problem.problemType);
                    const isMcq =
                      pType === "CONCEPT_MCQ" && (item.problem.mcqOptions?.length ?? 0) >= 2;
                    return (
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
                            <span
                              className={`badge ${isMcq ? "badge-comm-mcq" : "badge-new"}`}
                            >
                              {MATH_PROBLEM_TYPE_LABELS[isMcq ? "CONCEPT_MCQ" : "CALCULATION"]}
                            </span>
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

                        {isMcq && item.problem.mcqOptions && (
                          <div style={{ display: "grid", gap: 6 }}>
                            {item.problem.mcqOptions.map((opt) => (
                              <div
                                key={opt.key}
                                className="math-sub-box"
                                style={{
                                  display: "flex",
                                  alignItems: "flex-start",
                                  gap: 8,
                                  border: opt.isCorrect
                                    ? "1.5px solid var(--primary)"
                                    : "1px solid transparent",
                                }}
                              >
                                <span
                                  className={`badge ${opt.isCorrect ? "badge-mastered" : "badge-new"}`}
                                >
                                  {opt.key}
                                </span>
                                <div style={{ flex: 1, minWidth: 0 }}>
                                  <MathText text={opt.textZhLatex} />
                                  {opt.rationaleZh && (
                                    <div
                                      style={{
                                        fontSize: "0.82rem",
                                        color: "var(--text-muted)",
                                        marginTop: 2,
                                      }}
                                    >
                                      <MathText text={opt.rationaleZh} />
                                    </div>
                                  )}
                                </div>
                                {opt.isCorrect && (
                                  <CheckCircle2
                                    size={16}
                                    color="var(--primary)"
                                    style={{ flexShrink: 0, marginTop: 2 }}
                                  />
                                )}
                              </div>
                            ))}
                            <ComparisonTableCard table={item.problem.comparisonTable} />
                          </div>
                        )}

                        {!isMcq && item.problem.finalAnswerLatex && (
                          <div className="math-sub-box">
                            <div className="math-sub-label">
                              參考答案（附 {item.problem.hintsZh.length} 層提示與{" "}
                              {item.problem.solutionSteps.length} 步詳解）
                            </div>
                            <MathText
                              text={item.problem.finalAnswerLatex}
                              displayMode="formula-block"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </>
              )}
            </div>
          )}
        </div>
      )}

      {showCreateCourse && (
        <MathCourseModal
          subjectType={subjectType}
          titleText={`新建${meta.shortTitle}課程`}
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
