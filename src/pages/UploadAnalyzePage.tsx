import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertCircle,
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
  Volume2,
} from "lucide-react";
import { BookFormModal } from "../components/BookFormModal";
import { ClickableText } from "../components/ClickableText";
import { WordLookupDrawer, type WebLookupState } from "../components/WordLookupDrawer";
import {
  analyzeBookPageViaProxy,
  getCachedWebLookup,
  lookupWordViaProxy,
} from "../lib/aiClient";
import { compressBookImageFile, type CompressedBookImage } from "../lib/imageCompressor";
import { isPdfFile, loadPdfDocument, type LoadedPdfHandle } from "../lib/pdfRenderer";
import { speakEnglish } from "../lib/tts";
import { normalizeForLookup } from "../lib/wordTokenizer";
import {
  DIFFICULTY_OPTIONS,
  formatDifficultyZh,
  type BookRow,
  type PageAnalysisResult,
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

interface BatchBookPageItem {
  pageNumber: number;
  compressed: CompressedBookImage | null;
  analysis?: PageAnalysisResult;
  error?: string;
  isRetrying?: boolean;
}

const MAX_PDF_BATCH_PAGES = 20;

interface UploadAnalyzePageProps {
  userId: string;
  books: BookRow[];
  vocab: VocabEntryRow[];
  onCreateBook: (title: string, author: string, colorHex: string) => Promise<BookRow>;
  onSaved: (bookSyncId: string, noteSyncId: string, addedCount: number) => Promise<void>;
  onBatchSaved?: (savedPages: number, totalVocab: number) => Promise<void>;
  onSaveRemote: (params: {
    userId: string;
    bookSyncId: string;
    chapter: string;
    pageLabel: string;
    thumbnailBlob: Blob | null;
    extractedText: string;
    summaryZh: string;
    keyTakeaways: string[];
    phrases: PageAnalysisResult["grammarAndPhrases"];
    selectedVocab: SuggestedVocab[];
    existingWordsInBook: Set<string>;
  }) => Promise<{ noteSyncId: string; addedCount: number; skippedCount: number }>;
}

export const UploadAnalyzePage: React.FC<UploadAnalyzePageProps> = ({
  userId,
  books,
  vocab,
  onCreateBook,
  onSaved,
  onBatchSaved,
  onSaveRemote,
}) => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lookupSeqRef = useRef(0);
  const batchAbortRef = useRef(false);

  const [selectedBookId, setSelectedBookId] = useState<string>(
    () => searchParams.get("bookId") || books[0]?.sync_id || ""
  );
  const [chapter, setChapter] = useState("");
  const [pageLabel, setPageLabel] = useState("");
  const [difficulty, setDifficulty] = useState<TargetDifficulty>("B1_PLUS");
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
  const [batchResults, setBatchResults] = useState<BatchBookPageItem[]>([]);
  const [activeBatchPage, setActiveBatchPage] = useState<number | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showCreateBook, setShowCreateBook] = useState(false);

  const [analysis, setAnalysis] = useState<PageAnalysisResult | null>(null);
  const [summaryDraft, setSummaryDraft] = useState("");
  const [vocabItems, setVocabItems] = useState<SelectableVocab[]>([]);
  const [reviewTab, setReviewTab] = useState<"summary" | "vocab" | "text">("summary");
  const [lookupState, setLookupState] = useState<WebLookupState | null>(null);

  useEffect(() => {
    if (!selectedBookId && books.length > 0) {
      setSelectedBookId(books[0].sync_id);
    }
  }, [books, selectedBookId]);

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
            : new File([blob], "document.pdf", { type: "application/pdf" });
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
      setErrorMsg(err instanceof Error ? err.message : "無法處理圖片檔案");
    }
  };

  // 支援電腦端直接 Ctrl+V 貼上剪貼簿英文書截圖
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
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
  }, [pdfHandle]);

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

  const handleStartAnalyze = async () => {
    if (!compressed || isAnalyzing) return;
    setIsAnalyzing(true);
    setErrorMsg(null);
    try {
      const bookTitle = books.find((b) => b.sync_id === selectedBookId)?.title;
      const result = await analyzeBookPageViaProxy({
        imageBase64Jpeg: compressed.aiBase64Jpeg,
        targetDifficulty: difficulty,
        bookTitleHint: bookTitle,
      });
      setAnalysis(result);
      setSummaryDraft(result.pageSummaryZh);
      setVocabItems(
        (result.suggestedVocabulary ?? []).map((v) => ({
          id: crypto.randomUUID(),
          vocab: v,
          selected: true,
        }))
      );
      setReviewTab("summary");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "AI 辨識失敗，請稍後重試。");
    } finally {
      setIsAnalyzing(false);
    }
  };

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

  const handleSave = async () => {
    if (!analysis || isSaving) return;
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

      const { noteSyncId, addedCount } = await onSaveRemote({
        userId,
        bookSyncId: targetBookId,
        chapter,
        pageLabel,
        thumbnailBlob: compressed?.thumbnailBlob ?? null,
        extractedText: analysis.extractedText,
        summaryZh: summaryDraft,
        keyTakeaways: analysis.keyTakeaways,
        phrases: analysis.grammarAndPhrases,
        selectedVocab: vocabItems.filter((i) => i.selected).map((i) => i.vocab),
        existingWordsInBook: existingWords,
      });

      await onSaved(targetBookId, noteSyncId, addedCount);
      navigate(`/books/${targetBookId}/notes/${noteSyncId}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "儲存失敗，請稍後重試。");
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

    const bookTitle = books.find((b) => b.sync_id === selectedBookId)?.title;
    const collected: BatchBookPageItem[] = [];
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
          const result = await analyzeBookPageViaProxy({
            imageBase64Jpeg: rendered.aiBase64Jpeg,
            targetDifficulty: difficulty,
            bookTitleHint: bookTitle,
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
    } finally {
      setBatchProgress(null);
      setIsAnalyzing(false);
    }
  };

  const handleRetryBatchPage = async (pageNum: number) => {
    if (!pdfHandle) return;
    const bookTitle = books.find((b) => b.sync_id === selectedBookId)?.title;
    setBatchResults((prev) =>
      prev.map((item) =>
        item.pageNumber === pageNum ? { ...item, isRetrying: true, error: undefined } : item
      )
    );
    try {
      const rendered = await pdfHandle.renderPage(pageNum);
      const result = await analyzeBookPageViaProxy({
        imageBase64Jpeg: rendered.aiBase64Jpeg,
        targetDifficulty: difficulty,
        bookTitleHint: bookTitle,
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

      let lastNoteSyncId = "";
      let totalAdded = 0;

      for (const item of validItems) {
        const pageAnalysis = item.analysis!;
        const selectedVocab = pageAnalysis.suggestedVocabulary ?? [];
        const res = await onSaveRemote({
          userId,
          bookSyncId: targetBookId,
          chapter,
          pageLabel: `p. ${item.pageNumber}`,
          thumbnailBlob: item.compressed?.thumbnailBlob ?? null,
          extractedText: pageAnalysis.extractedText,
          summaryZh: pageAnalysis.pageSummaryZh,
          keyTakeaways: pageAnalysis.keyTakeaways,
          phrases: pageAnalysis.grammarAndPhrases,
          selectedVocab,
          existingWordsInBook: existingWords,
        });
        selectedVocab.forEach((v) => existingWords.add(v.word.toLowerCase()));
        lastNoteSyncId = res.noteSyncId;
        totalAdded += res.addedCount;
      }

      if (onBatchSaved) {
        await onBatchSaved(validItems.length, totalAdded);
      } else {
        await onSaved(targetBookId, lastNoteSyncId, totalAdded);
      }
      navigate(`/books/${targetBookId}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "批次儲存失敗，請稍後重試。");
    } finally {
      setIsSaving(false);
    }
  };

  const selectedCount = vocabItems.filter((i) => i.selected).length;
  const batchSuccessCount = batchResults.filter((i) => i.analysis).length;
  const activeBatchItem =
    batchResults.find((i) => i.pageNumber === activeBatchPage) ?? batchResults[0] ?? null;
  const isInBatchReview = !analysis && batchResults.length > 0 && !batchProgress;

  return (
    <div>
      <div className="page-header">
        <div>
          <h2 className="page-title">上傳書頁圖片／PDF／截圖 AI 辨識</h2>
          <p className="page-subtitle">
            支援拖放照片、<strong>PDF 檔案（自由切換頁碼）</strong>，或直接按 <strong>Ctrl + V</strong> 貼上螢幕截圖
          </p>
        </div>
      </div>

      {errorMsg && (
        <div
          style={{
            marginBottom: 16,
            padding: "12px 14px",
            borderRadius: 12,
            background: "var(--danger-soft)",
            color: "var(--danger)",
          }}
        >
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
                PDF 批次範圍解析結果（成功 {batchSuccessCount} / {batchResults.length} 頁）
              </div>
              <div style={{ fontSize: "0.84rem", color: "var(--text-muted)" }}>
                點擊頁碼預覽各頁重點摘要與推薦單字，確認後即可一鍵儲存全部頁面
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
                  第 {activeBatchItem.pageNumber} 頁辨識失敗：{activeBatchItem.error}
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
                    <span className="badge badge-new">
                      推薦 {activeBatchItem.analysis.suggestedVocabulary.length} 個單字
                    </span>
                  </div>
                  <div style={{ fontWeight: 700 }}>本頁重點摘要</div>
                  <div style={{ whiteSpace: "pre-wrap" }}>{activeBatchItem.analysis.pageSummaryZh}</div>
                </div>
                {activeBatchItem.analysis.extractedText && (
                  <div className="card">
                    <div style={{ fontWeight: 700, marginBottom: 8 }}>英文原文</div>
                    <div className="english-passage">{activeBatchItem.analysis.extractedText}</div>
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
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10, padding: "24px 0" }}>
                <div className="spinner" />
                <span>正在渲染 PDF 第 {pdfPageNumber} 頁...</span>
              </div>
            ) : compressed ? (
              <div>
                <img
                  src={compressed.previewDataUrl}
                  alt="待辨識書頁預覽"
                  style={{
                    maxWidth: "100%",
                    maxHeight: 400,
                    borderRadius: 12,
                    display: "block",
                    margin: "0 auto 12px",
                    background: "#fff",
                  }}
                />
                <span style={{ fontSize: "0.86rem", color: "var(--text-muted)" }}>
                  點擊更換圖片或 PDF，或直接按 Ctrl+V 貼上新截圖
                </span>
              </div>
            ) : (
              <div>
                <div style={{ display: "flex", justifyContent: "center", gap: 14, color: "var(--primary)" }}>
                  <Upload size={34} />
                  <FileText size={34} />
                  <ClipboardPaste size={34} />
                </div>
                <h3 style={{ margin: "12px 0 6px" }}>
                  拖拉英文書頁照片或 PDF 至此、點擊選檔，或按 Ctrl+V 貼上截圖
                </h3>
                <p style={{ margin: 0, fontSize: "0.88rem", color: "var(--text-muted)" }}>
                  支援多頁 PDF 電子書／論文／講義（瀏覽器本機解析，不需上傳整份檔案），自動整理重點與單字
                </p>
              </div>
            )}
          </div>

          {pdfHandle && (
            <div className="card" style={{ display: "grid", gap: 12 }}>
              <div className="pdf-mode-bar">
                <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                  <FileText size={18} color="var(--primary)" />
                  <strong style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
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
                      單頁模式：選擇要辨識的 PDF 頁碼（第 {pdfPageNumber} / {pdfHandle.pageCount} 頁）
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
                          : `單次最多批次解析 ${MAX_PDF_BATCH_PAGES} 頁（目前 ${pdfRangeCount} 頁）`}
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
                    將依序逐頁整理重點與單字並自動標記頁碼（p. X），可隨時中止；單次建議 1～{MAX_PDF_BATCH_PAGES} 頁。
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="card" style={{ display: "grid", gap: 14 }}>
            <div style={{ fontWeight: 700 }}>歸檔與辨識設定</div>

            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
              <select
                className="select"
                value={selectedBookId}
                onChange={(e) => setSelectedBookId(e.target.value)}
                style={{ flex: "1 1 220px" }}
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
                onClick={() => setShowCreateBook(true)}
              >
                <Plus size={16} /> 新建書籍
              </button>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1.3fr 0.7fr", gap: 10 }}>
              <input
                className="input"
                value={chapter}
                onChange={(e) => setChapter(e.target.value)}
                placeholder="章節名稱（選填，例如 Chapter 2）"
              />
              <input
                className="input"
                value={pageLabel}
                onChange={(e) => setPageLabel(e.target.value)}
                placeholder="頁碼（例如 p. 34）"
              />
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
                    正在解析第 {batchProgress.current} / {batchProgress.total} 頁（PDF 第{" "}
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
                    <Square size={14} /> 中止批次解析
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
                開始批次解析第 {parsedRangeStart || "?"} ～ {parsedRangeEnd || "?"} 頁（共{" "}
                {pdfRangeCount} 頁）
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                disabled={!compressed || isAnalyzing || isRenderingPdf}
                onClick={handleStartAnalyze}
                style={{ padding: "12px 18px" }}
              >
                {isAnalyzing ? (
                  <>
                    <div className="spinner" style={{ width: 16, height: 16, borderWidth: 2 }} />
                    AI 正在閱讀書頁並整理重點與單字...
                  </>
                ) : (
                  <>
                    <Sparkles size={17} /> 開始 AI 辨識與重點整理
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div style={{ display: "grid", gap: 16 }}>
          <div className="card" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
            <div className="badge-row">
              <button
                type="button"
                className={`chip ${reviewTab === "summary" ? "active" : ""}`}
                onClick={() => setReviewTab("summary")}
              >
                重點整理
              </button>
              <button
                type="button"
                className={`chip ${reviewTab === "vocab" ? "active" : ""}`}
                onClick={() => setReviewTab("vocab")}
              >
                推薦單字（{selectedCount}）
              </button>
              <button
                type="button"
                className={`chip ${reviewTab === "text" ? "active" : ""}`}
                onClick={() => setReviewTab("text")}
              >
                原文點字
              </button>
            </div>

            <div style={{ display: "flex", gap: 8 }}>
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
                onClick={handleSave}
              >
                <Check size={16} />
                {isSaving ? "同步儲存中..." : `儲存筆記＋${selectedCount} 個單字`}
              </button>
            </div>
          </div>

          {reviewTab === "summary" && (
            <div style={{ display: "grid", gap: 14 }}>
              <div className="card">
                <div style={{ fontWeight: 700, marginBottom: 8 }}>本頁重點摘要（可自由修改）</div>
                <textarea
                  className="textarea"
                  rows={4}
                  value={summaryDraft}
                  onChange={(e) => setSummaryDraft(e.target.value)}
                />
              </div>

              {analysis.keyTakeaways.length > 0 && (
                <div className="card">
                  <div style={{ fontWeight: 700, marginBottom: 8 }}>核心收穫條列</div>
                  <ol style={{ margin: 0, paddingLeft: 20 }}>
                    {analysis.keyTakeaways.map((item, idx) => (
                      <li key={idx} style={{ marginBottom: 6 }}>
                        {item}
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              {analysis.grammarAndPhrases.length > 0 && (
                <div className="card">
                  <div style={{ fontWeight: 700, marginBottom: 10 }}>重點片語與句型</div>
                  <div style={{ display: "grid", gap: 10 }}>
                    {analysis.grammarAndPhrases.map((p, idx) => (
                      <div key={idx} style={{ background: "var(--surface-variant)", borderRadius: 12, padding: 12 }}>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                          <strong style={{ color: "var(--primary)" }}>{p.phrase}</strong>
                          <button type="button" className="icon-btn" onClick={() => speakEnglish(p.phrase)}>
                            <Volume2 size={16} />
                          </button>
                        </div>
                        <div style={{ fontWeight: 600 }}>{p.meaningZh}</div>
                        {p.explanationZh && (
                          <div style={{ fontSize: "0.86rem", color: "var(--text-muted)" }}>{p.explanationZh}</div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {reviewTab === "vocab" && (
            <div style={{ display: "grid", gap: 10 }}>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setVocabItems((list) => list.map((i) => ({ ...i, selected: true })))}
                >
                  全選
                </button>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setVocabItems((list) => list.map((i) => ({ ...i, selected: false })))}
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
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer", flex: 1 }}>
                      <input
                        type="checkbox"
                        checked={item.selected}
                        onChange={() =>
                          setVocabItems((list) =>
                            list.map((x) => (x.id === item.id ? { ...x, selected: !x.selected } : x))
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
                        onClick={() => setVocabItems((list) => list.filter((x) => x.id !== item.id))}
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
                      <span className="badge badge-cefr">{formatDifficultyZh(item.vocab.cefrLevel)}</span>
                    )}
                    {item.fromTap && <span className="badge badge-new">手動追加</span>}
                    {item.vocab.phonetic && (
                      <span style={{ fontSize: "0.84rem", color: "var(--text-muted)" }}>
                        {item.vocab.phonetic}
                      </span>
                    )}
                  </div>
                  <div style={{ paddingLeft: 26, marginTop: 6, fontWeight: 600 }}>{item.vocab.meaningZh}</div>
                  {item.vocab.contextSentence && (
                    <div style={{ paddingLeft: 26, marginTop: 4, fontSize: "0.88rem", color: "var(--text-muted)" }}>
                      「{item.vocab.contextSentence}」
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {reviewTab === "text" && (
            <div className="card">
              <p style={{ marginTop: 0, fontSize: "0.86rem", color: "var(--text-muted)" }}>
                點擊下方原文中的任何英文單字即可即時語境查義並補加入待匯入清單！
              </p>
              <ClickableText
                text={analysis.extractedText}
                highlightedWords={highlightedWords}
                activeWord={lookupState?.queriedWord}
                onWordClick={handleWordClickInReview}
              />
            </div>
          )}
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
                x.vocab.word.toLowerCase() === v.word.toLowerCase() ? { ...x, selected: true } : x
              );
            }
            return [{ id: crypto.randomUUID(), vocab: v, selected: true, fromTap: true }, ...prev];
          });
          setLookupState(null);
        }}
        onClose={() => {
          lookupSeqRef.current++;
          setLookupState(null);
        }}
      />

      {showCreateBook && (
        <BookFormModal
          titleText="新建書籍"
          confirmLabel="建立並選取"
          onClose={() => setShowCreateBook(false)}
          onSubmit={async (title, author, color) => {
            const created = await onCreateBook(title, author, color);
            setSelectedBookId(created.sync_id);
          }}
        />
      )}
    </div>
  );
};
