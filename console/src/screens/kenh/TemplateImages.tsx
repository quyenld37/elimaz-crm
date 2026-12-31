// "Ảnh kèm theo" của mẫu trả lời: tối đa 5 ảnh, chọn là tải lên kho ngay, hiện bằng tệp trên máy trong lúc chờ.
import { useEffect, useRef, useState } from "react";
import { ImageOff, ImagePlus, X } from "lucide-react";
import type { ReplyTemplateImage } from "../../api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { failToast } from "../../shared/khung";
import { IMAGE_ACCEPT } from "../../shared/uploadRules";
import { useUploads } from "../../shared/useUpload";
import { TEMPLATE_IMAGES_MAX } from "./kenhRules";

interface Shown {
  key: string;
  url: string | undefined;
  /** Chưa có: đang tải lên hay hỏng. */
  fileId: string | undefined;
  message: string | undefined;
}

export function useTemplateImages(saved: readonly ReplyTemplateImage[]) {
  const uploads = useUploads({ purpose: "chat_outgoing" });
  const [local, setLocal] = useState<Readonly<Record<string, string>>>({});
  const [order, setOrder] = useState<readonly string[]>(() => saved.map((x) => x.fileId));
  const urls = useRef<string[]>([]);
  useEffect(() => {
    const made = urls.current;
    return () => {
      made.forEach((u) => {
        URL.revokeObjectURL(u);
      });
    };
  }, []);

  const items = order.map((key): Shown => {
    const old = saved.find((x) => x.fileId === key);
    if (old !== undefined)
      return {
        key,
        url: old.url,
        fileId: key,
        message: old.url === undefined ? "Ảnh đã mất, bỏ đi rồi chọn lại." : undefined,
      };
    const up = uploads.items.find((u) => u.key === key);
    return {
      key,
      url: local[key],
      fileId: up?.phase === "ready" ? up.fileId : undefined,
      message: up?.phase === "failed" ? (up.message ?? "Chưa tải được ảnh.") : undefined,
    };
  });

  return {
    items,
    /** Còn ảnh đang tải hay hỏng thì chưa cho lưu, để không mất ảnh mà không ai biết. */
    blocked: items.some((x) => x.fileId === undefined || x.message !== undefined),
    fileIds: items.flatMap((x) => x.fileId ?? []),
    add: (files: readonly File[]) => {
      const room = files.slice(0, TEMPLATE_IMAGES_MAX - order.length);
      if (room.length < files.length)
        failToast("Chọn quá số ảnh", `Mỗi mẫu tối đa ${String(TEMPLATE_IMAGES_MAX)} ảnh.`);
      const made = room.map((f) => URL.createObjectURL(f));
      urls.current.push(...made);
      const keys = uploads.add(room);
      setLocal((m) => ({ ...m, ...Object.fromEntries(keys.map((k, i) => [k, made[i] ?? ""])) }));
      setOrder((o) => [...o, ...keys]);
    },
    remove: (key: string) => {
      uploads.dismiss(key);
      setOrder((o) => o.filter((k) => k !== key));
    },
  };
}

export function TemplateImages({
  images,
  disabled,
}: {
  images: ReturnType<typeof useTemplateImages>;
  disabled: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const problems = [...new Set(images.items.flatMap((x) => x.message ?? []))];
  return (
    <div role="group" aria-label="Ảnh kèm theo" className="flex flex-col gap-1.5">
      <span className="text-small font-semibold text-foreground-mid">
        Ảnh kèm theo{" "}
        <span className="ml-1 font-normal tabular-nums">
          {images.items.length}/{TEMPLATE_IMAGES_MAX}
        </span>
      </span>
      <div className="flex flex-wrap items-center gap-2">
        {images.items.map((x, i) => (
          <div key={x.key} className="relative size-20 rounded-lg border bg-muted">
            {x.url === undefined ? (
              <ImageOff aria-hidden className="absolute inset-0 m-auto size-5 text-muted-foreground" />
            ) : (
              <img src={x.url} alt={`Ảnh ${String(i + 1)}`} className="size-full rounded-lg object-cover" />
            )}
            {x.fileId === undefined && x.message === undefined && (
              <span
                role="status"
                aria-label="Đang tải ảnh"
                className="absolute inset-0 flex items-center justify-center rounded-lg bg-background/60"
              >
                <Spinner />
              </span>
            )}
            {x.message !== undefined && (
              <span aria-hidden className="absolute inset-0 rounded-lg border-2 border-destructive" />
            )}
            <Button
              variant="outline"
              size="icon-xs"
              className="absolute -top-1.5 -right-1.5 rounded-full max-md:size-8"
              aria-label={`Bỏ ảnh ${String(i + 1)}`}
              disabled={disabled}
              onClick={() => {
                images.remove(x.key);
              }}
            >
              <X />
            </Button>
          </div>
        ))}
        {images.items.length < TEMPLATE_IMAGES_MAX && (
          <>
            <Input
              ref={input}
              type="file"
              multiple
              accept={IMAGE_ACCEPT}
              aria-label="Chọn ảnh kèm theo"
              className="hidden"
              onChange={(e) => {
                const files = [...(e.target.files ?? [])];
                // Để chọn lại đúng tệp vừa bỏ vẫn có sự kiện.
                e.target.value = "";
                if (files.length > 0) images.add(files);
              }}
            />
            <Button
              variant="outline"
              className="size-20 flex-col gap-1.5 rounded-lg border-dashed text-xs"
              disabled={disabled}
              onClick={() => input.current?.click()}
            >
              <ImagePlus /> Thêm ảnh
            </Button>
          </>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        Chọn mẫu trong chat thì chữ và ảnh vào ô soạn để xem lại, chưa gửi. Khách nhận ảnh trước, chữ sau.
      </p>
      {problems.map((p) => (
        <p key={p} role="alert" className="text-xs text-destructive">
          {p}
        </p>
      ))}
    </div>
  );
}
