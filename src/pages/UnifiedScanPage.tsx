import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  FileText,
  Images,
  Plus,
  Radio,
  RefreshCw,
  Sigma,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
  X,
} from "lucide-react";
import { BookFormModal } from "../components/BookFormModal";
import { ClickableText } from "../components/ClickableText";
import { CommDiagramCard, ComparisonTableCard } from "../components/CommDiagramCard";
import { MathCourseModal } from "../components/MathCourseModal";
import { MathText } from "../components/MathText";
import { WordLookupDrawer, type WebLookupState } from "../components/WordLookupDrawer";
import {
  analyzeBookPageViaProxy,
  classifyPageViaProxy,
  getCachedWebLookup,
  lookupWordViaProxy,
  updateWebLookupCache,
  type ClassificationConfidence,
  type PageClassificationResult,
  type ScanDispatchSelection,
  type ScanTargetCategory,
} from "../lib/aiClient";
import { pairBilingualParagraphs } from "../lib/bilingualParagraphs";
import { compressBookImageFile, type CompressedBookImage } from "../lib/imageCompressor";
import { analyzeMathLectureViaProxy } from "../lib/mathAiClient";
import {
  normalizePageLabel,
  stepPageLabel,
  suggestNextPageMeta,
} from "../lib/pageLabel";
import { isPdfFile, loadPdfDocument, type LoadedPdfHandle } from "../lib/pdfRenderer";
import { speakEnglish } from "../lib/tts";
import { normalizeForLookup } from "../lib/wordTokenizer";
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
  type MathLectureRow,
  type SubjectType,
} from "../types/mathModels";
import {
  DIFFICULTY_OPTIONS,
  formatDifficultyZh,
  type BookRow,
  type PageAnalysisResult,
  type ReadingNoteRow,
  type SuggestedVocab,
  type TargetDifficulty,
  type VocabEntryRow,
} from "../types/models";

interface SelectableVocab {
  id: string;
  vocab: SuggestedVocab;
  selected: boolean;
  fromTap?: boolean;
}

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

interface BatchEnglishPageItem {
  pageNumber: number;
  pageLabel?: string;
  compressed: CompressedBookImage | null;
  analysis?: PageAnalysisResult;
  error?: string;
  isRetrying?: boolean;
}

interface BatchMathPageItem {
  pageNumber: number;
  pageLabel?: string;
  compressed: CompressedBookImage | null;
  analysis?: MathLectureAnalysisResult;
  error?: string;
  isRetrying?: boolean;
}

interface QueuedScreenshotItem {
  id: string;
  compressed: CompressedBookImage;
}

type EnglishReviewTab = "summary" | "vocab" | "text";
type MathReviewTab = "segments" | "diagrams" | "formulas" | "problems";

const MAX_PDF_BATCH_PAGES = 20;
const MAX_SCREENSHOT_BATCH = 20;

function resolveQueuedPageLabel(baseLabel: string, index: number): string {
  const trimmed = baseLabel.trim();
  if (!trimmed) return `截圖 ${index + 1}`;
  const normalized = normalizePageLabel(trimmed);
  if (index === 0) return normalized;
  if (/\d/.test(normalized)) {
    return stepPageLabel(normalized, index);
  }
  return `${normalized}-${index + 1}`;
}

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

function parseTargetParam(raw: string | null): ScanDispatchSelection {
  const upper = (raw ?? "").trim().toUpperCase();
  if (upper === "ENGLISH" || upper === "MATH" || upper === "COMM" || upper === "AUTO") {
    return upper;
  }
  return "AUTO";
}

const CATEGORY_LABELS: Record<ScanTargetCategory, string> = {
  ENGLISH: "英文書籍",
  MATH: "微積分",
  COMM: "通訊導論",
};

const CONFIDENCE_LABELS: Record<ClassificationConfidence, string> = {
  HIGH: "高信心",
  MEDIUM: "中信心",
  LOW: "低信心（建議核對）",
};

interface UnifiedScanPageProps {
  userId: string;
  books: BookRow[];
  notes: ReadingNoteRow[];
  vocab: VocabEntryRow[];
  mathCourses: MathCourseRow[];
  mathLectures: MathLectureRow[];
  onCreateBook: (title: string, author: string, colorHex: string) => Promise<BookRow>;
  onCreateCourse: (
    subjectType: SubjectType,
    title: string,
    subtitle: string,
    colorHex: string
  ) => Promise<MathCourseRow>;
  onSaveEnglishRemote: (params: {
    userId: string;
    bookSyncId: string;
    chapter: string;
    pageLabel: string;
    thumbnailBlob: Blob | null;
    extractedText: string;
    translatedTextZh?: string;
    summaryZh: string;
    keyTakeaways: string[];
    phrases: PageAnalysisResult["grammarAndPhrases"];
    selectedVocab: SuggestedVocab[];
    existingWordsInBook: Set<string>;
  }) => Promise<{ noteSyncId: string; addedCount: number; skippedCount: number }>;
  onEnglishSaved: (bookSyncId: string, noteSyncId: string, addedCount: number) => Promise<void>;
  onEnglishBatchSaved: (savedPages: number, totalVocab: number) => Promise<void>;
  onSaveMathRemote: (params: {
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
  onMathSaved: (
    subjectType: SubjectType,
    courseSyncId: string,
    lectureSyncId: string,
    addedProblemCount: number,
    addedTermCount: number
  ) => Promise<void>;
  onMathBatchSaved: (
    subjectType: SubjectType,
    savedPages: number,
    totalProblems: number,
    totalTerms: number
  ) => Promise<void>;
}

export const UnifiedScanPage: React.FC<UnifiedScanPageProps> = ({
  userId,
  books,
  notes,
  vocab,
  mathCourses,
  mathLectures,
  onCreateBook,
  onCreateCourse,
  onSaveEnglishRemote,
  onEnglishSaved,
  onEnglishBatchSaved,
  onSaveMathRemote,
  onMathSaved,
  onMathBatchSaved,
}) => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lookupSeqRef = useRef(0);
  const batchAbortRef = useRef(false);

  const mathOnlyCourses = useMemo(
    () => mathCourses.filter((c) => normalizeSubjectType(c.subject_type) === "MATH"),
    [mathCourses]
  );
  const commOnlyCourses = useMemo(
    () => mathCourses.filter((c) => normalizeSubjectType(c.subject_type) === "COMM"),
    [mathCourses]
  );

  // 分派與歸檔設定
  const [dispatchSelection, setDispatchSelection] = useState<ScanDispatchSelection>(() =>
    parseTargetParam(searchParams.get("target"))
  );
  const [selectedBookId, setSelectedBookId] = useState<string>(
    () => searchParams.get("bookId") || books[0]?.sync_id || ""
  );
  const [selectedMathCourseId, setSelectedMathCourseId] = useState<string>(() => {
    const q = searchParams.get("courseId");
    if (q && mathOnlyCourses.some((c) => c.sync_id === q)) return q;
    return mathOnlyCourses[0]?.sync_id || "";
  });
  const [selectedCommCourseId, setSelectedCommCourseId] = useState<string>(() => {
    const q = searchParams.get("courseId");
    if (q && commOnlyCourses.some((c) => c.sync_id === q)) return q;
    return commOnlyCourses[0]?.sync_id || "";
  });
  const [chapter, setChapter] = useState("");
  const [pageLabel, setPageLabel] = useState("");
  const [chapterDirty, setChapterDirty] = useState(false);
  const [pageLabelDirty, setPageLabelDirty] = useState(false);
  const [difficulty, setDifficulty] = useState<TargetDifficulty>("B1_PLUS");

  // 檔案、多截圖佇列與 PDF 狀態（返回預覽改派科目時全程保留）
  const [isDragging, setIsDragging] = useState(false);
  const [screenshotQueue, setScreenshotQueue] = useState<QueuedScreenshotItem[]>([]);
  const [activeQueueIndex, setActiveQueueIndex] = useState(0);
  const [pdfPreviewCompressed, setPdfPreviewCompressed] = useState<CompressedBookImage | null>(null);
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);
  const pasteNoticeTimerRef = useRef<number | null>(null);
  const [pdfHandle, setPdfHandle] = useState<LoadedPdfHandle | null>(null);
  const [pdfPageNumber, setPdfPageNumber] = useState(1);
  const [pdfPageInput, setPdfPageInput] = useState("1");
  const [pdfMode, setPdfMode] = useState<"single" | "range">("single");
  const [pdfRangeStartInput, setPdfRangeStartInput] = useState("1");
  const [pdfRangeEndInput, setPdfRangeEndInput] = useState("1");
  const [isRenderingPdf, setIsRenderingPdf] = useState(false);

  const compressed: CompressedBookImage | null = pdfHandle
    ? pdfPreviewCompressed
    : (screenshotQueue[activeQueueIndex]?.compressed ?? screenshotQueue[0]?.compressed ?? null);
  const isMultiScreenshot = !pdfHandle && screenshotQueue.length > 1;

  // AI 自動分類狀態
  const [isClassifying, setIsClassifying] = useState(false);
  const [aiClassification, setAiClassification] = useState<PageClassificationResult | null>(null);
  const [classifyError, setClassifyError] = useState<string | null>(null);

  // 解析與批次進度狀態
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeStatusText, setAnalyzeStatusText] = useState<string | null>(null);
  const [batchProgress, setBatchProgress] = useState<{
    current: number;
    total: number;
    pageNumber: number;
    sourceLabel: string;
    engine: ScanTargetCategory;
  } | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // 新建書籍／課程彈窗
  const [showCreateBook, setShowCreateBook] = useState(false);
  const [createCourseSubject, setCreateCourseSubject] = useState<SubjectType | null>(null);

  // 步驟 3 審閱狀態（依 reviewEngine 切換英文或微積分／通訊）
  const [reviewEngine, setReviewEngine] = useState<ScanTargetCategory | null>(null);

  // 英文單頁／批次審閱狀態
  const [englishAnalysis, setEnglishAnalysis] = useState<PageAnalysisResult | null>(null);
  const [englishSummaryDraft, setEnglishSummaryDraft] = useState("");
  const [vocabItems, setVocabItems] = useState<SelectableVocab[]>([]);
  const [englishReviewTab, setEnglishReviewTab] = useState<EnglishReviewTab>("summary");
  const [lookupState, setLookupState] = useState<WebLookupState | null>(null);
  const [englishBatchResults, setEnglishBatchResults] = useState<BatchEnglishPageItem[]>([]);
  const [activeEnglishBatchPage, setActiveEnglishBatchPage] = useState<number | null>(null);

  // 微積分／通訊單頁／批次審閱狀態
  const [mathAnalysis, setMathAnalysis] = useState<MathLectureAnalysisResult | null>(null);
  const [mathTitleDraft, setMathTitleDraft] = useState("");
  const [mathSummaryDraft, setMathSummaryDraft] = useState("");
  const [editingMathMeta, setEditingMathMeta] = useState(false);
  const [problemItems, setProblemItems] = useState<SelectableMathProblem[]>([]);
  const [termItems, setTermItems] = useState<SelectableAcademicTerm[]>([]);
  const [mathReviewTab, setMathReviewTab] = useState<MathReviewTab>("segments");
  const [readingMode, setReadingMode] = useState<"bilingual" | "zh" | "en">("bilingual");
  const [mathBatchResults, setMathBatchResults] = useState<BatchMathPageItem[]>([]);
  const [activeMathBatchPage, setActiveMathBatchPage] = useState<number | null>(null);

  // 同步外部 query 參數（例如從書籍或課程詳情頁點進 /scan?target=...，或點側欄 /scan 回到 AUTO）
  useEffect(() => {
    setDispatchSelection(parseTargetParam(searchParams.get("target")));
    const qBookId = searchParams.get("bookId");
    if (qBookId) {
      setSelectedBookId(qBookId);
    }
    const qCourseId = searchParams.get("courseId");
    if (qCourseId) {
      if (mathOnlyCourses.some((c) => c.sync_id === qCourseId)) {
        setSelectedMathCourseId(qCourseId);
      }
      if (commOnlyCourses.some((c) => c.sync_id === qCourseId)) {
        setSelectedCommCourseId(qCourseId);
      }
    }
  }, [searchParams, mathOnlyCourses, commOnlyCourses]);

  useEffect(() => {
    if (!selectedBookId && books.length > 0) {
      setSelectedBookId(books[0].sync_id);
    }
  }, [books, selectedBookId]);

  useEffect(() => {
    if (
      (!selectedMathCourseId || !mathOnlyCourses.some((c) => c.sync_id === selectedMathCourseId)) &&
      mathOnlyCourses.length > 0
    ) {
      setSelectedMathCourseId(mathOnlyCourses[0].sync_id);
    }
  }, [mathOnlyCourses, selectedMathCourseId]);

  useEffect(() => {
    if (
      (!selectedCommCourseId || !commOnlyCourses.some((c) => c.sync_id === selectedCommCourseId)) &&
      commOnlyCourses.length > 0
    ) {
      setSelectedCommCourseId(commOnlyCourses[0].sync_id);
    }
  }, [commOnlyCourses, selectedCommCourseId]);

  useEffect(() => {
    if (pdfHandle) return;
    const activeTarget: ScanTargetCategory | null =
      dispatchSelection !== "AUTO" ? dispatchSelection : (aiClassification?.category ?? null);
    if (!activeTarget) return;

    const targetRecords =
      activeTarget === "ENGLISH"
        ? notes.filter((n) => n.book_sync_id === selectedBookId)
        : activeTarget === "MATH"
          ? mathLectures.filter((l) => l.course_sync_id === selectedMathCourseId)
          : mathLectures.filter((l) => l.course_sync_id === selectedCommCourseId);

    const suggested = suggestNextPageMeta(targetRecords);
    if (!chapterDirty && suggested.chapter) {
      setChapter(suggested.chapter);
    }
    if (!pageLabelDirty && suggested.nextPageLabel) {
      setPageLabel(suggested.nextPageLabel);
    }
  }, [
    dispatchSelection,
    aiClassification?.category,
    selectedBookId,
    selectedMathCourseId,
    selectedCommCourseId,
    notes,
    mathLectures,
    pdfHandle,
    chapterDirty,
    pageLabelDirty,
  ]);

  useEffect(() => {
    return () => {
      if (pdfHandle) {
        void pdfHandle.destroy();
      }
    };
  }, [pdfHandle]);

  const clearReviewState = () => {
    setReviewEngine(null);
    setEnglishAnalysis(null);
    setEnglishBatchResults([]);
    setActiveEnglishBatchPage(null);
    setMathAnalysis(null);
    setMathBatchResults([]);
    setActiveMathBatchPage(null);
    setLookupState(null);
    setEditingMathMeta(false);
    setErrorMsg(null);
  };

  const showPasteNotice = (msg: string) => {
    setPasteNotice(msg);
    if (pasteNoticeTimerRef.current !== null) {
      window.clearTimeout(pasteNoticeTimerRef.current);
    }
    pasteNoticeTimerRef.current = window.setTimeout(() => {
      setPasteNotice(null);
      pasteNoticeTimerRef.current = null;
    }, 3600);
  };

  useEffect(() => {
    return () => {
      if (pasteNoticeTimerRef.current !== null) {
        window.clearTimeout(pasteNoticeTimerRef.current);
      }
    };
  }, []);

  const renderPdfPage = async (handle: LoadedPdfHandle, targetPage: number) => {
    const safePage = Math.min(Math.max(1, Math.round(targetPage)), handle.pageCount);
    setIsRenderingPdf(true);
    setErrorMsg(null);
    setAiClassification(null);
    setClassifyError(null);
    setPdfPageNumber(safePage);
    setPdfPageInput(String(safePage));
    try {
      const processed = await handle.renderPage(safePage);
      setPdfPreviewCompressed(processed);
      setPageLabel(`p.${safePage}`);
      setPageLabelDirty(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : `無法渲染 PDF 第 ${safePage} 頁`);
    } finally {
      setIsRenderingPdf(false);
    }
  };

  const handleSelectedFiles = async (blobs: Blob[], appendToQueue = true) => {
    if (blobs.length === 0) return;

    const pdfBlob = blobs.find((b) => isPdfFile(b));
    if (pdfBlob) {
      clearReviewState();
      setAiClassification(null);
      setClassifyError(null);
      setScreenshotQueue([]);
      setActiveQueueIndex(0);
      setIsRenderingPdf(true);
      try {
        if (pdfHandle) {
          await pdfHandle.destroy();
        }
        const pdfFile =
          pdfBlob instanceof File
            ? pdfBlob
            : new File([pdfBlob], "document.pdf", { type: "application/pdf" });
        const loaded = await loadPdfDocument(pdfFile);
        setPdfHandle(loaded);
        setPdfMode("single");
        setPdfRangeStartInput("1");
        setPdfRangeEndInput(String(Math.min(loaded.pageCount, 3)));
        await renderPdfPage(loaded, 1);
      } catch (err) {
        setPdfHandle(null);
        setPdfPreviewCompressed(null);
        setIsRenderingPdf(false);
        setErrorMsg(
          err instanceof Error
            ? `無法開啟 PDF 檔案：${err.message}`
            : "無法開啟 PDF 檔案，請確認檔案未加密或未損毀。"
        );
      }
      return;
    }

    const imageBlobs = blobs.filter((b) => !isPdfFile(b));
    if (imageBlobs.length === 0) return;

    clearReviewState();
    setErrorMsg(null);

    if (pdfHandle) {
      void pdfHandle.destroy();
      setPdfHandle(null);
      setPdfPreviewCompressed(null);
      setPdfMode("single");
    }

    const baseList = appendToQueue && !pdfHandle ? screenshotQueue : [];
    const remainingSlots = MAX_SCREENSHOT_BATCH - baseList.length;
    if (remainingSlots <= 0) {
      setErrorMsg(`單次最多累積 ${MAX_SCREENSHOT_BATCH} 張截圖，請先開始批次翻譯或移除部分截圖。`);
      return;
    }

    const acceptedBlobs = imageBlobs.slice(0, remainingSlots);
    const truncated = imageBlobs.length > remainingSlots;

    try {
      const processedItems: QueuedScreenshotItem[] = [];
      for (const blob of acceptedBlobs) {
        const processed = await compressBookImageFile(blob, null);
        processedItems.push({ id: crypto.randomUUID(), compressed: processed });
      }
      if (baseList.length === 0) {
        setAiClassification(null);
        setClassifyError(null);
      }
      const nextQueue = [...baseList, ...processedItems];
      setScreenshotQueue(nextQueue);
      setActiveQueueIndex(nextQueue.length - 1);

      if (truncated) {
        setErrorMsg(
          `單次最多累積 ${MAX_SCREENSHOT_BATCH} 張截圖，已收錄前 ${acceptedBlobs.length} 張。`
        );
      } else if (nextQueue.length === 1) {
        showPasteNotice("已載入第 1 張截圖 — 繼續按 Ctrl + V 可連續追加多張一起批次判斷！");
      } else {
        showPasteNotice(
          `已加入第 ${nextQueue.length} 張截圖（共 ${nextQueue.length} / ${MAX_SCREENSHOT_BATCH} 張），可繼續按 Ctrl + V 追加！`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "無法處理圖片檔案");
    }
  };

  const removeScreenshotAt = (idx: number) => {
    setScreenshotQueue((prev) => {
      if (idx < 0 || idx >= prev.length) return prev;
      const next = prev.filter((_, i) => i !== idx);
      if (idx === 0) {
        setAiClassification(null);
        setClassifyError(null);
      }
      setActiveQueueIndex((cur) => {
        if (next.length === 0) return 0;
        if (cur >= next.length) return next.length - 1;
        if (cur > idx) return cur - 1;
        return cur;
      });
      return next;
    });
  };

  const moveScreenshot = (fromIdx: number, delta: -1 | 1) => {
    const toIdx = fromIdx + delta;
    setScreenshotQueue((prev) => {
      if (toIdx < 0 || toIdx >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      if (fromIdx === 0 || toIdx === 0) {
        setAiClassification(null);
        setClassifyError(null);
      }
      setActiveQueueIndex(toIdx);
      return copy;
    });
  };

  const clearScreenshotQueue = () => {
    clearReviewState();
    setScreenshotQueue([]);
    setActiveQueueIndex(0);
    setAiClassification(null);
    setClassifyError(null);
    setPasteNotice(null);
  };

  const isInReview =
    Boolean(englishAnalysis) ||
    Boolean(mathAnalysis) ||
    (englishBatchResults.length > 0 && !batchProgress) ||
    (mathBatchResults.length > 0 && !batchProgress);

  // 步驟 1 與步驟 2 皆支援多次按 Ctrl+V 連續追加多張截圖
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (isInReview || isAnalyzing) return;
      const targetEl = e.target as HTMLElement | null;
      if (
        targetEl &&
        (targetEl.tagName === "INPUT" ||
          targetEl.tagName === "TEXTAREA" ||
          targetEl.isContentEditable)
      ) {
        return;
      }
      const items = e.clipboardData?.items;
      if (!items) return;
      const pastedImages: Blob[] = [];
      for (const item of items) {
        if (item.type.startsWith("image/")) {
          const blob = item.getAsFile();
          if (blob) pastedImages.push(blob);
        }
      }
      if (pastedImages.length > 0) {
        e.preventDefault();
        void handleSelectedFiles(pastedImages, true);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdfHandle, screenshotQueue, isInReview, isAnalyzing]);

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

  // 目前生效科目（手動選取優先；若為 AUTO 則看 AI 判斷結果）
  const effectiveSubject: ScanTargetCategory | null =
    dispatchSelection === "AUTO" ? (aiClassification?.category ?? null) : dispatchSelection;

  const getClassificationTargetBase64 = async (): Promise<string> => {
    if (pdfHandle && pdfMode === "range" && isRangeValid) {
      if (pdfPreviewCompressed && pdfPageNumber === parsedRangeStart) {
        return pdfPreviewCompressed.aiBase64Jpeg;
      }
      const rendered = await pdfHandle.renderPage(parsedRangeStart);
      setPdfPreviewCompressed(rendered);
      setPdfPageNumber(parsedRangeStart);
      setPdfPageInput(String(parsedRangeStart));
      return rendered.aiBase64Jpeg;
    }
    if (!pdfHandle && screenshotQueue.length > 0) {
      return screenshotQueue[0].compressed.aiBase64Jpeg;
    }
    if (!compressed) {
      throw new Error("尚未載入待分析的圖片或 PDF 頁面。");
    }
    return compressed.aiBase64Jpeg;
  };

  const runClassification = async (): Promise<PageClassificationResult | null> => {
    setIsClassifying(true);
    setClassifyError(null);
    setErrorMsg(null);
    try {
      const base64 = await getClassificationTargetBase64();
      const result = await classifyPageViaProxy(base64);
      setAiClassification(result);
      return result;
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "AI 自動判斷科目失敗，請直接點選下方科目手動分派。";
      setClassifyError(msg);
      return null;
    } finally {
      setIsClassifying(false);
    }
  };

  const resolveEngineCategory = async (): Promise<ScanTargetCategory | null> => {
    if (dispatchSelection !== "AUTO") {
      return dispatchSelection;
    }
    if (aiClassification) {
      return aiClassification.category;
    }
    setAnalyzeStatusText("AI 正在自動判斷本頁所屬科目...");
    const detected = await runClassification();
    if (!detected) {
      return null;
    }
    return detected.category;
  };

  const getActiveCourseId = (subject: SubjectType): string =>
    subject === "COMM" ? selectedCommCourseId : selectedMathCourseId;

  const setActiveCourseId = (subject: SubjectType, id: string) => {
    if (subject === "COMM") {
      setSelectedCommCourseId(id);
    } else {
      setSelectedMathCourseId(id);
    }
  };

  const getSubjectCourses = (subject: SubjectType): MathCourseRow[] =>
    subject === "COMM" ? commOnlyCourses : mathOnlyCourses;

  const handleStartSingleAnalyze = async () => {
    if (!compressed || isAnalyzing || isClassifying) return;
    setIsAnalyzing(true);
    setErrorMsg(null);
    try {
      const targetCategory = await resolveEngineCategory();
      if (!targetCategory) {
        return;
      }

      if (targetCategory === "ENGLISH") {
        setAnalyzeStatusText("AI 正在閱讀英文書頁並整理重點與單字...");
        const bookTitle = books.find((b) => b.sync_id === selectedBookId)?.title;
        const result = await analyzeBookPageViaProxy({
          imageBase64Jpeg: compressed.aiBase64Jpeg,
          targetDifficulty: difficulty,
          bookTitleHint: bookTitle,
        });
        setReviewEngine("ENGLISH");
        setEnglishAnalysis(result);
        setEnglishSummaryDraft(result.pageSummaryZh);
        setVocabItems(
          (result.suggestedVocabulary ?? []).map((v) => ({
            id: crypto.randomUUID(),
            vocab: v,
            selected: true,
          }))
        );
        setEnglishReviewTab("summary");
      } else {
        const subjectType: SubjectType = targetCategory;
        const meta = SUBJECT_META[subjectType];
        const courseList = getSubjectCourses(subjectType);
        const courseId = getActiveCourseId(subjectType);
        const courseTitle = courseList.find((c) => c.sync_id === courseId)?.title;

        setAnalyzeStatusText(`AI 正在忠實翻譯${CATEGORY_LABELS[targetCategory]}講義...`);
        const result = await analyzeMathLectureViaProxy({
          imageBase64Jpeg: compressed.aiBase64Jpeg,
          courseTitleHint: courseTitle,
          subjectType,
        });
        setReviewEngine(targetCategory);
        setMathAnalysis(result);
        setMathTitleDraft(result.titleZh || "");
        setMathSummaryDraft(result.summaryZh || "");
        setEditingMathMeta(false);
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
            selected: subjectType === "COMM",
          }))
        );
        setMathReviewTab("segments");
        if (!meta) return;
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "AI 翻譯解析失敗，請稍後重試。");
    } finally {
      setAnalyzeStatusText(null);
      setIsAnalyzing(false);
    }
  };

  const handleStartBatchAnalyze = async () => {
    const isScreenshotBatchMode = !pdfHandle && screenshotQueue.length > 1;
    const isPdfRangeMode = Boolean(pdfHandle && pdfMode === "range" && isRangeValid);
    if ((!isScreenshotBatchMode && !isPdfRangeMode) || isAnalyzing || isClassifying) return;

    batchAbortRef.current = false;
    setIsAnalyzing(true);
    setErrorMsg(null);
    setEnglishBatchResults([]);
    setMathBatchResults([]);
    setActiveEnglishBatchPage(null);
    setActiveMathBatchPage(null);

    try {
      const targetCategory = await resolveEngineCategory();
      if (!targetCategory) {
        return;
      }
      setReviewEngine(targetCategory);

      if (isScreenshotBatchMode) {
        const total = screenshotQueue.length;
        if (targetCategory === "ENGLISH") {
          const bookTitle = books.find((b) => b.sync_id === selectedBookId)?.title;
          const collected: BatchEnglishPageItem[] = [];
          for (let i = 0; i < total; i++) {
            if (batchAbortRef.current) break;
            const item = screenshotQueue[i];
            const itemNum = i + 1;
            const itemLabel = resolveQueuedPageLabel(pageLabel, i);
            setBatchProgress({
              current: itemNum,
              total,
              pageNumber: itemNum,
              sourceLabel: `截圖 #${itemNum}（${itemLabel}）`,
              engine: "ENGLISH",
            });
            try {
              const result = await analyzeBookPageViaProxy({
                imageBase64Jpeg: item.compressed.aiBase64Jpeg,
                targetDifficulty: difficulty,
                bookTitleHint: bookTitle,
              });
              collected.push({
                pageNumber: itemNum,
                pageLabel: itemLabel,
                compressed: item.compressed,
                analysis: result,
              });
            } catch (err) {
              collected.push({
                pageNumber: itemNum,
                pageLabel: itemLabel,
                compressed: item.compressed,
                error: err instanceof Error ? err.message : `第 ${itemNum} 張截圖解析失敗`,
              });
            }
            setEnglishBatchResults([...collected]);
            if (i === 0) setActiveEnglishBatchPage(itemNum);
          }
        } else {
          const subjectType: SubjectType = targetCategory;
          const courseList = getSubjectCourses(subjectType);
          const courseId = getActiveCourseId(subjectType);
          const courseTitle = courseList.find((c) => c.sync_id === courseId)?.title;
          const collected: BatchMathPageItem[] = [];

          for (let i = 0; i < total; i++) {
            if (batchAbortRef.current) break;
            const item = screenshotQueue[i];
            const itemNum = i + 1;
            const itemLabel = resolveQueuedPageLabel(pageLabel, i);
            setBatchProgress({
              current: itemNum,
              total,
              pageNumber: itemNum,
              sourceLabel: `截圖 #${itemNum}（${itemLabel}）`,
              engine: targetCategory,
            });
            try {
              const result = await analyzeMathLectureViaProxy({
                imageBase64Jpeg: item.compressed.aiBase64Jpeg,
                courseTitleHint: courseTitle,
                subjectType,
              });
              collected.push({
                pageNumber: itemNum,
                pageLabel: itemLabel,
                compressed: item.compressed,
                analysis: result,
              });
            } catch (err) {
              collected.push({
                pageNumber: itemNum,
                pageLabel: itemLabel,
                compressed: item.compressed,
                error: err instanceof Error ? err.message : `第 ${itemNum} 張截圖解析失敗`,
              });
            }
            setMathBatchResults([...collected]);
            if (i === 0) setActiveMathBatchPage(itemNum);
          }
        }
        return;
      }

      if (!pdfHandle) return;
      const total = parsedRangeEnd - parsedRangeStart + 1;

      if (targetCategory === "ENGLISH") {
        const bookTitle = books.find((b) => b.sync_id === selectedBookId)?.title;
        const collected: BatchEnglishPageItem[] = [];
        for (let i = 0; i < total; i++) {
          if (batchAbortRef.current) break;
          const pageNum = parsedRangeStart + i;
          setBatchProgress({
            current: i + 1,
            total,
            pageNumber: pageNum,
            sourceLabel: `PDF 第 ${pageNum} 頁`,
            engine: "ENGLISH",
          });
          let rendered: CompressedBookImage | null = null;
          try {
            rendered = await pdfHandle.renderPage(pageNum);
            if (batchAbortRef.current) break;
            const result = await analyzeBookPageViaProxy({
              imageBase64Jpeg: rendered.aiBase64Jpeg,
              targetDifficulty: difficulty,
              bookTitleHint: bookTitle,
            });
            collected.push({
              pageNumber: pageNum,
              pageLabel: `p.${pageNum}`,
              compressed: rendered,
              analysis: result,
            });
          } catch (err) {
            collected.push({
              pageNumber: pageNum,
              pageLabel: `p.${pageNum}`,
              compressed: rendered,
              error: err instanceof Error ? err.message : `第 ${pageNum} 頁解析失敗`,
            });
          }
          setEnglishBatchResults([...collected]);
          if (i === 0) setActiveEnglishBatchPage(pageNum);
        }
      } else {
        const subjectType: SubjectType = targetCategory;
        const courseList = getSubjectCourses(subjectType);
        const courseId = getActiveCourseId(subjectType);
        const courseTitle = courseList.find((c) => c.sync_id === courseId)?.title;
        const collected: BatchMathPageItem[] = [];

        for (let i = 0; i < total; i++) {
          if (batchAbortRef.current) break;
          const pageNum = parsedRangeStart + i;
          setBatchProgress({
            current: i + 1,
            total,
            pageNumber: pageNum,
            sourceLabel: `PDF 第 ${pageNum} 頁`,
            engine: targetCategory,
          });
          let rendered: CompressedBookImage | null = null;
          try {
            rendered = await pdfHandle.renderPage(pageNum);
            if (batchAbortRef.current) break;
            const result = await analyzeMathLectureViaProxy({
              imageBase64Jpeg: rendered.aiBase64Jpeg,
              courseTitleHint: courseTitle,
              subjectType,
            });
            collected.push({
              pageNumber: pageNum,
              pageLabel: `p.${pageNum}`,
              compressed: rendered,
              analysis: result,
            });
          } catch (err) {
            collected.push({
              pageNumber: pageNum,
              pageLabel: `p.${pageNum}`,
              compressed: rendered,
              error: err instanceof Error ? err.message : `第 ${pageNum} 頁解析失敗`,
            });
          }
          setMathBatchResults([...collected]);
          if (i === 0) setActiveMathBatchPage(pageNum);
        }
      }
    } finally {
      setBatchProgress(null);
      setAnalyzeStatusText(null);
      setIsAnalyzing(false);
    }
  };

  /* ===== 英文審閱操作 ===== */
  const highlightedWords = useMemo(() => {
    const set = new Set<string>();
    vocabItems
      .filter((i) => i.selected)
      .forEach((i) => {
        if (i.vocab.word) set.add(normalizeForLookup(i.vocab.word));
        if (i.vocab.surfaceForm) set.add(normalizeForLookup(i.vocab.surfaceForm));
      });
    return set;
  }, [vocabItems]);

  const handleWordClickInReview = async (word: string, contextSentence: string) => {
    const cleaned = word.trim();
    if (!cleaned) return;
    const reqId = ++lookupSeqRef.current;

    const existing = vocabItems.find(
      (i) =>
        i.vocab.word.toLowerCase() === cleaned.toLowerCase() ||
        i.vocab.surfaceForm.toLowerCase() === cleaned.toLowerCase()
    );
    if (existing) {
      setLookupState({
        queriedWord: cleaned,
        isLoading: false,
        result: existing.vocab,
        isAlreadySaved: existing.selected,
        isFromCache: true,
      });
      return;
    }

    const cached = getCachedWebLookup(cleaned, contextSentence);
    if (cached) {
      setLookupState({
        queriedWord: cleaned,
        isLoading: false,
        result: cached,
        isAlreadySaved: false,
        isFromCache: true,
      });
      return;
    }

    setLookupState({ queriedWord: cleaned, isLoading: true });
    try {
      const { vocab: resolved, fromCache } = await lookupWordViaProxy(cleaned, contextSentence);
      if (lookupSeqRef.current !== reqId) return;
      setLookupState({
        queriedWord: cleaned,
        isLoading: false,
        result: resolved,
        isAlreadySaved: false,
        isFromCache: fromCache,
      });
    } catch (err) {
      if (lookupSeqRef.current !== reqId) return;
      setLookupState({
        queriedWord: cleaned,
        isLoading: false,
        error: err instanceof Error ? err.message : "目前查詢較忙，請稍後重試。",
      });
    }
  };

  const handleSaveEnglishSingle = async () => {
    if (!englishAnalysis || isSaving) return;
    setIsSaving(true);
    setErrorMsg(null);
    try {
      let targetBookId = selectedBookId;
      if (!targetBookId) {
        const created = await onCreateBook("未分類英文書", "", "#1E5245");
        targetBookId = created.sync_id;
        setSelectedBookId(targetBookId);
      }

      const existingWords = new Set(
        vocab
          .filter((v) => v.book_sync_id === targetBookId)
          .map((v) => v.word.toLowerCase())
      );

      const { noteSyncId, addedCount } = await onSaveEnglishRemote({
        userId,
        bookSyncId: targetBookId,
        chapter,
        pageLabel: normalizePageLabel(pageLabel),
        thumbnailBlob: compressed?.thumbnailBlob ?? null,
        extractedText: englishAnalysis.extractedText,
        translatedTextZh: englishAnalysis.translatedTextZh ?? "",
        summaryZh: englishSummaryDraft,
        keyTakeaways: englishAnalysis.keyTakeaways,
        phrases: englishAnalysis.grammarAndPhrases,
        selectedVocab: vocabItems.filter((i) => i.selected).map((i) => i.vocab),
        existingWordsInBook: existingWords,
      });

      await onEnglishSaved(targetBookId, noteSyncId, addedCount);
      navigate(`/books/${targetBookId}/notes/${noteSyncId}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "儲存失敗，請稍後重試。");
    } finally {
      setIsSaving(false);
    }
  };

  const handleRetryEnglishBatchPage = async (pageNum: number) => {
    const existingItem = englishBatchResults.find((item) => item.pageNumber === pageNum);
    if (!pdfHandle && !existingItem?.compressed) return;
    const bookTitle = books.find((b) => b.sync_id === selectedBookId)?.title;
    setEnglishBatchResults((prev) =>
      prev.map((item) =>
        item.pageNumber === pageNum ? { ...item, isRetrying: true, error: undefined } : item
      )
    );
    try {
      const rendered = existingItem?.compressed ?? (await pdfHandle!.renderPage(pageNum));
      const result = await analyzeBookPageViaProxy({
        imageBase64Jpeg: rendered.aiBase64Jpeg,
        targetDifficulty: difficulty,
        bookTitleHint: bookTitle,
      });
      setEnglishBatchResults((prev) =>
        prev.map((item) =>
          item.pageNumber === pageNum
            ? {
                ...item,
                pageNumber: pageNum,
                compressed: rendered,
                analysis: result,
                isRetrying: false,
              }
            : item
        )
      );
    } catch (err) {
      setEnglishBatchResults((prev) =>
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

  const handleSaveEnglishBatch = async () => {
    const validItems = englishBatchResults.filter((item) => item.analysis);
    if (validItems.length === 0 || isSaving) return;
    setIsSaving(true);
    setErrorMsg(null);
    try {
      let targetBookId = selectedBookId;
      if (!targetBookId) {
        const created = await onCreateBook("未分類英文書", "", "#1E5245");
        targetBookId = created.sync_id;
        setSelectedBookId(targetBookId);
      }

      const existingWords = new Set(
        vocab
          .filter((v) => v.book_sync_id === targetBookId)
          .map((v) => v.word.toLowerCase())
      );

      let totalAdded = 0;
      for (const item of validItems) {
        const pageAnalysis = item.analysis!;
        const selectedVocab = pageAnalysis.suggestedVocabulary ?? [];
        const res = await onSaveEnglishRemote({
          userId,
          bookSyncId: targetBookId,
          chapter,
          pageLabel: normalizePageLabel(item.pageLabel ?? `p.${item.pageNumber}`),
          thumbnailBlob: item.compressed?.thumbnailBlob ?? null,
          extractedText: pageAnalysis.extractedText,
          translatedTextZh: pageAnalysis.translatedTextZh ?? "",
          summaryZh: pageAnalysis.pageSummaryZh,
          keyTakeaways: pageAnalysis.keyTakeaways,
          phrases: pageAnalysis.grammarAndPhrases,
          selectedVocab,
          existingWordsInBook: existingWords,
        });
        selectedVocab.forEach((v) => existingWords.add(v.word.toLowerCase()));
        totalAdded += res.addedCount;
      }

      await onEnglishBatchSaved(validItems.length, totalAdded);
      navigate(`/books/${targetBookId}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "批次儲存失敗，請稍後重試。");
    } finally {
      setIsSaving(false);
    }
  };

  /* ===== 微積分／通訊審閱操作 ===== */
  const handleSaveMathSingle = async (subjectType: SubjectType) => {
    if (!mathAnalysis || isSaving) return;
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const meta = SUBJECT_META[subjectType];
      const subjectCourses = getSubjectCourses(subjectType);
      let targetCourseId = getActiveCourseId(subjectType);
      if (!targetCourseId || !subjectCourses.some((c) => c.sync_id === targetCourseId)) {
        const created = await onCreateCourse(
          subjectType,
          meta.defaultCourseTitle,
          "預設課程",
          meta.defaultCoverHex
        );
        targetCourseId = created.sync_id;
        setActiveCourseId(subjectType, targetCourseId);
      }

      const { lectureSyncId, addedProblemCount, addedTermCount } = await onSaveMathRemote({
        userId,
        courseSyncId: targetCourseId,
        subjectType,
        chapter,
        pageLabel: normalizePageLabel(pageLabel),
        thumbnailBlob: compressed?.thumbnailBlob ?? null,
        titleZh: mathTitleDraft.trim() || mathAnalysis.titleZh || `${meta.shortTitle}講義筆記`,
        summaryZh: mathSummaryDraft.trim(),
        segments: mathAnalysis.segments,
        diagrams: mathAnalysis.diagrams ?? [],
        formulas: mathAnalysis.keyFormulas,
        terms: mathAnalysis.academicTerms,
        selectedTerms: termItems.filter((i) => i.selected).map((i) => i.term),
        selectedProblems: problemItems.filter((i) => i.selected).map((i) => i.problem),
      });

      await onMathSaved(subjectType, targetCourseId, lectureSyncId, addedProblemCount, addedTermCount);
      navigate(`${meta.routePrefix}/courses/${targetCourseId}/lectures/${lectureSyncId}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "儲存講義失敗，請稍後重試。");
    } finally {
      setIsSaving(false);
    }
  };

  const handleRetryMathBatchPage = async (subjectType: SubjectType, pageNum: number) => {
    const existingItem = mathBatchResults.find((item) => item.pageNumber === pageNum);
    if (!pdfHandle && !existingItem?.compressed) return;
    const courseList = getSubjectCourses(subjectType);
    const courseTitle = courseList.find((c) => c.sync_id === getActiveCourseId(subjectType))?.title;
    setMathBatchResults((prev) =>
      prev.map((item) =>
        item.pageNumber === pageNum ? { ...item, isRetrying: true, error: undefined } : item
      )
    );
    try {
      const rendered = existingItem?.compressed ?? (await pdfHandle!.renderPage(pageNum));
      const result = await analyzeMathLectureViaProxy({
        imageBase64Jpeg: rendered.aiBase64Jpeg,
        courseTitleHint: courseTitle,
        subjectType,
      });
      setMathBatchResults((prev) =>
        prev.map((item) =>
          item.pageNumber === pageNum
            ? {
                ...item,
                pageNumber: pageNum,
                compressed: rendered,
                analysis: result,
                isRetrying: false,
              }
            : item
        )
      );
    } catch (err) {
      setMathBatchResults((prev) =>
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

  const handleSaveMathBatch = async (subjectType: SubjectType) => {
    const validItems = mathBatchResults.filter((item) => item.analysis);
    if (validItems.length === 0 || isSaving) return;
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const meta = SUBJECT_META[subjectType];
      const subjectCourses = getSubjectCourses(subjectType);
      let targetCourseId = getActiveCourseId(subjectType);
      if (!targetCourseId || !subjectCourses.some((c) => c.sync_id === targetCourseId)) {
        const created = await onCreateCourse(
          subjectType,
          meta.defaultCourseTitle,
          "預設課程",
          meta.defaultCoverHex
        );
        targetCourseId = created.sync_id;
        setActiveCourseId(subjectType, targetCourseId);
      }

      let totalProblems = 0;
      let totalTerms = 0;
      const isComm = subjectType === "COMM";

      for (const item of validItems) {
        const pageAnalysis = item.analysis!;
        const resolvedLabel = normalizePageLabel(item.pageLabel ?? `p.${item.pageNumber}`);
        const res = await onSaveMathRemote({
          userId,
          courseSyncId: targetCourseId,
          subjectType,
          chapter,
          pageLabel: resolvedLabel,
          thumbnailBlob: item.compressed?.thumbnailBlob ?? null,
          titleZh: pageAnalysis.titleZh || `${meta.shortTitle}講義 ${resolvedLabel}`,
          summaryZh: pageAnalysis.summaryZh || "",
          segments: pageAnalysis.segments,
          diagrams: pageAnalysis.diagrams ?? [],
          formulas: pageAnalysis.keyFormulas,
          terms: pageAnalysis.academicTerms,
          selectedTerms: isComm ? pageAnalysis.academicTerms : [],
          selectedProblems: pageAnalysis.extractedProblems ?? [],
        });
        totalProblems += res.addedProblemCount;
        totalTerms += res.addedTermCount;
      }

      await onMathBatchSaved(subjectType, validItems.length, totalProblems, totalTerms);
      navigate(`${meta.routePrefix}/courses/${targetCourseId}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "批次儲存講義失敗，請稍後重試。");
    } finally {
      setIsSaving(false);
    }
  };

  /* ===== 單一統一暖紙閱讀區塊（微積分／通訊共用，零延伸） ===== */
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
            const showEn =
              (readingMode === "bilingual" || readingMode === "en") && Boolean(seg.englishLatex);
            const showZh =
              (readingMode === "bilingual" || readingMode === "zh") && Boolean(seg.chineseZhLatex);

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

  /* ===== 歸檔目標快速選擇列（用於步驟 3 確保歸檔正確） ===== */
  const renderReviewArchiveSelector = (engine: ScanTargetCategory) => {
    if (engine === "ENGLISH") {
      return (
        <div
          className="card"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            flexWrap: "wrap",
            padding: "12px 16px",
          }}
        >
          <div className="badge-row">
            <span className="badge badge-mastered">📖 英文書籍引擎</span>
            {aiClassification && dispatchSelection === "AUTO" && (
              <span style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>
                AI 判定：{aiClassification.reasonZh}
              </span>
            )}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span style={{ fontSize: "0.84rem", fontWeight: 700, color: "var(--text-muted)" }}>
              歸檔書籍：
            </span>
            <select
              className="select"
              value={selectedBookId}
              onChange={(e) => setSelectedBookId(e.target.value)}
              style={{ width: "auto", minWidth: 190, padding: "6px 10px" }}
            >
              {books.length === 0 && <option value="">（將自動建立「未分類英文書」）</option>}
              {books.map((b) => (
                <option key={b.sync_id} value={b.sync_id}>
                  {b.title}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-outline"
              style={{ padding: "6px 10px", fontSize: "0.82rem" }}
              onClick={() => setShowCreateBook(true)}
            >
              <Plus size={14} /> 新建書籍
            </button>
          </div>
        </div>
      );
    }

    const subjectType: SubjectType = engine;
    const meta = SUBJECT_META[subjectType];
    const courseList = getSubjectCourses(subjectType);
    const activeId = getActiveCourseId(subjectType);

    return (
      <div
        className="card"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          flexWrap: "wrap",
          padding: "12px 16px",
        }}
      >
        <div className="badge-row">
          <span className="badge badge-mastered">
            {subjectType === "COMM" ? "📡 通訊導論引擎" : "∑ 微積分引擎"}
          </span>
          {aiClassification && dispatchSelection === "AUTO" && (
            <span style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>
              AI 判定：{aiClassification.reasonZh}
            </span>
          )}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span style={{ fontSize: "0.84rem", fontWeight: 700, color: "var(--text-muted)" }}>
            歸檔課程：
          </span>
          <select
            className="select"
            value={activeId}
            onChange={(e) => setActiveCourseId(subjectType, e.target.value)}
            style={{ width: "auto", minWidth: 190, padding: "6px 10px" }}
          >
            {courseList.length === 0 && (
              <option value="">（將自動建立「{meta.defaultCourseTitle}」）</option>
            )}
            {courseList.map((c) => (
              <option key={c.sync_id} value={c.sync_id}>
                {c.title}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-outline"
            style={{ padding: "6px 10px", fontSize: "0.82rem" }}
            onClick={() => setCreateCourseSubject(subjectType)}
          >
            <Plus size={14} /> 新建課程
          </button>
        </div>
      </div>
    );
  };

  const selectedVocabCount = vocabItems.filter((i) => i.selected).length;
  const selectedProblemCount = problemItems.filter((i) => i.selected).length;
  const selectedTermCount = termItems.filter((i) => i.selected).length;

  const englishBatchSuccessCount = englishBatchResults.filter((i) => i.analysis).length;
  const activeEnglishBatchItem =
    englishBatchResults.find((i) => i.pageNumber === activeEnglishBatchPage) ??
    englishBatchResults[0] ??
    null;

  const mathBatchSuccessCount = mathBatchResults.filter((i) => i.analysis).length;
  const activeMathBatchItem =
    mathBatchResults.find((i) => i.pageNumber === activeMathBatchPage) ??
    mathBatchResults[0] ??
    null;

  const hasLoadedFile = Boolean(compressed || pdfHandle || isRenderingPdf);

  const singleStartLabel = () => {
    if (dispatchSelection === "AUTO" && !aiClassification) {
      return "AI 自動判斷科目並開始翻譯";
    }
    if (effectiveSubject === "ENGLISH") return "開始英文書頁 AI 辨識與重點整理";
    if (effectiveSubject === "MATH") return "開始微積分講義忠實翻譯與核心整理";
    return "開始通訊導論講義忠實翻譯與核心整理";
  };

  const rangeStartLabel = () => {
    const rangeSpan = `第 ${parsedRangeStart || "?"} ～ ${parsedRangeEnd || "?"} 頁（共 ${pdfRangeCount} 頁）`;
    if (dispatchSelection === "AUTO" && !aiClassification) {
      return `AI 自動判斷並開始批次範圍翻譯 ${rangeSpan}`;
    }
    if (effectiveSubject === "ENGLISH") return `開始英文書頁批次解析 ${rangeSpan}`;
    if (effectiveSubject === "MATH") return `開始微積分講義批次翻譯 ${rangeSpan}`;
    return `開始通訊導論講義批次翻譯 ${rangeSpan}`;
  };

  const screenshotBatchStartLabel = () => {
    const countText = `全部 ${screenshotQueue.length} 張截圖`;
    if (dispatchSelection === "AUTO" && !aiClassification) {
      return `AI 自動判斷科目並批次翻譯${countText}`;
    }
    if (effectiveSubject === "ENGLISH") return `開始英文書頁批次解析（${countText}）`;
    if (effectiveSubject === "MATH") return `開始微積分講義批次翻譯（${countText}）`;
    return `開始通訊導論講義批次翻譯（${countText}）`;
  };

  return (
    <div>
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,application/pdf,.pdf"
        style={{ display: "none" }}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          if (files.length > 0) void handleSelectedFiles(files, true);
          e.target.value = "";
        }}
      />

      <div className="page-header">
        <div>
          <h2 className="page-title">掃描與翻譯工作台</h2>
          <p className="page-subtitle">
            支援多次按 <strong>Ctrl + V</strong> 連貼多張截圖（最多 {MAX_SCREENSHOT_BATCH} 張）、拖拉多圖或匯入 PDF，交由{" "}
            <strong>AI 自動判斷</strong>或指定科目一次批次翻譯
          </p>
        </div>
        {hasLoadedFile && !isInReview && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn btn-outline"
              disabled={isAnalyzing || isClassifying}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={16} /> {!pdfHandle ? "追加圖片／換 PDF" : "更換圖片／PDF"}
            </button>
            {!pdfHandle && screenshotQueue.length > 0 && (
              <button
                type="button"
                className="btn btn-outline"
                disabled={isAnalyzing || isClassifying}
                onClick={clearScreenshotQueue}
              >
                <Trash2 size={16} /> 清空重來
              </button>
            )}
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="auth-feedback is-error" style={{ marginBottom: 16 }}>
          {errorMsg}
        </div>
      )}

      {/* ========== 步驟 3A：英文批次範圍審閱 ========== */}
      {reviewEngine === "ENGLISH" && englishBatchResults.length > 0 && !batchProgress ? (
        <div style={{ display: "grid", gap: 16 }}>
          {renderReviewArchiveSelector("ENGLISH")}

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
                {pdfHandle
                  ? `英文書頁 PDF 批次解析結果（成功 ${englishBatchSuccessCount} / ${englishBatchResults.length} 頁）`
                  : `英文書頁多張截圖批次解析結果（成功 ${englishBatchSuccessCount} / ${englishBatchResults.length} 張）`}
              </div>
              <div style={{ fontSize: "0.84rem", color: "var(--text-muted)" }}>
                點擊頁碼預覽各頁摘要與單字，一鍵儲存時會自動跨頁去重收錄單字
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn btn-outline"
                disabled={isSaving}
                onClick={clearReviewState}
              >
                <ArrowLeft size={15} /> 返回預覽／改派其他科目
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={isSaving || englishBatchSuccessCount === 0}
                onClick={() => void handleSaveEnglishBatch()}
              >
                <Check size={16} />
                {isSaving ? "批次儲存同步中..." : `一鍵儲存全部 ${englishBatchSuccessCount} 頁`}
              </button>
            </div>
          </div>

          <div className="card" style={{ display: "grid", gap: 10 }}>
            <div style={{ fontWeight: 700, fontSize: "0.92rem" }}>選擇要檢視的頁碼</div>
            <div className="batch-page-pills">
              {englishBatchResults.map((item) => (
                <button
                  key={item.pageNumber}
                  type="button"
                  className={`batch-page-pill ${activeEnglishBatchItem?.pageNumber === item.pageNumber ? "active" : ""} ${item.error ? "has-error" : ""}`}
                  onClick={() => setActiveEnglishBatchPage(item.pageNumber)}
                >
                  {item.error ? <AlertCircle size={14} /> : <CheckCircle2 size={14} />}
                  {item.pageLabel || `p. ${item.pageNumber}`}
                </button>
              ))}
            </div>
          </div>

          {activeEnglishBatchItem &&
            (activeEnglishBatchItem.error ? (
              <div className="card" style={{ display: "grid", gap: 12 }}>
                <div style={{ color: "var(--danger)", fontWeight: 700 }}>
                  第 {activeEnglishBatchItem.pageNumber} 頁辨識失敗：{activeEnglishBatchItem.error}
                </div>
                <div>
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={activeEnglishBatchItem.isRetrying}
                    onClick={() =>
                      void handleRetryEnglishBatchPage(activeEnglishBatchItem.pageNumber)
                    }
                  >
                    <RefreshCw size={15} />
                    {activeEnglishBatchItem.isRetrying
                      ? `正在重試第 ${activeEnglishBatchItem.pageNumber} 頁...`
                      : `重試第 ${activeEnglishBatchItem.pageNumber} 頁`}
                  </button>
                </div>
              </div>
            ) : activeEnglishBatchItem.analysis ? (
              <div style={{ display: "grid", gap: 14 }}>
                <div className="card" style={{ display: "grid", gap: 8 }}>
                  <div className="badge-row">
                    <span className="badge badge-mastered">
                      {activeEnglishBatchItem.pageLabel || `p. ${activeEnglishBatchItem.pageNumber}`}
                    </span>
                    <span className="badge badge-new">
                      推薦 {activeEnglishBatchItem.analysis.suggestedVocabulary.length} 個單字
                    </span>
                  </div>
                  <div style={{ fontWeight: 700 }}>本頁重點摘要</div>
                  <div style={{ whiteSpace: "pre-wrap" }}>
                    {activeEnglishBatchItem.analysis.pageSummaryZh}
                  </div>
                </div>
                {activeEnglishBatchItem.analysis.extractedText && (
                  <div className="card lecture-unified-reader">
                    <div className="lecture-reader-header">
                      <div style={{ fontWeight: 700 }}>第 {activeEnglishBatchItem.pageNumber} 頁對照閱讀</div>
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
                    <div className="lecture-reader-body">
                      {pairBilingualParagraphs(
                        activeEnglishBatchItem.analysis.extractedText,
                        activeEnglishBatchItem.analysis.translatedTextZh
                      ).map((para, idx) => {
                        const showEn = (readingMode === "bilingual" || readingMode === "en") && Boolean(para.english);
                        const showZh = (readingMode === "bilingual" || readingMode === "zh") && Boolean(para.chinese);
                        if (!showEn && !showZh) return null;
                        return (
                          <div key={idx} className="lecture-flow-item">
                            {showEn && <div className="lecture-bilingual-en">{para.english}</div>}
                            {showZh && (
                              <div
                                className="lecture-bilingual-zh"
                                style={readingMode === "zh" ? { marginTop: 0 } : undefined}
                              >
                                {para.chinese}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            ) : null)}
        </div>
      ) : /* ========== 步驟 3B：英文單頁審閱 ========== */
      reviewEngine === "ENGLISH" && englishAnalysis ? (
        <div style={{ display: "grid", gap: 16 }}>
          {renderReviewArchiveSelector("ENGLISH")}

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
                className={`chip ${englishReviewTab === "summary" ? "active" : ""}`}
                onClick={() => setEnglishReviewTab("summary")}
              >
                重點整理
              </button>
              <button
                type="button"
                className={`chip ${englishReviewTab === "vocab" ? "active" : ""}`}
                onClick={() => setEnglishReviewTab("vocab")}
              >
                推薦單字（{selectedVocabCount}）
              </button>
              <button
                type="button"
                className={`chip ${englishReviewTab === "text" ? "active" : ""}`}
                onClick={() => setEnglishReviewTab("text")}
              >
                中英對照／原文點字
              </button>
            </div>

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn btn-outline"
                disabled={isSaving}
                onClick={clearReviewState}
              >
                <ArrowLeft size={15} /> 返回預覽／改派其他科目
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={isSaving}
                onClick={() => void handleSaveEnglishSingle()}
              >
                <Check size={16} />
                {isSaving ? "同步儲存中..." : `儲存筆記＋${selectedVocabCount} 個單字`}
              </button>
            </div>
          </div>

          {englishReviewTab === "summary" && (
            <div style={{ display: "grid", gap: 14 }}>
              <div className="card">
                <div style={{ fontWeight: 700, marginBottom: 8 }}>本頁重點摘要（可自由修改）</div>
                <textarea
                  className="textarea"
                  rows={4}
                  value={englishSummaryDraft}
                  onChange={(e) => setEnglishSummaryDraft(e.target.value)}
                />
              </div>

              {englishAnalysis.keyTakeaways.length > 0 && (
                <div className="card">
                  <div style={{ fontWeight: 700, marginBottom: 8 }}>核心收穫條列</div>
                  <ol style={{ margin: 0, paddingLeft: 20 }}>
                    {englishAnalysis.keyTakeaways.map((item, idx) => (
                      <li key={idx} style={{ marginBottom: 6 }}>
                        {item}
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              {englishAnalysis.grammarAndPhrases.length > 0 && (
                <div className="card">
                  <div style={{ fontWeight: 700, marginBottom: 10 }}>重點片語與句型</div>
                  <div style={{ display: "grid", gap: 10 }}>
                    {englishAnalysis.grammarAndPhrases.map((p, idx) => (
                      <div
                        key={idx}
                        style={{
                          background: "var(--surface-variant)",
                          borderRadius: 12,
                          padding: 12,
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                          }}
                        >
                          <strong style={{ color: "var(--primary)" }}>{p.phrase}</strong>
                          <button
                            type="button"
                            className="icon-btn"
                            onClick={() => speakEnglish(p.phrase)}
                          >
                            <Volume2 size={16} />
                          </button>
                        </div>
                        <div style={{ fontWeight: 600 }}>{p.meaningZh}</div>
                        {p.explanationZh && (
                          <div style={{ fontSize: "0.86rem", color: "var(--text-muted)" }}>
                            {p.explanationZh}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {englishReviewTab === "vocab" && (
            <div style={{ display: "grid", gap: 10 }}>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() =>
                    setVocabItems((list) => list.map((i) => ({ ...i, selected: true })))
                  }
                >
                  全選
                </button>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() =>
                    setVocabItems((list) => list.map((i) => ({ ...i, selected: false })))
                  }
                >
                  全不選
                </button>
              </div>

              {vocabItems.map((item) => (
                <div
                  key={item.id}
                  className="card"
                  style={{
                    opacity: item.selected ? 1 : 0.6,
                    borderColor: item.selected ? "var(--primary)" : "var(--border)",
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
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={item.selected}
                        onChange={() =>
                          setVocabItems((list) =>
                            list.map((x) =>
                              x.id === item.id ? { ...x, selected: !x.selected } : x
                            )
                          )
                        }
                      />
                      <strong style={{ fontSize: "1.06rem" }}>{item.vocab.word}</strong>
                    </label>
                    <div style={{ display: "flex", gap: 4 }}>
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => speakEnglish(item.vocab.word)}
                      >
                        <Volume2 size={16} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() =>
                          setVocabItems((list) => list.filter((x) => x.id !== item.id))
                        }
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                  <div className="badge-row" style={{ marginTop: 4, paddingLeft: 26 }}>
                    {item.vocab.partOfSpeech && (
                      <span style={{ fontSize: "0.84rem", color: "var(--text-muted)" }}>
                        {item.vocab.partOfSpeech}
                      </span>
                    )}
                    {item.vocab.cefrLevel && (
                      <span className="badge badge-cefr">
                        {formatDifficultyZh(item.vocab.cefrLevel)}
                      </span>
                    )}
                    {item.fromTap && <span className="badge badge-new">手動追加</span>}
                    {item.vocab.phonetic && (
                      <span style={{ fontSize: "0.84rem", color: "var(--text-muted)" }}>
                        {item.vocab.phonetic}
                      </span>
                    )}
                  </div>
                  <div style={{ paddingLeft: 26, marginTop: 6, fontWeight: 600 }}>
                    {item.vocab.meaningZh}
                  </div>
                  {item.vocab.contextSentence && (
                    <div
                      style={{
                        paddingLeft: 26,
                        marginTop: 4,
                        fontSize: "0.88rem",
                        color: "var(--text-muted)",
                      }}
                    >
                      「{item.vocab.contextSentence}」
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {englishReviewTab === "text" && (
            <div className="card lecture-unified-reader">
              <div className="lecture-reader-header">
                <div>
                  <div style={{ fontWeight: 700, fontSize: "1rem" }}>書頁對照閱讀</div>
                  <div style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>
                    點擊英文段落任一單字即可即時語境查義並補加入待匯入清單
                  </div>
                </div>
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
              <div className="lecture-reader-body">
                {pairBilingualParagraphs(
                  englishAnalysis.extractedText,
                  englishAnalysis.translatedTextZh
                ).map((para, idx) => {
                  const showEn = (readingMode === "bilingual" || readingMode === "en") && Boolean(para.english);
                  const showZh = (readingMode === "bilingual" || readingMode === "zh") && Boolean(para.chinese);
                  if (!showEn && !showZh) return null;
                  return (
                    <div key={idx} className="lecture-flow-item">
                      {showEn && (
                        <div className="lecture-bilingual-en">
                          <ClickableText
                            text={para.english}
                            highlightedWords={highlightedWords}
                            activeWord={lookupState?.queriedWord}
                            onWordClick={handleWordClickInReview}
                          />
                        </div>
                      )}
                      {showZh && (
                        <div
                          className="lecture-bilingual-zh"
                          style={readingMode === "zh" ? { marginTop: 0 } : undefined}
                        >
                          {para.chinese}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : /* ========== 步驟 3C：微積分／通訊批次範圍審閱 ========== */
      (reviewEngine === "MATH" || reviewEngine === "COMM") &&
        mathBatchResults.length > 0 &&
        !batchProgress ? (
        (() => {
          const subjectType: SubjectType = reviewEngine;
          const isComm = subjectType === "COMM";
          return (
            <div style={{ display: "grid", gap: 16 }}>
              {renderReviewArchiveSelector(subjectType)}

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
                    {pdfHandle
                      ? `${CATEGORY_LABELS[subjectType]} PDF 批次範圍翻譯結果（成功 ${mathBatchSuccessCount} / ${mathBatchResults.length} 頁）`
                      : `${CATEGORY_LABELS[subjectType]} 多張截圖批次翻譯結果（成功 ${mathBatchSuccessCount} / ${mathBatchResults.length} 張）`}
                  </div>
                  <div style={{ fontSize: "0.84rem", color: "var(--text-muted)" }}>
                    點擊下方頁碼預覽各頁忠實翻譯內容，確認後即可一鍵批次儲存至所選課程
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={isSaving}
                    onClick={clearReviewState}
                  >
                    <ArrowLeft size={15} /> 返回預覽／改派其他科目
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={isSaving || mathBatchSuccessCount === 0}
                    onClick={() => void handleSaveMathBatch(subjectType)}
                  >
                    <Check size={16} />
                    {isSaving
                      ? "批次儲存同步中..."
                      : `一鍵儲存全部 ${mathBatchSuccessCount} 頁`}
                  </button>
                </div>
              </div>

              <div className="card" style={{ display: "grid", gap: 10 }}>
                <div style={{ fontWeight: 700, fontSize: "0.92rem" }}>選擇要檢視的頁碼</div>
                <div className="batch-page-pills">
                  {mathBatchResults.map((item) => (
                    <button
                      key={item.pageNumber}
                      type="button"
                      className={`batch-page-pill ${activeMathBatchItem?.pageNumber === item.pageNumber ? "active" : ""} ${item.error ? "has-error" : ""}`}
                      onClick={() => setActiveMathBatchPage(item.pageNumber)}
                    >
                      {item.error ? <AlertCircle size={14} /> : <CheckCircle2 size={14} />}
                      {item.pageLabel || `p. ${item.pageNumber}`}
                    </button>
                  ))}
                </div>
              </div>

              {activeMathBatchItem &&
                (activeMathBatchItem.error ? (
                  <div className="card" style={{ display: "grid", gap: 12 }}>
                    <div style={{ color: "var(--danger)", fontWeight: 700 }}>
                      第 {activeMathBatchItem.pageNumber} 頁解析失敗：{activeMathBatchItem.error}
                    </div>
                    <div>
                      <button
                        type="button"
                        className="btn btn-outline"
                        disabled={activeMathBatchItem.isRetrying}
                        onClick={() =>
                          void handleRetryMathBatchPage(
                            subjectType,
                            activeMathBatchItem.pageNumber
                          )
                        }
                      >
                        <RefreshCw size={15} />
                        {activeMathBatchItem.isRetrying
                          ? `正在重試第 ${activeMathBatchItem.pageNumber} 頁...`
                          : `重試第 ${activeMathBatchItem.pageNumber} 頁`}
                      </button>
                    </div>
                  </div>
                ) : activeMathBatchItem.analysis ? (
                  <div style={{ display: "grid", gap: 14 }}>
                    <div className="card" style={{ display: "grid", gap: 8 }}>
                      <div className="badge-row">
                        <span className="badge badge-mastered">
                          {activeMathBatchItem.pageLabel || `p. ${activeMathBatchItem.pageNumber}`}
                        </span>
                        <strong style={{ fontSize: "1.05rem", color: "var(--primary)" }}>
                          {activeMathBatchItem.analysis.titleZh ||
                            `講義第 ${activeMathBatchItem.pageNumber} 頁`}
                        </strong>
                        {activeMathBatchItem.analysis.keyFormulas.length > 0 && (
                          <span className="badge badge-new">
                            {activeMathBatchItem.analysis.keyFormulas.length} 條原頁公式
                          </span>
                        )}
                        {activeMathBatchItem.analysis.extractedProblems.length > 0 && (
                          <span className="badge badge-cefr">
                            {activeMathBatchItem.analysis.extractedProblems.length} 題原頁例題
                          </span>
                        )}
                      </div>
                      {activeMathBatchItem.analysis.summaryZh && (
                        <MathText text={activeMathBatchItem.analysis.summaryZh} />
                      )}
                    </div>

                    {renderUnifiedSegmentsBlock(
                      activeMathBatchItem.analysis.segments,
                      `第 ${activeMathBatchItem.pageNumber} 頁對照閱讀`
                    )}

                    {isComm && activeMathBatchItem.analysis.diagrams.length > 0 && (
                      <div style={{ display: "grid", gap: 12 }}>
                        {activeMathBatchItem.analysis.diagrams.map((diagram, idx) => (
                          <CommDiagramCard key={idx} diagram={diagram} index={idx} />
                        ))}
                      </div>
                    )}

                    {activeMathBatchItem.analysis.keyFormulas.length > 0 && (
                      <div className="card" style={{ display: "grid", gap: 10 }}>
                        <div style={{ fontWeight: 700 }}>
                          本頁核心公式（{activeMathBatchItem.analysis.keyFormulas.length}）
                        </div>
                        {activeMathBatchItem.analysis.keyFormulas.map((f, idx) => (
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
          );
        })()
      ) : /* ========== 步驟 3D：微積分／通訊單頁審閱 ========== */
      (reviewEngine === "MATH" || reviewEngine === "COMM") && mathAnalysis ? (
        (() => {
          const subjectType: SubjectType = reviewEngine;
          const isComm = subjectType === "COMM";
          return (
            <div style={{ display: "grid", gap: 16 }}>
              {renderReviewArchiveSelector(subjectType)}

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
                    className={`chip ${mathReviewTab === "segments" ? "active" : ""}`}
                    onClick={() => setMathReviewTab("segments")}
                  >
                    逐段翻譯（{mathAnalysis.segments.length}）
                  </button>
                  {isComm && (
                    <button
                      type="button"
                      className={`chip ${mathReviewTab === "diagrams" ? "active" : ""}`}
                      onClick={() => setMathReviewTab("diagrams")}
                    >
                      方塊圖與頻譜（{mathAnalysis.diagrams.length}）
                    </button>
                  )}
                  <button
                    type="button"
                    className={`chip ${mathReviewTab === "formulas" ? "active" : ""}`}
                    onClick={() => setMathReviewTab("formulas")}
                  >
                    {isComm
                      ? `公式與縮寫（${mathAnalysis.keyFormulas.length} 公式 / 選 ${selectedTermCount} 縮寫）`
                      : `本頁核心公式與名詞（${mathAnalysis.keyFormulas.length + mathAnalysis.academicTerms.length}）`}
                  </button>
                  <button
                    type="button"
                    className={`chip ${mathReviewTab === "problems" ? "active" : ""}`}
                    onClick={() => setMathReviewTab("problems")}
                  >
                    偵測題目（已選 {selectedProblemCount} / {problemItems.length}）
                  </button>
                </div>

                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={isSaving}
                    onClick={clearReviewState}
                  >
                    <ArrowLeft size={15} /> 返回預覽／改派其他科目
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={isSaving}
                    onClick={() => void handleSaveMathSingle(subjectType)}
                  >
                    <Check size={16} />
                    {isSaving
                      ? "同步儲存中..."
                      : `儲存講義＋收錄 ${selectedProblemCount} 題${selectedTermCount > 0 ? `＋${selectedTermCount} 張縮寫卡` : ""}`}
                  </button>
                </div>
              </div>

              {mathReviewTab === "segments" && (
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
                        {mathTitleDraft || "本頁核心觀念"}
                      </strong>
                      <button
                        type="button"
                        className="btn btn-outline"
                        style={{ padding: "5px 10px", fontSize: "0.82rem" }}
                        onClick={() => setEditingMathMeta((v) => !v)}
                      >
                        {editingMathMeta ? "完成編輯" : "編輯標題／摘要"}
                      </button>
                    </div>

                    {editingMathMeta ? (
                      <>
                        <label>
                          <div style={{ fontSize: "0.84rem", fontWeight: 700, marginBottom: 6 }}>
                            講義中文標題
                          </div>
                          <input
                            className="input"
                            value={mathTitleDraft}
                            onChange={(e) => setMathTitleDraft(e.target.value)}
                          />
                        </label>
                        <label>
                          <div style={{ fontSize: "0.84rem", fontWeight: 700, marginBottom: 6 }}>
                            本頁核心觀念摘要（支援 $...$ 公式）
                          </div>
                          <textarea
                            className="textarea"
                            rows={3}
                            value={mathSummaryDraft}
                            onChange={(e) => setMathSummaryDraft(e.target.value)}
                          />
                        </label>
                      </>
                    ) : (
                      mathSummaryDraft && <MathText text={mathSummaryDraft} />
                    )}
                  </div>

                  {renderUnifiedSegmentsBlock(mathAnalysis.segments, "講義對照閱讀")}
                </div>
              )}

              {mathReviewTab === "diagrams" && (
                <div style={{ display: "grid", gap: 14 }}>
                  {mathAnalysis.diagrams.length === 0 ? (
                    <div
                      className="card"
                      style={{ textAlign: "center", padding: 36, color: "var(--text-muted)" }}
                    >
                      本頁講義未偵測到系統方塊圖、波形圖、頻譜圖或星座圖，可切換其他分頁檢視逐段翻譯與題目。
                    </div>
                  ) : (
                    mathAnalysis.diagrams.map((diagram, idx) => (
                      <CommDiagramCard key={idx} diagram={diagram} index={idx} />
                    ))
                  )}
                </div>
              )}

              {mathReviewTab === "formulas" && (
                <div style={{ display: "grid", gap: 16 }}>
                  <div className="card" style={{ display: "grid", gap: 12 }}>
                    <div style={{ fontWeight: 700, fontSize: "1.02rem" }}>
                      本頁核心公式（{mathAnalysis.keyFormulas.length}）
                    </div>
                    {mathAnalysis.keyFormulas.length === 0 ? (
                      <p style={{ margin: 0, color: "var(--text-muted)" }}>
                        本頁未偵測到獨立核心公式。
                      </p>
                    ) : (
                      mathAnalysis.keyFormulas.map((f, idx) => (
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
                      <p style={{ margin: 0, color: "var(--text-muted)" }}>
                        本頁無額外專有名詞清單。
                      </p>
                    ) : (
                      termItems.map((item) => {
                        const t = item.term;
                        const explanationText = (t.explanationZh ?? "").trim();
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
                                        x.id === item.id
                                          ? { ...x, selected: !x.selected }
                                          : x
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

              {mathReviewTab === "problems" && (
                <div style={{ display: "grid", gap: 12 }}>
                  {problemItems.length === 0 ? (
                    <div
                      className="card"
                      style={{ textAlign: "center", padding: 32, color: "var(--text-muted)" }}
                    >
                      本頁講義未偵測到獨立例題或習題，您仍可直接儲存逐段翻譯與重點公式。
                    </div>
                  ) : (
                    <>
                      <div style={{ display: "flex", gap: 8 }}>
                        <button
                          type="button"
                          className="btn btn-outline"
                          onClick={() =>
                            setProblemItems((list) =>
                              list.map((i) => ({ ...i, selected: true }))
                            )
                          }
                        >
                          全選收錄
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline"
                          onClick={() =>
                            setProblemItems((list) =>
                              list.map((i) => ({ ...i, selected: false }))
                            )
                          }
                        >
                          全部取消
                        </button>
                      </div>

                      {problemItems.map((item) => {
                        const pType = normalizeProblemType(item.problem.problemType);
                        const isMcq =
                          pType === "CONCEPT_MCQ" &&
                          (item.problem.mcqOptions?.length ?? 0) >= 2;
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
                                        x.id === item.id
                                          ? { ...x, selected: !x.selected }
                                          : x
                                      )
                                    )
                                  }
                                />
                                <strong>{item.problem.problemLabel || "擷取題目"}</strong>
                                <span
                                  className={`badge ${isMcq ? "badge-comm-mcq" : "badge-new"}`}
                                >
                                  {
                                    MATH_PROBLEM_TYPE_LABELS[
                                      isMcq ? "CONCEPT_MCQ" : "CALCULATION"
                                    ]
                                  }
                                </span>
                                {item.problem.topicTag && (
                                  <span className="badge badge-new">
                                    {item.problem.topicTag}
                                  </span>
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
                                  setProblemItems((list) =>
                                    list.filter((x) => x.id !== item.id)
                                  )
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
          );
        })()
      ) : /* ========== 步驟 1：先選檔（不強迫事前分類） ========== */
      !hasLoadedFile ? (
        <div style={{ display: "grid", gap: 16 }}>
          {dispatchSelection !== "AUTO" && (
            <div className="ai-classify-banner">
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                  flexWrap: "wrap",
                }}
              >
                <span style={{ fontSize: "0.9rem", fontWeight: 700 }}>
                  目前預選引擎：{CATEGORY_LABELS[dispatchSelection]}（選檔後仍可隨時切換或改用 AI 自動判斷）
                </span>
                <button
                  type="button"
                  className="chip"
                  onClick={() => setDispatchSelection("AUTO")}
                >
                  改回 ✨ AI 自動判斷
                </button>
              </div>
            </div>
          )}

          <div
            className={`dropzone ${isDragging ? "dragging" : ""}`}
            style={{ padding: "54px 24px" }}
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const files = Array.from(e.dataTransfer.files ?? []);
              if (files.length > 0) void handleSelectedFiles(files, true);
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "center",
                gap: 16,
                color: "var(--primary)",
              }}
            >
              <Upload size={38} />
              <Images size={38} />
              <ClipboardPaste size={38} />
            </div>
            <h3 style={{ margin: "16px 0 8px", fontSize: "1.2rem" }}>
              拖拉多張截圖／PDF 至此、點擊多選檔案，或直接連續按 Ctrl + V 貼上多張截圖
            </h3>
            <p
              style={{
                margin: "0 auto",
                maxWidth: 620,
                fontSize: "0.9rem",
                color: "var(--text-muted)",
              }}
            >
              支援一次貼入或匯入最多 {MAX_SCREENSHOT_BATCH} 張截圖自動順延頁碼批次翻譯，也支援多頁 PDF（單頁／範圍翻譯）。下一步再由 AI 自動判斷或指定英文、微積分、通訊導論引擎！
            </p>
          </div>
        </div>
      ) : (
        /* ========== 步驟 2：預覽 ＋ 多截圖佇列 ＋ 選擇交給哪一科（含 AI 自動判斷） ========== */
        <div className="scan-workspace-grid">
          {/* 左欄：圖片／PDF 預覽 ＋ 多截圖佇列縮圖列 ／ PDF 單頁與範圍控制 */}
          <div style={{ display: "grid", gap: 16 }}>
            <div
              className={`card ${isDragging ? "dragging" : ""}`}
              style={{ display: "grid", gap: 12 }}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const files = Array.from(e.dataTransfer.files ?? []);
                if (files.length > 0) void handleSelectedFiles(files, true);
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  flexWrap: "wrap",
                }}
              >
                <div style={{ fontWeight: 700 }}>
                  {pdfHandle
                    ? `PDF 預覽（第 ${pdfPageNumber} / ${pdfHandle.pageCount} 頁）`
                    : isMultiScreenshot
                      ? `截圖預覽（第 ${activeQueueIndex + 1} / ${screenshotQueue.length} 張・${resolveQueuedPageLabel(pageLabel, activeQueueIndex)}）`
                      : "書頁圖片預覽"}
                </div>
                <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                  {pdfHandle
                    ? "可拖曳新檔或按 Ctrl + V 改貼截圖"
                    : "繼續按 Ctrl + V 或拖曳圖片可連續追加更多截圖"}
                </span>
              </div>

              {pasteNotice && (
                <div className="paste-queue-toast">
                  <ClipboardPaste size={15} />
                  <span>{pasteNotice}</span>
                </div>
              )}

              <div className="scan-preview-frame">
                {isRenderingPdf ? (
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      gap: 10,
                      padding: "48px 0",
                    }}
                  >
                    <div className="spinner" />
                    <span>正在渲染 PDF 第 {pdfPageNumber} 頁...</span>
                  </div>
                ) : compressed ? (
                  <img
                    src={compressed.previewDataUrl}
                    alt="待翻譯頁面預覽"
                    className="scan-preview-img"
                  />
                ) : null}
              </div>

              {/* 多張截圖佇列管理列（只要在截圖模式下即顯示，鼓勵直接連貼第二張、第三張） */}
              {!pdfHandle && screenshotQueue.length > 0 && (
                <div style={{ display: "grid", gap: 8, paddingTop: 4 }}>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      flexWrap: "wrap",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <Images size={16} color="var(--primary)" />
                      <strong style={{ fontSize: "0.9rem" }}>
                        截圖佇列（共 {screenshotQueue.length} / {MAX_SCREENSHOT_BATCH} 張）
                      </strong>
                    </div>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="btn btn-outline"
                        style={{ padding: "5px 10px", fontSize: "0.8rem" }}
                        disabled={
                          isAnalyzing ||
                          isClassifying ||
                          screenshotQueue.length >= MAX_SCREENSHOT_BATCH
                        }
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <Plus size={14} /> 追加截圖
                      </button>
                      {screenshotQueue.length > 1 && (
                        <button
                          type="button"
                          className="btn btn-outline"
                          style={{ padding: "5px 10px", fontSize: "0.8rem" }}
                          disabled={isAnalyzing || isClassifying}
                          onClick={clearScreenshotQueue}
                        >
                          清空全部
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="screenshot-queue-strip">
                    {screenshotQueue.map((item, idx) => (
                      <div
                        key={item.id}
                        className={`screenshot-thumb-card ${idx === activeQueueIndex ? "active" : ""}`}
                        onClick={() => setActiveQueueIndex(idx)}
                      >
                        <img
                          src={item.compressed.previewDataUrl}
                          alt={`截圖 ${idx + 1}`}
                          className="screenshot-thumb-img"
                        />
                        <div className="screenshot-thumb-meta">
                          <span>#{idx + 1}</span>
                          <span style={{ color: "var(--primary)" }}>
                            {resolveQueuedPageLabel(pageLabel, idx)}
                          </span>
                        </div>
                        <div className="screenshot-thumb-actions">
                          <button
                            type="button"
                            className="screenshot-mini-btn"
                            title="往前移"
                            disabled={idx === 0 || isAnalyzing || isClassifying}
                            onClick={(e) => {
                              e.stopPropagation();
                              moveScreenshot(idx, -1);
                            }}
                          >
                            <ChevronLeft size={13} />
                          </button>
                          <button
                            type="button"
                            className="screenshot-mini-btn"
                            title="往後移"
                            disabled={
                              idx === screenshotQueue.length - 1 || isAnalyzing || isClassifying
                            }
                            onClick={(e) => {
                              e.stopPropagation();
                              moveScreenshot(idx, 1);
                            }}
                          >
                            <ChevronRight size={13} />
                          </button>
                          <button
                            type="button"
                            className="screenshot-mini-btn is-danger"
                            title="移除此張截圖"
                            disabled={isAnalyzing || isClassifying}
                            onClick={(e) => {
                              e.stopPropagation();
                              removeScreenshotAt(idx);
                            }}
                          >
                            <X size={13} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {pdfHandle && (
              <div className="card" style={{ display: "grid", gap: 12 }}>
                <div className="pdf-mode-bar">
                  <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                    <FileText size={18} color="var(--primary)" />
                    <strong
                      style={{
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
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
                        disabled={isAnalyzing || isClassifying}
                        onClick={() => setPdfMode("single")}
                      >
                        單頁翻譯
                      </button>
                      <button
                        type="button"
                        className={`chip ${pdfMode === "range" ? "active" : ""}`}
                        disabled={isAnalyzing || isClassifying}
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
                        單頁模式：第 {pdfPageNumber} / {pdfHandle.pageCount} 頁
                      </span>

                      <div
                        style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}
                      >
                        <button
                          type="button"
                          className="btn btn-outline"
                          disabled={
                            pdfPageNumber <= 1 || isRenderingPdf || isAnalyzing || isClassifying
                          }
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
                            style={{ width: 72, textAlign: "center", padding: "7px 8px" }}
                          />
                          <span style={{ fontSize: "0.86rem", color: "var(--text-muted)" }}>
                            / {pdfHandle.pageCount}
                          </span>
                          <button
                            type="submit"
                            className="btn btn-outline"
                            disabled={isRenderingPdf || isAnalyzing || isClassifying}
                            style={{ padding: "7px 11px" }}
                          >
                            跳頁
                          </button>
                        </form>
                        <button
                          type="button"
                          className="btn btn-outline"
                          disabled={
                            pdfPageNumber >= pdfHandle.pageCount ||
                            isRenderingPdf ||
                            isAnalyzing ||
                            isClassifying
                          }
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
                        disabled={isAnalyzing || isClassifying}
                        onChange={(e) => {
                          const next = Number(e.target.value);
                          setPdfPageNumber(next);
                          setPdfPageInput(String(next));
                        }}
                        onMouseUp={(e) =>
                          void renderPdfPage(
                            pdfHandle,
                            Number((e.target as HTMLInputElement).value)
                          )
                        }
                        onTouchEnd={(e) =>
                          void renderPdfPage(
                            pdfHandle,
                            Number((e.target as HTMLInputElement).value)
                          )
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
                          disabled={isAnalyzing || isClassifying}
                          value={pdfRangeStartInput}
                          onChange={(e) => {
                            setPdfRangeStartInput(e.target.value);
                            setAiClassification(null);
                            setClassifyError(null);
                          }}
                          style={{ width: 76, textAlign: "center", padding: "7px 8px" }}
                        />
                        <span>頁 ～ 第</span>
                        <input
                          type="number"
                          min={1}
                          max={pdfHandle.pageCount}
                          className="input"
                          disabled={isAnalyzing || isClassifying}
                          value={pdfRangeEndInput}
                          onChange={(e) => setPdfRangeEndInput(e.target.value)}
                          style={{ width: 76, textAlign: "center", padding: "7px 8px" }}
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
                          disabled={
                            isRenderingPdf ||
                            isAnalyzing ||
                            isClassifying ||
                            Number.isNaN(parsedRangeStart)
                          }
                          onClick={() => void renderPdfPage(pdfHandle, parsedRangeStart)}
                        >
                          預覽起始頁
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline"
                          style={{ padding: "6px 10px", fontSize: "0.82rem" }}
                          disabled={
                            isRenderingPdf ||
                            isAnalyzing ||
                            isClassifying ||
                            Number.isNaN(parsedRangeEnd)
                          }
                          onClick={() => void renderPdfPage(pdfHandle, parsedRangeEnd)}
                        >
                          預覽結束頁
                        </button>
                      </div>
                    </div>
                    <div style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>
                      將依序逐頁翻譯並自動標記頁碼（p. X），可隨時中止；單次最多{" "}
                      {MAX_PDF_BATCH_PAGES} 頁。
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 右欄：分派引擎卡片 ＋ 動態歸檔設定 ＋ 執行按鈕 */}
          <div style={{ display: "grid", gap: 16 }}>
            <div className="card" style={{ display: "grid", gap: 12 }}>
              <div style={{ fontWeight: 700, fontSize: "1.02rem" }}>分派給哪個翻譯引擎？</div>

              <div className="scan-dispatch-grid">
                <button
                  type="button"
                  className={`scan-dispatch-pill ${dispatchSelection === "AUTO" ? "active" : ""}`}
                  disabled={isAnalyzing || isClassifying}
                  onClick={() => {
                    setDispatchSelection("AUTO");
                    setClassifyError(null);
                  }}
                >
                  <Sparkles size={17} />
                  <span>✨ AI 自動判斷</span>
                </button>

                <button
                  type="button"
                  className={`scan-dispatch-pill ${dispatchSelection === "ENGLISH" ? "active" : ""}`}
                  disabled={isAnalyzing || isClassifying}
                  onClick={() => {
                    setDispatchSelection("ENGLISH");
                    setClassifyError(null);
                  }}
                >
                  <BookOpen size={17} />
                  <span>📖 英文書籍</span>
                </button>

                <button
                  type="button"
                  className={`scan-dispatch-pill ${dispatchSelection === "MATH" ? "active" : ""}`}
                  disabled={isAnalyzing || isClassifying}
                  onClick={() => {
                    setDispatchSelection("MATH");
                    setClassifyError(null);
                  }}
                >
                  <Sigma size={17} />
                  <span>∑ 微積分</span>
                </button>

                <button
                  type="button"
                  className={`scan-dispatch-pill ${dispatchSelection === "COMM" ? "active" : ""}`}
                  disabled={isAnalyzing || isClassifying}
                  onClick={() => {
                    setDispatchSelection("COMM");
                    setClassifyError(null);
                  }}
                >
                  <Radio size={17} />
                  <span>📡 通訊導論</span>
                </button>
              </div>

              {dispatchSelection === "AUTO" && (
                <div style={{ display: "grid", gap: 10 }}>
                  {classifyError ? (
                    <div className="ai-classify-banner is-error">
                      <div style={{ fontWeight: 700, fontSize: "0.9rem" }}>
                        AI 自動判斷未能完成：{classifyError}
                      </div>
                      <div style={{ fontSize: "0.84rem" }}>
                        你可以直接手動指定科目引擎繼續翻譯：
                      </div>
                      <div className="badge-row">
                        <button
                          type="button"
                          className="chip"
                          onClick={() => {
                            setDispatchSelection("ENGLISH");
                            setClassifyError(null);
                          }}
                        >
                          改用英文書籍
                        </button>
                        <button
                          type="button"
                          className="chip"
                          onClick={() => {
                            setDispatchSelection("MATH");
                            setClassifyError(null);
                          }}
                        >
                          改用微積分
                        </button>
                        <button
                          type="button"
                          className="chip"
                          onClick={() => {
                            setDispatchSelection("COMM");
                            setClassifyError(null);
                          }}
                        >
                          改用通訊導論
                        </button>
                      </div>
                    </div>
                  ) : aiClassification ? (
                    <div
                      className={`ai-classify-banner ${aiClassification.confidence === "LOW" ? "is-warn" : ""}`}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 8,
                          flexWrap: "wrap",
                        }}
                      >
                        <div className="badge-row">
                          <span className="badge badge-mastered">
                            AI 判定：{CATEGORY_LABELS[aiClassification.category]}
                          </span>
                          <span className="badge badge-cefr">
                            {CONFIDENCE_LABELS[aiClassification.confidence]}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="btn btn-outline"
                          style={{ padding: "4px 10px", fontSize: "0.8rem" }}
                          disabled={isClassifying || isAnalyzing || isRenderingPdf}
                          onClick={() => void runClassification()}
                        >
                          <RefreshCw size={13} /> 重新偵測
                        </button>
                      </div>
                      <div style={{ fontSize: "0.88rem", lineHeight: 1.55 }}>
                        {aiClassification.reasonZh}
                      </div>
                      <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
                        若與實際科目不符，直接點選上方對應科目即可改派。
                      </div>
                    </div>
                  ) : (
                    <div
                      className="math-sub-box"
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 10,
                        flexWrap: "wrap",
                      }}
                    >
                      <span style={{ fontSize: "0.85rem", color: "var(--text-muted)", flex: 1 }}>
                        可先按「立即偵測科目」預覽判斷結果並挑好歸檔書籍／課程，或直接按下方開始翻譯自動分流。
                      </span>
                      <button
                        type="button"
                        className="btn btn-outline"
                        disabled={
                          isClassifying ||
                          isAnalyzing ||
                          isRenderingPdf ||
                          !compressed ||
                          (Boolean(pdfHandle) && pdfMode === "range" && !isRangeValid)
                        }
                        onClick={() => void runClassification()}
                      >
                        {isClassifying ? (
                          <>
                            <div
                              className="spinner"
                              style={{ width: 14, height: 14, borderWidth: 2 }}
                            />
                            偵測中...
                          </>
                        ) : (
                          <>
                            <Sparkles size={15} /> 立即偵測科目
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* 動態歸檔與頁次設定 */}
            <div className="card" style={{ display: "grid", gap: 14 }}>
              <div style={{ fontWeight: 700 }}>
                {effectiveSubject === "ENGLISH"
                  ? "英文書籍歸檔與挑字設定"
                  : effectiveSubject === "MATH"
                    ? "微積分歸檔課程與頁次設定"
                    : effectiveSubject === "COMM"
                      ? "通訊導論歸檔課程與頁次設定"
                      : "歸檔與頁次資訊"}
              </div>

              {effectiveSubject === "ENGLISH" && (
                <>
                  <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                    <select
                      className="select"
                      value={selectedBookId}
                      onChange={(e) => setSelectedBookId(e.target.value)}
                      style={{ flex: "1 1 200px" }}
                    >
                      {books.length === 0 && (
                        <option value="">（將自動建立「未分類英文書」）</option>
                      )}
                      {books.map((b) => (
                        <option key={b.sync_id} value={b.sync_id}>
                          {b.title}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={() => setShowCreateBook(true)}
                    >
                      <Plus size={16} /> 新增書籍
                    </button>
                  </div>

                  <div>
                    <div style={{ fontSize: "0.86rem", fontWeight: 600, marginBottom: 8 }}>
                      AI 挑字難度門檻
                    </div>
                    <div className="badge-row">
                      {DIFFICULTY_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          className={`chip ${difficulty === opt.value ? "active" : ""}`}
                          onClick={() => setDifficulty(opt.value)}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {(effectiveSubject === "MATH" || effectiveSubject === "COMM") && (
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                  <select
                    className="select"
                    value={getActiveCourseId(effectiveSubject)}
                    onChange={(e) => setActiveCourseId(effectiveSubject, e.target.value)}
                    style={{ flex: "1 1 200px" }}
                  >
                    {getSubjectCourses(effectiveSubject).length === 0 && (
                      <option value="">
                        （將自動建立「{SUBJECT_META[effectiveSubject].defaultCourseTitle}」）
                      </option>
                    )}
                    {getSubjectCourses(effectiveSubject).map((c) => (
                      <option key={c.sync_id} value={c.sync_id}>
                        {c.title}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => setCreateCourseSubject(effectiveSubject)}
                  >
                    <Plus size={16} /> 新增課程
                  </button>
                </div>
              )}

              {effectiveSubject === null && (
                <div style={{ fontSize: "0.84rem", color: "var(--text-muted)" }}>
                  尚未偵測科目。完成 AI 自動判斷後會顯示對應書架／課程選單，審閱畫面中也可隨時調整歸檔位置。
                </div>
              )}

              {(() => {
                const targetRecords =
                  effectiveSubject === "ENGLISH"
                    ? notes.filter((n) => n.book_sync_id === selectedBookId)
                    : effectiveSubject === "MATH"
                      ? mathLectures.filter((l) => l.course_sync_id === selectedMathCourseId)
                      : effectiveSubject === "COMM"
                        ? mathLectures.filter((l) => l.course_sync_id === selectedCommCourseId)
                        : [];
                const suggestedMeta = suggestNextPageMeta(targetRecords);
                const isPdfRange = Boolean(pdfHandle && pdfMode === "range");

                return (
                  <div style={{ display: "grid", gap: 8 }}>
                    <div style={{ display: "grid", gridTemplateColumns: "1.2fr 0.8fr", gap: 10 }}>
                      <input
                        className="input"
                        value={chapter}
                        onChange={(e) => {
                          setChapter(e.target.value);
                          setChapterDirty(true);
                        }}
                        placeholder={
                          effectiveSubject === "MATH" || effectiveSubject === "COMM"
                            ? SUBJECT_META[effectiveSubject].chapterPlaceholder
                            : "章節名稱（選填，例如 Chapter 2）"
                        }
                      />
                      <div className="page-stepper-row">
                        <button
                          type="button"
                          className="page-step-btn"
                          disabled={isPdfRange}
                          title="頁碼減 1"
                          onClick={() => {
                            setPageLabel((prev) => stepPageLabel(prev || suggestedMeta.nextPageLabel, -1));
                            setPageLabelDirty(true);
                          }}
                        >
                          -1
                        </button>
                        <input
                          className="input"
                          value={pageLabel}
                          onChange={(e) => {
                            setPageLabel(e.target.value);
                            setPageLabelDirty(true);
                          }}
                          onBlur={() => {
                            if (pageLabel.trim()) {
                              setPageLabel(normalizePageLabel(pageLabel));
                            }
                          }}
                          placeholder={`頁碼（如 ${suggestedMeta.nextPageLabel}）`}
                          disabled={isPdfRange}
                        />
                        <button
                          type="button"
                          className="page-step-btn"
                          disabled={isPdfRange}
                          title="頁碼加 1"
                          onClick={() => {
                            setPageLabel((prev) => stepPageLabel(prev || suggestedMeta.nextPageLabel, 1));
                            setPageLabelDirty(true);
                          }}
                        >
                          +1
                        </button>
                      </div>
                    </div>

                    {!isPdfRange && isMultiScreenshot && (
                      <div className="meta-autofill-hint">
                        <span>
                          多截圖順延預覽：將依序自動標記為{" "}
                          <strong>
                            {resolveQueuedPageLabel(pageLabel, 0)} ～{" "}
                            {resolveQueuedPageLabel(pageLabel, screenshotQueue.length - 1)}
                          </strong>{" "}
                          （共 {screenshotQueue.length} 張）
                        </span>
                      </div>
                    )}

                    {!isPdfRange && effectiveSubject !== null && (
                      <div className="meta-autofill-hint">
                        <span>
                          {suggestedMeta.hasHistory
                            ? `上次進度：${[suggestedMeta.lastChapter, suggestedMeta.lastPageLabel].filter(Boolean).join(" · ") || "未標註"} → 建議下一頁 ${suggestedMeta.nextPageLabel}`
                            : "尚未輸入頁數時可點右側一鍵套用 p.1，輸入純數字也會自動統一為 p.X 格式"}
                        </span>
                        <button
                          type="button"
                          className="btn btn-outline"
                          style={{ padding: "3px 9px", fontSize: "0.78rem" }}
                          onClick={() => {
                            if (suggestedMeta.chapter) {
                              setChapter(suggestedMeta.chapter);
                              setChapterDirty(false);
                            }
                            setPageLabel(suggestedMeta.nextPageLabel);
                            setPageLabelDirty(false);
                          }}
                        >
                          套用 {[suggestedMeta.chapter, suggestedMeta.nextPageLabel].filter(Boolean).join(" · ")}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}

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
                      [{CATEGORY_LABELS[batchProgress.engine]}] 正在處理第 {batchProgress.current} /{" "}
                      {batchProgress.total} 頁（{batchProgress.sourceLabel}）...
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
                  disabled={!isRangeValid || isAnalyzing || isClassifying || isRenderingPdf}
                  onClick={() => void handleStartBatchAnalyze()}
                  style={{ padding: "12px 18px" }}
                >
                  {isAnalyzing || isClassifying ? (
                    <>
                      <div
                        className="spinner"
                        style={{ width: 16, height: 16, borderWidth: 2 }}
                      />
                      {analyzeStatusText || "正在啟動批次範圍翻譯..."}
                    </>
                  ) : (
                    <>
                      <Sparkles size={17} />
                      {rangeStartLabel()}
                    </>
                  )}
                </button>
              ) : isMultiScreenshot ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={isAnalyzing || isClassifying}
                  onClick={() => void handleStartBatchAnalyze()}
                  style={{ padding: "12px 18px" }}
                >
                  {isAnalyzing || isClassifying ? (
                    <>
                      <div
                        className="spinner"
                        style={{ width: 16, height: 16, borderWidth: 2 }}
                      />
                      {analyzeStatusText || "正在啟動多截圖批次翻譯..."}
                    </>
                  ) : (
                    <>
                      <Sparkles size={17} />
                      {screenshotBatchStartLabel()}
                    </>
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!compressed || isAnalyzing || isClassifying || isRenderingPdf}
                  onClick={() => void handleStartSingleAnalyze()}
                  style={{ padding: "12px 18px" }}
                >
                  {isAnalyzing || isClassifying ? (
                    <>
                      <div
                        className="spinner"
                        style={{ width: 16, height: 16, borderWidth: 2 }}
                      />
                      {analyzeStatusText || "AI 正在翻譯與整理頁面內容..."}
                    </>
                  ) : (
                    <>
                      <Sparkles size={17} />
                      {singleStartLabel()}
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <WordLookupDrawer
        state={lookupState}
        addButtonLabel="加入待匯入清單"
        onAddWord={(v) => {
          setVocabItems((prev) => {
            const exists = prev.some((x) => x.vocab.word.toLowerCase() === v.word.toLowerCase());
            if (exists) {
              return prev.map((x) =>
                x.vocab.word.toLowerCase() === v.word.toLowerCase()
                  ? { ...x, vocab: v, selected: true }
                  : x
              );
            }
            return [{ id: crypto.randomUUID(), vocab: v, selected: true, fromTap: true }, ...prev];
          });
          setLookupState(null);
        }}
        onApplyCustomMeaning={(updatedVocab, previousMeaningZh) => {
          updateWebLookupCache(updatedVocab, updatedVocab.contextSentence);
          setVocabItems((prev) => {
            const exists = prev.some(
              (x) => x.vocab.word.toLowerCase() === updatedVocab.word.toLowerCase()
            );
            if (exists) {
              return prev.map((x) =>
                x.vocab.word.toLowerCase() === updatedVocab.word.toLowerCase()
                  ? { ...x, vocab: updatedVocab, selected: true }
                  : x
              );
            }
            return [
              { id: crypto.randomUUID(), vocab: updatedVocab, selected: true, fromTap: true },
              ...prev,
            ];
          });
          if (
            englishAnalysis?.translatedTextZh &&
            previousMeaningZh.trim().length >= 2 &&
            updatedVocab.meaningZh.trim() &&
            previousMeaningZh.trim() !== updatedVocab.meaningZh.trim() &&
            englishAnalysis.translatedTextZh.includes(previousMeaningZh.trim())
          ) {
            setEnglishAnalysis((prev) =>
              prev
                ? {
                    ...prev,
                    translatedTextZh: (prev.translatedTextZh ?? "")
                      .split(previousMeaningZh.trim())
                      .join(updatedVocab.meaningZh.trim()),
                  }
                : null
            );
          }
          setLookupState((prev) =>
            prev ? { ...prev, result: updatedVocab, isAlreadySaved: true } : null
          );
        }}
        onClose={() => {
          lookupSeqRef.current++;
          setLookupState(null);
        }}
      />

      {showCreateBook && (
        <BookFormModal
          titleText="新建英文書籍"
          confirmLabel="建立並選取"
          onClose={() => setShowCreateBook(false)}
          onSubmit={async (title, author, color) => {
            const created = await onCreateBook(title, author, color);
            setSelectedBookId(created.sync_id);
          }}
        />
      )}

      {createCourseSubject && (
        <MathCourseModal
          subjectType={createCourseSubject}
          titleText={`新建${CATEGORY_LABELS[createCourseSubject]}課程`}
          confirmLabel="建立並選取"
          onClose={() => setCreateCourseSubject(null)}
          onSubmit={async (title, subtitle, color) => {
            const created = await onCreateCourse(createCourseSubject, title, subtitle, color);
            setActiveCourseId(createCourseSubject, created.sync_id);
          }}
        />
      )}
    </div>
  );
};
