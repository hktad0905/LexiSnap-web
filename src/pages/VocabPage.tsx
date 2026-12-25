import React, { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Edit3, Search, Star, Trash2, Volume2 } from "lucide-react";
import { speakEnglish } from "../lib/tts";
import { formatDifficultyZh, MASTERY_LABELS, type BookRow, type VocabEntryRow } from "../types/models";

type FilterKind = "ALL" | "STARRED" | "NEW" | "LEARNING" | "MASTERED";

interface VocabPageProps {
  books: BookRow[];
  vocab: VocabEntryRow[];
  embedded?: boolean;
  onToggleStar: (v: VocabEntryRow) => Promise<void>;
  onUpdateVocab: (syncId: string, meaningZh: string, nuanceNote: string) => Promise<void>;
  onDeleteVocab: (syncId: string) => Promise<void>;
}

export const VocabPage: React.FC<VocabPageProps> = ({
  books,
  vocab,
  embedded = false,
  onToggleStar,
  onUpdateVocab,
  onDeleteVocab,
}) => {
  const [searchParams] = useSearchParams();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<FilterKind>("ALL");
  const [bookFilter, setBookFilter] = useState<string>(
    () => searchParams.get("bookId") || "ALL"
  );
  const [editing, setEditing] = useState<VocabEntryRow | null>(null);
  const [meaningDraft, setMeaningDraft] = useState("");
  const [noteDraft, setNoteDraft] = useState("");

  useEffect(() => {
    const qBook = searchParams.get("bookId");
    if (qBook && books.some((b) => b.sync_id === qBook)) {
      setBookFilter(qBook);
    }
  }, [searchParams, books]);

  const bookMap = useMemo(() => new Map(books.map((b) => [b.sync_id, b.title])), [books]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return vocab.filter((v) => {
      if (bookFilter !== "ALL" && v.book_sync_id !== bookFilter) return false;
      if (filter === "STARRED" && !v.is_starred) return false;
      if (filter !== "ALL" && filter !== "STARRED" && v.mastery_state !== filter) return false;
      if (!q) return true;
      const title = (bookMap.get(v.book_sync_id) ?? "").toLowerCase();
      return (
        v.word.toLowerCase().includes(q) ||
        v.meaning_zh.toLowerCase().includes(q) ||
        v.context_sentence.toLowerCase().includes(q) ||
        title.includes(q)
      );
    });
  }, [vocab, query, filter, bookFilter, bookMap]);

  const openEdit = (v: VocabEntryRow) => {
    setEditing(v);
    setMeaningDraft(v.meaning_zh);
    setNoteDraft(v.nuance_note);
  };

  return (
    <div>
      {embedded ? (
        <div className="embedded-toolbar" style={{ marginBottom: 14 }}>
          <p className="page-subtitle" style={{ margin: 0 }}>
            共篩選出 <strong>{filtered.length}</strong> 個單字（搜尋、編輯釋義或朗讀發音，即時同步手機端）
          </p>
        </div>
      ) : (
        <div className="page-header">
          <div>
            <h2 className="page-title">全域單字庫（{filtered.length}）</h2>
            <p className="page-subtitle">搜尋、編輯釋義或朗讀發音，所有修改即時同步回 Android 手機</p>
          </div>
        </div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 12, marginBottom: 18 }}>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <div style={{ position: "relative", flex: "1 1 280px" }}>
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
              placeholder="搜尋單字、中文釋義、書名或書中原句..."
              style={{ paddingLeft: 38 }}
            />
          </div>

          {books.length > 0 && (
            <select
              className="select"
              value={bookFilter}
              onChange={(e) => setBookFilter(e.target.value)}
              style={{ width: "auto", minWidth: 180 }}
            >
              <option value="ALL">全部書籍</option>
              {books.map((b) => (
                <option key={b.sync_id} value={b.sync_id}>
                  {b.title}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="badge-row">
          {(
            [
              ["ALL", "全部"],
              ["STARRED", "星號收藏"],
              ["NEW", "新單字"],
              ["LEARNING", "學習中"],
              ["MASTERED", "已熟記"],
            ] as Array<[FilterKind, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`chip ${filter === key ? "active" : ""}`}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="card" style={{ textAlign: "center", padding: 40, color: "var(--text-muted)" }}>
          沒有符合條件的單字。
        </div>
      ) : (
        <div style={{ display: "grid", gap: 12 }}>
          {filtered.map((v) => (
            <div key={v.sync_id} className="card">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <strong style={{ fontSize: "1.12rem" }}>{v.word}</strong>
                <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <button type="button" className="icon-btn" title="朗讀" onClick={() => speakEnglish(v.word)}>
                    <Volume2 size={17} />
                  </button>
                  <button type="button" className="icon-btn" title="編輯" onClick={() => openEdit(v)}>
                    <Edit3 size={16} />
                  </button>
                  <button type="button" className="icon-btn" title="星號" onClick={() => onToggleStar(v)}>
                    <Star
                      size={17}
                      fill={v.is_starred ? "var(--secondary)" : "none"}
                      color={v.is_starred ? "var(--secondary)" : "currentColor"}
                    />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    title="刪除"
                    onClick={() => onDeleteVocab(v.sync_id)}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>

              <div className="badge-row" style={{ marginTop: 4 }}>
                {v.part_of_speech && (
                  <span style={{ fontSize: "0.84rem", color: "var(--text-muted)" }}>{v.part_of_speech}</span>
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
                  <span style={{ fontSize: "0.84rem", color: "var(--text-muted)" }}>{v.phonetic}</span>
                )}
              </div>

              <div style={{ marginTop: 8, fontWeight: 600, fontSize: "1rem" }}>{v.meaning_zh}</div>

              {v.context_sentence && (
                <div
                  style={{
                    marginTop: 8,
                    background: "var(--surface-variant)",
                    borderRadius: 10,
                    padding: "8px 12px",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <span style={{ fontSize: "0.9rem" }}>{v.context_sentence}</span>
                    <button
                      type="button"
                      className="icon-btn"
                      title="朗讀原句"
                      onClick={() => speakEnglish(v.context_sentence)}
                    >
                      <Volume2 size={16} />
                    </button>
                  </div>
                  {v.context_translation_zh && (
                    <div style={{ fontSize: "0.84rem", color: "var(--text-muted)", marginTop: 2 }}>
                      {v.context_translation_zh}
                    </div>
                  )}
                </div>
              )}

              {v.nuance_note && (
                <div style={{ marginTop: 6, fontSize: "0.86rem", color: "var(--text-muted)" }}>
                  筆記：{v.nuance_note}
                </div>
              )}

              <div style={{ marginTop: 8, fontSize: "0.8rem", color: "var(--primary)", fontWeight: 600 }}>
                出處：{bookMap.get(v.book_sync_id) ?? "未分類書籍"}
              </div>
            </div>
          ))}
        </div>
      )}

      {editing && (
        <div className="modal-overlay" onClick={() => setEditing(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>編輯單字：{editing.word}</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <label>
                <div style={{ fontSize: "0.86rem", fontWeight: 600, marginBottom: 6 }}>繁體中文釋義</div>
                <input
                  className="input"
                  value={meaningDraft}
                  onChange={(e) => setMeaningDraft(e.target.value)}
                />
              </label>
              <label>
                <div style={{ fontSize: "0.86rem", fontWeight: 600, marginBottom: 6 }}>個人記憶筆記</div>
                <textarea
                  className="textarea"
                  rows={3}
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                />
              </label>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <button type="button" className="btn btn-outline" onClick={() => setEditing(null)}>
                  取消
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!meaningDraft.trim()}
                  onClick={async () => {
                    await onUpdateVocab(editing.sync_id, meaningDraft.trim(), noteDraft.trim());
                    setEditing(null);
                  }}
                >
                  儲存修改
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
