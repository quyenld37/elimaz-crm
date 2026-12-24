// Trang danh sách báo cáo /bao-cao (plan docs/plan/bao-cao.md việc 1), và hai mảnh nhỏ của route.tsx: chỗ giữ cho báo
// cáo chưa dựng, chuyển hướng đường cũ.
import { Link, Navigate, useLocation, useSearchParams } from "react-router";
import { ChevronRight, Lock } from "lucide-react";
import { Card } from "@/components/ui/card";
import { LoadingLines, LockedItems, PageHeader, Section, TEXT_LATER } from "../../shared/khung";
import { DangLamLai } from "../../shell/DangLamLai";
import { OTHER_LOCKED } from "./catalog";
import { useReportAccess } from "./reportAccess";
import { ReportFrame } from "./ReportFrame";
import { visibleReports } from "./reportRules";
import { carriedSearch } from "./useReportFilter";

export function ReportIndex() {
  const access = useReportAccess();
  const [sp] = useSearchParams();
  const search = carriedSearch(sp);
  return (
    <div className="flex flex-col gap-4 p-4 md:px-6 md:pt-5">
      <PageHeader title="Báo cáo" sub={TEXT_LATER} />
      {!access.known ? (
        <Card className="p-4">
          <LoadingLines n={6} />
        </Card>
      ) : (
        <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-4">
          {visibleReports(access.can).map((g) => (
            <Section key={g.title} title={g.title} className="px-2 py-2">
              <ul>
                {g.items.map((i) => (
                  <li key={i.title}>
                    {i.path === undefined ? (
                      <span className="flex min-h-9 items-center justify-between gap-3 px-2 text-sm text-muted-foreground">
                        {i.title}
                        <Lock aria-label="Đang khóa" className="size-3.5 shrink-0" />
                      </span>
                    ) : (
                      <Link
                        to={`${i.path}${search}`}
                        className="flex min-h-11 items-center justify-between gap-3 rounded-lg px-2 text-sm font-semibold hover:bg-muted md:min-h-9"
                      >
                        {i.title}
                        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </Section>
          ))}
        </div>
      )}
      <LockedItems items={OTHER_LOCKED} />
    </div>
  );
}

/** Báo cáo đã có đường và khung, chưa có bảng. */
export function ReportPending({ title, noDate = false }: { title: string; noDate?: boolean }) {
  return (
    <ReportFrame title={title} noDate={noDate}>
      <Card>
        <DangLamLai />
      </Card>
    </ReportFrame>
  );
}

/** Đường cũ: sang đường mới, giữ nguyên bộ lọc trên địa chỉ. */
export function MovedTo({ to }: { to: string }) {
  const { search } = useLocation();
  return <Navigate to={{ pathname: to, search }} replace />;
}
