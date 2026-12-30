import { describe, expect, it } from "vitest";
import { MAX_IMAGE_BYTES, fileProblem, nextTry } from "./shrinkImage";

/** Chạy hết các lần thử khi ảnh nén ra cỡ `size(w, h, quality)`. */
function run(w: number, h: number, size: (w: number, h: number, q: number) => number) {
  const tries: string[] = [];
  let at = { w, h, quality: 1 };
  for (let i = 0; i < 50; i++) {
    const step = nextTry(size(at.w, at.h, at.quality), at.w, at.h, at.quality);
    if (step === "ok" || step === "too_heavy") return { end: step, tries, at };
    at = step;
    tries.push(`${String(at.w)}x${String(at.h)}@${String(at.quality)}`);
  }
  throw new Error("không dừng");
}

describe("nextTry", () => {
  it("ảnh đã nhỏ: giữ nguyên, kể cả đúng 500.000 byte", () => {
    expect(MAX_IMAGE_BYTES).toBe(500_000);
    expect(nextTry(500_000, 4_000, 3_000, 1)).toBe("ok");
    expect(nextTry(500_001, 4_000, 3_000, 1)).not.toBe("ok");
  });

  it("giảm chất lượng trước, rồi mới giảm cạnh dài 2.048, 1.600, 1.280, 1.024; hết cách thì báo quá nặng", () => {
    const r = run(4_000, 3_000, () => 900_000);
    expect(r.end).toBe("too_heavy");
    expect(r.tries).toEqual([
      "2048x1536@0.85",
      "2048x1536@0.7",
      "2048x1536@0.55",
      "1600x1200@0.85",
      "1600x1200@0.7",
      "1600x1200@0.55",
      "1280x960@0.85",
      "1280x960@0.7",
      "1280x960@0.55",
      "1024x768@0.85",
      "1024x768@0.7",
      "1024x768@0.55",
    ]);
  });

  it("dừng ngay ở lần đầu đủ nhỏ", () => {
    const r = run(3_000, 4_000, (w, h, q) => w * h * q * 0.3);
    expect(r).toMatchObject({ end: "ok", at: { w: 1200, h: 1600, quality: 0.85 } });
  });

  it("ảnh vốn nhỏ hơn 1.024 mà nặng: chỉ giảm chất lượng, không phóng to", () => {
    expect(run(900, 600, () => 900_000).tries).toEqual(["900x600@0.85", "900x600@0.7", "900x600@0.55"]);
  });
});

it("fileProblem: video quá 15 MB và tệp lạ báo ngay lúc chọn; ảnh nặng thì để máy tự thu nhỏ", () => {
  expect(fileProblem({ type: "video/mp4", size: 15_000_000 })).toBeNull();
  expect(fileProblem({ type: "video/quicktime", size: 15_000_001 })).toBe("Video tối đa 15 MB, chọn video ngắn hơn");
  expect(fileProblem({ type: "image/jpeg", size: 20_000_000 })).toBeNull();
  expect(fileProblem({ type: "application/pdf", size: 10 })).toBe(
    "Chỉ gửi được ảnh JPG, PNG, WebP hoặc video MP4, MOV",
  );
});

it("Zalo OA: nhận ảnh, chặn mọi video ngay lúc chọn", () => {
  expect(fileProblem({ type: "image/png", size: 9_000_000 }, false)).toBeNull();
  expect(fileProblem({ type: "video/mp4", size: 1 }, false)).toBe(
    "Zalo OA không gửi được video, chọn ảnh JPG, PNG hoặc WebP",
  );
});
