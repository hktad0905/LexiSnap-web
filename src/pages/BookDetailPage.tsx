import React, { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Edit3, GraduationCap, Star, Trash2, Upload, Volume2 } from "lucide-react";
import { BookFormModal } from "../components/BookFormModal";
import { compareChapterAndPage, normalizePageLabel } from "../lib/pageLabel";
import { decodeKeyPoints } from "../lib/syncService";
import { speakEnglish } from "../lib/tts";
import {
  formatDifficultyZh,
  MASTERY_LABELS,
  type BookRow,
  type ReadingNoteRow,
  type VocabEntryRow,
} from "../types/models";

interface BookDetailPageProps {
  books: BookRow[];
  notes: ReadingNoteRow[];
  vocab: VocabEntryRow[];
  onUpdateBook: (syncId: string, title: string, author: string, colorHex: string) => Promise<void>;
  onDeleteBook: (syncId: string) => Promise<void>;
  onDeleteNote: (noteSyncId: string) => Promise<void>;
  onToggleStar: (v: VocabEntryRow) => Promise<void>;
  onDeleteVocab: (vocabSyncId: string) => Promise<void>;
}

export const BookDetailPage: React.FC<BookDetailPageProps> = ({
  books,
  notes,
  vocab,
  onUpdateBook,
  onDeleteBook,
  onDeleteNote,
  onToggleStar,
  onDeleteVocab,
}) => {
  const { bookId } = useParams();
  const navigate = useNavigate();
  const [tab, setTab] = useState<"notes" | "vocab">("notes");
  const [showEdit, setShowEdit] = useState(false);

  const book = useMemo(() => books.find((b) => b.sync_id === bookId), [books, bookId]);
  const bookNotes = useMemo(
    () =>
      notes
        .filter((n) => n.book_sync_id === bookId)
        .sort(compareChapterAndPage),
    [notes, bookId]
  );
  const bookVocab = useMemo(
    () => vocab.filter((v) => v.book_sync_id === bookId),
    [vocab, bookId]
  );

  if (!book) {
    return (
      <div className="card" style={{ textAlign: "center", padding: 40 }}>
        <p>找不到此書籍，可能已被刪除。</p>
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

  return (
    <div>
      <div className="page-header">
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <button
            type="button"
            className="icon-btn"
            onClick={() => navigate("/?subject=english")}
          >
            <ArrowLeft size={20} />
          </button>
          <div>
            <h2 className="page-title">{book.title}</h2>
            {book.author && <p className="page-subtitle">{book.author}</p>}
          </div>
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {bookVocab.length > 0 && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() =>
                navigate(`/study?subject=english&tab=quiz&bookId=${book.sync_id}`)
              }
            >
              <GraduationCap size={16} /> 測驗本書單字
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => navigate(`/scan?target=ENGLISH&bookId=${book.sync_id}`)}
          >
            <Upload size={16} /> 上傳此書新頁
          </button>
          <button type="button" className="btn btn-outline" onClick={() => setShowEdit(true)}>
            <Edit3 size={16} /> 編輯書籍
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={async () => {
              if (!window.confirm(`確定刪除「${book.title}」及其底下所有筆記與單字？`)) return;
              await onDeleteBook(book.sync_id);
              navigate("/?subject=english");
            }}
          >
            <Trash2 size={16} /> 刪除
          </button>
        </div>
      </div>

      <div style={{ display: "flex", gap: 10, marginBottom: 18 }}>
        <button
          type="button"
          className={`chip ${tab === "notes" ? "active" : ""}`}
          onClick={() => setTab("notes")}
        >
          重點筆記（{bookNotes.length}）
        </button>
        <button
          type="button"
          className={`chip ${tab === "vocab" ? "active" : ""}`}
          onClick={() => setTab("vocab")}
        >
          本書單字（{bookVocab.length}）
        </button>
      </div>

      {tab === "notes" ? (
        bookNotes.length === 0 ? (
          <div className="card" style={{ textAlign: "center", padding: 36, color: "var(--text-muted)" }}>
            這本書還沒有書頁筆記，可點擊右上角「上傳此書新頁」或用手機拍照同步。
          </div>
        ) : (
          <div style={{ display: "grid", gap: 14 }}>
            {bookNotes.map((note) => {
              const header =
                [note.chapter, normalizePageLabel(note.page_label)].filter(Boolean).join(" ・ ") ||
                "書頁重點筆記";
              const points = decodeKeyPoints(note.key_points_json);
              return (
                <div
                  key={note.sync_id}
                  className="card"
                  style={{ cursor: "pointer" }}
                  onClick={() => navigate(`/books/${book.sync_id}/notes/${note.sync_id}`)}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <strong style={{ fontSize: "1.05rem" }}>{header}</strong>
                    <button
                      type="button"
                      className="icon-btn"
                      title="刪除此筆記"
                      onClick={async (e) => {
                        e.stopPropagation();
                        if (!window.confirm("確定刪除此頁筆記？（已收錄單字將保留）")) return;
                        await onDeleteNote(note.sync_id);
                      }}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                  <p style={{ margin: "8px 0", fontSize: "0.94rem" }}>{note.summary_zh}</p>
                  {points[0] && (
                    <div style={{ fontSize: "0.86rem", color: "var(--primary)", fontWeight: 600 }}>
                      • {points[0]}
                    </div>
                  )}
                  <div style={{ fontSize: "0.82rem", color: "var(--secondary)", marginTop: 8, fontWeight: 600 }}>
                    點擊進入雙欄閱讀、檢視原書照片與原文點字查義 →
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : bookVocab.length === 0 ? (
        <div className="card" style={{ textAlign: "center", padding: 36, color: "var(--text-muted)" }}>
          這本書尚未收錄任何單字。
        </div>
      ) : (
        <div style={{ display: "grid", gap: 12 }}>
          {bookVocab.map((v) => (
            <div key={v.sync_id} className="card">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <strong style={{ fontSize: "1.08rem" }}>{v.word}</strong>
                <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <button
                    type="button"
                    className="icon-btn"
                    title="朗讀單字"
                    onClick={() => speakEnglish(v.word)}
                  >
                    <Volume2 size={17} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    title="星號收藏"
                    onClick={() => onToggleStar(v)}
                  >
                    <Star
                      size={17}
                      fill={v.is_starred ? "var(--secondary)" : "none"}
                      color={v.is_starred ? "var(--secondary)" : "currentColor"}
                    />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    title="刪除單字"
                    onClick={() => onDeleteVocab(v.sync_id)}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>

              <div className="badge-row" style={{ marginTop: 4 }}>
                {v.part_of_speech && (
                  <span style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>
                    {v.part_of_speech}
                  </span>
                )}
                {v.cefr_level && <span className="badge badge-cefr">{formatDifficultyZh(v.cefr_level)}</span>}
                <span
                  className={`badge ${
                    v.mastery_state === "MASTERED"
                      ? "badge-mastered"
                      : v.mastery_state === "LEARNING"
                        ? "badge-learning"
                        : "badge-new"
                  }`}
                >
                  {MASTERY_LABELS[v.mastery_state] ?? "新單字"}
                </span>
                {v.phonetic && (
                  <span style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>{v.phonetic}</span>
                )}
              </div>

              <div style={{ marginTop: 8, fontWeight: 600 }}>{v.meaning_zh}</div>

              {v.context_sentence && (
                <div
                  style={{
                    marginTop: 8,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    fontSize: "0.9rem",
                    color: "var(--text-muted)",
                  }}
                >
                  <span>「{v.context_sentence}」</span>
                  <button
                    type="button"
                    className="icon-btn"
                    title="朗讀原句"
                    onClick={() => speakEnglish(v.context_sentence)}
                  >
                    <Volume2 size={16} />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {showEdit && (
        <BookFormModal
          titleText="編輯書籍資訊"
          confirmLabel="儲存修改"
          initialTitle={book.title}
          initialAuthor={book.author}
          initialColor={book.cover_color_hex}
          onClose={() => setShowEdit(false)}
          onSubmit={(title, author, color) => onUpdateBook(book.sync_id, title, author, color)}
        />
      )}
    </div>
  );
};
