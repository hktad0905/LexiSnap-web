export type TtsAccent = "en-US" | "en-GB";

let currentAccent: TtsAccent =
  (localStorage.getItem("lexisnap_tts_accent") as TtsAccent) || "en-US";
let currentRate: number = Number(localStorage.getItem("lexisnap_tts_rate") || "1.0") || 1.0;

export function getTtsConfig(): { accent: TtsAccent; rate: number } {
  return { accent: currentAccent, rate: currentRate };
}

export function setTtsConfig(accent: TtsAccent, rate: number): void {
  currentAccent = accent;
  currentRate = Math.max(0.7, Math.min(1.3, rate));
  localStorage.setItem("lexisnap_tts_accent", currentAccent);
  localStorage.setItem("lexisnap_tts_rate", String(currentRate));
}

export function speakEnglish(text: string): void {
  const cleaned = text.trim();
  if (!cleaned || typeof window === "undefined" || !("speechSynthesis" in window)) return;

  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(cleaned);
  utterance.lang = currentAccent;
  utterance.rate = currentRate;

  const voices = window.speechSynthesis.getVoices();
  const preferred =
    voices.find((v) => v.lang.toLowerCase() === currentAccent.toLowerCase()) ||
    voices.find((v) => v.lang.toLowerCase().startsWith("en"));
  if (preferred) {
    utterance.voice = preferred;
  }

  window.speechSynthesis.speak(utterance);
}
