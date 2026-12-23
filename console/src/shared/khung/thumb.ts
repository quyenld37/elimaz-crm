import type { ProductCover } from "../../api";

/** Ảnh nhỏ của món: bản nhỏ nhất (jpeg trước) của ảnh bìa đã sẵn sàng; ảnh mất hay chưa có → undefined. */
export function thumbSrc(c: ProductCover | undefined): string | undefined {
  const vs = c?.status === "ready" ? (c.variants ?? []) : [];
  const jpeg = vs.filter((v) => v.format === "jpeg");
  return [...(jpeg.length > 0 ? jpeg : vs)].sort((a, b) => a.width - b.width).at(0)?.url;
}
