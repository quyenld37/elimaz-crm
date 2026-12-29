// Dữ liệu giả của Máy tự nhắn (việc 10), chỉ để chủ shop xem màn. Chỉ có ở `npm run dev:gia`; trang thật vẫn hiện mục khóa.
// Nối API thì xóa tệp này. Thêm `zalo=chua` vào đường link để xem lúc chưa nối Zalo OA.
export const AUTO_DEMO = import.meta.env.MODE === "gia";

export interface AutoSendState {
  enabled: boolean;
  dailyMax: number;
  /** Đã nối Zalo OA và tin khách trả lời về được Hộp chat. */
  connected: boolean;
  /** 7 ngày qua. */
  week: { sent: number; replied: number; failed: readonly { reason: string; count: number }[] };
}

export const demoState = (): AutoSendState => {
  const connected = new URLSearchParams(window.location.search).get("zalo") !== "chua";
  return {
    enabled: connected,
    dailyMax: 50,
    connected,
    week: connected
      ? {
          sent: 38,
          replied: 11,
          failed: [
            { reason: "không dùng Zalo", count: 3 },
            { reason: "SĐT sai", count: 1 },
          ],
        }
      : { sent: 0, replied: 0, failed: [] },
  };
};

/** Giả một lượt gọi máy chủ. */
export const demoWait = () => new Promise<void>((done) => setTimeout(done, 500));
