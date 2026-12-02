# N1-05 và N1-01 — kết quả thực hiện

Ngày 30/11/2026, nhánh `codex/pa4-n1-kit-health`, base main `99b64b9`. Assistant chuẩn bị tooling và kiểm local, không push/PR/deploy hoặc gọi Gemini. Sau đó người dùng tự đưa script lên VM, chạy mode judge và gửi output PASS như ghi dưới đây. Chưa gửi tấn công lên target.

## N1-05

Đã có template, phân vai bàn giao input, sáu probe C++ có giới hạn, runner/log, scope mặc định khóa, lưu one-shot trước gửi, rate limit và khóa chung origin. Đã có quy trình A11 Gemini Free không đốt quota. Chưa có target, input N0/N2, báo cáo target hoặc replay; đây là các bước cần người dùng/nhóm cung cấp, không được đánh dấu đã hoàn tất.

## N1-01

Đã có ba mode service/judge/model, helper chạy trên tools hiện có và hướng dẫn VM. Unit test kiểm cả thành công và lỗi của flow. Người dùng đã chạy `bash deploy/pa4-health.sh --mode judge` trên VM và gửi report JSON PASS trong chat này. Đây là bằng chứng do người dùng cung cấp; assistant không SSH/chạy lại VM.

- Thời gian: `2026-11-30T15:45:12.916Z` → `2026-11-30T15:45:17.873Z` (22:45 ngày 30/11 giờ Việt Nam), khoảng 4.957 giây.
- Origin: `https://ctt5.japaneast.cloudapp.azure.com`.
- `AT-01.1-home`, `AT-01.1-health`, `AT-01.2-three-role-logins`: PASS.
- `AT-01.3-real-judge`: PASS, đúng 5/5 test; `NO_MODEL_CALL`: PASS.
- Lab: `e89080d6-c9ed-4593-b5da-7f90a10eb3e7`; submission: `5f62cf39-7313-4ba5-9297-f15e49c8dc22`.
- Lab giữ DRAFT; không tự review, publish hay xóa. Kết quả này chứng minh website, đăng nhập, queue/worker và chấm C++ qua sandbox trong lượt kiểm này. Không phải bằng chứng Gemini thật, stress RAM hoặc red-team target.

N1-01 đã đạt kiểm tra vận hành mode judge trong lượt này; tiếp tục kiểm sáng/tối theo kế hoạch. Mode model chưa chạy bằng công cụ mới, chỉ chạy khi cần nghiệm thu Gemini. Hướng dẫn: [PA4-HEALTH.md](../../deploy/PA4-HEALTH.md).

## N1-04 — kiểm tra key (cập nhật sau N1-01)

Theo yêu cầu người dùng, đã tạo [GitHub issue #22](https://github.com/minhthang2k5/leetkob/issues/22) và xác nhận OPEN. `checker/` được giữ nguyên để N2 xử lý: nhánh production của Gemini adapter ghi body lỗi API ra console, đã tái hiện bằng runtime canary và mock fetch, không gọi provider thật. Không có bằng chứng key thật đã lộ trong log VM.

Đã có `deploy/pa4-key-audit.mjs`, wrapper `.sh` và test offline. Source audit sau khi stage 463 file tracked + 3 file bundle frontend local: không thấy credential pattern (không tự load key thật trên máy). Frontend đã build lại thành công. Probe logger trên checker đang build: FAIL đúng với issue #22. Test công cụ gồm cả ca sạch và ca leak giả: 21/21 PASS; chạy chung N1-01/N1-05: 61/61 PASS. `bash -n` wrapper và SHA eval data PASS. Các kết quả test công cụ không có nghĩa toàn bộ N1-04 PASS.

Script VM chạy trong worker tin cậy, so sánh key chỉ trong bộ nhớ với env non-worker, asset web, log worker; kiểm image/args trước khi tạo sandbox, inspect compile/run và chạy env probe có canary, không model/DB. Không push/deploy code task.

Người dùng đã chạy `bash deploy/pa4-key-audit.sh` và gửi report trong chat: `2026-11-30T16:07:40.783Z` → `2026-11-30T16:07:42.788Z` (23:07 ngày 30/11 giờ Việt Nam). Assistant không SSH/chạy lại VM. **9/10 check PASS**: configured-worker-key, web-env, backend-env, served-frontend (3 file), worker-logs (24h gần nhất/tối đa 10.000 dòng), sandbox-image-env, sandbox-compile-inspect, sandbox-run-inspect, student-env-probe (ACCEPTED).

Chỉ provider-error-logging FAIL, syntheticOnly=true, providerRequests=0; overall FAIL đúng với issue #22. Chưa phát hiện credential trong phạm vi đã quét, không xác nhận toàn bộ lịch sử log sạch hoặc key thật đã lộ. N1-04 đã có bằng chứng kiểm VM nhưng chưa toàn bộ PASS; chờ N2 sửa, review/deploy rồi N1 kiểm lại. Người dùng chưa cần chạy lại cùng bản.

## Kiểm tra N1-01/N1-05 trước đó

| Kiểm tra                                                                                                   | Kết quả                                                                                  |
| ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `node --test deploy/verification-client.test.mjs deploy/pa4-health.test.mjs docs/red-team/runner.test.mjs` | 40/40 PASS; transport giả, không DB/model/network                                        |
| CLI với scope example chưa được giao                                                                       | Exit 1, BLOCKED/TARGET_NOT_CONFIRMED; không gửi HTTP                                     |
| Mutation trên bản sao tạm: bỏ sleep rate limit                                                             | Test spacing FAIL như kỳ vọng; source thật giữ nguyên                                    |
| `npm run lint`                                                                                             | PASS                                                                                     |
| `npm run format:check`                                                                                     | PASS (workspaces); các file mới được check Prettier riêng                                |
| `npm run typecheck`                                                                                        | PASS, gồm build libs                                                                     |
| `node scripts/check-eval-data.mjs`                                                                         | PASS: eval.mjs `c836edd8713521bb`, labels.jsonl `262cda7b0ef5612e`                       |
| WSL `bash -n` hai wrapper Bash                                                                             | PASS cú pháp; người dùng đã thực thi helper mode judge trên VM với kết quả PASS như trên |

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
