// Thẻ bài viết đầu hội thoại comment (Task 175, thêm trường ở Task 501; mockup hoi-thoai.html trạng thái C; ux-0312 C-e):
// ảnh bài (đã chép về CRM, đường 5 phút xin qua getAttachmentUrl của hội thoại — ảnh bài là nội dung công khai của Page
// nên nạp ngay, khác ảnh khách gửi), MỘT dòng "Bình luận trên bài đăng {giờ}: “đoạn bài”" và chữ "Xem bài" mở Facebook ở
// tab mới. Bài chưa đọc được: chữ "Bài", câu chung, không có chữ "Xem bài".
import { useQuery } from "@tanstack/react-query";
import { getAttachmentUrl, type ChatPostRef } from "../../../api";
import { unwrap } from "../../../app/errors";
import { shortTime } from "../../../app/time";
import { Button } from "../../../ui";

/** Đường ảnh hết hạn sau 5 phút: lấy lại sau 4 phút. */
const IMAGE_STALE_MS = 4 * 60_000;

export function PostCard({ conversationId, post }: { conversationId: string; post: ChatPostRef }) {
  const fileId = post.imageFileId;
  const img = useQuery({
    queryKey: ["conversation", "post-image", conversationId, fileId],
    queryFn: () => unwrap(getAttachmentUrl({ path: { id: conversationId, fileId: fileId ?? "" } })),
    enabled: fileId !== undefined,
    staleTime: IMAGE_STALE_MS,
    refetchInterval: IMAGE_STALE_MS,
  });
  const text =
    post.postedAt === undefined ? "Bình luận trên bài này" : `Bình luận trên bài đăng ${shortTime(post.postedAt)}`;
  const snippet = post.snippet === undefined || post.snippet === "" ? "Bài viết trên Page" : post.snippet;
  return (
    <div className="post">
      {img.isSuccess ? (
        <img className="thumb" src={img.data.url} alt="Ảnh bài" />
      ) : (
        <span className="thumb" aria-hidden="true">
          Bài
        </span>
      )}
      <span className="grow ellip small muted">{`${text}: “${snippet}”`}</span>
      {post.permalink !== undefined && (
        <Button variant="text" href={post.permalink} target="_blank" rel="noopener noreferrer">
          Xem bài
        </Button>
      )}
    </div>
  );
}
