// Ô chọn nền tảng ở đầu danh sách hội thoại (mockup ux-1612): Tất cả + các nền tảng shop đã nối, kèm số tin chưa đọc;
// nút "Đặt làm mặc định" khi đang xem nền tảng khác nền tảng mặc định.
import type { ChannelAccount, ConversationPageCount } from "../../api";
import { Button, Select } from "../../ui";
import { PLATFORM_LABEL, pagesOf, platformsOf, type PlatformChoice } from "./platform";

export interface PlatformSelectProps {
  accounts: readonly ChannelAccount[];
  counts?: readonly ConversationPageCount[];
  value: PlatformChoice;
  defaultValue: PlatformChoice;
  onChange: (p: PlatformChoice) => void;
  onMakeDefault: (p: PlatformChoice) => void;
}

export function PlatformSelect({
  accounts,
  counts,
  value,
  defaultValue,
  onChange,
  onMakeDefault,
}: PlatformSelectProps) {
  const unread = (p: PlatformChoice) => {
    const ids = new Set(pagesOf(accounts, p));
    return (counts ?? []).filter((c) => ids.has(c.pageId)).reduce((n, c) => n + c.unread, 0);
  };
  const choices: PlatformChoice[] = ["all", ...platformsOf(accounts)];
  if (!choices.includes(value)) choices.push(value);
  const label = (p: PlatformChoice) => {
    const n = unread(p);
    const parts = [PLATFORM_LABEL[p]];
    if (n > 0) parts.push(`${n > 99 ? "99+" : String(n)} chưa đọc`);
    if (p === defaultValue) parts.push("mặc định");
    return parts.join(" · ");
  };
  return (
    <div className="platform-sel">
      <Select
        label="Nền tảng"
        hideLabel
        value={value}
        options={choices.map((p) => ({ value: p, label: label(p) }))}
        onChange={(v) => {
          const p = choices.find((c) => c === v);
          if (p !== undefined) onChange(p);
        }}
      />
      {value !== defaultValue && (
        <Button
          size="sm"
          variant="text"
          onClick={() => {
            onMakeDefault(value);
          }}
        >
          Đặt làm mặc định
        </Button>
      )}
    </div>
  );
}
