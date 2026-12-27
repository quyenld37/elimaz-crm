// Thẻ bài viết thu gọn trên đầu hội thoại bình luận. Bài không có ảnh hay link thì phần đó ẩn.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ExternalLink } from "lucide-react";
import { getAttachmentUrl, type ChatPostRef } from "../../../api";
import { unwrap } from "../../../app/errors";
import { queryKey } from "../../../app/queryClient";
import { useNow } from "../../../app/useNow";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { dayLabel } from "./conversationRules";

export function PostCard({ conversationId, post }: { conversationId: string; post: ChatPostRef }) {
  const now = useNow();
  // Máy chủ chưa đọc được bài (chỉ có mã) thì nói vậy, khác bài thật sự không có chữ.
  const unread = post.snippet === undefined && post.postedAt === undefined && post.permalink === undefined;
  const posted = post.postedAt === undefined ? null : dayLabel(post.postedAt, now).toLocaleLowerCase("vi-VN");
  return (
    <div role="group" aria-label="Bài viết" className="flex items-center gap-3 border-b bg-background px-3 py-2">
      {post.imageFileId !== undefined ? (
        <StoredImage key={post.imageFileId} conversationId={conversationId} fileId={post.imageFileId} />
      ) : (
        post.imageUrl !== undefined && <PostImage key={post.imageUrl} src={post.imageUrl} />
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm">
          {post.snippet ?? (unread ? "Chưa đọc được bài viết" : "Bài viết không có chữ")}
        </p>
        <p className="truncate text-xs text-muted-foreground">
          {posted === null ? "Bài viết" : `Bài viết đăng ${posted}`}
        </p>
      </div>
      {post.permalink !== undefined && (
        <Button asChild variant="link" size="sm" className="px-1 text-primary-strong max-md:h-11">
          <a href={post.permalink} target="_blank" rel="noreferrer">
            <ExternalLink /> Mở bài
          </a>
        </Button>
      )}
    </div>
  );
}

function StoredImage({ conversationId, fileId }: { conversationId: string; fileId: string }) {
  const stored = useQuery({
    queryKey: queryKey("conversation.attachment", conversationId, fileId),
    queryFn: () => unwrap(getAttachmentUrl({ path: { id: conversationId, fileId } })),
    staleTime: 4 * 60_000,
  });
  if (stored.isPending) return <Skeleton className="size-10 shrink-0 rounded-lg" />;
  if (stored.data === undefined) return null;
  return <PostImage src={stored.data.url} />;
}

/** Link hết hạn hay hỏng thì ẩn ảnh. */
function PostImage({ src }: { src: string }) {
  const [broken, setBroken] = useState(false);
  if (broken) return null;
  return (
    <img
      src={src}
      alt=""
      className="size-10 shrink-0 rounded-lg border object-cover"
      onError={() => {
        setBroken(true);
      }}
    />
  );
}
