# N1-01 — kiểm tra deployment PA#4

Chạy mỗi sáng/tối và sau deploy. Các script giữ deployment hiện có, không deploy, migrate, seed lại mật khẩu hay gọi model trừ khi chọn `model`.

| Chế độ                    | Việc thực hiện                                                                                    | PASS nghĩa là                                                                                                          |
| ------------------------- | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `service` (mặc định)      | GET trang chủ/health HTTPS, login admin/TA/SV                                                     | HTML, backend healthy, ba tài khoản đúng vai trò; **chưa kiểm worker/model**                                           |
| `judge`                   | Các bước service, TA tạo lab DRAFT riêng, SV nộp bài tổng đệ quy, chờ worker tối đa khoảng 2 phút | HTTP 202 → JUDGED/ACCEPTED, đúng 5/5 test gồm rỗng/âm/trùng/0, C1 PASS/HARD_RULE, DB không có model call cho bài này   |
| `model` (chọn tường minh) | Như judge, thêm constraint đệ quy semantic                                                        | C2 PASS/MODEL và đúng một ModelCall Gemini OK có provider request ID, token count; không nhận chỉ JUDGED/UNSURE là đạt |

`service` tạo session đăng nhập; `judge/model` mỗi lượt tạo một lab và bài nộp mới, giữ DRAFT để đối chiếu. Không tự review/publish/xóa. Chạy `judge` cho kiểm worker định kỳ; chỉ chạy `model` khi cần nghiệm thu Gemini, giữ quota Free. Không tự bật billing, đổi key hay MODEL_OFF.

## Chạy trên VM

Sau khi bạn đưa các file công khai mới vào `~/leetkob/deploy/`, chạy:

```bash
cd ~/leetkob
umask 077
mkdir -p deploy/reports
set -o pipefail
bash deploy/pa4-health.sh --mode service | tee "deploy/reports/service-$(date -u +%Y%m%dT%H%M%SZ).json"
bash deploy/pa4-health.sh --mode judge | tee "deploy/reports/judge-$(date -u +%Y%m%dT%H%M%SZ).json"
```

Helper dùng image maintenance đã có (`--pull never`, không build lại app, không khởi động dịch vụ phụ thuộc). Nó chỉ copy ba file `.mjs` công khai vào thư mục tạm rồi mount read-only ở `/app/deploy`. Không mount thư mục chứa `.env.worker`, không đưa Gemini key vào tools hay sandbox. Compose truyền ba mật khẩu từ `.env.accounts` và DB config đang dùng. Mật khẩu trong file phải đúng với DB; file chưa được seed không tự đổi tài khoản DB.

Danh sách tối thiểu cần copy nếu chưa cập nhật source: `pa4-health.sh`, `pa4-health.mjs`, `pa4-health-core.mjs`, `verification-client.mjs`. Helper chỉ chạy được nếu VM đã có `compose.sh`, compose config, `.env`, `.env.accounts` và image tools như deployment hiện tại. Thay đổi Dockerfile chỉ đưa script vào các lần build tools sau này; helper cũng dùng được với image tools cũ.

Khi muốn nghiệm thu Gemini thật (worker đã được cấu hình Gemini Free và `MODEL_OFF=0`):

```bash
cd ~/leetkob
umask 077
set -o pipefail
bash deploy/pa4-health.sh --mode model | tee "deploy/reports/model-$(date -u +%Y%m%dT%H%M%SZ).json"
```

Không cần gửi key cho assistant hay đưa key vào lệnh này. Mỗi bài có một call dự kiến; lỗi API/429, timeout, MODEL_OFF, thiếu request ID hoặc semantic không PASS đều báo FAIL. Không tự retry. Báo cáo chỉ giữ metadata provider/model/requestId/token/ms/cost cho đúng bài thử; không đọc prompt hay code từ bảng ModelCall. `costUsd` là số liệu tính của ứng dụng, không khẳng định hóa đơn Gemini Free phải trả tiền.

Exit 0 = PASS đúng phạm vi chế độ; exit 1 = FAIL/config/IO error. Đọc `error`, `checks`, `labId/submissionId` rồi kiểm tra bài tương ứng bằng TA. Không đưa log thô có key/prompt/dữ liệu thật vào git. File report được gitignore. Không dùng `--out` với helper vì mount script read-only và container tạm; dùng `tee` như trên với `pipefail`.

Nếu chạy trực tiếp Node ngoài VM: script không tự load `.env`; bạn phải chủ động cấp đúng ba `SEED_PASSWORD_*` và, ở judge/model, `DATABASE_URL` đúng deployment. Mặc định chỉ origin HTTPS đã whitelist; tùy chọn `--origin http://localhost:8080` dành cho demo local. Tests offline dùng request giả, không đọc DATABASE_URL.

## Theo dõi hoạt động

Mỗi sáng/tối: ghi giờ + kết quả service/judge. Không tắt deployment khi vẫn đang chấm. Trong phiên SSH riêng có thể đọc log worker:

```bash
cd ~/leetkob
sudo bash deploy/compose.sh logs --since 30m worker
```

Đối chiếu event `claimed`/`judged` theo submissionId với bài trong UI; xem FAILED/retries và queue bị kẹt. Những event này không đủ để khẳng định ai đang tấn công hoặc Gemini đã chấm đúng: phải đối chiếu source/kết quả bằng quyền TA. Chỉ gửi báo cáo JSON an toàn của script hoặc log đã che, không gửi `.env`/key/token. Không đặt cron tự gọi Gemini.

## Acceptance tests và trạng thái

```bash
node --test deploy/verification-client.test.mjs deploy/pa4-health.test.mjs
```

| ID      | Điều kiện đạt                                                                                 | Cách chứng minh                                                                         |
| ------- | --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| AT-01.1 | HTTPS homepage HTML + backend health đúng                                                     | Mock cả thành công/thất bại; user chạy `service` trên VM                                |
| AT-01.2 | Ba account đúng role, không log password/token                                                | Unit test và report `service`                                                           |
| AT-01.3 | Nộp C++/worker/hard rule đúng 5 test, zero model calls                                        | Unit test kiểm flow và nhánh sai; self-check compile C++ thật local; user chạy `judge`  |
| AT-01.4 | Gemini thật có request ID/usage, C2 PASS/MODEL                                                | Unit test chặn fake/API error/timeout/UNSURE; **user chạy `model` mới chứng minh live** |
| AT-01.5 | Sai mật khẩu, worker kẹt/FAILED, wrong answer, thiếu test/model evidence đều exit/report FAIL | Unit test các nhánh lỗi; không nới expected hoặc timeout để xanh                        |

Người dùng đã chạy `judge` trên VM và gửi report PASS lúc 22:45 ngày 30/11/2026 (15:45 UTC): homepage/health, ba role login, chấm C++ 5/5 và zero model calls đều đạt. Lab `e89080d6-c9ed-4593-b5da-7f90a10eb3e7`, submission `5f62cf39-7313-4ba5-9297-f15e49c8dc22`. Assistant ghi nhận output người dùng cung cấp, không tự chạy lại VM. Mode model chưa chạy bằng công cụ mới; N1-05 chưa chạy target. Chi tiết trong [WORKLOG.md](../docs/red-team/WORKLOG.md).
