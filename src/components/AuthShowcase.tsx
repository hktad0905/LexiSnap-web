import React from "react";
import { BookOpen, FileText, MonitorSmartphone, RefreshCw, Sigma } from "lucide-react";
import editorialDeskImg from "../assets/editorial_reading_desk.jpg";

interface ShowcaseFeature {
  id: string;
  title: string;
  description: string;
  accent: "primary" | "secondary";
  icon: React.ReactNode;
}

const SHOWCASE_FEATURES: ShowcaseFeature[] = [
  {
    id: "capture-pdf",
    title: "拍照與 PDF 範圍翻譯",
    description: "支援單頁或區間批次匯入英文書與原文講義，忠實保留原頁脈絡。",
    accent: "primary",
    icon: <FileText size={17} aria-hidden="true" />,
  },
  {
    id: "multi-subject",
    title: "三科專屬學習區",
    description: "整合英文書籍、微積分講義與通訊導論，內建公式渲染與名詞速查。",
    accent: "secondary",
    icon: <Sigma size={17} aria-hidden="true" />,
  },
  {
    id: "vocab-sync",
    title: "跨裝置雲端同步",
    description: "手機與網頁登入同一帳號，書架、講義筆記與複習進度即時接軌。",
    accent: "primary",
    icon: <RefreshCw size={17} aria-hidden="true" />,
  },
];

export const AuthShowcase: React.FC = () => {
  return (
    <aside className="auth-showcase" aria-label="LexiSnap 產品特色介紹">
      <header className="auth-showcase-header">
        <div className="auth-brand-group">
          <div className="brand-badge auth-brand-badge">
            <BookOpen size={21} aria-hidden="true" />
          </div>
          <div className="auth-brand-text">
            <span className="auth-brand-name">LexiSnap 書影字彙</span>
            <span className="auth-brand-tagline">英文閱讀・微積分・通訊導論學習本</span>
          </div>
        </div>
        <span className="auth-platform-pill">
          <MonitorSmartphone size={14} aria-hidden="true" />
          Android + Web
        </span>
      </header>

      <div className="auth-showcase-body">
        <figure className="auth-hero-frame">
          <div className="auth-hero-media">
            <img
              src={editorialDeskImg}
              alt="溫暖書房木桌上的精裝英文書與陶瓷杯"
              className="auth-hero-img"
            />
          </div>
          <figcaption className="auth-hero-caption">
            <span className="auth-hero-quote">
              “Every page holds a world of ideas waiting to be understood.”
            </span>
            <span className="auth-hero-room">Study Room</span>
          </figcaption>
        </figure>

        <div className="auth-journey">
          <h2 className="auth-showcase-title">
            把讀過的英文書與原文講義，沉澱成帶得走的專屬筆記庫
          </h2>

          <div className="auth-feature-grid">
            {SHOWCASE_FEATURES.map((item) => (
              <div key={item.id} className="auth-feature-card">
                <div
                  className={`auth-feature-head ${
                    item.accent === "secondary" ? "is-secondary" : "is-primary"
                  }`}
                >
                  <span className="auth-feature-icon">{item.icon}</span>
                  <span className="auth-feature-title">{item.title}</span>
                </div>
                <p className="auth-feature-desc">{item.description}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      <footer className="auth-showcase-footer">
        <span>靜心閱讀 · 忠實對照 · 雙向同步</span>
        <span className="auth-mono-tag">LexiSnap Editorial</span>
      </footer>
    </aside>
  );
};
