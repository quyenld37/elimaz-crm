// Kiểu dữ liệu Chăm sóc khách (docs/plan/cham-soc-khach.md, đợt 1). API chưa có: khi nối thì thay bằng kiểu sinh ra từ
// openapi.yaml và bỏ tệp này.

/** Việc từ kịch bản: ask, returned, unhappy, second, winback; nhân viên tự thêm: sell, other. */
export type CareKind = "ask" | "returned" | "unhappy" | "second" | "winback" | "sell" | "other";
export type CareContact = "reached" | "no_answer" | "callback" | "wrong_number" | "declined";
export type CareMethod = "call" | "message" | "visit";

export interface CareCustomer {
  id: string;
  code: string;
  name: string;
  /** Không có: khách chưa có SĐT. */
  phone?: string;
  /** Lần gọi gần nhất báo sai số. */
  wrongPhone?: boolean;
}

export interface CareOrder {
  id: string;
  code: string;
  /** Tên món đầu kèm màu, size. */
  item: string;
  moreItems: number;
  /** Lúc giao xong, hoặc lúc hoàn. */
  at: string;
  returned: boolean;
}

export interface CareResult {
  id: string;
  customer: CareCustomer;
  /** Việc đã làm; không có: ghi từ hồ sơ khách. `missed`: số lần không nghe máy trước lần này. */
  taskId?: string;
  missed?: number;
  kind?: CareKind;
  orderCode?: string;
  contact: CareContact;
  method: CareMethod;
  reasonId?: string;
  reasonName?: string;
  happy?: boolean;
  callbackAt?: string;
  note?: string;
  byId: string;
  byName: string;
  at: string;
}

export interface CareTask {
  id: string;
  kind: CareKind;
  customer: CareCustomer;
  order?: CareOrder;
  /** Ghi chú lúc thêm việc, hoặc lời khách của lần trước. */
  note?: string;
  dueAt: string;
  /** Chỉ hẹn theo ngày, không theo giờ. */
  allDay: boolean;
  /** Số lần đã gọi mà không nghe máy. */
  missed: number;
  /** Hội thoại gần nhất của khách; `openUntil`: còn nhắn được tới lúc đó. */
  chat?: { id: string; openUntil?: string };
  /** Lần làm gần nhất của việc này. */
  last?: CareResult;
}

export interface CareTaskDetail extends CareTask {
  /** done: đã có người làm xong, `last` là kết quả. */
  status: "open" | "done";
  hint: string;
  stats: { deliveredCount: number; returnedCount: number };
  recent: CareResult[];
  /** Người khác đang mở cùng việc. */
  viewers: string[];
  /** Việc khác còn mở của khách. */
  otherOpen: number;
}

export interface CareCounts {
  overdue: number;
  today: number;
  week: number;
}
export interface CareTaskList {
  items: CareTask[];
  counts: CareCounts;
  nextCursor?: string;
}

export interface CareResultInput {
  /** Không có: ghi chăm sóc từ hồ sơ khách, không thuộc việc nào. */
  taskId?: string;
  customerId: string;
  contact: CareContact;
  method: CareMethod;
  reasonId?: string;
  callbackAt?: string;
  note?: string;
}
export interface CareResultSaved {
  result: CareResult;
  /** Khách muốn đổi: hỏi có tạo yêu cầu đổi trả không. */
  askReturn: boolean;
}

export type CareRuleKey = "ask" | "returned" | "unhappy" | "second" | "winback";
export interface CareRule {
  key: CareRuleKey;
  enabled: boolean;
  days: number;
  hint: string;
  openCount: number;
}
export interface CareRules {
  weeklyMax: number;
  items: CareRule[];
}
export interface CareRuleInput {
  key: CareRuleKey;
  enabled: boolean;
  days: number;
  hint: string;
  /** Tắt kịch bản: đóng luôn các việc đang mở. */
  closeOpen: boolean;
}

export interface CareReason {
  id: string;
  name: string;
  happy: boolean;
  active: boolean;
}

export interface CareProfile {
  doNotContact: boolean;
  noAds: boolean;
  wrongPhone: boolean;
  openTasks: CareTask[];
}
