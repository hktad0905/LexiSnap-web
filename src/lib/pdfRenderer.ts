import type { CompressedBookImage } from "./imageCompressor";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

export interface LoadedPdfHandle {
  fileName: string;
  pageCount: number;
  renderPage: (pageNumber: number) => Promise<CompressedBookImage>;
  destroy: () => Promise<void>;
}

export function isPdfFile(file: Blob): boolean {
  if (file.type === "application/pdf") return true;
  if ("name" in file && typeof (file as File).name === "string") {
    return (file as File).name.toLowerCase().endsWith(".pdf");
  }
  return false;
}

function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) reject(new Error("PDF 頁面縮圖壓縮失敗。"));
        else resolve(blob);
      },
      "image/jpeg",
      quality
    );
  });
}

function scaleCanvas(source: HTMLCanvasElement, maxDimension: number): HTMLCanvasElement {
  const largest = Math.max(source.width, source.height);
  if (largest <= maxDimension) return source;
  const ratio = maxDimension / largest;
  const dw = Math.max(1, Math.round(source.width * ratio));
  const dh = Math.max(1, Math.round(source.height * ratio));
  const out = document.createElement("canvas");
  out.width = dw;
  out.height = dh;
  const ctx = out.getContext("2d");
  if (!ctx) return source;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, dw, dh);
  ctx.drawImage(source, 0, 0, dw, dh);
  return out;
}

/**
 * 瀏覽器端 100% 本機解析 PDF（不需上傳整份 PDF 至伺服器），
 * 採延遲載入 pdfjs-dist 與 Vite 自託管 Worker，相容 GitHub Pages 子路徑與離線快取。
 */
export async function loadPdfDocument(file: File): Promise<LoadedPdfHandle> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
  });
  const pdfDoc = await loadingTask.promise;

  if (pdfDoc.numPages <= 0) {
    await loadingTask.destroy();
    throw new Error("這份 PDF 沒有可讀取的頁面。");
  }

  return {
    fileName: file.name || "PDF 文件",
    pageCount: pdfDoc.numPages,
    async renderPage(pageNumber: number): Promise<CompressedBookImage> {
      const safePage = Math.min(Math.max(1, Math.round(pageNumber)), pdfDoc.numPages);
      const page = await pdfDoc.getPage(safePage);
      try {
        const baseViewport = page.getViewport({ scale: 1 });
        const largest = Math.max(baseViewport.width, baseViewport.height, 1);
        const targetScale = Math.min(3.0, Math.max(1.0, 1600 / largest));
        const viewport = page.getViewport({ scale: targetScale });

        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(viewport.width));
        canvas.height = Math.max(1, Math.round(viewport.height));
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("瀏覽器不支援 PDF 渲染畫布。");

        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({
          canvas,
          viewport,
          background: "#ffffff",
        }).promise;

        const aiDataUrl = canvas.toDataURL("image/jpeg", 0.86);
        const aiBase64Jpeg = aiDataUrl.replace(/^data:image\/jpeg;base64,/, "");

        const thumbCanvas = scaleCanvas(canvas, 960);
        const thumbnailBlob = await canvasToBlob(thumbCanvas, 0.8);

        return {
          aiBase64Jpeg,
          thumbnailBlob,
          previewDataUrl: aiDataUrl,
          width: canvas.width,
          height: canvas.height,
        };
      } finally {
        page.cleanup();
      }
    },
    async destroy(): Promise<void> {
      await loadingTask.destroy();
    },
  };
}
