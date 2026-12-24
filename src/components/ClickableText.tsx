import React, { useMemo } from "react";
import {
  extractSurroundingSentence,
  normalizeForLookup,
  tokenizeParagraph,
} from "../lib/wordTokenizer";

interface ClickableTextProps {
  text: string;
  highlightedWords: Set<string>;
  activeWord?: string | null;
  onWordClick: (word: string, contextSentence: string) => void;
  inline?: boolean;
  fullContextText?: string;
  contextOffset?: number;
}

export const ClickableText: React.FC<ClickableTextProps> = ({
  text,
  highlightedWords,
  activeWord,
  onWordClick,
  inline = false,
  fullContextText,
  contextOffset = 0,
}) => {
  const tokens = useMemo(() => tokenizeParagraph(text), [text]);
  const normalizedActive = activeWord ? normalizeForLookup(activeWord) : "";

  const content = tokens.map((token, index) => {
    if (!token.isWord) {
      return <React.Fragment key={index}>{token.text}</React.Fragment>;
    }
    const isActive = normalizedActive !== "" && token.normalizedWord === normalizedActive;
    const isHighlighted = highlightedWords.has(token.normalizedWord);
    const className = [
      "word-token",
      isActive ? "active" : isHighlighted ? "highlighted" : "",
    ]
      .filter(Boolean)
      .join(" ");

    return (
      <span
        key={index}
        className={className}
        onClick={() => {
          const contextSource = fullContextText || text;
          const idxInSource = fullContextText
            ? Math.min(contextSource.length - 1, Math.max(0, contextOffset + token.startIndex))
            : token.startIndex;
          const sentence = extractSurroundingSentence(contextSource, idxInSource);
          onWordClick(token.text, sentence);
        }}
      >
        {token.text}
      </span>
    );
  });

  if (inline) {
    return <span className="math-clickable-inline">{content}</span>;
  }

  return <div className="english-passage">{content}</div>;
};
