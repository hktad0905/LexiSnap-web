import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  FileText,
  Plus,
  RefreshCw,
  Sparkles,
  Square,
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

interface BatchMathPageItem {
  pageNumber: number;
  compressed: CompressedBookImage | null;
  analysis?: MathLectureAnalysisResult;
  error?: string;
  isRetrying?: boolean;
}

const MAX_PDF_BATCH_PAGES = 20;

const REDUNDANT_SEGMENT_TITLES = new Set([
  "標題",
  "定義",
  "定理",
  "證明",
  "說明",
  "公式",
  "例題",
  "內文",
  "heading",
  "definition",
  "theorem",
  "proof",
  "paragraph",
  "formula",
  "example",
]);

function cleanSegmentTitle(raw?: string): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed || REDUNDANT_SEGMENT_TITLES.has(trimmed.toLowerCase())) return "";
  return trimmed;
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
  onBatchSaved?: (
    savedPages: number,
    totalProblems: number,
    totalTerms: number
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
  onBatchSaved,
}) => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const batchAbortRef = useRef(false);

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
  const [pdfMode, setPdfMode] = useState<"single" | "range">("single");
  const [pdfRangeStartInput, setPdfRangeStartInput] = useState("1");
  const [pdfRangeEndInput, setPdfRangeEndInput] = useState("1");
  const [isRenderingPdf, setIsRenderingPdf] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{
    current: number;
    total: number;
    pageNumber: number;
  } | null>(null);
  const [batchResults, setBatchResults] = useState<BatchMathPageItem[]>([]);
  const [activeBatchPage, setActiveBatchPage] = useState<number | null>(null);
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
  const [readingMode, setReadingMode] = useState<"bilingual" | "zh" | "en">("bilingual");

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
    batchAbortRef.current = true;
    setAnalysis(null);
    setBatchResults([]);
    setBatchProgress(null);
    setActiveBatchPage(null);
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
    setBatchResults([]);
    setActiveBatchPage(null);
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
        setPdfMode("single");
        setPdfRangeStartInput("1");
        setPdfRangeEndInput(String(Math.min(loaded.pageCount, 3)));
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
      setPdfMode("single");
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

  const parsedRangeStart = Number.parseInt(pdfRangeStartInput, 10);
  const parsedRangeEnd = Number.parseInt(pdfRangeEndInput, 10);
  const pdfMaxPage = pdfHandle?.pageCount ?? 1;
  const isRangeOrderValid =
    !Number.isNaN(parsedRangeStart) &&
    !Number.isNaN(parsedRangeEnd) &&
    parsedRangeStart >= 1 &&
    parsedRangeEnd <= pdfMaxPage &&
    parsedRangeStart <= parsedRangeEnd;
  const pdfRangeCount = isRangeOrderValid ? parsedRangeEnd - parsedRangeStart + 1 : 0;
  const isRangeValid = isRangeOrderValid && pdfRangeCount <= MAX_PDF_BATCH_PAGES;

  const handleStartBatchAnalyze = async () => {
    if (!pdfHandle || !isRangeValid || isAnalyzing) return;
    batchAbortRef.current = false;
    setIsAnalyzing(true);
    setErrorMsg(null);
    setBatchResults([]);
    setActiveBatchPage(null);

    const courseTitle = subjectCourses.find((c) => c.sync_id === selectedCourseId)?.title;
    const collected: BatchMathPageItem[] = [];
    const total = parsedRangeEnd - parsedRangeStart + 1;

    try {
      for (let i = 0; i < total; i++) {
        if (batchAbortRef.current) break;
        const pageNum = parsedRangeStart + i;
        setBatchProgress({ current: i + 1, total, pageNumber: pageNum });
        let rendered: CompressedBookImage | null = null;
        try {
          rendered = await pdfHandle.renderPage(pageNum);
          if (batchAbortRef.current) break;
          const result = await analyzeMathLectureViaProxy({
            imageBase64Jpeg: rendered.aiBase64Jpeg,
            courseTitleHint: courseTitle,
            subjectType,
          });
          collected.push({ pageNumber: pageNum, compressed: rendered, analysis: result });
        } catch (err) {
          collected.push({
            pageNumber: pageNum,
            compressed: rendered,
            error: err instanceof Error ? err.message : `第 ${pageNum} 頁解析失敗`,
          });
        }
        setBatchResults([...collected]);
        if (i === 0) setActiveBatchPage(pageNum);
      }
      if (collected.length > 0 && activeBatchPage == null) {
        setActiveBatchPage(collected[0].pageNumber);
      }
    } finally {
      setBatchProgress(null);
      setIsAnalyzing(false);
    }
  };

  const handleRetryBatchPage = async (pageNum: number) => {
    if (!pdfHandle) return;
    const courseTitle = subjectCourses.find((c) => c.sync_id === selectedCourseId)?.title;
    setBatchResults((prev) =>
      prev.map((item) =>
        item.pageNumber === pageNum ? { ...item, isRetrying: true, error: undefined } : item
      )
    );
    try {
      const rendered = await pdfHandle.renderPage(pageNum);
      const result = await analyzeMathLectureViaProxy({
        imageBase64Jpeg: rendered.aiBase64Jpeg,
        courseTitleHint: courseTitle,
        subjectType,
      });
      setBatchResults((prev) =>
        prev.map((item) =>
          item.pageNumber === pageNum
            ? { pageNumber: pageNum, compressed: rendered, analysis: result, isRetrying: false }
            : item
        )
      );
    } catch (err) {
      setBatchResults((prev) =>
        prev.map((item) =>
          item.pageNumber === pageNum
            ? {
                ...item,
                isRetrying: false,
                error: err instanceof Error ? err.message : `第 ${pageNum} 頁重試失敗`,
              }
            : item
        )
      );
    }
  };

  const handleSaveBatch = async () => {
    const validItems = batchResults.filter((item) => item.analysis);
    if (validItems.length === 0 || isSaving) return;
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

      let lastLectureSyncId = "";
      let totalProblems = 0;
      let totalTerms = 0;

      for (const item of validItems) {
        const pageAnalysis = item.analysis!;
        const res = await onSaveRemote({
          userId,
          courseSyncId: targetCourseId,
          subjectType,
          chapter,
          pageLabel: `p. ${item.pageNumber}`,
          thumbnailBlob: item.compressed?.thumbnailBlob ?? null,
          titleZh: pageAnalysis.titleZh || `${meta.shortTitle}講義 p. ${item.pageNumber}`,
          summaryZh: pageAnalysis.summaryZh || "",
          segments: pageAnalysis.segments,
          diagrams: pageAnalysis.diagrams ?? [],
          formulas: pageAnalysis.keyFormulas,
          terms: pageAnalysis.academicTerms,
          selectedTerms: isComm ? pageAnalysis.academicTerms : [],
          selectedProblems: pageAnalysis.extractedProblems ?? [],
        });
        lastLectureSyncId = res.lectureSyncId;
        totalProblems += res.addedProblemCount;
        totalTerms += res.addedTermCount;
      }

      if (onBatchSaved) {
        await onBatchSaved(validItems.length, totalProblems, totalTerms);
      } else {
        await onSaved(targetCourseId, lastLectureSyncId, totalProblems, totalTerms);
      }
      navigate(`${prefix}/courses/${targetCourseId}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "批次儲存講義失敗，請稍後重試。");
    } finally {
      setIsSaving(false);
    }
  };

  const renderUnifiedSegmentsBlock = (
    segs: MathLectureAnalysisResult["segments"],
    headingTitle = "講義對照閱讀"
  ) => (
    <div className="card lecture-unified-reader">
      <div className="lecture-reader-header">
        <div style={{ fontWeight: 700, fontSize: "1rem" }}>{headingTitle}</div>
        <div className="badge-row">
          {(
            [
              { id: "bilingual", label: "中英對照" },
              { id: "zh", label: "純中文" },
              { id: "en", label: "純英文" },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              className={`chip ${readingMode === m.id ? "active" : ""}`}
              onClick={() => setReadingMode(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {segs.length === 0 ? (
        <div style={{ textAlign: "center", padding: 28, color: "var(--text-muted)" }}>
          本頁講義未偵測到段落內容。
        </div>
      ) : (
        <div className="lecture-reader-body">
          {segs.map((seg, idx) => {
            const kind = seg.kind;
            const cleanTitleZh = cleanSegmentTitle(seg.titleZh);
            const cleanTitleEn = cleanSegmentTitle(seg.titleEn);
            const showEn = (readingMode === "bilingual" || readingMode === "en") && Boolean(seg.englishLatex);
            const showZh = (readingMode === "bilingual" || readingMode === "zh") && Boolean(seg.chineseZhLatex);

            if (kind === "HEADING") {
              return (
                <div key={idx} className="lecture-flow-item is-heading">
                  {showEn && (
                    <div className="lecture-flow-heading-en">
                      <MathText text={seg.englishLatex} />
                    </div>
                  )}
                  {showZh && (
                    <div className="lecture-flow-heading-zh">
                      <MathText text={seg.chineseZhLatex} />
                    </div>
                  )}
                </div>
              );
            }

            const isCallout =
              kind === "THEOREM" ||
              kind === "PROOF" ||
              kind === "EXAMPLE" ||
              kind === "FORMULA" ||
              (kind === "DEFINITION" && Boolean(cleanTitleZh || cleanTitleEn));

            return (
              <div
                key={idx}
                className={`lecture-flow-item ${isCallout ? `lecture-flow-callout kind-${kind.toLowerCase()}` : ""}`}
              >
                {isCallout && (
                  <div className="lecture-callout-title">
                    <span className={`badge math-kind-badge kind-${kind.toLowerCase()}`}>
                      {MATH_SEGMENT_KIND_LABELS[kind] ?? kind}
                    </span>
                    {cleanTitleZh && <strong style={{ fontSize: "0.95rem" }}>{cleanTitleZh}</strong>}
                    {cleanTitleEn && cleanTitleEn.toLowerCase() !== cleanTitleZh.toLowerCase() && (
                      <span style={{ fontSize: "0.84rem", color: "var(--text-muted)" }}>
                        {cleanTitleEn}
                      </span>
                    )}
                  </div>
                )}
                {showEn && (
                  <div className="lecture-bilingual-en">
                    <MathText text={seg.englishLatex} />
                  </div>
                )}
                {showZh && (
                  <div className="lecture-bilingual-zh">
                    <MathText text={seg.chineseZhLatex} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  const selectedProblemCount = problemItems.filter((i) => i.selected).length;
  const selectedTermCount = termItems.filter((i) => i.selected).length;
  const showDiagramsTab = isComm;
  const batchSuccessCount = batchResults.filter((i) => i.analysis).length;
  const activeBatchItem =
    batchResults.find((i) => i.pageNumber === activeBatchPage) ?? batchResults[0] ?? null;
  const isInBatchReview = !analysis && batchResults.length > 0 && !batchProgress;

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

      {isInBatchReview ? (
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
            <div>
              <div style={{ fontWeight: 700, fontSize: "1.05rem" }}>
                PDF 批次範圍翻譯結果（成功 {batchSuccessCount} / {batchResults.length} 頁）
              </div>
              <div style={{ fontSize: "0.84rem", color: "var(--text-muted)" }}>
                點擊下方頁碼預覽各頁翻譯內容，確認後即可一鍵批次儲存至所選課程
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn btn-outline"
                disabled={isSaving}
                onClick={() => {
                  setBatchResults([]);
                  setActiveBatchPage(null);
                }}
              >
                回 PDF 重選範圍
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={isSaving || batchSuccessCount === 0}
                onClick={() => void handleSaveBatch()}
              >
                <Check size={16} />
                {isSaving ? "批次儲存同步中..." : `一鍵儲存全部 ${batchSuccessCount} 頁`}
              </button>
            </div>
          </div>

          <div className="card" style={{ display: "grid", gap: 10 }}>
            <div style={{ fontWeight: 700, fontSize: "0.92rem" }}>選擇要檢視的頁碼</div>
            <div className="batch-page-pills">
              {batchResults.map((item) => (
                <button
                  key={item.pageNumber}
                  type="button"
                  className={`batch-page-pill ${activeBatchItem?.pageNumber === item.pageNumber ? "active" : ""} ${item.error ? "has-error" : ""}`}
                  onClick={() => setActiveBatchPage(item.pageNumber)}
                >
                  {item.error ? <AlertCircle size={14} /> : <CheckCircle2 size={14} />}
                  p. {item.pageNumber}
                </button>
              ))}
            </div>
          </div>

          {activeBatchItem &&
            (activeBatchItem.error ? (
              <div className="card" style={{ display: "grid", gap: 12 }}>
                <div style={{ color: "var(--danger)", fontWeight: 700 }}>
                  第 {activeBatchItem.pageNumber} 頁解析失敗：{activeBatchItem.error}
                </div>
                <div>
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={activeBatchItem.isRetrying}
                    onClick={() => void handleRetryBatchPage(activeBatchItem.pageNumber)}
                  >
                    <RefreshCw size={15} />
                    {activeBatchItem.isRetrying
                      ? `正在重試第 ${activeBatchItem.pageNumber} 頁...`
                      : `重試第 ${activeBatchItem.pageNumber} 頁`}
                  </button>
                </div>
              </div>
            ) : activeBatchItem.analysis ? (
              <div style={{ display: "grid", gap: 14 }}>
                <div className="card" style={{ display: "grid", gap: 8 }}>
                  <div className="badge-row">
                    <span className="badge badge-mastered">p. {activeBatchItem.pageNumber}</span>
                    <strong style={{ fontSize: "1.05rem", color: "var(--primary)" }}>
                      {activeBatchItem.analysis.titleZh || `講義第 ${activeBatchItem.pageNumber} 頁`}
                    </strong>
                    {activeBatchItem.analysis.keyFormulas.length > 0 && (
                      <span className="badge badge-new">
                        {activeBatchItem.analysis.keyFormulas.length} 條原頁公式
                      </span>
                    )}
                    {activeBatchItem.analysis.extractedProblems.length > 0 && (
                      <span className="badge badge-cefr">
                        {activeBatchItem.analysis.extractedProblems.length} 題原頁例題
                      </span>
                    )}
                  </div>
                  {activeBatchItem.analysis.summaryZh && (
                    <MathText text={activeBatchItem.analysis.summaryZh} />
                  )}
                </div>

                {renderUnifiedSegmentsBlock(
                  activeBatchItem.analysis.segments,
                  `第 ${activeBatchItem.pageNumber} 頁對照閱讀`
                )}

                {activeBatchItem.analysis.keyFormulas.length > 0 && (
                  <div className="card" style={{ display: "grid", gap: 10 }}>
                    <div style={{ fontWeight: 700 }}>
                      本頁核心公式（{activeBatchItem.analysis.keyFormulas.length}）
                    </div>
                    {activeBatchItem.analysis.keyFormulas.map((f, idx) => (
                      <div key={idx} className="math-formula-card">
                        <div className="badge-row" style={{ marginBottom: 4 }}>
                          <strong style={{ color: "var(--primary)" }}>{f.nameZh}</strong>
                          {f.nameEn && (
                            <span style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>
                              {f.nameEn}
                            </span>
                          )}
                        </div>
                        <div className="math-formula-box">
                          <MathText text={f.formulaLatex} displayMode="formula-block" />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : null)}
        </div>
      ) : !analysis ? (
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
                    ? "忠實逐段翻譯通訊講義、整理原頁系統圖表與核心公式（不延伸講義外公式），支援 PDF 單頁與範圍批次翻譯"
                    : "忠實逐段翻譯並保留講義原頁公式與符號，僅整理本頁核心摘要與原頁例題，支援 PDF 單頁與範圍批次翻譯"}
                </p>
              </div>
            )}
          </div>

          {pdfHandle && (
            <div className="card" style={{ display: "grid", gap: 12 }}>
              <div className="pdf-mode-bar">
                <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                  <FileText size={18} color="var(--primary)" />
                  <strong
                    style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                  >
                    {pdfHandle.fileName}
                  </strong>
                  <span className="badge badge-mastered">共 {pdfHandle.pageCount} 頁</span>
                </div>

                {pdfHandle.pageCount > 1 && (
                  <div className="badge-row">
                    <button
                      type="button"
                      className={`chip ${pdfMode === "single" ? "active" : ""}`}
                      disabled={isAnalyzing}
                      onClick={() => setPdfMode("single")}
                    >
                      單頁翻譯
                    </button>
                    <button
                      type="button"
                      className={`chip ${pdfMode === "range" ? "active" : ""}`}
                      disabled={isAnalyzing}
                      onClick={() => setPdfMode("range")}
                    >
                      範圍翻譯
                    </button>
                  </div>
                )}
              </div>

              {pdfMode === "single" ? (
                <>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                      flexWrap: "wrap",
                    }}
                  >
                    <span style={{ fontSize: "0.86rem", color: "var(--text-muted)" }}>
                      單頁模式：選擇要翻譯的 PDF 頁碼（第 {pdfPageNumber} / {pdfHandle.pageCount} 頁）
                    </span>

                    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="btn btn-outline"
                        disabled={pdfPageNumber <= 1 || isRenderingPdf || isAnalyzing}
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
                          disabled={isRenderingPdf || isAnalyzing}
                          style={{ padding: "7px 11px" }}
                        >
                          跳頁
                        </button>
                      </form>
                      <button
                        type="button"
                        className="btn btn-outline"
                        disabled={pdfPageNumber >= pdfHandle.pageCount || isRenderingPdf || isAnalyzing}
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
                      disabled={isAnalyzing}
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
                </>
              ) : (
                <div style={{ display: "grid", gap: 10 }}>
                  <div className="pdf-range-controls">
                    <span className="pdf-range-input-group">
                      <span>第</span>
                      <input
                        type="number"
                        min={1}
                        max={pdfHandle.pageCount}
                        className="input"
                        disabled={isAnalyzing}
                        value={pdfRangeStartInput}
                        onChange={(e) => setPdfRangeStartInput(e.target.value)}
                        style={{ width: 78, textAlign: "center", padding: "7px 8px" }}
                      />
                      <span>頁 ～ 第</span>
                      <input
                        type="number"
                        min={1}
                        max={pdfHandle.pageCount}
                        className="input"
                        disabled={isAnalyzing}
                        value={pdfRangeEndInput}
                        onChange={(e) => setPdfRangeEndInput(e.target.value)}
                        style={{ width: 78, textAlign: "center", padding: "7px 8px" }}
                      />
                      <span>頁</span>
                    </span>

                    {isRangeValid ? (
                      <span className="badge badge-mastered">共 {pdfRangeCount} 頁</span>
                    ) : (
                      <span className="badge badge-danger-soft">
                        {!isRangeOrderValid
                          ? `請輸入 1～${pdfHandle.pageCount} 且起始頁不大於結束頁`
                          : `單次最多批次翻譯 ${MAX_PDF_BATCH_PAGES} 頁（目前 ${pdfRangeCount} 頁）`}
                      </span>
                    )}

                    <div style={{ display: "flex", gap: 6, marginLeft: "auto", flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="btn btn-outline"
                        style={{ padding: "6px 10px", fontSize: "0.82rem" }}
                        disabled={isRenderingPdf || isAnalyzing || Number.isNaN(parsedRangeStart)}
                        onClick={() => void renderPdfPage(pdfHandle, parsedRangeStart)}
                      >
                        預覽起始頁
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline"
                        style={{ padding: "6px 10px", fontSize: "0.82rem" }}
                        disabled={isRenderingPdf || isAnalyzing || Number.isNaN(parsedRangeEnd)}
                        onClick={() => void renderPdfPage(pdfHandle, parsedRangeEnd)}
                      >
                        預覽結束頁
                      </button>
                    </div>
                  </div>
                  <div style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>
                    將依序逐頁忠實翻譯並標記頁碼（p. X），可隨時中止；單次建議 1～{MAX_PDF_BATCH_PAGES} 頁。
                  </div>
                </div>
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

            {batchProgress ? (
              <div style={{ display: "grid", gap: 10 }}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    flexWrap: "wrap",
                  }}
                >
                  <strong style={{ color: "var(--primary)" }}>
                    正在翻譯第 {batchProgress.current} / {batchProgress.total} 頁（PDF 第{" "}
                    {batchProgress.pageNumber} 頁）...
                  </strong>
                  <button
                    type="button"
                    className="btn btn-danger"
                    style={{ padding: "6px 12px", fontSize: "0.84rem" }}
                    onClick={() => {
                      batchAbortRef.current = true;
                    }}
                  >
                    <Square size={14} /> 中止批次翻譯
                  </button>
                </div>
                <div className="batch-progress-track">
                  <div
                    className="batch-progress-fill"
                    style={{
                      width: `${Math.round((batchProgress.current / batchProgress.total) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            ) : pdfHandle && pdfMode === "range" ? (
              <button
                type="button"
                className="btn btn-primary"
                disabled={!isRangeValid || isAnalyzing || isRenderingPdf}
                onClick={() => void handleStartBatchAnalyze()}
                style={{ padding: "12px 18px" }}
              >
                <Sparkles size={17} />
                開始批次翻譯第 {parsedRangeStart || "?"} ～ {parsedRangeEnd || "?"} 頁（共{" "}
                {pdfRangeCount} 頁）
              </button>
            ) : (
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
                    AI 正在忠實翻譯{meta.shortTitle}講義並整理本頁核心內容...
                  </>
                ) : (
                  <>
                    <Sparkles size={17} />
                    開始 AI {meta.shortTitle}講義忠實翻譯與核心整理
                  </>
                )}
              </button>
            )}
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

              {renderUnifiedSegmentsBlock(analysis.segments, "講義對照閱讀")}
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
                  本頁核心公式（{analysis.keyFormulas.length}）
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
                    const explanationText = (t.explanationZh || t.systemRoleZh || "").trim();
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
                        {explanationText && (
                          <div style={{ fontSize: "0.9rem" }}>
                            <MathText text={explanationText} />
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
