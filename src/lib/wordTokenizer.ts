export interface TextToken {
  text: string;
  startIndex: number;
  endIndex: number;
  isWord: boolean;
  normalizedWord: string;
}

const WORD_REGEX = /[A-Za-z]+(?:['’-][A-Za-z]+)*/g;

export function normalizeForLookup(rawWord: string): string {
  return rawWord.trim().replace(/’/g, "'").toLowerCase();
}

export function tokenizeParagraph(paragraph: string): TextToken[] {
  if (!paragraph) return [];
  const tokens: TextToken[] = [];
  let cursor = 0;

  for (const match of paragraph.matchAll(WORD_REGEX)) {
    const start = match.index ?? 0;
    const rawWord = match[0];
    const end = start + rawWord.length;

    if (start > cursor) {
      tokens.push({
        text: paragraph.slice(cursor, start),
        startIndex: cursor,
        endIndex: start,
        isWord: false,
        normalizedWord: "",
      });
    }

    tokens.push({
      text: rawWord,
      startIndex: start,
      endIndex: end,
      isWord: true,
      normalizedWord: normalizeForLookup(rawWord),
    });
    cursor = end;
  }

  if (cursor < paragraph.length) {
    tokens.push({
      text: paragraph.slice(cursor),
      startIndex: cursor,
      endIndex: paragraph.length,
      isWord: false,
      normalizedWord: "",
    });
  }

  return tokens;
}

function isSentenceTerminator(text: string, index: number): boolean {
  const ch = text[index];
  if (ch !== "." && ch !== "?" && ch !== "!") return false;
  if (
    ch === "." &&
    index > 0 &&
    index + 1 < text.length &&
    /\d/.test(text[index - 1]) &&
    /\d/.test(text[index + 1])
  ) {
    return false;
  }
  return true;
}

export function extractSurroundingSentence(fullText: string, charIndex: number): string {
  if (!fullText.trim()) return "";
  const safeIndex = Math.max(0, Math.min(charIndex, fullText.length - 1));

  let start = safeIndex;
  while (start > 0) {
    const prev = fullText[start - 1];
    if (prev === "\n" || isSentenceTerminator(fullText, start - 1)) {
      break;
    }
    start--;
  }

  let end = safeIndex;
  while (end < fullText.length) {
    const ch = fullText[end];
    if (ch === "\n") break;
    if (isSentenceTerminator(fullText, end)) {
      end++;
      break;
    }
    end++;
  }

  return fullText
    .slice(start, end)
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^["“”(\[—-]+/, "")
    .trim();
}
