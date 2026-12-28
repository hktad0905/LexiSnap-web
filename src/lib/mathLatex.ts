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
 * 清理公式定界符外部（一般中英文段落）誤輸出的 LaTeX 純文字樣式指令：
 * 例如 `\text{Modulation Index}`、`\text{調變指數}`、`\textbf{modulation index}`、
 * `\textit{...}`、`\emph{...}`、`\mathrm{...}`、`\underline{...}`，支援巢狀大括號。
 */
const PROSE_WRAPPER_CMD_REGEX =
  /\\(?:text(?:bf|rm|it|sf|tt|normal|up)?|mathbf|mathit|mathrm|mathsf|mathtt|emph|underline|operatorname)\s*\{/g;

export function unwrapProseLatexCommands(text: string): string {
  if (!text || !text.includes("\\")) return text;
  let current = text;
  // 最多展開 4 層巢狀（如 \textbf{\text{...}}）
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    let out = "";
    let i = 0;
    while (i < current.length) {
      PROSE_WRAPPER_CMD_REGEX.lastIndex = i;
      const match = PROSE_WRAPPER_CMD_REGEX.exec(current);
      if (!match || match.index !== i) {
        out += current[i];
        i++;
        continue;
      }
      // match 結尾正是 '{'，往後尋找對應的配對 '}'
      let depth = 1;
      let j = i + match[0].length;
      while (j < current.length && depth > 0) {
        if (current[j] === "\\" && j + 1 < current.length) {
          j += 2;
          continue;
        }
        if (current[j] === "{") depth++;
        else if (current[j] === "}") depth--;
        j++;
      }
      if (depth === 0) {
        out += current.slice(i + match[0].length, j - 1);
        i = j;
        changed = true;
      } else {
        out += current[i];
        i++;
      }
    }
    current = out;
    if (!changed) break;
  }
  return current;
}

/**
 * 判斷區塊公式 $$...$$ 內部是否其實只是「純文字章節標題」（例如 `5-3: \text{Modulation Index and Sidebands}`），
 * 避免標題被錯誤渲染成獨立公式框。
 */
function tryUnwrapTextOnlyDisplayMath(inner: string): string | null {
  const trimmed = inner.trim();
  if (!trimmed) return null;
  // 含真實數學運算子或公式指令時保留為區塊公式
  if (
    /\\(?:frac|int|sum|prod|lim|sqrt|begin|end|left|right|partial|nabla|infty|sin|cos|tan|log|ln|exp|cdot|times|div|pm|mp|le|ge|neq|approx|equiv|to|rightarrow|Rightarrow|alpha|beta|gamma|delta|omega|theta|pi|sigma|mu|lambda|Delta|Omega|Sigma|Phi|Psi)\b/.test(
      trimmed
    )
  ) {
    return null;
  }
  if (/[=<>^_]/.test(trimmed)) return null;
  if (!/\\(?:text(?:bf|rm|it|sf|tt)?|textbf|textrm|textit|mathrm)\s*\{/.test(trimmed)) {
    return null;
  }
  const unwrapped = unwrapProseLatexCommands(trimmed)
    .replace(/\\[,;:! ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return unwrapped || null;
}

/**
 * 將公式外部（一般中英文段落）偶發出現的 LaTeX 換行指令（如 `\\`、`\\[4pt]`、`\\*`、`\newline`）
 * 與裸露文字樣式指令（如 `\text{...}`、`\textbf{...}`）清理還原，同時不動公式內部的 LaTeX。
 */
function normalizeProseLineBreaks(text: string): string {
  if (!text) return text;
  let cleaned = unwrapProseLatexCommands(text)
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
          const plainHeading = tryUnwrapTextOnlyDisplayMath(inner);
          if (plainHeading !== null) {
            plainBuffer += plainHeading;
          } else {
            flushPlain();
            segments.push({ type: "block-math", content: inner });
          }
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

const KATEX_HTML_CACHE = new Map<string, string>();
const MAX_KATEX_CACHE_SIZE = 400;

/**
 * 使用 KaTeX 將單段 LaTeX 轉為安全 HTML 字串，附帶記憶體快取避免頁面互動重繪時重複編譯公式。
 */
export function renderMathToHtml(latex: string, displayMode: boolean): string {
  const sanitized = sanitizeMathLatex(latex).trim();
  if (!sanitized) return "";
  const cacheKey = `${displayMode ? "B" : "I"}|${sanitized}`;
  const cached = KATEX_HTML_CACHE.get(cacheKey);
  if (cached !== undefined) {
    return cached;
  }
  const html = katex.renderToString(sanitized, {
    displayMode,
    throwOnError: false,
    strict: "ignore",
    trust: false,
  });
  if (KATEX_HTML_CACHE.size >= MAX_KATEX_CACHE_SIZE) {
    const firstKey = KATEX_HTML_CACHE.keys().next().value;
    if (firstKey !== undefined) {
      KATEX_HTML_CACHE.delete(firstKey);
    }
  }
  KATEX_HTML_CACHE.set(cacheKey, html);
  return html;
}
