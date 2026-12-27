import { Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

/** Thanh dính đáy khi có thay đổi chưa lưu. `reason`: vì sao chưa lưu được. */
export function SaveBar({
  reason,
  busy,
  onCancel,
  onSave,
}: {
  reason: string | null;
  busy: boolean;
  onCancel: () => void;
  onSave: () => void;
}) {
  return (
    <div className="sticky bottom-0 z-10 max-md:bottom-[calc(3.5rem+env(safe-area-inset-bottom))] -mx-1 flex flex-wrap items-center gap-2 rounded-t-xl border bg-card px-4 py-3 shadow-lg">
      <p role="status" className="mr-auto min-w-0 basis-60 grow max-md:basis-full text-sm">
        <span className="font-medium">Có thay đổi chưa lưu</span>
        {reason !== null && <span className="block text-destructive">{reason}</span>}
      </p>
      <Button variant="outline" className="h-10 px-4 max-md:h-11 max-md:flex-1" disabled={busy} onClick={onCancel}>
        Hủy
      </Button>
      <Button className="h-10 px-6 max-md:h-11 max-md:flex-1" disabled={busy || reason !== null} onClick={onSave}>
        {busy ? <Spinner /> : <Save />} Lưu
      </Button>
    </div>
  );
}
