// Xem một khách (plan docs/plan/khach-hang.md việc 2): khung to trên danh sách, mở bằng ?khach=<id>&the=<tab>. Tab theo
// Nhanh: Thông tin, Lịch sử mua hàng; chăm sóc, bảo hành, lịch sử sửa đang khóa.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { ChevronDown, Lock, Pencil, Phone, Plus, Trash2, X } from "lucide-react";
import { getCustomer, type Customer } from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { oftenReturns } from "../../shared/CustomerBar";
import { newOrderLink } from "../../shared/newOrder";
import {
  EmptyBlock,
  ErrorBlock,
  FullDialog,
  LockedItem,
  StatusBadge,
  TEXT_LATER,
  displayPhone,
  usePerms,
} from "../../shared/khung";
import { DeleteCustomer } from "./DeleteCustomer";
import { DetailInfo, phonesOf } from "./DetailInfo";
import { DetailPurchases } from "./DetailPurchases";
import { patchParams } from "./detailParams";

export function CustomerDetail({
  id,
  onClose,
  onEdit,
}: {
  id: string;
  onClose: () => void;
  onEdit: (id: string) => void;
}) {
  const [sp, setSp] = useSearchParams();
  const q = useQuery({
    queryKey: queryKey("customer.changed", "detail", id),
    meta: { realtimeEntity: id },
    queryFn: () => unwrap(getCustomer({ path: { id } })),
  });
  // Khách đã gộp: máy chủ trả hồ sơ gốc; đổi đường link sang gốc.
  const root = q.data?.id;
  const [deleting, setDeleting] = useState(false);
  useEffect(() => {
    if (root !== undefined && root !== id) setSp((prev) => patchParams(prev, { khach: root }), { replace: true });
  }, [root, id, setSp]);

  return (
    <FullDialog title="Chi tiết khách" text="Thông tin và lịch sử mua của một khách" onClose={onClose}>
      {q.data !== undefined ? (
        <View
          key={q.data.id}
          c={q.data}
          tab={sp.get("the") === "mua" ? "mua" : "tin"}
          onTab={(tab) => {
            setSp((prev) => patchParams(prev, { the: tab === "mua" ? "mua" : "" }), { replace: true });
          }}
          onClose={onClose}
          onEdit={onEdit}
          onDelete={() => {
            setDeleting(true);
          }}
        />
      ) : (
        <>
          <TopBar onClose={onClose} />
          <div className="mx-auto w-full max-w-7xl p-4 md:p-6">
            {q.error instanceof ApiError && q.error.status === 404 ? (
              <EmptyBlock
                title="Không tìm thấy khách"
                text="Khách không còn hoặc đường link sai."
                action={
                  <Button variant="outline" onClick={onClose}>
                    Về danh sách
                  </Button>
                }
              />
            ) : q.isError ? (
              <ErrorBlock error={q.error} what="khách này" onRetry={() => void q.refetch()} />
            ) : (
              <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]" role="status" aria-label="Đang tải">
                <div className="flex flex-col gap-6">
                  <Skeleton className="h-40 rounded-xl" />
                  <Skeleton className="h-64 rounded-xl" />
                </div>
                <Skeleton className="h-80 rounded-xl" />
              </div>
            )}
          </div>
        </>
      )}
      {deleting && (
        <DeleteCustomer
          id={id}
          onDone={onClose}
          onClose={() => {
            setDeleting(false);
          }}
        />
      )}
    </FullDialog>
  );
}

function TopBar({ onClose, children }: { onClose: () => void; children?: ReactNode }) {
  return (
    <div className="flex shrink-0 items-start gap-2 bg-background px-4 py-2.5 md:items-center md:px-6">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">{children}</div>
      <Button variant="ghost" size="icon-lg" aria-label="Đóng" onClick={onClose}>
        <X />
      </Button>
    </div>
  );
}

const TAB =
  "flex-none gap-1.5 px-3 after:bg-primary group-data-horizontal/tabs:after:bottom-[-2px] data-active:text-primary-strong";

function View({
  c,
  tab,
  onTab,
  onClose,
  onEdit,
  onDelete,
}: {
  c: Customer;
  tab: "tin" | "mua";
  onTab: (tab: string) => void;
  onClose: () => void;
  onEdit: (id: string) => void;
  onDelete: () => void;
}) {
  const { can } = usePerms();
  const phones = phonesOf(c);
  const deleted = c.deletedAt !== undefined;
  // Lịch sử mua cần cả quyền xem đơn.
  const seeOrders = can("order.read");
  const shown = seeOrders ? tab : "tin";
  const create = can("order.create") && !deleted && (
    <Button asChild size="lg" className="h-10 max-md:h-11 max-md:flex-1">
      <Link {...newOrderLink(c.id)}>
        <Plus /> Tạo đơn
      </Link>
    </Button>
  );
  const edit = can("customer.write") && !deleted && (
    <Button
      variant="outline"
      size="lg"
      className="h-10 max-md:h-11"
      onClick={() => {
        onEdit(c.id);
      }}
    >
      <Pencil /> Sửa
    </Button>
  );
  const more = (
    <Actions phones={phones} can={can} onDelete={can("customer.write") && !deleted ? onDelete : undefined} />
  );
  return (
    <>
      <TopBar onClose={onClose}>
        <h2 className="max-w-full truncate text-2xl font-bold tracking-tight">{c.fullName}</h2>
        <span className="text-xs text-muted-foreground tabular-nums">{c.code}</span>
        {phones.map((p) => (
          <a
            key={p}
            href={`tel:${p}`}
            className="font-medium text-primary-strong tabular-nums hover:underline max-md:py-1"
          >
            {displayPhone(p)}
          </a>
        ))}
        {oftenReturns(c.stats) && <StatusBadge hue="orange">Hay hoàn hàng</StatusBadge>}
        {deleted && <StatusBadge hue="gray">Đã xóa</StatusBadge>}
        <span className="ml-auto flex gap-2 max-md:hidden">
          {more}
          {edit}
          {create}
        </span>
      </TopBar>
      <Tabs value={shown} onValueChange={onTab}>
        <div className="no-scrollbar shrink-0 overflow-x-auto border-b bg-background">
          <TabsList
            variant="line"
            aria-label="Phần của khách"
            className="h-11 min-w-max justify-start px-2 group-data-horizontal/tabs:h-11 md:px-4"
          >
            <TabsTrigger value="tin" className={TAB}>
              Thông tin
            </TabsTrigger>
            {seeOrders && (
              <TabsTrigger value="mua" className={TAB}>
                Lịch sử mua hàng
              </TabsTrigger>
            )}
            {["Lịch sử chăm sóc", "Bảo hành", "Lịch sử sửa"].map((t) => (
              <TabsTrigger key={t} value={t} disabled className={TAB}>
                {t} <Lock aria-label="Đang khóa, sẽ làm sau" className="size-3.5" />
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
      </Tabs>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-7xl p-4 md:p-6">
          {shown === "tin" ? <DetailInfo c={c} /> : <DetailPurchases c={c} />}
        </div>
      </div>
      <div className="flex shrink-0 gap-2 border-t bg-background p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:hidden">
        {more}
        {edit}
        {create}
      </div>
    </>
  );
}

/** Thao tác theo Nhanh: gọi điện, xóa làm được, còn lại đang khóa. */
function Actions({
  phones,
  can,
  onDelete,
}: {
  phones: readonly string[];
  can: (perm: string) => boolean;
  /** Không có: thiếu quyền hay khách đã xóa. */
  onDelete: (() => void) | undefined;
}) {
  const locked = [
    ...(can("customer.write")
      ? [
          "Tạo tài khoản",
          "Tính lại điểm",
          "Tặng/trừ điểm",
          "Tặng/trừ tiền tích lũy",
          "Nhắn tin",
          "Gửi email",
          "Nhận cuộc gọi",
        ]
      : []),
    ...(can("customer.merge") ? ["Gộp khách"] : []),
  ];
  if (phones.length === 0 && locked.length === 0 && onDelete === undefined) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="lg" className="h-10 max-md:h-11">
          Thao tác <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        {phones.map((p) => (
          <DropdownMenuItem key={p} asChild className="py-1.5">
            <a href={`tel:${p}`}>
              <Phone /> Gọi {displayPhone(p)}
            </a>
          </DropdownMenuItem>
        ))}
        {onDelete !== undefined && (
          <DropdownMenuItem variant="destructive" className="py-1.5" onSelect={onDelete}>
            <Trash2 /> Xóa
          </DropdownMenuItem>
        )}
        {locked.map((t) => (
          <LockedItem key={t} text={t} />
        ))}
        {locked.length > 0 && <DropdownMenuLabel className="font-normal">{TEXT_LATER}</DropdownMenuLabel>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
