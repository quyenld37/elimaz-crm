// Chỉ có ở bản dữ liệu giả (vite --mode gia): bấm thay cho SPX để đi hết luồng mà không cần hãng thật.
import { useQueryClient } from "@tanstack/react-query";
import type { Order } from "../../api";
import { client } from "../../api/client.gen";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { Button } from "@/components/ui/button";

const MOVES: Partial<Readonly<Record<NonNullable<Order["label"]>, readonly { to: string; text: string }[]>>> = {
  awaiting_pickup: [
    { to: "shipping", text: "SPX đã lấy hàng" },
    { to: "create_rejected", text: "SPX từ chối nhận đơn" },
  ],
  shipping: [
    { to: "delivered", text: "Giao thành công" },
    { to: "delivery_failed", text: "Giao thất bại" },
  ],
  delivery_failed: [
    { to: "shipping", text: "Giao lại" },
    { to: "returning", text: "Chuyển hoàn" },
  ],
  returning: [{ to: "back_at_shop", text: "Hàng đã về shop" }],
  cancel_requested: [
    { to: "cancel_accepted", text: "SPX đồng ý hủy" },
    { to: "cancel_rejected", text: "SPX từ chối hủy" },
  ],
};

export function CarrierSim({ o }: { o: Order }) {
  const qc = useQueryClient();
  const move = useWriteAction((key, to: string) =>
    unwrap(
      client.post<{ 200: Order }>({
        url: "/api/v1/gia/hang",
        body: { orderId: o.id, to },
        headers: { "Content-Type": "application/json", "Idempotency-Key": key },
      }),
    ),
  );
  const moves = MOVES[o.label ?? "new"] ?? [];
  if (moves.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed px-4 py-3">
      <span className="text-xs text-muted-foreground">Bản thử, bấm thay SPX:</span>
      {moves.map((m) => (
        <Button
          key={m.to}
          size="sm"
          variant="secondary"
          disabled={move.pending}
          onClick={() => void move.run(m.to).then(() => qc.invalidateQueries())}
        >
          {m.text}
        </Button>
      ))}
    </div>
  );
}
