import React, { useState } from "react";
import { Check } from "lucide-react";
import { BOOK_COVER_PALETTE } from "../types/models";

interface BookFormModalProps {
  titleText: string;
  confirmLabel: string;
  initialTitle?: string;
  initialAuthor?: string;
  initialColor?: string;
  onClose: () => void;
  onSubmit: (title: string, author: string, colorHex: string) => Promise<void>;
}

export const BookFormModal: React.FC<BookFormModalProps> = ({
  titleText,
  confirmLabel,
  initialTitle = "",
  initialAuthor = "",
  initialColor = BOOK_COVER_PALETTE[0],
  onClose,
  onSubmit,
}) => {
  const [title, setTitle] = useState(initialTitle);
  const [author, setAuthor] = useState(initialAuthor);
  const [color, setColor] = useState(initialColor);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || saving) return;
    setSaving(true);
    try {
      await onSubmit(title.trim(), author.trim(), color);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <h2 style={{ margin: "0 0 16px" }}>{titleText}</h2>
        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <label>
            <div style={{ fontSize: "0.86rem", fontWeight: 600, marginBottom: 6 }}>英文書名 *</div>
            <input
              className="input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：Atomic Habits"
              required
            />
          </label>
          <label>
            <div style={{ fontSize: "0.86rem", fontWeight: 600, marginBottom: 6 }}>作者（選填）</div>
            <input
              className="input"
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              placeholder="例如：James Clear"
            />
          </label>
          <div>
            <div style={{ fontSize: "0.86rem", fontWeight: 600, marginBottom: 8 }}>書背顏色</div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              {BOOK_COVER_PALETTE.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setColor(hex)}
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: "50%",
                    border: color === hex ? "2.5px solid var(--text)" : "2px solid transparent",
                    background: hex,
                    color: "#fff",
                    display: "grid",
                    placeItems: "center",
                    cursor: "pointer",
                  }}
                >
                  {color === hex && <Check size={15} />}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 8 }}>
            <button type="button" className="btn btn-outline" onClick={onClose}>
              取消
            </button>
            <button type="submit" className="btn btn-primary" disabled={!title.trim() || saving}>
              {saving ? "儲存中..." : confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
