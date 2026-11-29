// Ảnh đại diện Page (Task 563, HV3; trường pictureUrl của Task 561). Ảnh là địa chỉ của Meta, có hạn vài tuần: ảnh lỗi
// hoặc không có thì vẽ chữ viết tắt tên Page (Avatar của src/ui).
import { useState } from "react";
import { Avatar } from "../../ui";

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

export function PageAvatar({ name, url }: { name: string; url?: string | undefined }) {
  if (url === undefined || url === "") return <Avatar name={name} />;
  // key theo địa chỉ: đổi ảnh thì thử tải lại từ đầu.
  return <Loaded key={url} name={name} url={url} />;
}
