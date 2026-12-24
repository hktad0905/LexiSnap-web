import type { SubjectTermRow } from "../types/mathModels";

export type CommTermQuizMode =
  | "MIXED"
  | "ACRONYM_TO_MEANING"
  | "ZH_TO_TERM"
  | "ROLE_TO_TERM";

export type CommTermQuestionType =
  | "ACRONYM_TO_MEANING"
  | "ZH_TO_TERM"
  | "ROLE_TO_TERM";

export const COMM_TERM_QUIZ_MODE_OPTIONS: Array<{ value: CommTermQuizMode; label: string }> = [
  { value: "MIXED", label: "綜合出題" },
  { value: "ACRONYM_TO_MEANING", label: "看縮寫選全稱與譯名" },
  { value: "ZH_TO_TERM", label: "看中文選縮寫／英文" },
  { value: "ROLE_TO_TERM", label: "看系統角色選術語" },
];

export const COMM_TERM_QUESTION_TYPE_LABELS: Record<CommTermQuestionType, string> = {
  ACRONYM_TO_MEANING: "縮寫 → 全稱與譯名",
  ZH_TO_TERM: "中文譯名 → 縮寫／英文",
  ROLE_TO_TERM: "系統角色 → 術語",
};

export interface CommTermQuizOption {
  id: string;
  primaryText: string;
  secondaryText: string;
  isCorrect: boolean;
}

export interface CommTermQuizQuestion {
  target: SubjectTermRow;
  type: CommTermQuestionType;
  promptTitleZh: string;
  promptPrimary: string;
  promptSecondary: string;
  options: CommTermQuizOption[];
}

interface FallbackCommTerm {
  acronym: string;
  termEn: string;
  termZh: string;
  systemRoleZh: string;
}

/**
 * 台灣大學通訊工程（Haykin / Proakis / Lathi / Carlson）標準術語干擾項庫，
 * 確保即使使用者卡庫僅有 1 張術語卡，仍能產生 4 個不重複的高品質通訊選項。
 */
export const BUILTIN_COMM_TERM_DISTRACTORS: FallbackCommTerm[] = [
  {
    acronym: "AM",
    termEn: "Amplitude Modulation",
    termZh: "振幅調變",
    systemRoleZh: "以基頻訊息訊號線性控制高頻載波包絡線振幅，接收端可用簡易包絡檢波器解調",
  },
  {
    acronym: "DSB-SC",
    termEn: "Double-Sideband Suppressed-Carrier",
    termZh: "雙邊帶抑制載波調變",
    systemRoleZh: "抑制獨立載波分量以節省發射功率，但接收端需要同調載波同步解調",
  },
  {
    acronym: "SSB",
    termEn: "Single-Sideband Modulation",
    termZh: "單邊帶調變",
    systemRoleZh: "僅傳輸上邊帶或下邊帶，可將所需傳輸頻寬縮減為基頻訊號頻寬 $W$",
  },
  {
    acronym: "VSB",
    termEn: "Vestigial-Sideband Modulation",
    termZh: "殘留邊帶調變",
    systemRoleZh: "保留單一主邊帶與另一邊帶殘留部分，放寬濾波器陡峭度並適用於視訊廣播",
  },
  {
    acronym: "FM",
    termEn: "Frequency Modulation",
    termZh: "頻率調變",
    systemRoleZh: "令載波瞬時頻率隨基頻訊息變化，以較寬頻寬換取優異的抗雜訊能力",
  },
  {
    acronym: "PM",
    termEn: "Phase Modulation",
    termZh: "相位調變",
    systemRoleZh: "令載波瞬時相位與基頻訊息訊號成正比，屬於角度調變家族之一",
  },
  {
    acronym: "AWGN",
    termEn: "Additive White Gaussian Noise",
    termZh: "可加性白色高斯雜訊",
    systemRoleZh: "通訊通道最基礎的雜訊模型，功率頻譜密度在全頻段為定值且振幅呈高斯分布",
  },
  {
    acronym: "PSD",
    termEn: "Power Spectral Density",
    termZh: "功率頻譜密度",
    systemRoleZh: "由自相關函數經傅立葉轉換所得，描述隨機訊號平均功率在頻率軸的分布",
  },
  {
    acronym: "SNR",
    termEn: "Signal-to-Noise Ratio",
    termZh: "訊雜比",
    systemRoleZh: "訊號平均功率與雜訊平均功率之比值，常以分貝（dB）表示系統傳輸品質",
  },
  {
    acronym: "BER",
    termEn: "Bit Error Rate",
    termZh: "位元錯誤率",
    systemRoleZh: "數位通訊系統接收端發生位元誤判的機率，用於評估調變與編碼效能",
  },
  {
    acronym: "ISI",
    termEn: "Inter-Symbol Interference",
    termZh: "符元間干擾",
    systemRoleZh: "因頻寬受限或通道多路徑效應導致相鄰符元波形拖尾重疊而引起的干擾",
  },
  {
    acronym: "PCM",
    termEn: "Pulse Code Modulation",
    termZh: "脈衝編碼調變",
    systemRoleZh: "透過取樣、量化與編碼三步驟將連續類比訊號轉換為離散數位位元流",
  },
  {
    acronym: "PLL",
    termEn: "Phase-Locked Loop",
    termZh: "鎖相迴路",
    systemRoleZh: "以回授控制追蹤輸入載波相位與頻率，廣泛應用於載波同步與 FM 解調",
  },
  {
    acronym: "QPSK",
    termEn: "Quadrature Phase-Shift Keying",
    termZh: "四相移鍵控",
    systemRoleZh: "以四個相差 $90^\\circ$ 的正交相位代表 2 位元符元，頻譜效率為 BPSK 的兩倍",
  },
  {
    acronym: "QAM",
    termEn: "Quadrature Amplitude Modulation",
    termZh: "正交振幅調變",
    systemRoleZh: "同時調變同相與正交兩正交載波的振幅，在二維星座圖上傳送多位元資料",
  },
  {
    acronym: "OFDM",
    termEn: "Orthogonal Frequency-Division Multiplexing",
    termZh: "正交分頻多工",
    systemRoleZh: "將寬頻通道切分為多組正交窄頻子載波，有效對抗頻率選擇性衰落與符元間干擾",
  },
  {
    acronym: "FDM",
    termEn: "Frequency-Division Multiplexing",
    termZh: "分頻多工",
    systemRoleZh: "將多組獨立訊號移頻至互不重疊的頻帶並加總，同時共享同一傳輸通道",
  },
  {
    acronym: "TDM",
    termEn: "Time-Division Multiplexing",
    termZh: "分時多工",
    systemRoleZh: "將通道時間切分為交錯時槽，讓多個取樣訊號依序輪流共用單一通道",
  },
];

function shuffle<T>(items: T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function norm(v: string | null | undefined): string {
  return (v ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

function resolveQuestionType(
  target: SubjectTermRow,
  mode: CommTermQuizMode,
  questionIndex: number
): CommTermQuestionType {
  const hasRole = target.system_role_zh.trim().length > 0;
  const hasZh = target.term_zh.trim().length > 0;

  if (mode === "ACRONYM_TO_MEANING") {
    return "ACRONYM_TO_MEANING";
  }
  if (mode === "ZH_TO_TERM") {
    return hasZh ? "ZH_TO_TERM" : "ACRONYM_TO_MEANING";
  }
  if (mode === "ROLE_TO_TERM") {
    if (hasRole) return "ROLE_TO_TERM";
    return hasZh ? "ZH_TO_TERM" : "ACRONYM_TO_MEANING";
  }

  // MIXED
  const mod = Math.abs(questionIndex) % 3;
  if (mod === 0) return "ACRONYM_TO_MEANING";
  if (mod === 1) return hasZh ? "ZH_TO_TERM" : "ACRONYM_TO_MEANING";
  if (hasRole) return "ROLE_TO_TERM";
  return hasZh ? "ZH_TO_TERM" : "ACRONYM_TO_MEANING";
}

interface CandidateLike {
  id: string;
  acronym: string;
  termEn: string;
  termZh: string;
  systemRoleZh: string;
}

function formatOptionForType(
  item: CandidateLike,
  type: CommTermQuestionType,
  targetHasAcronym: boolean
): { primaryText: string; secondaryText: string } {
  const acr = item.acronym.trim();
  const en = item.termEn.trim();
  const zh = item.termZh.trim();
  const role = item.systemRoleZh.trim();

  if (type === "ACRONYM_TO_MEANING") {
    if (targetHasAcronym) {
      return {
        primaryText: zh || en,
        secondaryText: en && en !== zh ? en : role,
      };
    }
    return {
      primaryText: zh || role || en,
      secondaryText: acr ? `${acr}${role ? ` ・ ${role}` : ""}` : role,
    };
  }

  if (type === "ZH_TO_TERM") {
    if (acr) {
      return {
        primaryText: acr,
        secondaryText: en && norm(en) !== norm(acr) ? en : "",
      };
    }
    return {
      primaryText: en || zh,
      secondaryText: "",
    };
  }

  // ROLE_TO_TERM
  if (acr) {
    return {
      primaryText: zh ? `${acr}（${zh}）` : acr,
      secondaryText: en && norm(en) !== norm(acr) ? en : "",
    };
  }
  return {
    primaryText: zh ? `${en}（${zh}）` : en,
    secondaryText: "",
  };
}

export function generateCommTermQuestion(
  target: SubjectTermRow,
  distractorPool: SubjectTermRow[],
  mode: CommTermQuizMode,
  questionIndex: number,
  rng: () => number = Math.random
): CommTermQuizQuestion {
  const type = resolveQuestionType(target, mode, questionIndex);
  const targetAcr = target.acronym.trim();
  const targetEn = target.term_en.trim();
  const targetZh = target.term_zh.trim();
  const targetRole = target.system_role_zh.trim();
  const targetHasAcronym = targetAcr.length > 0;

  let promptTitleZh = "";
  let promptPrimary = "";
  let promptSecondary = "";

  if (type === "ACRONYM_TO_MEANING") {
    if (targetHasAcronym) {
      promptTitleZh = "看通訊縮寫，選出正確的英文全稱與台灣譯名";
      promptPrimary = targetAcr;
      promptSecondary = "";
    } else {
      promptTitleZh = "看英文通訊術語，選出正確的台灣譯名";
      promptPrimary = targetEn;
      promptSecondary = "";
    }
  } else if (type === "ZH_TO_TERM") {
    promptTitleZh = "看台灣通訊譯名，選出對應的英文縮寫／術語";
    promptPrimary = targetZh || targetRole || targetEn;
    promptSecondary = "";
  } else {
    promptTitleZh = "依系統角色與物理意義，選出對應的通訊縮寫／術語";
    promptPrimary = targetRole || targetZh || targetEn;
    promptSecondary = "";
  }

  const targetFormatted = formatOptionForType(
    {
      id: `target_${target.sync_id}`,
      acronym: targetAcr,
      termEn: targetEn,
      termZh: targetZh,
      systemRoleZh: targetRole,
    },
    type,
    targetHasAcronym
  );

  const seenPrimary = new Set<string>([norm(targetFormatted.primaryText)]);
  const seenEn = new Set<string>(targetEn ? [norm(targetEn)] : []);
  const seenAcr = new Set<string>(targetAcr ? [norm(targetAcr)] : []);
  const seenZh = new Set<string>(targetZh ? [norm(targetZh)] : []);

  const distractors: CommTermQuizOption[] = [];

  const tryPushDistractor = (cand: CandidateLike) => {
    if (distractors.length >= 3) return;
    const cEn = norm(cand.termEn);
    const cAcr = norm(cand.acronym);
    const cZh = norm(cand.termZh);

    if (cEn && seenEn.has(cEn)) return;
    if (cAcr && seenAcr.has(cAcr)) return;
    if (cZh && seenZh.has(cZh)) return;

    const formatted = formatOptionForType(cand, type, targetHasAcronym);
    const pNorm = norm(formatted.primaryText);
    if (!pNorm || seenPrimary.has(pNorm)) return;

    seenPrimary.add(pNorm);
    if (cEn) seenEn.add(cEn);
    if (cAcr) seenAcr.add(cAcr);
    if (cZh) seenZh.add(cZh);

    distractors.push({
      id: cand.id,
      primaryText: formatted.primaryText,
      secondaryText: formatted.secondaryText,
      isCorrect: false,
    });
  };

  // 1. 優先從使用者自己的通訊術語卡庫抽取干擾選項
  const shuffledPool = shuffle(
    distractorPool.filter((item) => item.sync_id !== target.sync_id),
    rng
  );
  for (const item of shuffledPool) {
    if (distractors.length >= 3) break;
    tryPushDistractor({
      id: `term_${item.sync_id}`,
      acronym: item.acronym,
      termEn: item.term_en,
      termZh: item.term_zh,
      systemRoleZh: item.system_role_zh,
    });
  }

  // 2. 卡庫不足 4 張時，自動以內建台灣通訊工程術語補齊干擾選項
  if (distractors.length < 3) {
    for (const fb of shuffle(BUILTIN_COMM_TERM_DISTRACTORS, rng)) {
      if (distractors.length >= 3) break;
      tryPushDistractor({
        id: `fb_${fb.acronym}`,
        acronym: fb.acronym,
        termEn: fb.termEn,
        termZh: fb.termZh,
        systemRoleZh: fb.systemRoleZh,
      });
    }
  }

  const options: CommTermQuizOption[] = shuffle(
    [
      ...distractors,
      {
        id: `target_${target.sync_id}`,
        primaryText: targetFormatted.primaryText,
        secondaryText: targetFormatted.secondaryText,
        isCorrect: true,
      },
    ],
    rng
  );

  return {
    target,
    type,
    promptTitleZh,
    promptPrimary,
    promptSecondary,
    options,
  };
}
