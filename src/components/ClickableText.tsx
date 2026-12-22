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
}

export const ClickableText: React.FC<ClickableTextProps> = ({
  text,
  highlightedWords,
  activeWord,
  onWordClick,
}) => {
  const tokens = useMemo(() => tokenizeParagraph(text), [text]);
  const normalizedActive = activeWord ? normalizeForLookup(activeWord) : "";

  return (
    <div className="english-passage">
      {tokens.map((token, index) => {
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
              const sentence = extractSurroundingSentence(text, token.startIndex);
              onWordClick(token.text, sentence);
            }}
          >
            {token.text}
          </span>
        );
      })}
    </div>
  );
};
