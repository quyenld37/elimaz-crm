// Tab Ảnh: ảnh theo từng màu (ảnh chung đứng đầu), bấm để xem lớn.
import { useState } from "react";
import { Image as ImageIcon, ImageOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyBlock, Popup, PopupBody, PopupFooter, Section, thumbSrc } from "../../shared/khung";
import type { EditProduct } from "./pendingApi";

type Image = EditProduct["images"][number];

/** Bản rộng nhất, để xem lớn. */
const largeSrc = (i: Image) => [...(i.variants ?? [])].sort((a, b) => b.width - a.width).at(0)?.url;

export function DetailImages({ product, canManage }: { product: EditProduct; canManage: boolean }) {
  const [open, setOpen] = useState<Image | null>(null);
  if (product.images.length === 0) {
    return (
      <EmptyBlock
        icon={ImageOff}
        title="Sản phẩm chưa có ảnh"
        {...(canManage ? { text: "Bấm Sửa để tải ảnh lên." } : {})}
      />
    );
  }
  const colors = [...new Set(product.images.map((i) => i.color ?? ""))].sort(
    (a, b) => Number(a !== "") - Number(b !== ""),
  );
  const large = open === null ? undefined : largeSrc(open);
  return (
    <>
      {colors.map((color) => (
        <Section
          key={color}
          title={color === "" ? "Ảnh chung" : color}
          className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-3"
        >
          {product.images
            .filter((i) => (i.color ?? "") === color)
            .map((i) => {
              const src = thumbSrc({ ...i, imageId: i.id });
              return (
                <Button
                  key={i.id}
                  variant="outline"
                  className="aspect-square h-auto w-full overflow-hidden p-0"
                  aria-label={`Xem lớn ảnh ${String(i.position + 1)}`}
                  disabled={src === undefined}
                  onClick={() => {
                    setOpen(i);
                  }}
                >
                  {src === undefined ? (
                    <ImageOff className="text-muted-foreground" aria-label="Ảnh bị mất" />
                  ) : (
                    <img src={src} alt="" loading="lazy" className="size-full object-cover object-top" />
                  )}
                </Button>
              );
            })}
        </Section>
      ))}
      {open !== null && (
        <Popup
          icon={ImageIcon}
          title={open.color === undefined || open.color === "" ? "Ảnh chung" : `Ảnh màu ${open.color}`}
          text={product.name}
          size="lg"
          onClose={() => {
            setOpen(null);
          }}
        >
          <PopupBody>
            <img src={large} alt={product.name} className="max-h-[65dvh] w-full object-contain" />
          </PopupBody>
          <PopupFooter
            cancel="Đóng"
            onCancel={() => {
              setOpen(null);
            }}
          />
        </Popup>
      )}
    </>
  );
}
