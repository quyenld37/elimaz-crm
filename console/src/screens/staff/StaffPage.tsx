// Cài đặt → Nhân viên (/nhan-vien): 6 tab như Nhanh, tab nằm trên đường link. Mỗi tab một khóa quyền; thêm nội dung tab
// sau chỉ cần thêm vào CONTENT.
import { useEffect, useRef, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import { Lock, UserPlus } from "lucide-react";
import { Card } from "@/components/ui/card";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  CreateMenu,
  LoadingLines,
  LockedItem,
  NoAccess,
  PageHeader,
  PERM,
  useDialogLink,
  useLeaveBlock,
  useLeaveGuard,
  usePerms,
} from "../../shared/khung";
import { RoleMatrix } from "./RoleMatrix";
import { StaffPermissionsTab } from "./StaffPermissionsTab";
import { STAFF_OPENERS, TEXT_NEEDS_PASSWORD_LOGIN } from "./staffFormRules";
import { StaffTable } from "./StaffTable";
import { useMatrixWrites } from "./useMatrixWrites";
import { ViewLimitsTab } from "./ViewLimitsTab";

const TABS = [
  { key: "nhan-vien", label: "Nhân viên", need: PERM.staffManage },
  { key: "phong-ban", label: "Phòng ban", need: PERM.staffManage, locked: true },
  { key: "phan-quyen", label: "Phân quyền", need: PERM.roleManage },
  { key: "phan-quyen-nhom", label: "Phân quyền nhóm", need: PERM.roleManage },
  { key: "xem-du-lieu", label: "Phân quyền xem dữ liệu", need: PERM.viewLimitManage },
  { key: "log-profile", label: "Log profile", need: PERM.staffManage, locked: true },
] as const;
type TabKey = (typeof TABS)[number]["key"];

const CONTENT: Readonly<Record<Exclude<TabKey, "phan-quyen-nhom">, ReactNode>> = {
  "nhan-vien": <StaffTable />,
  "phong-ban": null,
  "phan-quyen": <StaffPermissionsTab />,
  "xem-du-lieu": <ViewLimitsTab />,
  "log-profile": null,
};

export function StaffPage() {
  const [sp, setSp] = useSearchParams();
  const [, openForm] = useDialogLink(STAFF_OPENERS);
  const { can, loaded, passwordAccounts } = usePerms();
  const shown = TABS.filter((t) => can(t.need));
  const open = shown.filter((t) => !("locked" in t));
  const tab = (open.find((t) => t.key === sp.get("tab")) ?? open[0])?.key;
  const writes = useMatrixWrites();
  // Còn ô chưa gửi: đổi tab vẫn gửi tiếp, chỉ rời hẳn màn mới hỏi.
  const leave = useLeaveGuard("Bảng phân quyền");
  useLeaveBlock(leave, { keptOnPage: true });
  useEffect(() => {
    leave.setDirty(writes.pending.length > 0);
  });

  // Điện thoại: hàng tab dài hơn màn, mở thẳng đường link thì cuộn tới tab đang đứng. Chỉ khi đổi tab: cuộn ở mỗi lần vẽ
  // thì tích một ô là cả trang nhảy về đầu.
  const current = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    current.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [tab, loaded]);

  if (!loaded) {
    return (
      <div className="p-6">
        <LoadingLines />
      </div>
    );
  }
  if (tab === undefined) return <NoAccess />;

  return (
    <div className="flex flex-col gap-3 p-4 md:h-svh md:gap-4 md:px-6 md:pt-5 md:pb-4">
      <PageHeader
        title="Nhân viên"
        actions={
          tab === "nhan-vien" ? (
            <CreateMenu later="Nhập từ excel">
              {passwordAccounts ? (
                <DropdownMenuItem
                  className="py-1.5"
                  onSelect={() => {
                    openForm({ sua: "moi" });
                  }}
                >
                  <UserPlus /> Thêm nhân viên
                </DropdownMenuItem>
              ) : (
                <LockedItem text="Thêm nhân viên" why={TEXT_NEEDS_PASSWORD_LOGIN} />
              )}
              <LockedItem text="Gắn tài khoản đã có sẵn" />
            </CreateMenu>
          ) : undefined
        }
      />
      {/* Điện thoại cuộn cả trang: thẻ không cắt thì ô chọn nhóm mới đứng yên được. */}
      <Card className="min-h-0 flex-1 gap-0 py-0 max-md:overflow-visible">
        <Tabs
          value={tab}
          onValueChange={(v) => {
            // Đổi tab thì bỏ bộ lọc của tab cũ.
            setSp({ tab: v }, { replace: true });
          }}
        >
          <div className="no-scrollbar shrink-0 overflow-x-auto border-b">
            <TabsList
              variant="line"
              aria-label="Nhân viên và phân quyền"
              className="h-11 min-w-max justify-start px-2 group-data-horizontal/tabs:h-11"
            >
              {shown.map((t) => (
                <TabsTrigger
                  key={t.key}
                  value={t.key}
                  disabled={"locked" in t}
                  ref={t.key === tab ? current : undefined}
                  className="flex-none gap-1.5 px-3 after:bg-primary group-data-horizontal/tabs:after:bottom-[-2px] data-active:text-primary-strong"
                >
                  {t.label}
                  {"locked" in t && <Lock aria-label="Đang khóa, sẽ làm sau" className="size-3.5" />}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
        </Tabs>
        {tab === "phan-quyen-nhom" ? <RoleMatrix writes={writes} /> : CONTENT[tab]}
      </Card>
      {leave.ask}
    </div>
  );
}
