// Màn Hộp chat /inbox (plan docs/plan/hop-chat.md, việc 1): ba cột danh sách, khung chat, khung phải; mỗi cột cuộn riêng,
// cả màn vừa màn hình. Dưới 1360 còn hai cột (khung phải mở bằng nút), dưới 768 một cột. Bộ lọc nằm trên URL, chữ tìm
// thì không; mở lại màn thì giữ bộ lọc lần trước. Đổi hội thoại không dựng lại danh sách nên nó đứng yên chỗ đang xem.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { ArrowLeft, UserRound } from "lucide-react";
import { accountsQuery } from "./accounts";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "cn";
import { PERM, orderSlots, useDebounced, usePerms } from "../../shared/khung";
import { subscribeMedia } from "../../shared/media";
import { drafts } from "./conversation/drafts";
import { Outbox } from "./conversation/Outbox";
import { Thread } from "./conversation/Thread";
import { ConversationList } from "./ConversationList";
import { hasFilterParams, readFilters, writeFilters, type InboxFilters } from "./inboxRules";
import { platformsOf, readDefaultPlatform, writeDefaultPlatform, type PlatformChoice } from "./platform";
import { readSavedFilters, saveFilters } from "./prefs";
import { cardQuery } from "./side-panel/keys";
import { orderDrafts } from "./side-panel/orderDrafts";
import { SidePanel } from "./side-panel/SidePanel";

const TWO_COLUMNS = "(width < 1360px)";
const onTwoColumns = subscribeMedia(TWO_COLUMNS);
const isTwoColumns = () => typeof window.matchMedia === "function" && window.matchMedia(TWO_COLUMNS).matches;

/** Bộ lọc: trên URL; URL trống thì lấy bộ lọc lần trước của máy này. Chữ tìm chỉ ở trong màn. */
function useInboxFilters() {
  const [sp, setSp] = useSearchParams();
  const [text, setText] = useState("");
  const q = useDebounced(text.trim());
  const [defaultPlatform, setDefault] = useState(readDefaultPlatform);
  const saved = hasFilterParams(sp) ? "" : readSavedFilters();
  const stored = readFilters(saved === "" ? sp : new URLSearchParams(saved));
  // Mở lại màn: bộ lọc lần trước lên URL.
  useEffect(() => {
    if (saved !== "") setSp(writeFilters(readFilters(new URLSearchParams(saved))), { replace: true });
  }, [saved, setSp]);
  const filters: InboxFilters = { ...stored, q };
  const set = (patch: Partial<InboxFilters>) => {
    const next = writeFilters({ ...filters, ...patch });
    saveFilters(next.toString());
    setSp(next, { replace: true });
  };
  return {
    filters,
    set,
    text,
    setText,
    search: writeFilters(filters).toString(),
    defaultPlatform,
    makeDefault: (p: PlatformChoice) => {
      writeDefaultPlatform(p);
      setDefault(p);
      set({ platform: "" });
    },
  };
}
export type InboxFilterState = ReturnType<typeof useInboxFilters>;

/** Màn khác (Quà sinh nhật) mở hội thoại kèm lời nhắn soạn sẵn: đặt vào ô soạn, sau chữ đang gõ dở; không tự gửi. */
function useReadyMessage(conversationId: string | undefined, userId: string) {
  const { pathname, search, ...rest } = useLocation();
  const state: unknown = rest.state;
  const navigate = useNavigate();
  const ready: unknown = typeof state === "object" && state !== null && "loiNhanSan" in state ? state.loiNhanSan : null;
  useLayoutEffect(() => {
    if (conversationId === undefined || userId === "" || typeof ready !== "string") return;
    const old = drafts.text(conversationId, "reply");
    if (!old.includes(ready)) drafts.setText(conversationId, "reply", old.trim() === "" ? ready : `${old}\n${ready}`);
    // Bỏ khỏi lịch sử: tải lại trang sau khi đã gửi thì không điền lần nữa.
    void navigate({ pathname, search }, { replace: true, state: null });
  }, [conversationId, userId, ready, navigate, pathname, search]);
}

export function InboxScreen() {
  const { conversationId } = useParams();
  const state = useInboxFilters();
  const { userId } = usePerms();
  // Trước khi trình duyệt vẽ: chữ gõ dở của người đăng nhập trước trên tab này không kịp hiện.
  useLayoutEffect(() => {
    if (userId === "") return;
    drafts.setOwner(userId);
    orderDrafts.setOwner(userId);
  }, [userId]);
  useReadyMessage(conversationId, userId);
  const accounts = useQuery(accountsQuery);
  const two = useSyncExternalStore(onTwoColumns, isTwoColumns, () => false);
  const items = accounts.data?.items;
  const chosen = state.filters.platform === "" ? state.defaultPlatform : state.filters.platform;
  // Nền tảng chưa có page nào thì xem tất cả, khỏi ra danh sách trống vô cớ.
  const platform = items !== undefined && chosen !== "all" && !platformsOf(items).includes(chosen) ? "all" : chosen;
  const open = conversationId !== undefined;
  const back = `/inbox${state.search === "" ? "" : `?${state.search}`}`;

  return (
    <div className="relative min-h-0 flex-1">
      <h1 className="sr-only">Hộp chat</h1>
      <Outbox />
      <OpenOrder conversationId={conversationId} />
      <div className="absolute inset-0 flex overflow-hidden bg-background">
        {/* Điện thoại: khung chat phủ lên; danh sách chỉ ẩn đi để giữ chỗ đang cuộn. */}
        <section
          aria-label="Danh sách hội thoại"
          className={cn("flex w-full min-w-0 flex-col md:w-80 md:shrink-0 md:border-r", open && "max-md:invisible")}
        >
          <ConversationList state={state} platform={platform} accounts={items} selected={conversationId} />
        </section>
        <section
          aria-label="Khung chat"
          className={cn(
            "flex min-w-0 flex-1 flex-col bg-page max-md:absolute max-md:inset-0",
            !open && "max-md:hidden",
          )}
        >
          <Thread
            conversationId={conversationId}
            back={
              <Button asChild variant="ghost" size="icon-lg" className="max-md:size-11 md:hidden">
                <Link to={back} aria-label="Quay lại danh sách">
                  <ArrowLeft />
                </Link>
              </Button>
            }
            info={two && open ? <InfoButton key={conversationId} conversationId={conversationId} /> : null}
          />
        </section>
        {!two && (
          <aside aria-label="Thông tin khách" className="flex w-100 shrink-0 flex-col border-l">
            <SidePanel conversationId={conversationId} />
          </aside>
        )}
      </div>
    </div>
  );
}

/** Đơn mở to (?don=…), từ tab Thông tin, dải "Đã lưu đơn" hay câu báo: nằm ngoài ngăn kéo nên đóng ngăn kéo vẫn hiện. */
function OpenOrder({ conversationId }: { conversationId: string | undefined }) {
  const [sp] = useSearchParams();
  const canOrder = usePerms().can(PERM.orderRead);
  // Bản đệm của tab Thông tin: để sang đơn trước, đơn sau của khách.
  const card = useQuery({
    ...cardQuery(conversationId ?? ""),
    enabled: canOrder && sp.has("don") && conversationId !== undefined,
  }).data;
  const Peek = orderSlots()?.Peek;
  if (!canOrder || Peek === undefined) return null;
  return <Peek ids={[...(card?.unconfirmedOrders ?? []), ...(card?.recentOrders ?? [])].map((o) => o.id)} />;
}

/** Màn hai cột và điện thoại: khung phải mở bằng nút, điện thoại là ngăn kéo từ dưới. */
function InfoButton({ conversationId }: { conversationId: string }) {
  const phone = useIsMobile();
  const trigger = (
    <Button variant="outline" className="max-md:h-11">
      <UserRound /> Thông tin khách
    </Button>
  );
  if (phone) {
    return (
      <Drawer>
        <DrawerTrigger asChild>{trigger}</DrawerTrigger>
        <DrawerContent aria-describedby={undefined} className="h-[80vh]">
          <DrawerHeader className="sr-only">
            <DrawerTitle>Thông tin khách</DrawerTitle>
          </DrawerHeader>
          <SidePanel conversationId={conversationId} />
        </DrawerContent>
      </Drawer>
    );
  }
  return (
    <Sheet>
      <SheetTrigger asChild>{trigger}</SheetTrigger>
      <SheetContent aria-describedby={undefined} className="gap-0 data-[side=right]:sm:max-w-100">
        <SheetHeader className="border-b">
          <SheetTitle>Thông tin khách</SheetTitle>
        </SheetHeader>
        <SidePanel conversationId={conversationId} />
      </SheetContent>
    </Sheet>
  );
}
