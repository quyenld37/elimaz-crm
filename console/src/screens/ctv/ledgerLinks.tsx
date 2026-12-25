// Mã đơn bấm xem đơn ngay trên màn (?don=…, khung Peek của màn Đơn); mã CTV bấm mở hồ sơ (?ctv=…).
import { useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { cn } from "cn";
import { patchParams, usePerms } from "../../shared/khung";

const LINK = "h-auto max-w-full justify-start p-0 font-semibold text-primary-strong";

export function OrderLink({ id, code }: { id: string; code: string }) {
  const [, setSp] = useSearchParams();
  const { can } = usePerms();
  if (!can("order.read")) return <span className="font-semibold tabular-nums">{code}</span>;
  return (
    <Button
      variant="link"
      className={cn(LINK, "tabular-nums")}
      onClick={() => {
        setSp((prev) => patchParams(prev, { don: id, tab: "" }), { replace: true });
      }}
    >
      {code}
    </Button>
  );
}

export function CtvLink({ id, name, code }: { id: string; name: string; code: string }) {
  const [, setSp] = useSearchParams();
  return (
    <div className="min-w-0">
      <Button
        variant="link"
        className={cn(LINK, "text-foreground")}
        onClick={() => {
          setSp((prev) => patchParams(prev, { ctv: id, the: "" }), { replace: true });
        }}
      >
        <span className="min-w-0 text-left break-words whitespace-normal">{name}</span>
      </Button>
      <div className="text-xs text-foreground-mid tabular-nums">{code}</div>
    </div>
  );
}
