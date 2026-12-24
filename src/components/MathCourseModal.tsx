import React, { useState } from "react";
import { Check } from "lucide-react";
import {
  MATH_COURSE_PALETTE,
  SUBJECT_META,
  type SubjectType,
} from "../types/mathModels";

interface MathCourseModalProps {
  titleText: string;
  confirmLabel: string;
  subjectType?: SubjectType;
  initialTitle?: string;
  initialSubtitle?: string;
  initialColor?: string;
  onClose: () => void;
  onSubmit: (title: string, subtitle: string, colorHex: string) => Promise<void>;
}

export const MathCourseModal: React.FC<MathCourseModalProps> = ({
  titleText,
  confirmLabel,
  subjectType = "MATH",
  initialTitle = "",
  initialSubtitle = "",
  initialColor,
  onClose,
  onSubmit,
}) => {
  const meta = SUBJECT_META[subjectType];
  const [title, setTitle] = useState(initialTitle);
  const [subtitle, setSubtitle] = useState(initialSubtitle);
  const [color, setColor] = useState(initialColor || meta.defaultCoverHex);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || saving) return;
    setSaving(true);
    try {
      await onSubmit(title.trim(), subtitle.trim(), color);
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
            <div style={{ fontSize: "0.86rem", fontWeight: 600, marginBottom: 6 }}>課程名稱 *</div>
            <input
              className="input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={meta.coursePlaceholderTitle}
              required
            />
          </label>
          <label>
            <div style={{ fontSize: "0.86rem", fontWeight: 600, marginBottom: 6 }}>
              副標題／教材版本（選填）
            </div>
            <input
              className="input"
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              placeholder={meta.coursePlaceholderSubtitle}
            />
          </label>
          <div>
            <div style={{ fontSize: "0.86rem", fontWeight: 600, marginBottom: 8 }}>課程封面色</div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              {MATH_COURSE_PALETTE.map((hex) => (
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
