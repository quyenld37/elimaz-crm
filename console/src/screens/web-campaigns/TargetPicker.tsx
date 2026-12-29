// Chọn sản phẩm hoặc danh mục cho chiến dịch: ô tìm, dưới là các mục đã chọn.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import type { CampaignTarget } from "../../api";
import { errorMessage } from "../../app/errors";
import { Button } from "@/components/ui/button";
import { Suggest, formatCount, useDebounced } from "../../shared/khung";
import { targetsQuery } from "./campaignApi";
import { TARGET_MAX } from "./campaignRules";

const subText = (t: CampaignTarget) =>
  [t.code, t.modelCount === undefined ? "" : `${formatCount(t.modelCount)} sản phẩm`]
    .filter((x) => x !== "")
    .join(" · ");

export function TargetPicker({
  id,
  kind,
  picked,
  disabled,
  invalid,
  onChange,
}: {
  id: string;
  kind: "product" | "category";
  picked: readonly CampaignTarget[];
  disabled: boolean;
  invalid: boolean;
  onChange: (t: readonly CampaignTarget[]) => void;
}) {
  const [text, setText] = useState("");
  const q = useDebounced(text.trim());
  const found = useQuery(targetsQuery(kind, q, 50));
  const what = kind === "product" ? "sản phẩm" : "danh mục";
  const has = (t: CampaignTarget) => picked.some((x) => x.id === t.id);
  const full = picked.length >= TARGET_MAX;
  return (
    <div className="flex flex-col gap-2">
      <Suggest
        id={id}
        aria-label={`Tìm ${what}`}
        aria-invalid={invalid}
        look="search"
        placeholder={full ? `Đã chọn đủ ${String(TARGET_MAX)} mục` : `Tìm ${what} theo tên hoặc mã`}
        disabled={disabled || full}
        value={text}
        onValue={setText}
        items={found.isError ? [] : found.data?.items}
        loading={found.isFetching}
        empty={found.isError ? errorMessage(found.error) : `Không có ${what} nào khớp`}
        itemKey={(t) => t.id}
        disabledItem={has}
        render={(t) => (
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2">{t.name}</span>
            <span className="block text-xs text-foreground-mid">
              {subText(t)}
              {has(t) && " · đã chọn"}
            </span>
          </span>
        )}
        onPick={(t) => {
          onChange([...picked, t]);
          setText("");
        }}
      />
      {picked.length > 0 && (
        <ul className="max-h-72 divide-y overflow-y-auto rounded-lg border">
          {picked.map((t) => (
            <li key={t.id} className="flex items-center gap-2 py-1.5 pr-1.5 pl-3">
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2">{t.name}</span>
                <span className="block text-xs text-foreground-mid tabular-nums">{subText(t)}</span>
              </span>
              <Button
                variant="ghost"
                size="icon-lg"
                className="shrink-0 max-md:size-11"
                aria-label={`Bỏ ${t.name}`}
                disabled={disabled}
                onClick={() => {
                  onChange(picked.filter((x) => x.id !== t.id));
                }}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
