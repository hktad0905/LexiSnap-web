export interface CompressedBookImage {
  aiBase64Jpeg: string;
  thumbnailBlob: Blob;
  previewDataUrl: string;
  width: number;
  height: number;
}

export interface NormalizedCropRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("無法讀取圖片檔案，請確認格式為 JPG／PNG／WebP。"));
    img.src = src;
  });
}

function renderToCanvas(
  img: HTMLImageElement,
  crop: NormalizedCropRect | null,
  maxDimension: number
): HTMLCanvasElement {
  const sx = crop ? Math.max(0, Math.round(crop.left * img.naturalWidth)) : 0;
  const sy = crop ? Math.max(0, Math.round(crop.top * img.naturalHeight)) : 0;
  const sw = crop
    ? Math.max(1, Math.round((crop.right - crop.left) * img.naturalWidth))
    : img.naturalWidth;
  const sh = crop
    ? Math.max(1, Math.round((crop.bottom - crop.top) * img.naturalHeight))
    : img.naturalHeight;

  const largest = Math.max(sw, sh);
  const scale = largest > maxDimension ? maxDimension / largest : 1;
  const dw = Math.max(1, Math.round(sw * scale));
  const dh = Math.max(1, Math.round(sh * scale));

  const canvas = document.createElement("canvas");
  canvas.width = dw;
  canvas.height = dh;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("瀏覽器不支援圖片處理畫布。");
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);
  return canvas;
}

function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) reject(new Error("圖片壓縮失敗。"));
        else resolve(blob);
      },
      "image/jpeg",
      quality
    );
  });
}

export async function compressBookImageFile(
  file: Blob,
  crop: NormalizedCropRect | null = null
): Promise<CompressedBookImage> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const aiCanvas = renderToCanvas(img, crop, 1600);
    const aiDataUrl = aiCanvas.toDataURL("image/jpeg", 0.85);
    const aiBase64Jpeg = aiDataUrl.replace(/^data:image\/jpeg;base64,/, "");

    const thumbCanvas = renderToCanvas(img, crop, 960);
    const thumbnailBlob = await canvasToBlob(thumbCanvas, 0.8);

    return {
      aiBase64Jpeg,
      thumbnailBlob,
      previewDataUrl: aiDataUrl,
      width: aiCanvas.width,
      height: aiCanvas.height,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
