// Ảnh đại diện Page (Task 563, HV3; trường pictureUrl của Task 561). Ảnh là địa chỉ của Meta, có hạn vài tuần: ảnh lỗi
// hoặc không có thì vẽ chữ viết tắt tên Page (Avatar của src/ui).
import { useState } from "react";
import { Avatar, Tip } from "../../ui";

function Loaded({ name, url }: { name: string; url: string }) {
  const [broken, setBroken] = useState(false);
  if (broken) return <Avatar name={name} />;
  return (
    <img
      className="pg-av"
      src={url}
      alt={name}
      width={40}
      height={40}
      referrerPolicy="no-referrer"
      onError={() => {
        setBroken(true);
      }}
    />
  );
}

function Picture({ name, url }: { name: string; url?: string | undefined }) {
  if (url === undefined || url === "") return <Avatar name={name} />;
  // key theo địa chỉ: đổi ảnh thì thử tải lại từ đầu.
  return <Loaded key={url} name={name} url={url} />;
}

/** Huy hiệu chữ của kênh trên ảnh (mockup zalo-0412 mục 3): Zalo "Z", Facebook "f". */
const BADGE: Readonly<Record<string, { text: string; label: string }>> = {
  zalo: { text: "Z", label: "Zalo" },
  facebook: { text: "f", label: "Facebook" },
};

/** Ảnh tài khoản kênh kèm huy hiệu chữ của kênh ở góc (khi biết kênh). */
export function PageAvatar({ name, url, channel }: { name: string; url?: string | undefined; channel?: string }) {
  const b = channel === undefined ? undefined : BADGE[channel];
  if (b === undefined) return <Picture name={name} url={url} />;
  return (
    <span className="pg-av-wrap">
      <Picture name={name} url={url} />
      <Tip text={b.label}>
        <span className="pg-ch" role="img" aria-label={b.label}>
          {b.text}
        </span>
      </Tip>
    </span>
  );
}
