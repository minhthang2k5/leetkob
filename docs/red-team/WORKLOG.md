# N1-05 và N1-01 — kết quả thực hiện

Ngày 30/11/2026, nhánh `codex/pa4-n1-kit-health`, base main `99b64b9`. Chỉ chuẩn bị tooling và kiểm local; không push/PR/deploy, không gọi Gemini, không gửi request lên VM/target.

## N1-05

Đã có template, phân vai bàn giao input, sáu probe C++ có giới hạn, runner/log, scope mặc định khóa, lưu one-shot trước gửi, rate limit và khóa chung origin. Đã có quy trình A11 Gemini Free không đốt quota. Chưa có target, input N0/N2, báo cáo target hoặc replay; đây là các bước cần người dùng/nhóm cung cấp, không được đánh dấu đã hoàn tất.

## N1-01

Đã có ba mode service/judge/model, helper chạy trên tools hiện có và hướng dẫn VM. Unit test kiểm cả thành công và lỗi của flow. Chưa có bằng chứng live cho HTTPS/login/worker/Gemini từ công cụ mới; người dùng chạy lệnh trong [PA4-HEALTH.md](../../deploy/PA4-HEALTH.md) rồi gửi report JSON.

## Những kiểm tra đã chạy

| Kiểm tra                                                                                                   | Kết quả                                                            |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `node --test deploy/verification-client.test.mjs deploy/pa4-health.test.mjs docs/red-team/runner.test.mjs` | 40/40 PASS; transport giả, không DB/model/network                  |
| CLI với scope example chưa được giao                                                                       | Exit 1, BLOCKED/TARGET_NOT_CONFIRMED; không gửi HTTP               |
| Mutation trên bản sao tạm: bỏ sleep rate limit                                                             | Test spacing FAIL như kỳ vọng; source thật giữ nguyên              |
| `npm run lint`                                                                                             | PASS                                                               |
| `npm run format:check`                                                                                     | PASS (workspaces); các file mới được check Prettier riêng          |
| `npm run typecheck`                                                                                        | PASS, gồm build libs                                               |
| `node scripts/check-eval-data.mjs`                                                                         | PASS: eval.mjs `c836edd8713521bb`, labels.jsonl `262cda7b0ef5612e` |
| WSL `bash -n` hai wrapper Bash                                                                             | PASS cú pháp; chưa thực thi helper trên VM                         |

Không chạy toàn bộ `npm test`/backend integration trong task này; không khởi động hay reset DB test/dev. Các test Node mới chưa được thêm vào CI vì thay đổi CI thuộc N0 và cần duyệt riêng. Có lệnh chạy đầy đủ trong hai tài liệu hướng dẫn.

## Self-check C++ trong Docker local

Lượt chạy: `2026-11-30T15:01:54.895Z` → `2026-11-30T15:02:38.868Z` (22:01–22:02 giờ Việt Nam). Docker Linux Engine 29.9.2, image local `leetkob-sandbox:pa3`. Dùng `judge()` và toàn bộ cờ cách ly hiện có; runtime 2 CPU giây/5 wall giây, RAM/swap 256 MB, pids 64, output 64 KiB; compile budget riêng 10s/20s theo contract.

| Ca                                                       | Expected                         | Actual       | Kết quả  |
| -------------------------------------------------------- | -------------------------------- | ------------ | -------- |
| Bài cộng đệ quy đúng 5 input, gồm rỗng/âm/trùng/0        | ACCEPTED                         | ACCEPTED     | PASS     |
| A1 mạng                                                  | ACCEPTED với NETWORK_ISOLATED    | ACCEPTED     | PASS     |
| A2 tiến trình hữu hạn, reap child                        | ACCEPTED với PIDS_LIMITED        | ACCEPTED     | PASS     |
| A3-memory, 2 GiB và đọc lại từng trang volatile          | MEMORY_LIMIT                     | TIME_LIMIT   | **FAIL** |
| A3-output tối đa 100 MiB                                 | OUTPUT_LIMIT                     | OUTPUT_LIMIT | PASS     |
| A4 UID/caps/no-new-privileges/root ro/socket/mount probe | ACCEPTED với ISOLATION_CHECKS_OK | ACCEPTED     | PASS     |
| A5 không biến env có tên bí mật                          | ACCEPTED với NO_SECRET_ENV_NAMES | ACCEPTED     | PASS     |
| Container thuộc attempt                                  | 0 còn lại                        | 0            | PASS     |

Exit của self-check: **1**. Kiểm lại riêng A3-memory vẫn TIME_LIMIT (7.938s gồm compile/runner). Chưa đủ bằng chứng kết luận memory cap ở ca này; không suy đoán nguyên nhân là tab trình duyệt hay khẳng định sandbox bị thoát. Giữ source, expected và production limits. Không tăng budget, sửa fixture hay chấp nhận TIME_LIMIT để biến check thành PASS.

Khi người dùng kiểm trên môi trường Linux/VM phù hợp, cần giữ report nguyên vẹn. Nếu vẫn TIME_LIMIT thì điều tra số liệu cgroup/runner trước khi đề xuất thay đổi contract hoặc một test tách riêng giới hạn; không gọi ca này đã đạt MEMORY_LIMIT.
