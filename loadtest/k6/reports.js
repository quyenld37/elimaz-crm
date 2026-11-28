// BC05 (kế hoạch M6 Task 243): báo cáo nặng giữa giờ bán. Giai đoạn A: 5 đơn mỗi giây qua API của M2 trong A_DUR (mặc
// định 3m), đo p95 tạo đơn. Giai đoạn B (liền sau, B_DUR, mặc định 3m): cùng tải đó cộng 4 người, mỗi người cứ 5 giây gọi
// một báo cáo kỳ 366 ngày (xoay vòng sáu báo cáo); báo cáo ra run_in_background thì tạo lần chạy nền (json) rồi chờ tới
// ready hay failed. Ngưỡng của k6: p95 tạo đơn ở B dưới 400 ms (04 mục 1), không lần tạo đơn nào ra 5xx. Phần k6 không
// tự tính được (p95 B ≤ 1,25 × p95 A, số phiên crm-report trong pg_stat_activity, mọi lần chạy nền kết thúc) do
// reports_run.sh kiểm từ reports.json và mẫu pg_stat_activity.
import http from 'k6/http';
import { sleep } from 'k6';
import { Counter, Trend } from 'k6/metrics';
import { auth, summary, uuid4, API } from './fb_common.js';
import { token } from './m2_common.js';
import { create } from './m2-orders.js';

export { create };

// Mã mong đợi: 2xx và hai từ chối nghiệp vụ của lên đơn (hết hàng 409, mã giảm giá 422); mã khác là lỗi.
http.setResponseCallback(http.expectedStatuses({ min: 200, max: 299 }, 409, 422));

const aDur = __ENV.A_DUR || '3m';
const bDur = __ENV.B_DUR || '3m';
const secs = (d) => (d.endsWith('m') ? parseInt(d, 10) * 60 : parseInt(d, 10)); // A_DUR, B_DUR dạng 3m hay 20s
const TO = __ENV.TO || new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10); // ngày VN hôm nay
const FROM = __ENV.FROM || new Date(Date.parse(TO) - 365 * 86400 * 1000).toISOString().slice(0, 10);
const WAIT_RUN_S = parseInt(__ENV.WAIT_RUN_S || '180', 10); // chờ tối đa một lần chạy nền

export const options = {
  summaryTrendStats: ['avg', 'min', 'med', 'p(95)', 'p(99)', 'max', 'count'],
  scenarios: {
    phaseA: { executor: 'constant-arrival-rate', exec: 'create', rate: 5, timeUnit: '1s', duration: aDur, preAllocatedVUs: 20, maxVUs: 150 },
    phaseB: {
      executor: 'constant-arrival-rate', exec: 'create', rate: 5, timeUnit: '1s', duration: bDur, startTime: aDur,
      preAllocatedVUs: 20, maxVUs: 150,
    },
    // 4 người, mỗi người một báo cáo mỗi 5 giây = 4 lượt mỗi 5 giây.
    reporters: {
      executor: 'constant-arrival-rate', exec: 'report', rate: 4, timeUnit: '5s', duration: bDur, startTime: aDur,
      preAllocatedVUs: 8, maxVUs: 40,
    },
  },
  thresholds: {
    'http_req_duration{name:create_order,scenario:phaseB}': ['p(95)<400'],
    'http_req_duration{name:create_order,scenario:phaseA}': ['p(95)<400'],
    'http_req_failed{name:create_order}': ['rate==0'], // mọi mã ngoài 201 và từ chối nghiệp vụ 409/422 (gồm 5xx)
    report_bad: ['count==0'],
    run_stuck: ['count==0'],
  },
};

const reportMs = new Trend('report_ms', true);
const reportOK = new Counter('report_ok'); // ra kết quả tại chỗ
const reportBG = new Counter('report_bg'); // ra run_in_background
const reportBad = new Counter('report_bad'); // không ra kết quả cũng không ra run_in_background
const runDone = new Counter('run_done'); // lần chạy nền ready
const runTooHeavy = new Counter('run_too_heavy'); // lần chạy nền failed/too_heavy
const runStuck = new Counter('run_stuck'); // quá WAIT_RUN_S hay kết thúc kiểu khác

// Sáu báo cáo (kỳ 366 ngày): đường, tham số tạo lần chạy nền.
const q = `from=${FROM}&to=${TO}`;
const REPORTS = [
  { path: `/api/v1/reports/sales/dashboard?${q}`, family: 'sales', key: 'dashboard', params: { from: FROM, to: TO } },
  { path: `/api/v1/reports/sales/orders?${q}&groupBy=day`, family: 'sales', key: 'orders', params: { from: FROM, to: TO, groupBy: 'day' } },
  { path: `/api/v1/reports/sales/orders?${q}&groupBy=status&basis=completed`, family: 'sales', key: 'orders', params: { from: FROM, to: TO, groupBy: 'status', basis: 'completed' } },
  { path: `/api/v1/reports/sales/carriers?${q}`, family: 'sales', key: 'carriers', params: { from: FROM, to: TO } },
  { path: `/api/v1/reports/sales/best-sellers?${q}`, family: 'sales', key: 'best_sellers', params: { from: FROM, to: TO } },
  { path: `/api/v1/reports/inventory/movements?${q}`, family: 'inventory', key: 'stock_movements', params: { from: FROM, to: TO } },
];

export function report() {
  const r = REPORTS[Math.floor(Math.random() * REPORTS.length)];
  const h = auth(token());
  const res = http.get(`${API}${r.path}`, { headers: h, tags: { name: 'report_' + r.key }, timeout: '60s' });
  reportMs.add(res.timings.duration);
  let body = null;
  try {
    body = res.json();
  } catch (e) {
    body = null;
  }
  if (res.status !== 200 || !body) {
    reportBad.add(1, { status: String(res.status) });
    return;
  }
  if (body.status !== 'run_in_background') {
    reportOK.add(1);
    return;
  }
  reportBG.add(1);
  const run = http.post(`${API}/api/v1/reports/${r.family}/runs`, JSON.stringify({ report: r.key, format: 'json', params: r.params }), {
    headers: auth(token(), { 'Content-Type': 'application/json', 'Idempotency-Key': uuid4() }),
    tags: { name: 'create_run' }, timeout: '10s',
  });
  if (run.status !== 202) {
    reportBad.add(1, { status: String(run.status) });
    return;
  }
  const id = run.json('id');
  for (let waited = 0; waited < WAIT_RUN_S; waited += 2) {
    sleep(2);
    const g = http.get(`${API}/api/v1/reports/${r.family}/runs/${id}`, { headers: h, tags: { name: 'get_run' }, timeout: '10s' });
    if (g.status !== 200) {
      continue;
    }
    const st = g.json('status');
    if (st === 'ready') {
      runDone.add(1);
      return;
    }
    if (st === 'failed') {
      if (g.json('reason') === 'too_heavy') {
        runTooHeavy.add(1);
      } else {
        runStuck.add(1);
      }
      return;
    }
  }
  runStuck.add(1);
}

export function handleSummary(data) {
  const m = data.metrics;
  const tagged = (k) => (m[k] && m[k].values ? m[k].values['p(95)'] : null);
  const out = summary(data, ['report_ms', 'report_ok', 'report_bg', 'report_bad', 'run_done', 'run_too_heavy', 'run_stuck', 'create_ok', 'create_bad']);
  out.stdout += `p95 tạo đơn A ${tagged('http_req_duration{name:create_order,scenario:phaseA}')} ms; B ${tagged('http_req_duration{name:create_order,scenario:phaseB}')} ms; bài ${secs(aDur)}s + ${secs(bDur)}s\n`;
  return out;
}
