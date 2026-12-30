// Thu nhỏ ảnh trước khi gửi: Pancake chỉ nhận ảnh tới 500 KB mà ảnh điện thoại thường 2 đến 5 MB.

export const MAX_IMAGE_BYTES = 500_000;
const MAX_VIDEO_BYTES = 15_000_000;
export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const VIDEO_TYPES = ["video/mp4", "video/quicktime"];
export const TEXT_TOO_HEAVY = "Ảnh này quá nặng, chọn ảnh khác";
export const TEXT_UNREADABLE = "Không đọc được ảnh này, chọn ảnh khác";

/** Lý do không nhận tệp, báo ngay lúc chọn. Ảnh nặng không phải lý do: máy tự thu nhỏ. `video` = kênh gửi được video. */
export function fileProblem(f: { type: string; size: number }, video = true): string | null {
  if (IMAGE_TYPES.includes(f.type)) return null;
  if (!video) return "Zalo OA không gửi được video, chọn ảnh JPG, PNG hoặc WebP";
  if (!VIDEO_TYPES.includes(f.type)) return "Chỉ gửi được ảnh JPG, PNG, WebP hoặc video MP4, MOV";
  return f.size > MAX_VIDEO_BYTES ? "Video tối đa 15 MB, chọn video ngắn hơn" : null;
}

const SIDES = [2_048, 1_600, 1_280, 1_024];
const QUALITIES = [0.85, 0.7, 0.55];

export interface Try {
  w: number;
  h: number;
  quality: number;
}

/** Lần thử sau khi ảnh cỡ w × h, chất lượng `quality` (1: ảnh gốc) nặng `size` byte. */
export function nextTry(size: number, w: number, h: number, quality: number): Try | "ok" | "too_heavy" {
  if (size <= MAX_IMAGE_BYTES) return "ok";
  const long = Math.max(w, h);
  const fit = (side: number, q: number): Try => {
    const k = Math.min(1, side / long);
    return { w: Math.round(w * k), h: Math.round(h * k), quality: q };
  };
  const lower = QUALITIES.find((q) => q < quality);
  if (lower !== undefined) return fit(SIDES[0] ?? long, lower);
  const side = SIDES.find((s) => s < long);
  return side === undefined ? "too_heavy" : fit(side, QUALITIES[0] ?? quality);
}

/** Ảnh đủ nhỏ để gửi; không xuống được hay không đọc được thì ném Error mang câu báo. */
export async function shrinkImage(file: Blob): Promise<Blob> {
  // Ảnh nhỏ cũng mở thử: tệp hỏng phải báo ngay lúc chọn.
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(TEXT_UNREADABLE);
  }
  try {
    const canvas = document.createElement("canvas");
    let blob: Blob = file;
    let at: Try = { w: bitmap.width, h: bitmap.height, quality: 1 };
    for (;;) {
      const step = nextTry(blob.size, at.w, at.h, at.quality);
      if (step === "ok") return blob;
      if (step === "too_heavy") throw new Error(TEXT_TOO_HEAVY);
      at = step;
      canvas.width = at.w;
      canvas.height = at.h;
      const g = canvas.getContext("2d");
      if (g === null) throw new Error(TEXT_UNREADABLE);
      // JPEG không có nền trong: ảnh PNG trong suốt được lót trắng.
      g.fillStyle = "white";
      g.fillRect(0, 0, at.w, at.h);
      g.drawImage(bitmap, 0, 0, at.w, at.h);
      const { quality } = at;
      const next = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob(resolve, "image/jpeg", quality);
      });
      if (next === null) throw new Error(TEXT_UNREADABLE);
      blob = next;
    }
  } finally {
    bitmap.close();
  }
}
