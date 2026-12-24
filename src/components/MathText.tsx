import React, { useMemo } from "react";
import { ClickableText } from "./ClickableText";
import {
  extractPureFormula,
  parseMathSegments,
  renderMathToHtml,
  sanitizeMathLatex,
} from "../lib/mathLatex";

const EMPTY_SET = new Set<string>();

export interface MathTextProps {
  text: string;
  displayMode?: "mixed" | "formula-inline" | "formula-block";
  className?: string;
  clickableEnglish?: boolean;
  highlightedWords?: Set<string>;
  activeWord?: string | null;
  onWordClick?: (word: string, contextSentence: string) => void;
}

export const MathText: React.FC<MathTextProps> = ({
  text,
  displayMode = "mixed",
  className = "",
  clickableEnglish = false,
  highlightedWords,
  activeWord,
  onWordClick,
}) => {
  const sanitized = useMemo(() => sanitizeMathLatex(text), [text]);

  const pureFormula = useMemo(() => {
    if (displayMode === "mixed") return null;
    return extractPureFormula(sanitized);
  }, [sanitized, displayMode]);

  const segments = useMemo(() => {
    if (pureFormula?.isPureFormula) return [];
    return parseMathSegments(sanitized);
  }, [sanitized, pureFormula]);

  if (!sanitized.trim()) return null;

  if (pureFormula?.isPureFormula) {
    const isBlock = displayMode === "formula-block";
    const html = renderMathToHtml(pureFormula.latex, isBlock);
    if (isBlock) {
      return (
        <div className={`math-block-scroll ${className}`.trim()}>
          <span dangerouslySetInnerHTML={{ __html: html }} />
        </div>
      );
    }
    return (
      <span
        className={`math-inline ${className}`.trim()}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  }

  const rootClass = ["math-rich-text", clickableEnglish ? "math-english-clickable" : "", className]
    .filter(Boolean)
    .join(" ");

  let searchCursor = 0;

  return (
    <div className={rootClass}>
      {segments.map((seg, idx) => {
        if (seg.type === "block-math") {
          const pos = sanitized.indexOf(seg.content, searchCursor);
          if (pos !== -1) searchCursor = pos + seg.content.length;
          const html = renderMathToHtml(seg.content, true);
          return (
            <div key={idx} className="math-block-scroll">
              <span dangerouslySetInnerHTML={{ __html: html }} />
            </div>
          );
        }
        if (seg.type === "inline-math") {
          const pos = sanitized.indexOf(seg.content, searchCursor);
          if (pos !== -1) searchCursor = pos + seg.content.length;
          const html = renderMathToHtml(seg.content, false);
          return (
            <span
              key={idx}
              className="math-inline"
              dangerouslySetInnerHTML={{ __html: html }}
            />
          );
        }
        const segPos = sanitized.indexOf(seg.content, searchCursor);
        const offset = segPos !== -1 ? segPos : searchCursor;
        if (segPos !== -1) searchCursor = segPos + seg.content.length;
        if (clickableEnglish && onWordClick) {
          return (
            <ClickableText
              key={idx}
              inline
              text={seg.content}
              fullContextText={sanitized}
              contextOffset={offset}
              highlightedWords={highlightedWords ?? EMPTY_SET}
              activeWord={activeWord}
              onWordClick={onWordClick}
            />
          );
        }
        return <React.Fragment key={idx}>{seg.content}</React.Fragment>;
      })}
    </div>
  );
};
