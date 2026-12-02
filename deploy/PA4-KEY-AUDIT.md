# N1-04 — kiểm tra key không lộ

**Kết quả mới nhất 02/12/2026: VM PASS 10/10.** Người dùng gửi output chạy 08:08:18.854Z → 08:08:21.243Z (15:08 VN), mọi check đều PASS, gồm provider-error-logging bằng dữ liệu giả, providerRequests=0. Chưa phát hiện credential trong phạm vi env/frontend/log/sandbox đã kiểm. Đây không phải quét toàn bộ lịch sử log; log giới hạn 24h/10.000 dòng. Assistant không SSH/chạy VM. Chưa nhận output ACTIVATE_OK/image mới để gắn chính xác SHA cho report này; source đã prepare trước đó là 27b360a148a3.

Tình trạng 30/11/2026: đã kiểm local và nhận output kiểm VM do người dùng chạy lúc 23:07. **9/10 check PASS; provider-error-logging FAIL** bằng key/prompt giả. Chưa phát hiện key trong frontend đang phục vụ, env non-worker/sandbox hoặc phần log đã quét. Theo yêu cầu người dùng, giữ nguyên checker và tạo [issue #22 cho N2](https://github.com/minhthang2k5/leetkob/issues/22). Không khẳng định key thật đã lộ hay toàn bộ lịch sử log sạch.

## Chạy trên VM

Cập nhật bằng chứng 02/12/2026: người dùng chạy audit 07:51:55.628Z → 07:51:57.941Z trên worker image `leetkob-worker:427b526a5bcd` (ID `3d39be8ea9f3`). Vẫn 9/10 PASS và logger synthetic FAIL, overall FAIL. Tag này là PA3 PR #18, chưa chứa fix `12084a2`. Cần cập nhật app worker, không chỉ image held-out. Chưa có bằng chứng key thật đã lộ; scan 24h/10.000 dòng không đại diện toàn bộ lịch sử. Đây là output do người dùng cung cấp, assistant không chạy VM.

Chỉ cần copy `pa4-key-audit.sh` và `pa4-key-audit.mjs` vào `~/leetkob/deploy/`, sau đó chạy:

```bash
cd ~/leetkob
bash deploy/pa4-key-audit.sh
```

Không nhập/paste thêm key. Script chạy Node bên trong **worker tin cậy hiện có**, đọc key trong bộ nhớ để so sánh; không đưa key sang container mới, không ghi key ra file, đối số lệnh hoặc output. Không deploy, seed/reset DB hoặc gọi Gemini thật. Script tạo hai sandbox chỉ để inspect rồi xóa, và chấm một chương trình C++ nhỏ chỉ kiểm tên biến env; không cố in giá trị biến. Cả compile và run dùng runner/giới hạn đang triển khai. Không tắt dịch vụ hiện có.

| Check                                        | Điều kiện đạt                                                                                                                                             |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| configured-worker-key                        | Có credential cấu hình để đối chiếu giá trị; không có → BLOCKED                                                                                           |
| web-env, backend-env                         | Không có biến model API key hoặc giá trị key của worker                                                                                                   |
| served-frontend                              | Quét file trong `/srv` của web container đang phục vụ, không thấy key dạng phổ biến hoặc key hiện tại/biểu diễn URL/JSON/base64                           |
| worker-logs                                  | Không thấy key trong stdout/stderr log 24 giờ gần nhất, tối đa 10.000 dòng                                                                                |
| sandbox-image-env                            | Inspect env/config image trước; có key thì không tạo/chạy sandbox                                                                                         |
| sandbox-compile-inspect, sandbox-run-inspect | Config tạo bằng runner đã deploy không có key; network none, non-root, read-only, no privileges, cap-drop, giới hạn RAM/swap/pids, không bind/volume host |
| student-env-probe                            | Bài C++ không thấy tên biến KEY/TOKEN/SECRET/PASSWORD/DATABASE_URL; có thêm canary ở tiến trình audit để kiểm env không bị kế thừa                        |
| provider-error-logging                       | Mock HTTP 400 có key/prompt giả, ép nhánh production: console không được echo hai marker                                                                  |

Issue #22 đã được sửa trên main; lỗi logger 30/11 là lịch sử. Kiểm local sau rebase main 7e5f7d0 ngày 02/12 PASS (496 file tracked, 3 asset local, synthetic logger probe; 21/21 test audit). Chưa có report VM mới. Cần chạy lại trên worker image có bản sửa để chốt N1-04; không cần chờ toàn bộ nghiệm thu N1-02, nhưng report phải gắn với bản đang chạy. Chỉ copy source script hoặc git pull không thay thế việc build/recreate worker.

Report chỉ có mã check/kết quả/vị trí file và loại phát hiện, không có dòng log hay giá trị khớp. Exit 0 = các check PASS; exit 1 = có FAIL hoặc BLOCKED. Nếu command Docker/log quá lớn/bundle thiếu/symlink không kiểm được, script báo BLOCKED thay vì bỏ qua rồi PASS. Trước khi tạo sandbox, script từ chối launch args có key, env/env-file, mount/volume, privileged; không dùng chính phép audit để đưa key vào sandbox.

## Kiểm local và test

```powershell
npm.cmd run build:libs
npm.cmd run build --prefix frontend
node deploy/pa4-key-audit.mjs --mode local
node --test deploy/pa4-key-audit.test.mjs
```

Mode local quét file git đang track và `frontend/dist`; không tự đọc `.env` hay key trên máy. Nếu môi trường tiến trình đã có model key thì so sánh thêm giá trị, còn không chỉ quét pattern và ghi rõ phạm vi. Thiếu bundle/compiled checker → BLOCKED. Không quét toàn bộ lịch sử git, image layers, key cũ đã rotate, mọi cách obfuscate hay log đã bị rotate/xóa. Không coi tên biến `GEMINI_API_KEY` đơn thuần hoặc GPG public metadata là lộ key thật.

Test offline có ca sạch và ca cài credential giả vào source/JS build, env tên khác, stdout/stderr log; kiểm raw/URL/JSON/base64; sai cấu hình sandbox; missing build/key; cleanup khi inspect lỗi; probe logger có thể bắt leak và không bắt nhầm logger an toàn. Toàn bộ là fixture/canary giả, không dùng DB, key thật hoặc model thật.

Người dùng đã chạy script và gửi JSON: `2026-11-30T16:07:40.783Z` → `2026-11-30T16:07:42.788Z` (23:07 giờ Việt Nam). Chín check PASS gồm configured-worker-key, web-env, backend-env, served-frontend (3 file), worker-logs (24h/10.000 dòng), sandbox-image-env, sandbox-compile-inspect, sandbox-run-inspect, student-env-probe (ACCEPTED). Provider-error-logging FAIL với `syntheticOnly=true`, `providerRequests=0`; overall FAIL đúng với issue #22. Assistant ghi nhận bằng chứng người dùng cung cấp, không tự chạy lại VM.

Việc còn lại: N2 xử lý issue #22, review và triển khai theo quy trình của nhóm; N1 chạy lại audit trên bản đã sửa. Hiện người dùng không cần chạy lại cùng bản. N1-04 chưa được đánh dấu toàn bộ PASS.
