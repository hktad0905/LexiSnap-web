# LexiSnap-web（書影字彙 — 網頁版）

搭配 **LexiSnap Android App** 使用的電腦版閱讀與單字同步網頁，透過 Supabase 與手機端即時雙向同步書籍、重點筆記、書頁照片縮圖與單字庫，並部署於 GitHub Pages：

- 線上網址：https://hktad0905.github.io/LexiSnap-web/

## 主要功能

- **溫暖書紙風雙欄登入介面**：採用 Google Stitch 設計的 Warm Editorial Study 雙欄排版，支援 Email／密碼與 **Google（Gmail）一鍵登入**（完整支援淺色與深色模式）
- **電腦雙欄閱讀工作區**：左側書頁縮圖放大檢視與重點摘要，右側可點擊英文原文即時查義並收錄
- **全域單字庫**：搜尋、依書籍與熟練度篩選、中文難度標籤（入門～精通）、星號收藏、編輯筆記、瀏覽器原生 TTS 朗讀
- **出題測驗式複習**：支援綜合出題、看英選中、看中選英、拼字填空、鍵盤 `1–4` / `Enter` 快捷鍵與自由練習，作答進度即時同步回 Android 手機
- **網頁端上傳圖片／PDF 與 `Ctrl+V` 貼上截圖 AI 辨識**：支援多頁 PDF 電子書／論文在瀏覽器本機解析並自由切換頁碼預覽，經由 Supabase Edge Function `ai-proxy` 安全呼叫 Gemini，不暴露明文 API Key
- **v2.0.0 數學講義翻譯與解題複習系統（`/math`、`/math/review`）**：
  - **KaTeX 數學公式排版引擎**：自動修復 LLM JSON 跳脫控制字元，支援區塊公式水平捲動與深／淺色主題自適應
  - **原文數學講義逐段雙語閱讀**：支援 PDF 多頁預覽、圖片拖放與 `Ctrl+V` 貼上截圖；提供 `中英對照／純中文／純英文` 切換、`定義／定理／證明／例題` 語意標籤，點擊英文專有名詞優先 0 Token 命中本頁術語表
  - **分步提示、手寫算式 AI 批改與類似變題**：預設遮蓋解答，支援 3 層漸進提示與分步詳解；支援上傳／拖放／`Ctrl+V` 貼上手寫計算過程由 AI 診斷第一個出錯步驟與修正算式；一鍵產生同觀念類似變題並可收藏至課程題庫；完整整合 SM-2 間隔重複與錯題專攻模式，與 Android 端即時雲端雙向同步

## 本機開發

```bash
npm install
npm test
npm run build
npm run dev
```

可參考 `.env.example` 建立 `.env.local`（已被 `.gitignore` 忽略）。
