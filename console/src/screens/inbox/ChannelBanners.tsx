// Băng trạng thái tài khoản kênh trên đầu Hộp chat (mockup ux-0312 hop-chat-so-sanh C-a, C-b; HV08; HT15 phía màn hình), từ
// listChannelAccounts (tải lại theo báo hiệu channel.status). Mỗi thứ nói một lần, một dòng:
// - status degraded: MỘT băng "Page {tên} mất kết nối. Chưa gửi được gì ra Facebook." kèm nút "Kết nối lại" (chỉ khi có
//   channel.manage); lý do chi tiết (statusReason) nằm ở title của băng và ở danh sách, điện thoại chỉ còn tên Page + nút;
// - từ 2 tài khoản mất kết nối: gom MỘT băng "N tài khoản mất kết nối." kèm "Xem danh sách" (mở ra đủ tên, lý do);
// - chế độ chỉ xem KHÔNG có băng: câu "chỉ xem" chỉ nói một lần, ở ô soạn của hội thoại thuộc Page đó (C-a).
// Tài khoản quản trị đã ngắt (disconnected) không có băng.
import { useState, type ReactNode } from "react";
import type { ChannelAccount } from "../../api";
import { accountNoun, channelName, degradedReason } from "./inboxRules";
import { Button, Notice, Tip } from "../../ui";

export const CHANNELS_PATH = "/settings/channels";

export interface ChannelBannersProps {
  accounts: readonly ChannelAccount[];
  /** Người xem có channel.manage (mở được màn Kênh kết nối). */
  canManage: boolean;
}

/** Từ ngần này tài khoản cùng tình trạng thì gom một băng. */
export const GROUP_FROM = 2;

const brokenLine = (a: ChannelAccount) => `${degradedReason(a)} Chưa gửi được gì ra ${channelName(a)}.`;

/** Băng MỘT dòng theo Notice (viền, nền theo tông, biểu tượng đầu dòng); nút "Kết nối lại" ở cuối dòng. */
function Bar({
  title,
  text,
  reason,
  action,
  extra,
  list,
}: {
  title: string;
  /** Câu phụ sau tiêu đề; điện thoại ẩn (chỉ còn tên Page + nút). */
  text?: string;
  /** Lý do đầy đủ, hiện khi rê chuột / đọc bằng trình đọc màn hình. */
  reason?: string;
  action: boolean;
  extra?: ReactNode;
  list?: ReactNode;
}) {
  return (
    <div className="chb">
      <Notice tone="err">
        <div className="chb-row">
          <Tip text={reason}>
            <span className="chb-t">
              <b>{title}</b>
              {text !== undefined && <span className="chb-more">{` ${text}`}</span>}
            </span>
          </Tip>
          {(extra !== undefined || action) && (
            <span className="chb-acts">
              {extra}
              {action && (
                <Button size="sm" to={CHANNELS_PATH}>
                  Kết nối lại
                </Button>
              )}
            </span>
          )}
        </div>
        {list}
      </Notice>
    </div>
  );
}

function GroupedBanner({ accounts, action }: { accounts: readonly ChannelAccount[]; action: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <Bar
      title={`${String(accounts.length)} tài khoản mất kết nối.`}
      action={action}
      extra={
        <Button
          size="sm"
          variant="text"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
          }}
        >
          {open ? "Ẩn danh sách" : "Xem danh sách"}
        </Button>
      }
      list={
        open && (
          <ul className="chb-list">
            {accounts.map((a) => (
              <li key={a.id}>
                <b>{`${accountNoun(a)} ${a.name}`}</b>
                {` ${brokenLine(a)}`}
              </li>
            ))}
          </ul>
        )
      }
    />
  );
}

export function ChannelBanners({ accounts, canManage }: ChannelBannersProps) {
  const broken = accounts.filter((a) => a.status === "degraded");
  if (broken.length === 0) return null;
  const [first] = broken;
  if (broken.length >= GROUP_FROM || first === undefined) return <GroupedBanner accounts={broken} action={canManage} />;
  return (
    <Bar
      title={`${accountNoun(first)} ${first.name} mất kết nối.`}
      text={`Chưa gửi được gì ra ${channelName(first)}.`}
      reason={brokenLine(first)}
      action={canManage}
    />
  );
}
