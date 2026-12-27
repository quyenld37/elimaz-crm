// SĐT đã thuộc khách khác: nói của ai và cho mở khách đó, không tạo trùng.
import { useQuery } from "@tanstack/react-query";
import { getCustomer } from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { TriangleAlert } from "lucide-react";
import { PERM, usePerms } from "../../shared/khung";

/** Mã khách đang giữ SĐT, nếu lỗi là "SĐT đã có chủ". */
export function ownerOf(e: unknown): string | null {
  if (!(e instanceof ApiError) || e.code !== "identity_taken") return null;
  const id = e.details.ownerId;
  return typeof id === "string" ? id : null;
}

export function PhoneTaken({
  lead,
  ownerId,
  onOpen,
}: {
  /** Câu đứng trước: việc gì không làm được. */
  lead?: string;
  ownerId: string;
  onOpen: (id: string) => void;
}) {
  const { can } = usePerms();
  const seeDetail = can(PERM.customerDetail);
  const q = useQuery({
    enabled: seeDetail,
    queryKey: queryKey("customer.changed", "detail", ownerId),
    queryFn: () => unwrap(getCustomer({ path: { id: ownerId } })),
  });
  return (
    <Alert role="alert" className="border-st-red-line bg-st-red-bg text-st-red-fg">
      <TriangleAlert />
      <AlertDescription className="flex flex-wrap items-center gap-3 text-st-red-fg">
        <span className="min-w-0 break-words">
          {lead === undefined ? "" : `${lead} `}SĐT này là của khách{" "}
          {q.data === undefined ? "khác" : `${q.data.fullName} (${q.data.code})`}
        </span>
        {seeDetail && (
          <Button
            variant="outline"
            size="sm"
            className="text-foreground max-md:h-9"
            onClick={() => {
              onOpen(ownerId);
            }}
          >
            Mở khách đó
          </Button>
        )}
      </AlertDescription>
    </Alert>
  );
}
