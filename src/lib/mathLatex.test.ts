import { describe, expect, it } from "vitest";
import {
  containsMath,
  extractPureFormula,
  parseMathSegments,
  renderMathToHtml,
  sanitizeMathLatex,
} from "./mathLatex";

describe("mathLatex", () => {
  it("修復 JSON 漏跳脫導致的 \\f、\\t、\\b、\\r 控制字元毀損", () => {
    const broken =
      "Let $\x0crac{d}{dx} \tan(\theta) = \sec^2(\theta)$ with $\x08eta$ and $\r" +
      "ight)$";
    // 直接以字面控制字元構造真實損壞情境
    const corrupted =
      "Evaluate $\frac{1}{2}$, $\theta$, $\tan x$, $\text{dom}$, $\beta$, $\right]$";
    expect(sanitizeMathLatex(corrupted)).toBe(
      "Evaluate $\\frac{1}{2}$, $\\theta$, $\\tan x$, $\\text{dom}$, $\\beta$, $\\right]$"
    );
    expect(sanitizeMathLatex(broken)).toContain("\\frac{d}{dx}");
    expect(sanitizeMathLatex(broken)).toContain("\\beta");
    expect(sanitizeMathLatex(broken)).toContain("\\right)");
  });

  it("保留 Windows CRLF 換行而不誤判為 \\right", () => {
    const input = "Line 1\r\nright here\r\n$\\frac{a}{b}$";
    const cleaned = sanitizeMathLatex(input);
    expect(cleaned).toBe("Line 1\nright here\n$\\frac{a}{b}$");
  });

  it("修復數學指令中的換行毀損（如 \\neq、\\nabla）且不誤傷一般英文段落換行", () => {
    const corrupted = "This value is\nless than zero, if $x \neq 0$ and $\nabla f = 0$.";
    expect(sanitizeMathLatex(corrupted)).toBe(
      "This value is\nless than zero, if $x \\neq 0$ and $\\nabla f = 0$."
    );
  });

  it("正確拆解區塊公式 $$...$$、行內公式 $...$ 與純文字區段", () => {
    const input =
      "By the Fundamental Theorem, $$\\int_a^b f'(x)\\,dx = f(b) - f(a)$$ holds when $f$ is continuous on $[a,b]$.";
    const segments = parseMathSegments(input);

    expect(segments).toEqual([
      { type: "text", content: "By the Fundamental Theorem, " },
      { type: "block-math", content: "\\int_a^b f'(x)\\,dx = f(b) - f(a)" },
      { type: "text", content: " holds when " },
      { type: "inline-math", content: "f" },
      { type: "text", content: " is continuous on " },
      { type: "inline-math", content: "[a,b]" },
      { type: "text", content: "." },
    ]);
  });

  it("支援 \\(...\\) 與 \\[...\\] 定界符並正確保留跳脫的 \\$", () => {
    const input = "Price is \\$50 while \\(x^2 + y^2 = r^2\\) and \\[\\lim_{x\\to 0} \\frac{\\sin x}{x} = 1\\]";
    const segments = parseMathSegments(input);

    expect(segments).toEqual([
      { type: "text", content: "Price is $50 while " },
      { type: "inline-math", content: "x^2 + y^2 = r^2" },
      { type: "text", content: " and " },
      { type: "block-math", content: "\\lim_{x\\to 0} \\frac{\\sin x}{x} = 1" },
    ]);
  });

  it("未閉合的單獨 $ 安全降級為純文字不崩潰", () => {
    const input = "Cost is $100 without closing dollar";
    const segments = parseMathSegments(input);
    expect(segments).toEqual([{ type: "text", content: input }]);
    expect(containsMath(input)).toBe(false);
  });

  it("extractPureFormula 正確識別純公式與中英混排內容", () => {
    expect(extractPureFormula("$$\\frac{dy}{dx} = 2x$$")).toEqual({
      isPureFormula: true,
      latex: "\\frac{dy}{dx} = 2x",
    });
    expect(extractPureFormula("\\int_0^1 x^2\\,dx = \\frac{1}{3}")).toEqual({
      isPureFormula: true,
      latex: "\\int_0^1 x^2\\,dx = \\frac{1}{3}",
    });
    expect(extractPureFormula("收斂，極限值為 $\\frac{1}{2}$")).toEqual({
      isPureFormula: false,
      latex: "收斂，極限值為 $\\frac{1}{2}$",
    });
  });

  it("renderMathToHtml 透過 KaTeX 渲染公式且遇到語法錯誤不拋出例外", () => {
    const okHtml = renderMathToHtml("\\frac{1}{x^2+1}", false);
    expect(okHtml).toContain("katex");

    const invalidHtml = renderMathToHtml("\\frac{1}{", true);
    expect(typeof invalidHtml).toBe("string");
    expect(invalidHtml.length).toBeGreaterThan(0);
  });

  it("將公式外圍段落的 LaTeX 換行符 \\\\ 轉為真正換行，同時保留區塊公式內的 \\\\", () => {
    const input =
      "定理一：微積分基本定理 \\\\ 設 $f$ 在 $[a, b]$ 上連續 \\\\ 若 $F$ 為反導函數 $$\\begin{aligned} a &= 1 \\\\ b &= 2 \\end{aligned}$$";
    const segments = parseMathSegments(input);

    expect(segments[0]).toEqual({ type: "text", content: "定理一：微積分基本定理\n設 " });
    expect(segments[1]).toEqual({ type: "inline-math", content: "f" });
    expect(segments[4]).toEqual({ type: "text", content: " 上連續\n若 " });
    expect(segments[segments.length - 1]).toEqual({
      type: "block-math",
      content: "\\begin{aligned} a &= 1 \\\\ b &= 2 \\end{aligned}",
    });
  });

  it("自動展開公式外裸露的 \\text{} 與 \\textbf{}，並將純文字標題的 $$...$$ 還原為一般文字", () => {
    const raw =
      "$$5-3: \\text{Modulation Index and Sidebands}$$\n\\text{Modulation Index}\nThe ratio is known as the \\textbf{modulation index} ($m_f$).";
    const segments = parseMathSegments(raw);

    expect(segments).toEqual([
      {
        type: "text",
        content:
          "5-3: Modulation Index and Sidebands\nModulation Index\nThe ratio is known as the modulation index (",
      },
      { type: "inline-math", content: "m_f" },
      { type: "text", content: ")." },
    ]);
  });
});
