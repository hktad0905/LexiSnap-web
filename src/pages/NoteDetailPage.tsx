import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Maximize2,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import { ClickableText } from "../components/ClickableText";
import { EditPageMetaModal } from "../components/EditPageMetaModal";
import { WordLookupDrawer, type WebLookupState } from "../components/WordLookupDrawer";
import { getCachedWebLookup, lookupWordViaProxy } from "../lib/aiClient";
import { compareChapterAndPage, normalizePageLabel } from "../lib/pageLabel";
import { getPageImageSignedUrl } from "../lib/supabase";
import { decodeKeyPoints, decodePhrases } from "../lib/syncService";
import { speakEnglish } from "../lib/tts";
import { normalizeForLookup } from "../lib/wordTokenizer";
import type {
  BookRow,
  ReadingNoteRow,
  SuggestedVocab,
  VocabEntryRow,
} from "../types/models";

interface NoteDetailPageProps {
  books: BookRow[];
  notes: ReadingNoteRow[];
  vocab: VocabEntryRow[];
  onAddVocab: (bookSyncId: string, noteSyncId: string, v: SuggestedVocab) => Promise<void>;
  onUpdateNoteMeta?: (
    noteSyncId: string,
    patch: { chapter: string; pageLabel: string }
  ) => Promise<void>;
  onDeleteNote: (noteSyncId: string) => Promise<void>;
}

export const NoteDetailPage: React.FC<NoteDetailPageProps> = ({
  books,
  notes,
  vocab,
  onAddVocab,
  onUpdateNoteMeta,
  onDeleteNote,
}) => {
  const { bookId, noteId } = useParams();
  const navigate = useNavigate();
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [zoomImage, setZoomImage] = useState(false);
  const [showEditMeta, setShowEditMeta] = useState(false);
  const [lookupState, setLookupState] = useState<WebLookupState | null>(null);
  const lookupSeqRef = useRef(0);

  const book = useMemo(() => books.find((b) => b.sync_id === bookId), [books, bookId]);
  const sortedBookNotes = useMemo(
    () =>
      notes
        .filter((n) => n.book_sync_id === bookId)
        .sort(compareChapterAndPage),
    [notes, bookId]
  );
  const currentNoteIndex = useMemo(
    () => sortedBookNotes.findIndex((n) => n.sync_id === noteId),
    [sortedBookNotes, noteId]
  );
  const prevNote = currentNoteIndex > 0 ? sortedBookNotes[currentNoteIndex - 1] : null;
  const nextNote =
    currentNoteIndex >= 0 && currentNoteIndex < sortedBookNotes.length - 1
      ? sortedBookNotes[currentNoteIndex + 1]
      : null;

  const note = useMemo(() => notes.find((n) => n.sync_id === noteId), [notes, noteId]);
  const bookVocab = useMemo(
    () => vocab.filter((v) => v.book_sync_id === bookId),
    [vocab, bookId]
  );

  const highlightedWords = useMemo(() => {
    const set = new Set<string>();
    bookVocab.forEach((v) => {
      if (v.word) set.add(normalizeForLookup(v.word));
      if (v.surface_form) set.add(normalizeForLookup(v.surface_form));
    });
    return set;
  }, [bookVocab]);

  useEffect(() => {
    let active = true;
    setImageUrl(null);
    setLookupState(null);
    if (note?.remote_image_path) {
      getPageImageSignedUrl(note.remote_image_path).then((url) => {
        if (active) setImageUrl(url);
      });
    }
    return () => {
      active = false;
    };
  }, [note?.sync_id, note?.remote_image_path]);

  const goToSiblingNote = (target: ReadingNoteRow | null) => {
    if (!target || !book) return;
    setZoomImage(false);
    setLookupState(null);
    navigate(`/books/${book.sync_id}/notes/${target.sync_id}`, { replace: true });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showEditMeta || zoomImage) return;
      const targetEl = e.target as HTMLElement | null;
      if (
        targetEl &&
        (targetEl.tagName === "INPUT" ||
          targetEl.tagName === "TEXTAREA" ||
          targetEl.isContentEditable)
      ) {
        return;
      }
      if (e.key === "ArrowLeft" && prevNote) {
        e.preventDefault();
        goToSiblingNote(prevNote);
      } else if (e.key === "ArrowRight" && nextNote) {
        e.preventDefault();
        goToSiblingNote(nextNote);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prevNote?.sync_id, nextNote?.sync_id, showEditMeta, zoomImage, book?.sync_id]);

  if (!note || !book) {
    return (
      <div className="card" style={{ textAlign: "center", padding: 40 }}>
        <p>找不到這頁閱讀筆記。</p>
        <button
          type="button"
          className="btn btn-outline"
          onClick={() => navigate("/?subject=english")}
        >
          返回我的書庫
        </button>
      </div>
    );
  }

  const normalizedPage = normalizePageLabel(note.page_label);
  const headerTitle = [note.chapter, normalizedPage].filter(Boolean).join(" ・ ") || "書頁重點筆記";
  const keyPoints = decodeKeyPoints(note.key_points_json);
  const phrases = decodePhrases(note.phrases_json);

  const handleWordClick = async (word: string, contextSentence: string) => {
    const cleaned = word.trim();
    if (!cleaned) return;
    const reqId = ++lookupSeqRef.current;

    // 1. 先比對本書已收錄單字庫（0 Token）
    const existing = bookVocab.find(
      (v) =>
        v.word.toLowerCase() === cleaned.toLowerCase() ||
        v.surface_form.toLowerCase() === cleaned.toLowerCase()
    );
    if (existing) {
      setLookupState({
        queriedWord: cleaned,
        isLoading: false,
        isAlreadySaved: true,
        isFromCache: true,
        result: {
          word: existing.word,
          surfaceForm: existing.surface_form,
          phonetic: existing.phonetic,
          partOfSpeech: existing.part_of_speech,
          meaningZh: existing.meaning_zh,
          contextSentence: existing.context_sentence || contextSentence,
          contextTranslationZh: existing.context_translation_zh,
          cefrLevel: existing.cefr_level,
          nuanceNote: existing.nuance_note,
        },
      });
      return;
    }

    // 2. 查瀏覽器記憶體快取（0 Token）
    const cached = getCachedWebLookup(cleaned, contextSentence);
    if (cached) {
      setLookupState({
        queriedWord: cleaned,
        isLoading: false,
        isAlreadySaved: false,
        isFromCache: true,
        result: cached,
      });
      return;
    }

    // 3. 呼叫雲端 Supabase Edge Function ai-proxy（安全隱藏 Gemini API Key）
    setLookupState({ queriedWord: cleaned, isLoading: true });
    try {
      const { vocab: resolved, fromCache } = await lookupWordViaProxy(cleaned, contextSentence);
      if (lookupSeqRef.current !== reqId) return;
      const alreadySaved = bookVocab.some(
        (v) => v.word.toLowerCase() === resolved.word.toLowerCase()
      );
      setLookupState({
        queriedWord: cleaned,
        isLoading: false,
        result: resolved,
        isAlreadySaved: alreadySaved,
        isFromCache: fromCache,
      });
    } catch (err) {
      if (lookupSeqRef.current !== reqId) return;
      setLookupState({
        queriedWord: cleaned,
        isLoading: false,
        error: err instanceof Error ? err.message : "目前查詢較忙，請稍後再點選一次。",
      });
    }
  };

  const formatSiblingNoteLabel = (item: ReadingNoteRow) =>
    normalizePageLabel(item.page_label) || item.chapter || "筆記頁";

  const renderNoteNavStrip = (compact = false) => {
    if (sortedBookNotes.length <= 1) return null;
    return (
      <div className={`page-nav-strip ${compact ? "is-compact" : ""}`}>
        <button
          type="button"
          className="btn btn-outline page-nav-btn"
          disabled={!prevNote}
          onClick={() => goToSiblingNote(prevNote)}
        >
          <ChevronLeft size={16} />
          <span>{prevNote ? `上一頁（${formatSiblingNoteLabel(prevNote)}）` : "已是第一頁"}</span>
        </button>

        <div className="page-nav-indicator">
          第 {currentNoteIndex + 1} / {sortedBookNotes.length} 頁
        </div>

        <button
          type="button"
          className="btn btn-outline page-nav-btn"
          disabled={!nextNote}
          onClick={() => goToSiblingNote(nextNote)}
        >
          <span>{nextNote ? `下一頁（${formatSiblingNoteLabel(nextNote)}）` : "已是最後一頁"}</span>
          <ChevronRight size={16} />
        </button>
      </div>
    );
  };

  return (
    <div>
      <div className="page-header">
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <button
            type="button"
            className="icon-btn"
            onClick={() => navigate(`/books/${book.sync_id}`)}
          >
            <ArrowLeft size={20} />
          </button>
          <div>
            <h2 className="page-title">{headerTitle}</h2>
            <p className="page-subtitle">{book.title}</p>
          </div>
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {sortedBookNotes.length > 1 && (
        <div style={{ marginTop: 22 }}>{renderNoteNavStrip(false)}</div>
      )}

      {onUpdateNoteMeta && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => setShowEditMeta(true)}
            >
              <Edit3 size={16} /> 編輯章節／頁數
            </button>
          )}
          <button
            type="button"
            className="btn btn-danger"
            onClick={async () => {
              if (!window.confirm("確定刪除此頁筆記？（已收錄的單字將保留）")) return;
              await onDeleteNote(note.sync_id);
              navigate(`/books/${book.sync_id}`);
            }}
          >
            <Trash2 size={16} /> 刪除筆記
          </button>
        </div>
      </div>

      {/* 最上方：原書照片大圖完整呈現（不裁切） */}
      {imageUrl && (
        <section className="lecture-hero-image-card">
          <div className="lecture-hero-image-frame">
            <img
              src={imageUrl}
              alt="書頁原頁照片"
              className="lecture-hero-image"
              onClick={() => setZoomImage(true)}
            />
          </div>
          <div className="lecture-hero-image-caption">
            <span>原書頁照片（{headerTitle}） ・ 點擊圖片可全螢幕放大</span>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => setZoomImage(true)}
              style={{ padding: "5px 11px", fontSize: "0.82rem" }}
            >
              <Maximize2 size={14} /> 放大檢視原頁
            </button>
          </div>
          {renderNoteNavStrip(true)}
        </section>
      )}

      {!imageUrl && sortedBookNotes.length > 1 && (
        <div style={{ marginBottom: 16 }}>{renderNoteNavStrip(false)}</div>
      )}

      <div className="note-workspace">
        {/* 左欄：重點摘要 ＋ 核心條列 ＋ 片語 */}
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div className="card-soft">
            <div style={{ fontWeight: 700, marginBottom: 6 }}>本頁重點摘要</div>
            <p style={{ margin: 0 }}>{note.summary_zh}</p>
          </div>

          {keyPoints.length > 0 && (
            <div className="card">
              <div style={{ fontWeight: 700, marginBottom: 10 }}>核心收穫條列</div>
              <ol style={{ margin: 0, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 6 }}>
                {keyPoints.map((pt, i) => (
                  <li key={i}>{pt}</li>
                ))}
              </ol>
            </div>
          )}

          {phrases.length > 0 && (
            <div className="card">
              <div style={{ fontWeight: 700, marginBottom: 10 }}>精選片語與句型</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {phrases.map((p, i) => (
                  <div
                    key={i}
                    style={{
                      background: "var(--surface-variant)",
                      borderRadius: 12,
                      padding: "10px 12px",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                      <strong style={{ color: "var(--primary)" }}>{p.phrase}</strong>
                      <button
                        type="button"
                        className="icon-btn"
                        title="朗讀片語"
                        onClick={() => speakEnglish(p.phrase)}
                      >
                        <Volume2 size={16} />
                      </button>
                    </div>
                    <div style={{ fontWeight: 600, fontSize: "0.92rem" }}>{p.meaningZh}</div>
                    {p.explanationZh && (
                      <div style={{ fontSize: "0.86rem", color: "var(--text-muted)", marginTop: 2 }}>
                        {p.explanationZh}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* 右欄：可互動英文原文（點擊任一單字即查） */}
        <div className="card">
          <div style={{ fontWeight: 700, marginBottom: 6 }}>
            英文原文（點擊任意單字即時語境查義並補收錄）
          </div>
          <p style={{ margin: "0 0 14px", fontSize: "0.84rem", color: "var(--text-muted)" }}>
            琥珀底線為本書已收錄單字；點擊已收錄或查過的單字皆為本機秒開不耗 AI 額度。
          </p>
          <ClickableText
            text={note.extracted_text || "（本頁無擷取到英文原文）"}
            highlightedWords={highlightedWords}
            activeWord={lookupState?.queriedWord}
            onWordClick={handleWordClick}
          />
        </div>
      </div>

      <WordLookupDrawer
        state={lookupState}
        addButtonLabel="加入本書字庫（並同步至手機）"
        onAddWord={async (v) => {
          await onAddVocab(book.sync_id, note.sync_id, v);
          setLookupState(null);
        }}
        onClose={() => {
          lookupSeqRef.current++;
          setLookupState(null);
        }}
      />

      {sortedBookNotes.length > 1 && (
        <div style={{ marginTop: 22 }}>{renderNoteNavStrip(false)}</div>
      )}

      {onUpdateNoteMeta && (
        <EditPageMetaModal
          open={showEditMeta}
          modalTitle="編輯書頁章節與頁數"
          initialChapter={note.chapter}
          initialPageLabel={note.page_label}
          chapterPlaceholder="例如 Chapter 2"
          onClose={() => setShowEditMeta(false)}
          onSave={({ chapter, pageLabel }) =>
            onUpdateNoteMeta(note.sync_id, { chapter, pageLabel })
          }
        />
      )}

      {zoomImage && imageUrl && (
        <div className="modal-overlay" onClick={() => setZoomImage(false)}>
          <div
            style={{ position: "relative", maxWidth: "92vw", maxHeight: "92vh" }}
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={imageUrl}
              alt="放大原書照片"
              style={{
                maxWidth: "92vw",
                maxHeight: "88vh",
                borderRadius: 14,
                display: "block",
              }}
            />
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setZoomImage(false)}
              style={{ position: "absolute", top: 12, right: 12 }}
            >
              <X size={16} /> 關閉
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
