import katex from "katex";

export type MathSegmentType = "text" | "inline-math" | "block-math";

export interface MathTextSegment {
  type: MathSegmentType;
  content: string;
}

const TAB_LATEX_SUFFIX =
  "(?:heta|anh?|ext(?:bf|rm|it|sf|tt|color)?|imes|au|ilde|ri(?![a-zA-Z])|riangle(?:down|left|right)?|op|frac|binom|herefore|hick(?:approx|sim|space)|hinspace|iny|o(?![a-zA-Z]))";

const TAB_LATEX_REGEX = new RegExp(`\\t(?=${TAB_LATEX_SUFFIX})`, "g");

const N_LATEX_STEM =
  "eq|abla|otin|exists|mid|parallel|less|gtr|leq|geq|sim|approx";

const MATH_NEWLINE_BLOCK_REGEX = new RegExp(
  `(\\$\\$[\\s\\S]*?\\$\\$|\\\\\\[[\\s\\S]*?\\\\\\]|\\\\\\([\\s\\S]*?\\\\\\)|\\$(?!\\$)[^$\\n]*(?:\\n(?:${N_LATEX_STEM})(?![a-zA-Z])[^$\\n]*)*\\$)`,
  "g"
);

const NEWLINE_MATH_COMMAND_REGEX = new RegExp(`\\n(?=(?:${N_LATEX_STEM})(?![a-zA-Z]))`, "g");

/**
 * 修復 LLM 回傳 JSON 時偶發漏打雙反斜線導致的控制字元毀損：
 * - \f (0x0C) -> \frac, \forall, \flat, \fbox ...
 * - \b (0x08) -> \beta, \begin, \binom, \bar, \big, \boxed ...
 * - \r (0x0D, 非 \r\n) -> \right, \rightarrow, \rho, \rangle ...
 * - \t (0x09) -> \theta, \tan, \text, \times, \tau, \to, \tilde ...
 * - 數學模式定界符內的 \neq / \nabla / \notin 換行毀損修復（不誤傷一般英文段落換行）
 */
export function sanitizeMathLatex(raw: string | null | undefined): string {
  if (!raw) return "";
  let s = raw.replace(/\r\n/g, "\n");
  s = s.replace(/\f(?=[a-zA-Z])/g, "\\f");
  s = s.replace(/\x08(?=[a-zA-Z])/g, "\\b");
  s = s.replace(/\r(?=[a-zA-Z])/g, "\\r");
  s = s.replace(TAB_LATEX_REGEX, "\\t");
  s = s.replace(MATH_NEWLINE_BLOCK_REGEX, (block) =>
    block.replace(NEWLINE_MATH_COMMAND_REGEX, "\\n")
  );
  return s;
}

/**
 * 檢查一段文字是否包含 LaTeX 公式定界符號（$$...$$、$...$、\[...\]、\(...\)）。
 */
export function containsMath(raw: string | null | undefined): boolean {
  const sanitized = sanitizeMathLatex(raw);
  if (!sanitized) return false;
  return parseMathSegments(sanitized).some((seg) => seg.type !== "text");
}

function findUnescapedDelimiter(source: string, delimiter: string, fromIndex: number): number {
  let idx = fromIndex;
  while (idx < source.length) {
    const found = source.indexOf(delimiter, idx);
    if (found === -1) return -1;
    // 計算前面連續反斜線數量；奇數代表被跳脫
    let backslashes = 0;
    for (let k = found - 1; k >= 0 && source[k] === "\\"; k--) {
      backslashes++;
    }
    if (backslashes % 2 === 0) {
      return found;
    }
    idx = found + delimiter.length;
  }
  return -1;
}

/**
 * 將公式外部（一般中英文段落）偶發出現的 LaTeX 換行指令（如 `\\`、`\\[4pt]`、`\\*`、`\newline`）
 * 轉為真正的換行符號 `\n`，讓推導步驟逐行清晰呈現，同時不動公式內部的 `\\`。
 */
function normalizeProseLineBreaks(text: string): string {
  if (!text) return text;
  let cleaned = text
    // 常見段落內 LaTeX 換行指令：\\、\\*、\\[6pt]、\newline、\linebreak
    .replace(/\\\\\*?(?:\s*\[[^\]]*\])?/g, "\n")
    .replace(/\\(?:newline|linebreak)\b/g, "\n");
  // 移除換行前後多餘空白並收斂連續空行
  cleaned = cleaned
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    .replace(/\n{3,}/g, "\n\n");
  return cleaned;
}

function pushTextSegment(segments: MathTextSegment[], text: string): void {
  const normalized = normalizeProseLineBreaks(text);
  if (!normalized) return;
  const last = segments[segments.length - 1];
  if (last && last.type === "text") {
    last.content += normalized;
  } else {
    segments.push({ type: "text", content: normalized });
  }
}

/**
 * 將混合文字與 LaTeX 拆解為純文字、行內公式 ($...$ / \(...\)) 與區塊公式 ($$...$$ / \[...\])。
 * 保留跳脫的 `\$` 為一般文字的 `$`，未閉合的 `$` 亦安全降級為純文字。
 */
export function parseMathSegments(raw: string | null | undefined): MathTextSegment[] {
  const source = sanitizeMathLatex(raw);
  if (!source) return [];

  const segments: MathTextSegment[] = [];
  let cursor = 0;
  let plainBuffer = "";

  const flushPlain = () => {
    if (plainBuffer) {
      pushTextSegment(segments, plainBuffer);
      plainBuffer = "";
    }
  };

  while (cursor < source.length) {
    // 1. 跳脫字元 \$
    if (source[cursor] === "\\" && source[cursor + 1] === "$") {
      plainBuffer += "$";
      cursor += 2;
      continue;
    }

    // 2. 區塊公式 $$...$$
    if (source[cursor] === "$" && source[cursor + 1] === "$") {
      const closeIdx = findUnescapedDelimiter(source, "$$", cursor + 2);
      if (closeIdx !== -1) {
        const inner = source.slice(cursor + 2, closeIdx).trim();
        if (inner) {
          flushPlain();
          segments.push({ type: "block-math", content: inner });
          cursor = closeIdx + 2;
          continue;
        }
      }
      plainBuffer += "$$";
      cursor += 2;
      continue;
    }

    // 3. 區塊公式 \[...\]
    if (source[cursor] === "\\" && source[cursor + 1] === "[") {
      const closeIdx = findUnescapedDelimiter(source, "\\]", cursor + 2);
      if (closeIdx !== -1) {
        const inner = source.slice(cursor + 2, closeIdx).trim();
        if (inner) {
          flushPlain();
          segments.push({ type: "block-math", content: inner });
          cursor = closeIdx + 2;
          continue;
        }
      }
    }

    // 4. 行內公式 \(...\)
    if (source[cursor] === "\\" && source[cursor + 1] === "(") {
      const closeIdx = findUnescapedDelimiter(source, "\\)", cursor + 2);
      if (closeIdx !== -1) {
        const inner = source.slice(cursor + 2, closeIdx).trim();
        if (inner) {
          flushPlain();
          segments.push({ type: "inline-math", content: inner });
          cursor = closeIdx + 2;
          continue;
        }
      }
    }

    // 5. 行內公式 $...$
    if (source[cursor] === "$") {
      const closeIdx = findUnescapedDelimiter(source, "$", cursor + 1);
      if (closeIdx !== -1) {
        const innerRaw = source.slice(cursor + 1, closeIdx);
        // 行內公式不可跨空行，避免遺失閉合符號時吞掉整段文字
        if (innerRaw.trim() && !innerRaw.includes("\n\n")) {
          flushPlain();
          segments.push({ type: "inline-math", content: innerRaw.trim() });
          cursor = closeIdx + 1;
          continue;
        }
      }
      plainBuffer += "$";
      cursor += 1;
      continue;
    }

    plainBuffer += source[cursor];
    cursor += 1;
  }

  flushPlain();
  return segments;
}

const CJK_CHAR_REGEX = /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/;
const RAW_LATEX_HINT_REGEX = /\\[a-zA-Z]+|[=^_{}]|\b(?:sin|cos|tan|lim|ln|log)\b/;

/**
 * 判斷專門存放公式的欄位（如 formulaLatex、step.mathLatex）是否為純 LaTeX，
 * 若已由單組 $$...$$ / $...$ / \[...\] / \(...\) 包裹則剝除外框以便直接送入 KaTeX。
 */
export function extractPureFormula(raw: string | null | undefined): {
  isPureFormula: boolean;
  latex: string;
} {
  const sanitized = sanitizeMathLatex(raw).trim();
  if (!sanitized) return { isPureFormula: false, latex: "" };

  const segments = parseMathSegments(sanitized);
  if (segments.length === 1 && segments[0].type !== "text") {
    return { isPureFormula: true, latex: segments[0].content };
  }
  if (segments.some((s) => s.type !== "text")) {
    // 含中英混排與公式，交由混合模式分段渲染
    return { isPureFormula: false, latex: sanitized };
  }

  // 不含 $ 定界符但本身看起來是純公式且無中文字
  if (!CJK_CHAR_REGEX.test(sanitized) && RAW_LATEX_HINT_REGEX.test(sanitized)) {
    return { isPureFormula: true, latex: sanitized };
  }

  return { isPureFormula: false, latex: sanitized };
}

/**
 * 使用 KaTeX 將單段 LaTeX 轉為安全 HTML 字串，失敗時不拋錯（throwOnError: false）。
 */
export function renderMathToHtml(latex: string, displayMode: boolean): string {
  const sanitized = sanitizeMathLatex(latex).trim();
  if (!sanitized) return "";
  return katex.renderToString(sanitized, {
    displayMode,
    throwOnError: false,
    strict: "ignore",
    trust: false,
  });
}
