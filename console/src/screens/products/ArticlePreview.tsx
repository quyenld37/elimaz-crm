// Bài viết dựng giống trang sản phẩm trên website. Chữ là phần tử văn bản của React, không chèn HTML.
import { ImageOff } from "lucide-react";
import type { ImageSrcs } from "./articleImages";
import { itemsOf, type EditBlock } from "./articleRules";

export function ArticlePreview({ blocks, srcs }: { blocks: readonly EditBlock[]; srcs: ImageSrcs }) {
  return (
    <div className="flex max-w-2xl flex-col gap-3 text-sm leading-relaxed wrap-anywhere">
      {blocks.map((b) => {
        switch (b.type) {
          case "heading":
            return b.level === 3 ? (
              <h4 key={b.key} className="font-semibold">
                {b.text}
              </h4>
            ) : (
              <h3 key={b.key} className="text-base font-semibold">
                {b.text}
              </h3>
            );
          case "paragraph":
            return (
              <p key={b.key} className="whitespace-pre-line">
                {b.text}
              </p>
            );
          case "list":
            return (
              <ul key={b.key} className="list-disc pl-5">
                {itemsOf(b.lines).map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
              </ul>
            );
          case "image": {
            const src = srcs[b.fileId];
            return (
              <figure key={b.key} className="flex flex-col gap-1">
                {src === undefined ? (
                  <span className="grid h-32 w-full max-w-md place-items-center rounded-lg bg-muted text-muted-foreground">
                    <ImageOff className="size-5" aria-label="Chưa xem được ảnh" />
                  </span>
                ) : (
                  <img src={src} alt={b.caption} loading="lazy" className="w-full max-w-md rounded-lg" />
                )}
                {b.caption !== "" && <figcaption className="text-xs text-foreground-mid">{b.caption}</figcaption>}
              </figure>
            );
          }
        }
      })}
    </div>
  );
}
