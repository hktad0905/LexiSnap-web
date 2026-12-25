import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { BookOpen, GraduationCap, Plus, Search, Upload } from "lucide-react";
import { BookFormModal } from "../components/BookFormModal";
import type { BookRow, ReadingNoteRow, VocabEntryRow } from "../types/models";

interface BooksPageProps {
  books: BookRow[];
  notes: ReadingNoteRow[];
  vocab: VocabEntryRow[];
  embedded?: boolean;
  onCreateBook: (title: string, author: string, colorHex: string) => Promise<void>;
}

export const BooksPage: React.FC<BooksPageProps> = ({
  books,
  notes,
  vocab,
  embedded = false,
  onCreateBook,
}) => {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [showCreate, setShowCreate] = useState(false);

  const stats = useMemo(() => {
    const now = Date.now();
    const dueCount = vocab.filter((v) => v.next_review_at <= now).length;
    const masteredCount = vocab.filter((v) => v.mastery_state === "MASTERED").length;
    return {
      bookCount: books.length,
      noteCount: notes.length,
      vocabCount: vocab.length,
      dueCount,
      masteredCount,
    };
  }, [books, notes, vocab]);

  const filteredBooks = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return books;
    return books.filter(
      (b) => b.title.toLowerCase().includes(q) || b.author.toLowerCase().includes(q)
    );
  }, [books, query]);

  const actionButtons = (
    <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
      {vocab.length > 0 && (
        <button
          type="button"
          className="btn btn-outline"
          onClick={() => navigate("/study?subject=english&tab=quiz")}
        >
          <GraduationCap size={16} />
          開始單字測驗{stats.dueCount > 0 ? `（${stats.dueCount}）` : ""}
        </button>
      )}
      <button type="button" className="btn btn-outline" onClick={() => setShowCreate(true)}>
        <Plus size={16} />
        新增書籍
      </button>
      <button
        type="button"
        className="btn btn-primary"
        onClick={() => navigate("/scan?target=ENGLISH")}
      >
        <Upload size={16} />
        上傳圖片／PDF 辨識
      </button>
    </div>
  );

  return (
    <div>
      {embedded ? (
        <div className="embedded-toolbar">
          <p className="page-subtitle" style={{ margin: 0 }}>
            手機拍下書頁、電腦大螢幕整理重點與查閱單字
          </p>
          {actionButtons}
        </div>
      ) : (
        <div className="page-header">
          <div>
            <h2 className="page-title">我的英文書架</h2>
            <p className="page-subtitle">手機拍下書頁、電腦大螢幕整理重點與查閱單字</p>
          </div>
          {actionButtons}
        </div>
      )}

      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-value">{stats.bookCount}</div>
          <div className="stat-label">收錄英文書籍</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{stats.noteCount}</div>
          <div className="stat-label">重點書頁筆記</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{stats.vocabCount}</div>
          <div className="stat-label">累積單字總數</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{stats.masteredCount}</div>
          <div className="stat-label">已熟記（{stats.dueCount} 待複習）</div>
        </div>
      </div>

      {books.length > 0 && (
        <div style={{ position: "relative", marginBottom: 18, maxWidth: 420 }}>
          <Search
            size={17}
            style={{
              position: "absolute",
              left: 12,
              top: "50%",
              transform: "translateY(-50%)",
              color: "var(--text-muted)",
            }}
          />
          <input
            className="input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜尋書名或作者..."
            style={{ paddingLeft: 38 }}
          />
        </div>
      )}

      {filteredBooks.length === 0 ? (
        <div className="card" style={{ textAlign: "center", padding: "48px 20px" }}>
          <BookOpen size={44} color="var(--primary)" />
          <h3 style={{ margin: "12px 0 6px" }}>
            {query ? "找不到符合條件的書籍" : "雲端書架目前是空的"}
          </h3>
          <p style={{ color: "var(--text-muted)", marginBottom: 18 }}>
            {query
              ? "請嘗試其他關鍵字。"
              : "您可以在 Android 手機「設定 → 跨端雲端同步」登入同一帳號將既有資料推上來，或直接在這裡上傳書頁開始！"}
          </p>
          {!query && (
            <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
              <button type="button" className="btn btn-primary" onClick={() => setShowCreate(true)}>
                <Plus size={16} /> 新增第一本英文書
              </button>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => navigate("/scan?target=ENGLISH")}
              >
                <Upload size={16} /> 直接上傳書頁辨識
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="book-grid">
          {filteredBooks.map((book) => {
            const bookNotes = notes.filter((n) => n.book_sync_id === book.sync_id);
            const bookVocab = vocab.filter((v) => v.book_sync_id === book.sync_id);
            const mastered = bookVocab.filter((v) => v.mastery_state === "MASTERED").length;
            const ratio = bookVocab.length > 0 ? Math.round((mastered / bookVocab.length) * 100) : 0;

            return (
              <div
                key={book.sync_id}
                className="card book-card"
                onClick={() => navigate(`/books/${book.sync_id}`)}
              >
                <div className="book-spine" style={{ background: book.cover_color_hex || "#1E5245" }}>
                  <BookOpen size={24} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      fontWeight: 700,
                      fontSize: "1.02rem",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {book.title}
                  </div>
                  {book.author && (
                    <div
                      style={{
                        fontSize: "0.86rem",
                        color: "var(--text-muted)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {book.author}
                    </div>
                  )}
                  <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 6 }}>
                    {bookNotes.length} 頁筆記 ・ {bookVocab.length} 個單字
                  </div>
                  <div
                    style={{
                      height: 6,
                      borderRadius: 99,
                      background: "var(--surface-variant)",
                      marginTop: 8,
                      overflow: "hidden",
                    }}
                  >
                    <div
                      style={{
                        height: "100%",
                        width: `${ratio}%`,
                        background: book.cover_color_hex || "var(--primary)",
                      }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showCreate && (
        <BookFormModal
          titleText="新增英文書籍"
          confirmLabel="建立書籍"
          onClose={() => setShowCreate(false)}
          onSubmit={onCreateBook}
        />
      )}
    </div>
  );
};
