import React, { useEffect, useState } from "react";
import { X } from "lucide-react";
import { normalizePageLabel, stepPageLabel } from "../lib/pageLabel";

interface EditPageMetaModalProps {
  open: boolean;
  modalTitle: string;
  showTitleField?: boolean;
  initialTitle?: string;
  initialChapter: string;
  initialPageLabel: string;
  chapterPlaceholder?: string;
  onClose: () => void;
  onSave: (values: { titleZh: string; chapter: string; pageLabel: string }) => Promise<void>;
}

export const EditPageMetaModal: React.FC<EditPageMetaModalProps> = ({
  open,
  modalTitle,
  showTitleField = false,
  initialTitle = "",
  initialChapter,
  initialPageLabel,
  chapterPlaceholder = "例如 Ch.3-1 或 Chapter 2",
  onClose,
  onSave,
}) => {
  const [titleZh, setTitleZh] = useState(initialTitle);
  const [chapter, setChapter] = useState(initialChapter);
  const [pageLabel, setPageLabel] = useState(initialPageLabel);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setTitleZh(initialTitle);
      setChapter(initialChapter);
      setPageLabel(normalizePageLabel(initialPageLabel) || initialPageLabel);
      setError(null);
    }
  }, [open, initialTitle, initialChapter, initialPageLabel]);

  if (!open) return null;

  const normalizedPreview = normalizePageLabel(pageLabel);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await onSave({
        titleZh: titleZh.trim(),
        chapter: chapter.trim(),
        pageLabel: normalizedPreview,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "儲存失敗，請稍後再試。");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={saving ? undefined : onClose}>
      <div
        className="card"
        style={{ width: "min(460px, 92vw)", padding: 22 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 14,
          }}
        >
          <h3 style={{ margin: 0, fontSize: "1.12rem" }}>{modalTitle}</h3>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            disabled={saving}
            aria-label="關閉"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: "grid", gap: 12 }}>
          {showTitleField && (
            <label style={{ display: "grid", gap: 6 }}>
              <span style={{ fontSize: "0.86rem", fontWeight: 600 }}>講義主題標題</span>
              <input
                className="input"
                value={titleZh}
                onChange={(e) => setTitleZh(e.target.value)}
                placeholder="例如 3-1 振幅調變觀念"
                disabled={saving}
              />
            </label>
          )}

          <label style={{ display: "grid", gap: 6 }}>
            <span style={{ fontSize: "0.86rem", fontWeight: 600 }}>章節名稱</span>
            <input
              className="input"
              value={chapter}
              onChange={(e) => setChapter(e.target.value)}
              placeholder={chapterPlaceholder}
              disabled={saving}
            />
          </label>

          <label style={{ display: "grid", gap: 6 }}>
            <span style={{ fontSize: "0.86rem", fontWeight: 600 }}>
              頁碼（輸入純數字如 4 會自動統一為 p.4）
            </span>
            <div className="page-stepper-row">
              <button
                type="button"
                className="page-step-btn"
                onClick={() => setPageLabel((prev) => stepPageLabel(prev, -1))}
                disabled={saving}
                title="頁碼減 1"
              >
                -1
              </button>
              <input
                className="input"
                value={pageLabel}
                onChange={(e) => setPageLabel(e.target.value)}
                placeholder="例如 p.4 或 4"
                disabled={saving}
              />
              <button
                type="button"
                className="page-step-btn"
                onClick={() => setPageLabel((prev) => stepPageLabel(prev, 1))}
                disabled={saving}
                title="頁碼加 1"
              >
                +1
              </button>
            </div>
            {pageLabel.trim() && normalizedPreview !== pageLabel.trim() && (
              <span style={{ fontSize: "0.78rem", color: "var(--primary)" }}>
                儲存後將自動統一格式為：{normalizedPreview}
              </span>
            )}
          </label>

          {error && (
            <div style={{ color: "var(--danger)", fontSize: "0.85rem" }}>{error}</div>
          )}

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 6 }}>
            <button type="button" className="btn btn-outline" onClick={onClose} disabled={saving}>
              取消
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? "儲存中..." : "儲存變更"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
