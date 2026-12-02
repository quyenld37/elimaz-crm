// Băng trạng thái tài khoản kênh trên đầu danh sách (mockup inbox.html trạng thái C; HV08; HT15 phía màn hình), từ
// listChannelAccounts (tải lại theo báo hiệu channel.status):
// - status degraded: "Page {tên} mất kết nối, cần quản trị kết nối lại." kèm lý do theo statusReason (Task 149, 150);
// - còn kết nối mà sendMode read_only: "Page {tên} đang ở chế độ chỉ xem." (CRM không gửi gì ra ngoài).
// - từ 2 tài khoản cùng tình trạng trở lên: gom MỘT băng "N tài khoản mất kết nối" / "N tài khoản đang ở chế độ chỉ xem"
//   kèm nút "Xem danh sách" (mở ra đủ tên, lý do từng tài khoản), để 390 px không xếp kín màn (Task 662).
// Tài khoản quản trị đã ngắt (disconnected) không có băng. Nút sang Kênh kết nối chỉ hiện khi có channel.manage.
import { useState } from "react";
import type { ChannelAccount } from "../../api";
import { accountNoun, channelName, degradedReason } from "./inboxRules";
import { Button } from "../../ui";

export const CHANNELS_PATH = "/settings/channels";

export interface ChannelBannersProps {
  accounts: readonly ChannelAccount[];
  /** Người xem có channel.manage (mở được màn Kênh kết nối). */
  canManage: boolean;
}

/** Từ ngần này tài khoản cùng tình trạng thì gom một băng. */
export const GROUP_FROM = 2;

function GroupedBanner({
  tone,
  title,
  accounts,
  line,
  action,
}: {
  tone: "err" | "info";
  title: string;
  accounts: readonly ChannelAccount[];
  line: (a: ChannelAccount) => string;
  action: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`bnr bnr-${tone} bnr-group`} role="status">
      <b>{title}</b>
      <span className="grow" />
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
      {action && <Button to={CHANNELS_PATH}>Mở Kênh kết nối</Button>}
      {open && (
        <ul className="bnr-list">
          {accounts.map((a) => (
            <li key={a.id}>
              <b>{`${accountNoun(a)} ${a.name}`}</b>
              {` ${line(a)}`}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ChannelBanners({ accounts, canManage }: ChannelBannersProps) {
  const broken = accounts.filter((a) => a.status === "degraded");
  const readOnly = accounts.filter((a) => a.status === "active" && a.sendMode === "read_only");
  if (broken.length === 0 && readOnly.length === 0) return null;
  return (
    <>
      {broken.length >= GROUP_FROM ? (
        <GroupedBanner
          tone="err"
          title={`${String(broken.length)} tài khoản mất kết nối, cần quản trị kết nối lại.`}
          accounts={broken}
          line={(a) => `${degradedReason(a)} CRM chưa gửi được gì ra ${channelName(a)} cho tới khi kết nối lại.`}
          action={canManage}
        />
      ) : (
        broken.map((a) => (
          <div key={a.id} className="bnr bnr-err" role="status">
            <b>{`${accountNoun(a)} ${a.name} mất kết nối, cần quản trị kết nối lại.`}</b>
            <span className="grow">
              {`${degradedReason(a)} CRM chưa gửi được gì ra ${channelName(a)} cho tới khi kết nối lại.`}
            </span>
            {canManage && <Button to={CHANNELS_PATH}>Mở Kênh kết nối</Button>}
          </div>
        ))
      )}
      {readOnly.length >= GROUP_FROM ? (
        <GroupedBanner
          tone="info"
          title={`${String(readOnly.length)} tài khoản đang ở chế độ chỉ xem.`}
          accounts={readOnly}
          line={(a) =>
            `CRM nhận tin và comment nhưng chưa gửi gì ra ${channelName(a)}. Quản trị bật gửi ở Kênh kết nối.`
          }
          action={false}
        />
      ) : (
        readOnly.map((a) => (
          <div key={a.id} className="bnr bnr-info" role="status">
            <span className="grow">
              <b>{`${accountNoun(a)} ${a.name} đang ở chế độ chỉ xem.`}</b>
              {` CRM nhận tin và comment nhưng chưa gửi gì ra ${channelName(a)}. Quản trị bật gửi ở Kênh kết nối.`}
            </span>
          </div>
        ))
      )}
    </>
  );
}
