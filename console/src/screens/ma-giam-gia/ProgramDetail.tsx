// Xem một coupon (plan docs/plan/khuyen-mai.md việc 3), popup trên danh sách: điều kiện, lượt dùng, doanh số, các mã, các
// đơn đã dùng.
import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Copy, Pencil, X } from "lucide-react";
import { ApiError } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  EmptyBlock,
  ErrorBlock,
  FullDialog,
  LoadingLines,
  LockedItem,
  Money,
  PROGRAM_HUE,
  Section,
  StatusBadge,
  TEXT_LATER,
  formatCount,
  formatDate,
} from "../../shared/khung";
import { CodeTable } from "./CodeTable";
import { NearlyUsedUp } from "./ProgramTable";
import { RedemptionTable } from "./RedemptionTable";
import { copyCode } from "./copyCode";
import { getProgram, type ProgramDetail as Detail, type ProgramRef } from "./pendingApi";
import { PROGRAM_TOPIC } from "./programData";
import { STATE_TEXT, codeText, describeTerms, lastDay, rowActions } from "./programRules";
import type { ProgramJobs } from "./useProgramJobs";

interface Props {
  of: ProgramRef;
  canManage: boolean;
  jobs: ProgramJobs;
  onEdit: () => void;
  onClose: () => void;
}

export function ProgramDetail({ of, onClose, ...p }: Props) {
  const q = useQuery({
    queryKey: queryKey(PROGRAM_TOPIC, "detail", of.id),
    staleTime: 0,
    queryFn: () => getProgram(of),
  });
  const d = q.data;
  return (
    <FullDialog title="Chi tiết coupon" text="Điều kiện, các mã và các đơn đã dùng" onClose={onClose}>
      <div className="flex shrink-0 items-start gap-2 border-b bg-background px-4 py-2.5 md:px-6">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2">
          <h2 className="min-w-0 text-2xl font-bold tracking-tight text-balance max-md:text-base">
            {d?.name ?? "Chi tiết coupon"}
          </h2>
          {d !== undefined && (
            <>
              <StatusBadge hue={PROGRAM_HUE[d.state]}>{STATE_TEXT[d.state]}</StatusBadge>
              <NearlyUsedUp p={d} />
              <Actions d={d} {...p} />
            </>
          )}
        </div>
        <Button variant="ghost" size="icon-lg" aria-label="Đóng" onClick={onClose}>
          <X />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 p-4 md:gap-6 md:p-6">
          {d !== undefined ? (
            <View d={d} />
          ) : q.error instanceof ApiError && q.error.status === 404 ? (
            <EmptyBlock
              title="Không tìm thấy coupon"
              text="Chương trình đã bị xóa hoặc đường link sai."
              action={
                <Button variant="outline" onClick={onClose}>
                  Về danh sách
                </Button>
              }
            />
          ) : q.isError ? (
            <ErrorBlock error={q.error} what="coupon này" onRetry={() => void q.refetch()} />
          ) : (
            <LoadingLines n={6} />
          )}
        </div>
      </div>
    </FullDialog>
  );
}

function Actions({ d, canManage, jobs, onEdit }: Omit<Props, "of" | "onClose"> & { d: Detail }) {
  if (!canManage) return null;
  const has = rowActions(d);
  if (has.length === 0) return null;
  const busy = jobs.busy === d.id;
  return (
    <div className="ml-auto flex gap-2 max-md:w-full max-md:[&>*]:flex-1">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="lg" className="h-10 max-md:h-11" disabled={busy}>
            Thao tác <ChevronDown />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          {has.includes("enable") && (
            <DropdownMenuItem
              className="py-1.5"
              onSelect={() => {
                jobs.run("enable", d);
              }}
            >
              Bật lại
            </DropdownMenuItem>
          )}
          {has.includes("disable") && (
            <DropdownMenuItem
              className="py-1.5"
              onSelect={() => {
                jobs.run("disable", d);
              }}
            >
              Tắt chương trình
            </DropdownMenuItem>
          )}
          {has.includes("delete") && (
            <DropdownMenuItem
              className="py-1.5"
              variant="destructive"
              onSelect={() => {
                jobs.run("delete", d);
              }}
            >
              Xóa
            </DropdownMenuItem>
          )}
          <LockedItem text="Xuất dữ liệu" />
          <LockedItem text="Thêm sản phẩm" />
          <DropdownMenuLabel className="font-normal">{TEXT_LATER}</DropdownMenuLabel>
        </DropdownMenuContent>
      </DropdownMenu>
      <Button size="lg" className="h-10 max-md:h-11" disabled={busy} onClick={onEdit}>
        <Pencil /> Sửa
      </Button>
    </div>
  );
}

function View({ d }: { d: Detail }) {
  return (
    <>
      {d.purpose !== "manual" && (
        <p className="rounded-lg bg-muted px-3 py-2">Chương trình này do website tạo và quản lý, chỉ xem ở đây.</p>
      )}
      <Card className="grid gap-0 py-0 max-sm:divide-y sm:grid-cols-3 sm:divide-x">
        <Stat label="Đã sử dụng">
          {formatCount(d.usedCount)} <span className="text-small font-normal text-foreground-mid">lượt</span>
        </Stat>
        <Stat label="Còn lại">
          {d.remainingUses === null ? (
            "Không giới hạn"
          ) : (
            <>
              {formatCount(d.remainingUses)} <span className="text-small font-normal text-foreground-mid">lượt</span>
            </>
          )}
        </Stat>
        <Stat label="Doanh số mang về" hint="Tính các đơn đã giao thành công">
          <Money value={d.revenue} />
        </Stat>
      </Card>
      <Section title="Điều kiện">
        <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
          <Item label="Mã">
            <span className="-my-1 inline-flex min-w-0 items-center gap-1">
              <span className="font-semibold break-all tabular-nums">{codeText(d)}</span>
              {d.code !== null && <CopyButton code={d.code} />}
            </span>
          </Item>
          <Item label="Mức giảm">{describeTerms(d)}</Item>
          <Item label="Thời hạn">
            {formatDate(d.validFrom)} đến hết {lastDay(d.validTo)}
          </Item>
          <Item label="Số lần sử dụng">
            {d.maxUses === null
              ? "Không giới hạn"
              : `${formatCount(d.maxUses)} lần${d.kind === "batch" ? " mỗi mã" : ""}`}
          </Item>
        </dl>
      </Section>
      {d.kind === "batch" ? (
        <Section title={`Các mã trong đợt (${formatCount(d.quantity)})`} className="p-0">
          <CodeTable batchId={d.id} quantity={d.quantity} />
        </Section>
      ) : (
        <Section title="Các đơn đã dùng" className="p-0">
          <RedemptionTable couponId={d.id} />
        </Section>
      )}
    </>
  );
}

function CopyButton({ code }: { code: string }) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className="text-muted-foreground max-md:size-11"
      aria-label={`Sao chép mã ${code}`}
      onClick={() => {
        copyCode(code);
      }}
    >
      <Copy />
    </Button>
  );
}

function Stat({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="px-4 py-3">
      <div className="text-foreground-mid">{label}</div>
      <div className="text-2xl font-bold tracking-tight tabular-nums">{children}</div>
      {hint !== undefined && <div className="text-xs text-foreground-mid">{hint}</div>}
    </div>
  );
}

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-foreground-mid">{label}</dt>
      <dd className="tabular-nums">{children}</dd>
    </div>
  );
}
