// Ảnh của banner: ảnh đã lưu lấy từ danh sách máy chủ; ảnh vừa chọn hiện ngay bằng tệp trên máy trong lúc tải lên.
// Trong bản nháp, ảnh đang tải mang mã tạm "tai:<khóa>"; `ready` đổi sang mã tệp thật trước khi gửi.
import { useEffect, useRef, useState } from "react";
import type { HomeBanner, HomeBannerImage } from "../../../api";
import { rejectText } from "../../../shared/uploadRules";
import { useUploads } from "../../../shared/useUpload";
import { checkImage, type ImageState, type Slot } from "./bannerRules";

const TEMP = "tai:";
const FIELD = { desktop: "imageDesktop", mobile: "imageMobile" } as const;

interface Local {
  url: string;
  width: number;
  height: number;
}
export interface ShownImage extends ImageState {
  url?: string | undefined;
  width?: number | undefined;
  height?: number | undefined;
}

const measure = (url: string) =>
  new Promise<{ width: number; height: number } | undefined>((resolve) => {
    const img = new Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => {
      resolve(undefined);
    };
    img.src = url;
  });

export function useBannerImages(saved: readonly HomeBannerImage[]) {
  const uploads = useUploads({ purpose: "web_banner" });
  const [local, setLocal] = useState<Readonly<Record<string, Local>>>({});
  const urls = useRef<string[]>([]);
  useEffect(() => {
    const made = urls.current;
    return () => {
      made.forEach((u) => {
        URL.revokeObjectURL(u);
      });
    };
  }, []);

  /** Kiểm và bắt đầu tải; trả mã tạm để đặt vào banner, hoặc câu lỗi. */
  const add = async (file: File): Promise<{ id: string } | { error: string }> => {
    const url = URL.createObjectURL(file);
    urls.current.push(url);
    const size = await measure(url);
    const error = checkImage(file, size?.width);
    const key = error === null ? uploads.add([file])[0] : undefined;
    if (size === undefined || key === undefined) return { error: error ?? "Chưa tải được ảnh, chọn lại" };
    setLocal((xs) => ({ ...xs, [key]: { url, ...size } }));
    return { id: TEMP + key };
  };

  const image = (b: HomeBanner, slot: Slot): ShownImage | null => {
    const id = b[FIELD[slot]];
    if (id === undefined || id === "") return null;
    const up = uploads.items.find((u) => TEMP + u.key === id || u.fileId === id);
    const mine = up === undefined ? undefined : local[up.key];
    const file = saved.find((f) => f.fileId === id);
    if (file?.status === "ready" && !file.deleted)
      return { phase: "ready", url: file.desktopSmall ?? file.desktop, width: file.width, height: file.height };
    if (file?.status === "rejected") return { phase: "rejected", message: rejectText(file.rejectReason) };
    if (up !== undefined) {
      if (up.phase === "failed") return { phase: "rejected", message: up.message ?? rejectText(undefined), ...mine };
      const phase = up.phase === "uploading" ? "uploading" : up.phase === "processing" ? "processing" : "ready";
      return { phase, ...mine };
    }
    if (file === undefined || file.deleted || file.status === "lost" || file.status === "missing")
      return { phase: "missing" };
    return { phase: "processing" };
  };

  /** Banner với mã tệp thật; ảnh chưa tải xong thì ô ảnh để trống. */
  const ready = (b: HomeBanner): HomeBanner => {
    const { imageDesktop, imageMobile, ...rest } = b;
    const real = (id: string | undefined) =>
      id?.startsWith(TEMP) === true
        ? uploads.items.find((u) => TEMP + u.key === id && u.phase !== "uploading" && u.phase !== "failed")?.fileId
        : id;
    const [d, m] = [real(imageDesktop), real(imageMobile)];
    return {
      ...rest,
      ...(d === undefined ? {} : { imageDesktop: d }),
      ...(m === undefined ? {} : { imageMobile: m }),
    };
  };

  return { add, image, ready };
}
export type BannerImages = ReturnType<typeof useBannerImages>;
