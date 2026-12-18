// Màn mẫu "Hộp chat" (Task 715, chủ shop 18/12: xem thêm màn chat để đánh giá màu toàn cảnh). Bố cục C: danh sách
// cuộc chat trái, tin nhắn giữa, thông tin khách phải. Điện thoại: chỉ danh sách cuộc chat.
import {
  Clock,
  ImagePlus,
  MoreHorizontal,
  Package,
  Paperclip,
  Phone,
  Plus,
  Search,
  SendHorizontal,
  Shirt,
} from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "cn";
import { CHATS, PRODUCT, QUICK_REPLIES, THREAD, makeOrders, statusOf, type Kenh, type Tone } from "./data";
import { Money, Status } from "./parts";

const KENH_TONE: Record<Kenh, Tone> = { Facebook: "blue", Zalo: "cyan", Website: "gray", "TikTok Shop": "violet" };
const RECENT = makeOrders(3);

function ChatList() {
  return (
    <section className="flex w-full shrink-0 flex-col border-r bg-background md:w-80">
      <div className="flex flex-col gap-2 border-b p-3">
        <div className="flex items-center gap-2">
          <h2 className="flex-1 text-lg font-semibold max-md:sr-only">Chat</h2>
          <span className="text-xs text-muted-foreground">6 chưa đọc</span>
        </div>
        <InputGroup className="h-ctl">
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput placeholder="Tên khách, SĐT, nội dung" />
        </InputGroup>
        <Tabs defaultValue="tat">
          <TabsList className="w-full">
            <TabsTrigger value="tat">Tất cả</TabsTrigger>
            <TabsTrigger value="cho">Chờ trả lời · 3</TabsTrigger>
            <TabsTrigger value="toi">Của tôi</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      <div className="flex-1 overflow-y-auto">
        {CHATS.map((c, i) => (
          <div
            key={c.name}
            className={cn(
              "flex gap-2.5 border-b px-3 py-2.5 text-sm",
              i === 0 ? "bg-primary-soft shadow-[inset_3px_0_0_var(--primary)]" : "hover:bg-muted/60",
            )}
          >
            <Avatar className="size-9">
              <AvatarFallback className="text-xs">{c.name.slice(0, 1)}</AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2">
                <span className={cn("min-w-0 flex-1 truncate", c.unread > 0 ? "font-semibold" : "font-medium")}>
                  {c.name}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">{c.time}</span>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={cn(
                    "min-w-0 flex-1 truncate text-xs",
                    c.unread > 0 ? "text-foreground" : "text-muted-foreground",
                  )}
                >
                  {c.last}
                </span>
                {c.unread > 0 && <Badge className="h-4 min-w-4 px-1 text-2xs">{c.unread}</Badge>}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <Status huong="c" tone={KENH_TONE[c.kenh]}>
                  {c.kenh}
                </Status>
                {c.tag !== undefined && (
                  <Status huong="c" tone="gray">
                    {c.tag}
                  </Status>
                )}
                {c.waitMin !== undefined && (
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 text-xs",
                      c.waitMin >= 60 ? "text-st-red-fg" : "text-st-amber-fg",
                    )}
                  >
                    <Clock className="size-3" />
                    chờ {c.waitMin >= 60 ? `${String(Math.floor(c.waitMin / 60))} giờ` : `${String(c.waitMin)} phút`}
                  </span>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function ProductBubble() {
  return (
    <div className="flex w-72 gap-3 rounded-lg border bg-background p-2.5 text-foreground">
      <div className="grid size-14 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground">
        <Shirt className="size-6" />
      </div>
      <div className="min-w-0 text-sm">
        <div className="line-clamp-2 font-medium">{PRODUCT.name}</div>
        <div className="mt-0.5 text-xs text-muted-foreground">S · M · L còn hàng</div>
        <Money value={689_000} className="text-sm font-semibold text-primary" />
      </div>
    </div>
  );
}

function Thread() {
  const first = CHATS[0];
  return (
    <section className="hidden min-w-0 flex-1 flex-col bg-page md:flex">
      <div className="flex items-center gap-3 border-b bg-background px-4 py-2.5">
        <Avatar className="size-9">
          <AvatarFallback className="text-xs">N</AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{first?.name}</div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Status huong="c" tone="blue">
              Facebook
            </Status>
            Hà đang trả lời · khách chờ 25 phút
          </div>
        </div>
        <Button variant="outline" size="sm">
          <Phone />
          Gọi
        </Button>
        <Button size="sm">
          <Plus />
          Tạo đơn
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Thêm">
          <MoreHorizontal />
        </Button>
      </div>
      <div className="flex flex-1 flex-col gap-3 overflow-y-auto px-6 py-4">
        <div className="self-center rounded-full bg-muted px-3 py-0.5 text-xs text-muted-foreground">Hôm nay</div>
        {THREAD.map((m, i) => {
          if (m.from === "he")
            return (
              <div key={i} className="self-center text-xs text-muted-foreground">
                {m.text} · {m.time}
              </div>
            );
          const shop = m.from === "shop";
          return (
            <div key={i} className={cn("flex max-w-[70%] flex-col gap-1", shop ? "items-end self-end" : "self-start")}>
              {m.text === "@sp" ? (
                <ProductBubble />
              ) : (
                <div
                  className={cn(
                    "rounded-2xl px-3.5 py-2 text-sm leading-relaxed",
                    shop ? "rounded-br-sm bg-primary text-primary-foreground" : "rounded-bl-sm border bg-background",
                  )}
                >
                  {m.text}
                </div>
              )}
              <span className="text-2xs text-muted-foreground">
                {shop && m.by !== undefined ? `${m.by} · ` : ""}
                {m.time}
              </span>
            </div>
          );
        })}
      </div>
      <div className="flex flex-col gap-2 border-t bg-background p-3">
        <div className="flex flex-wrap gap-1.5">
          {QUICK_REPLIES.map((q) => (
            <Button key={q} variant="outline" size="xs">
              {q}
            </Button>
          ))}
        </div>
        <Textarea rows={2} placeholder="Nhập tin nhắn… (Enter để gửi)" className="resize-none" />
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon-sm" aria-label="Gửi ảnh">
            <ImagePlus />
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="Đính kèm">
            <Paperclip />
          </Button>
          <Button variant="ghost" size="sm">
            <Package />
            Gửi sản phẩm
          </Button>
          <Button size="sm" className="ml-auto">
            <SendHorizontal />
            Gửi
          </Button>
        </div>
      </div>
    </section>
  );
}

function CustomerPanel() {
  return (
    <aside className="hidden w-72 shrink-0 flex-col gap-4 overflow-y-auto border-l bg-background p-4 xl:flex">
      <div>
        <div className="font-semibold">{CHATS[0]?.name}</div>
        <div className="text-xs text-muted-foreground">0912 ••• 100 · Đà Nẵng</div>
      </div>
      <div className="grid grid-cols-2 gap-2 text-sm">
        <div className="rounded-md bg-muted p-2">
          <div className="text-xs text-muted-foreground">Đã mua</div>
          <div className="font-semibold">24 đơn</div>
        </div>
        <div className="rounded-md bg-muted p-2">
          <div className="text-xs text-muted-foreground">Tổng chi</div>
          <Money value={18_450_000} className="font-semibold" />
        </div>
      </div>
      <Separator />
      <div className="flex flex-col gap-2">
        <div className="text-sm font-semibold">Đơn gần đây</div>
        {RECENT.map((o) => {
          const st = statusOf(o.status);
          return (
            <div key={o.code} className="flex flex-col gap-1 rounded-md border p-2 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-primary">{o.code}</span>
                <Money value={o.total} />
              </div>
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                {o.time}
                <Status huong="c" tone={st.tone}>
                  {st.label}
                </Status>
              </div>
            </div>
          );
        })}
      </div>
      <Separator />
      <div className="flex flex-col gap-1.5 text-sm">
        <div className="font-semibold">Ghi chú</div>
        <p className="text-muted-foreground">Thích dáng suông, hay hỏi size. Ưu tiên giao buổi chiều.</p>
      </div>
    </aside>
  );
}

export function ChatScreen() {
  return (
    <div className="flex md:h-[calc(100svh-3.5rem)]">
      <ChatList />
      <Thread />
      <CustomerPanel />
    </div>
  );
}
