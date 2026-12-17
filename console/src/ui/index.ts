// Bộ component nền của CRM (Task 562, rà UI 29/11 bản 2, mockup docs/mockups/ux-2911/bo-component.html). Màn mới chỉ lắp
// từ đây; lint chặn <dialog>, <table>, lớp `btn` viết tay ngoài src/ui.

export { Button, IconButton } from "./Button";
export type { ButtonProps, ButtonVariant } from "./Button";
export { ActionMenu, RowActions } from "./ActionMenu";
export type { ActionMenuItem, RowIcon } from "./ActionMenu";
export {
  Avatar,
  AvatarMark,
  Bar,
  Chip,
  Tag,
  Count,
  InfoList,
  Money,
  ProductThumb,
  Progress,
  RateBar,
  RemovableChip,
  StatTile,
  StatTiles,
  StatusChip,
  formatMoney,
  initials,
} from "./Display";
export type { InfoItem, StatTileProps } from "./Display";
export { Stack } from "./Stack";
export type { StackGap } from "./Stack";
export { STATUS_TONE, statusTone } from "./statusTone";
export type { StatusDomain, Tone } from "./statusTone";
export { Banner, Notice } from "./Notice";
export type { NoticeAction, NoticeTone } from "./Notice";
export { TOAST_MAX, TOAST_MS, TOAST_UNDO_MS, ToastHost, clearToasts, dismissToast, toast } from "./toast";
export type { ToastAction, ToastOptions } from "./toast";
export {
  EmptyNote,
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingState,
  NotFoundState,
  OfflineBanner,
  PageState,
  SKELETON_DELAY_MS,
  useOnline,
} from "./PageState";
export type { EmptyAction, ErrorStateProps, LoadingStateProps, PageQuery, PageStateProps } from "./PageState";
export { DetailDialog, DetailHead, Dialog, DialogCloseX, Drawer } from "./Dialog";
export type { DetailDialogProps, DialogProps, DialogTone, DrawerProps } from "./Dialog";
export { FormDialog } from "./FormDialog";
export type { FormDialogProps } from "./FormDialog";
export { DialogHost, ask, clearDialogs, confirm, confirmDelete } from "./dialogHost";
export type { AskAction, AskSpec, ConfirmDeleteOptions, ConfirmOptions } from "./dialogHost";
export { useUnsavedGuard } from "./useUnsavedGuard";
export type { UnsavedGuardOptions } from "./useUnsavedGuard";
export { VERSION_CONFLICT_CODE, isVersionConflict, useConflict } from "./useConflict";
export { useDetailParam } from "./useDetailParam";
export type { DetailParam } from "./useDetailParam";
export type { ConflictOptions } from "./useConflict";
export { useLongPress } from "./useLongPress";
export type { LongPressHandlers, LongPressOptions } from "./useLongPress";
export { FieldShell, useBlurError } from "./Field";
export { Form, useFormSubmitted } from "./Form";
export type { FormProps } from "./Form";
export type { FieldShellProps } from "./Field";
export { MoneyField, PhoneField, SELECT_SEARCH_OVER, SearchField, Select, TextField } from "./Fields";
export { deletedStatusOptions } from "./deletedStatus";
export type {
  MoneyFieldProps,
  PhoneFieldProps,
  SearchFieldProps,
  SelectOption,
  SelectProps,
  TextFieldProps,
} from "./Fields";
export { Combobox, MultiSelect } from "./Combobox";
export type { ComboOption, ComboboxProps, MultiSelectProps } from "./Combobox";
export { Checkbox, RadioGroup, Segmented, Switch } from "./Choice";
export type { CheckboxProps, ChoiceOption, RadioGroupProps, SegmentedProps, SwitchProps } from "./Choice";
export { DateField, DateRange, DateTimeField } from "./DateFields";
export type { DateFieldProps, DateRangeProps, DateRangeValue, DateTimeFieldProps } from "./DateFields";
export { DateInput, DateTimeInput, dmyToIso, isoToDmy, validTime } from "./DateInput";
export type { DateInputProps, DateTimeInputProps } from "./DateInput";
export { DataTable } from "./DataTable";
export { usePaging } from "./DataTable";
export type { DataColumn, DataTableMore, DataTableProps, DataTableSort, RowDrag } from "./DataTable";
export { Pager, pageWindow } from "./Pager";
export type { PagerProps } from "./Pager";
export { BulkBar } from "./BulkBar";
export type { BulkAction, BulkBarProps } from "./BulkBar";
export { BulkResult } from "./BulkResult";
export type { BulkProblem, BulkResultProps } from "./BulkResult";
export { WorkActions, WorkPanel, WorkSplit, usePickQueue, useWorkQueue } from "./WorkPanel";
export type { PickQueue, WorkPanelProps, WorkQueue } from "./WorkPanel";
export { PageHeader } from "./PageHeader";
export type { Crumb } from "./PageHeader";
export { Tabs } from "./Tabs";
export type { TabItem, TabsProps } from "./Tabs";
export { FilterBar } from "./FilterBar";
export type { FilterBarProps, FilterChip } from "./FilterBar";
export { ActionBar, SaveBar } from "./SaveBar";
export type { SaveBarProps } from "./SaveBar";
export { Steps } from "./Steps";
export { FileDrop, ImageUpload } from "./FileDrop";
export type { FileDropProps, ImageUploadProps, RejectedFile, UploadItem } from "./FileDrop";
export {
  foldVN,
  formatPercentBp,
  formatPhone,
  groupDigits,
  isPasteableMoney,
  normalizePhone,
  parseMoneyInput,
  phoneError,
  rangePreset,
  vnLocalToIso,
} from "./fieldFormat";
export { useIsPhone } from "./useIsPhone";
export { GuideButton, GuidePanel } from "./Guide";
export type { GuideContent, GuideTask } from "./Guide";
export { Spinner, classesOf as buttonClass } from "./Button";
export { AFF, CTL, ERR, FLD, HINT, LBL, PRE, inpBox } from "./fieldStyles";
export { cn } from "./cn";
export { Input, Textarea } from "./Input";
// Button gốc của shadcn/ui cho nút riêng của màn (nút biểu tượng, nút chọn ảnh, ô bấm được…): chỉnh qua props
// variant, size, className; không tự viết lại kiểu (chủ shop 17/12). Nút hành động thường dùng `Button` ở trên.
export { Button as ShadButton } from "@/components/ui/button";
export { Toggle as ShadToggle } from "@/components/ui/toggle";
// Nhóm chọn một dạng thẻ (thẻ Page, dòng báo phí, ô màu): RadioGroup gốc của shadcn, thẻ do màn vẽ quanh mục.
export { RadioGroup as ShadRadioGroup, RadioGroupItem as ShadRadioGroupItem } from "@/components/ui/radio-group";
export { Card, type CardProps } from "./Card";
export { Label } from "./Label";
export { SuggestList, SuggestOption, type SuggestOptionProps } from "./Suggest";
export { Tip } from "./Tip";
export { ToggleChip } from "./ToggleChip";
export { ConfirmPopover } from "./ConfirmPopover";
