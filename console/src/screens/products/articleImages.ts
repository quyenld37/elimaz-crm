// Ảnh của bài viết: ảnh đã có trên màn (ảnh sản phẩm, ảnh vừa tải) dùng luôn; ảnh chỉ nằm trong bài thì hỏi getFile.
import { useQueries } from "@tanstack/react-query";
import { getFile, type FileVariant, type Product } from "../../api";
import { unwrap } from "../../app/errors";
import { TOPICS, queryKey } from "../../app/queryClient";
import { usePerms } from "../../shared/khung";
import type { EditBlock } from "./articleRules";

export type ImageSrcs = Readonly<Record<string, string>>;

/** Bản JPEG nhỏ nhất đủ nét ở cỡ xem trong bài (rộng từ 480), không có thì bản rộng nhất. */
export function articleSrc(variants: readonly FileVariant[] | undefined): string | undefined {
  const byWidth = (variants ?? []).filter((v) => v.format === "jpeg").sort((a, b) => a.width - b.width);
  return (byWidth.find((v) => v.width >= 480) ?? byWidth.at(-1))?.url;
}

/** fileId → địa chỉ, từ ảnh của sản phẩm. */
export const srcsOf = (images: Product["images"]): Record<string, string> =>
  Object.fromEntries(
    images.flatMap((i) => {
      const src = i.status === "ready" ? articleSrc(i.variants) : undefined;
      return src === undefined ? [] : [[i.fileId, src]];
    }),
  );

export function useArticleSrcs(blocks: readonly EditBlock[], known: ImageSrcs): ImageSrcs {
  const { can } = usePerms();
  const ids = [...new Set(blocks.flatMap((b) => (b.type === "image" && b.fileId !== "" ? [b.fileId] : [])))];
  const ask = can("files.upload") ? ids.filter((id) => known[id] === undefined) : [];
  const files = useQueries({
    queries: ask.map((id) => ({
      queryKey: queryKey(TOPICS.file, id),
      queryFn: () => unwrap(getFile({ path: { id } })),
    })),
  });
  const out: Record<string, string> = { ...known };
  for (const { data } of files) {
    const src = data?.status === "ready" ? articleSrc(data.variants) : undefined;
    if (data !== undefined && src !== undefined) out[data.id] = src;
  }
  return out;
}
