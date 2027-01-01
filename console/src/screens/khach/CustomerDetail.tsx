// Xem một khách (plan docs/plan/khach-hang.md việc 2): khung to trên danh sách, mở bằng ?khach=<id>&the=<tab>. Tab theo
// Nhanh: Thông tin, Lịch sử mua hàng; chăm sóc, bảo hành, lịch sử sửa đang khóa.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router";
import { ChevronDown, Coins, Pencil, Phone, Plus, Trash2 } from "lucide-react";
import { type Customer } from "../../api";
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
  FullDialog,
  LockedItem,
  LockedTabs,
  StatusBadge,
  TEXT_LATER,
  displayPhone,
  usePerms,
  PERM,
  patchParams,
  DialogBar,
  DialogPending,
  useTabInView,
} from "../../shared/khung";
import { PERM_POINTS_ADJUST, loyaltyOf } from "../../shared/loyalty";
import { isMasked } from "../../shared/phone";
import { AdjustPoints } from "./AdjustPoints";
import { CareFlags, CustomerCare } from "./cham-soc/CustomerCare";
import { customerQuery } from "./customerQuery";
import { DeleteCustomer } from "./DeleteCustomer";
import { DetailInfo, phonesOf } from "./DetailInfo";
import { DetailPoints } from "./DetailPoints";
import { DetailPurchases } from "./DetailPurchases";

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
  // Giữ dấu "mở từ danh sách" khi đổi tham số, để đóng vẫn lùi về đúng chỗ.
  const from: unknown = useLocation().state;
  const q = useQuery(customerQuery(id));
  // Khách đã gộp: máy chủ trả hồ sơ gốc; đổi đường link sang gốc.
  const root = q.data?.id;
  const [deleting, setDeleting] = useState(false);
  useEffect(() => {
    if (root !== undefined && root !== id)
      setSp((prev) => patchParams(prev, { khach: root }), { replace: true, state: from });
  }, [root, id, setSp, from]);

  return (
    <FullDialog title="Chi tiết khách" text="Thông tin và lịch sử mua của một khách" onClose={onClose}>
      {q.data !== undefined ? (
        <View
          key={q.data.id}
          c={q.data}
          tab={TAB_KEYS.find((t) => t === sp.get("the")) ?? "tin"}
          onTab={(tab) => {
            setSp((prev) => patchParams(prev, { the: tab === "tin" ? "" : tab }), { replace: true, state: from });
          }}
          onClose={onClose}
          onEdit={onEdit}
          onDelete={() => {
            setDeleting(true);
          }}
        />
      ) : (
        <>
          <DialogBar className="items-start md:items-center" onClose={onClose} />
          <DialogPending
            q={q}
            what="khách này"
            missing={{ title: "Không tìm thấy khách", text: "Khách không còn hoặc đường link sai." }}
            onClose={onClose}
          >
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]" role="status" aria-label="Đang tải">
              <div className="flex flex-col gap-6">
                <Skeleton className="h-40 rounded-xl" />
                <Skeleton className="h-64 rounded-xl" />
              </div>
              <Skeleton className="h-80 rounded-xl" />
            </div>
          </DialogPending>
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

const TAB_KEYS = ["tin", "mua", "diem", "cham-soc"] as const;
type TabKey = (typeof TAB_KEYS)[number];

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
  tab: TabKey;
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
  const seeCare = can("customer.care.read");
  const shown = (tab === "mua" && !seeOrders) || (tab === "cham-soc" && !seeCare) ? "tin" : tab;
  const bar = useTabInView(shown);
  const [adjusting, setAdjusting] = useState(false);
  const create = can("order.create") && !deleted && (
    <Button asChild size="lg" className="h-10 max-md:h-11 max-md:flex-1">
      <Link {...newOrderLink(c.id)}>
        <Plus /> Tạo đơn
      </Link>
    </Button>
  );
  const edit = can(PERM.customerUpdate) && !deleted && (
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
    <Actions
      phones={phones.filter((p) => !isMasked(p))}
      can={can}
      onDelete={can(PERM.customerDelete) && !deleted ? onDelete : undefined}
      onAdjust={
        can(PERM_POINTS_ADJUST) && !deleted
          ? () => {
              setAdjusting(true);
            }
          : undefined
      }
    />
  );
  return (
    <>
      <DialogBar className="items-start md:items-center" onClose={onClose}>
        <h2 className="max-w-full truncate text-2xl font-bold tracking-tight">{c.fullName}</h2>
        <span className="text-xs text-muted-foreground tabular-nums">{c.code}</span>
        {phones.map((p) =>
          isMasked(p) ? (
            <span key={p} className="font-medium tabular-nums">
              {displayPhone(p)}
            </span>
          ) : (
            <a
              key={p}
              href={`tel:${p}`}
              className="font-medium text-primary-strong tabular-nums hover:underline max-md:py-1"
            >
              {displayPhone(p)}
            </a>
          ),
        )}
        {oftenReturns(c.stats) && <StatusBadge hue="orange">Hay hoàn hàng</StatusBadge>}
        {seeCare && <CareFlags customerId={c.id} />}
        {deleted && <StatusBadge hue="gray">Đã xóa</StatusBadge>}
        <span className="ml-auto flex gap-2 max-md:hidden">
          {more}
          {edit}
          {create}
        </span>
      </DialogBar>
      <Tabs value={shown} onValueChange={onTab}>
        <div ref={bar} className="no-scrollbar shrink-0 overflow-x-auto border-b bg-background">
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
            <TabsTrigger value="diem" className={TAB}>
              Sổ điểm
            </TabsTrigger>
            {seeCare && (
              <TabsTrigger value="cham-soc" className={TAB}>
                Lịch sử chăm sóc
              </TabsTrigger>
            )}
            <LockedTabs items={["Bảo hành", "Lịch sử sửa"]} className={TAB} />
          </TabsList>
        </div>
      </Tabs>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-7xl p-4 md:p-6">
          {shown === "tin" ? (
            <DetailInfo c={c} />
          ) : shown === "mua" ? (
            <DetailPurchases c={c} />
          ) : shown === "diem" ? (
            <DetailPoints c={c} />
          ) : (
            <CustomerCare c={c} />
          )}
        </div>
      </div>
      <div className="flex shrink-0 gap-2 border-t bg-background p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:hidden">
        {more}
        {edit}
        {create}
      </div>
      {adjusting && (
        <AdjustPoints
          customer={c}
          balance={loyaltyOf(c).points}
          onClose={() => {
            setAdjusting(false);
          }}
        />
      )}
    </>
  );
}

/** Thao tác theo Nhanh: gọi điện, xóa làm được, còn lại đang khóa. */
function Actions({
  phones,
  can,
  onDelete,
  onAdjust,
}: {
  phones: readonly string[];
  can: (perm: string) => boolean;
  /** Không có: thiếu quyền tặng, trừ điểm hay khách đã xóa. */
  onAdjust: (() => void) | undefined;
  /** Không có: thiếu quyền hay khách đã xóa. */
  onDelete: (() => void) | undefined;
}) {
  const locked = [
    ...(can(PERM.customerUpdate)
      ? ["Tạo tài khoản", "Tính lại điểm", "Tặng/trừ tiền tích lũy", "Nhắn tin", "Gửi email", "Nhận cuộc gọi"]
      : []),
    ...(can(PERM.customerMerge) ? ["Gộp khách"] : []),
  ];
  if (phones.length === 0 && locked.length === 0 && onDelete === undefined && onAdjust === undefined) return null;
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
        {onAdjust !== undefined && (
          <DropdownMenuItem className="py-1.5" onSelect={onAdjust}>
            <Coins /> Tặng/trừ điểm
          </DropdownMenuItem>
        )}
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
