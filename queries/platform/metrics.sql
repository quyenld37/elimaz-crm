-- Chỉ số theo phút và nhịp sống (kế hoạch M0 bản 5, Task 10). Chỉ internal/platform/metrics dùng.

-- Cộng dồn một dòng chỉ số vào phút của nó. kind: 'h' histogram, 'c' counter, 'g' gauge. Gauge giữ giá trị cuối
-- (sum) và lớn nhất (max); histogram cộng từng ngăn (mọi dòng cùng số ngăn, len(HistBoundsMs)+1).
-- name: UpsertMetricMinute :exec
INSERT INTO platform.metrics_minute AS m (bucket, process, name, label, count, sum, max, hist)
VALUES (@bucket, @process, @name, @label, @count, @sum, @max, sqlc.narg(hist)::int[])
ON CONFLICT (bucket, process, name, label) DO UPDATE
SET count = m.count + EXCLUDED.count,
    sum   = CASE WHEN @kind::text = 'g' THEN EXCLUDED.sum ELSE m.sum + EXCLUDED.sum END,
    max   = GREATEST(m.max, EXCLUDED.max),
    hist  = CASE
        WHEN m.hist IS NULL OR EXCLUDED.hist IS NULL THEN COALESCE(EXCLUDED.hist, m.hist)
        ELSE ARRAY(
            SELECT COALESCE(m.hist[i], 0) + COALESCE(EXCLUDED.hist[i], 0)
            FROM generate_subscripts(EXCLUDED.hist, 1) AS i
            ORDER BY i
        )
    END;

-- name: UpsertHeartbeat :exec
INSERT INTO platform.process_heartbeats (process, role, at)
VALUES (@process, @role, @at)
ON CONFLICT (process) DO UPDATE
SET role = EXCLUDED.role,
    at   = EXCLUDED.at;

-- Tuổi nhịp sống của một tiến trình, theo đồng hồ của database (giây).
-- name: HeartbeatAgeSeconds :one
SELECT extract(epoch FROM now() - at)::double precision AS age_seconds
FROM platform.process_heartbeats
WHERE process = @process;

-- Báo cáo T2 (kế hoạch M7, Task 266): histogram cộng theo ngày. day_idx = số ngày tròn 24 giờ kể từ @from_at (giờ
-- Việt Nam không đổi giờ mùa hè); label rỗng = mọi nhãn, mọi tiến trình. bin = chỉ số ngăn từ 0.
-- name: MetricHistByDay :many
SELECT floor(extract(epoch FROM m.bucket - @from_at::timestamptz) / 86400)::int AS day_idx,
       (u.i - 1)::int AS bin,
       sum(u.h)::bigint AS n
FROM platform.metrics_minute AS m
CROSS JOIN LATERAL unnest(m.hist) WITH ORDINALITY AS u(h, i)
WHERE m.name = @name AND (@label::text = '' OR m.label = @label::text)
  AND m.bucket >= @from_at AND m.bucket < @to_at
GROUP BY 1, 2
ORDER BY 1, 2;

-- Tổng cột count (counter) theo ngày như MetricHistByDay.
-- name: MetricCountByDay :many
SELECT floor(extract(epoch FROM m.bucket - @from_at::timestamptz) / 86400)::int AS day_idx,
       coalesce(sum(m.count), 0)::bigint AS total
FROM platform.metrics_minute AS m
WHERE m.name = @name AND (@label::text = '' OR m.label = @label::text)
  AND m.bucket >= @from_at AND m.bucket < @to_at
GROUP BY 1
ORDER BY 1;
