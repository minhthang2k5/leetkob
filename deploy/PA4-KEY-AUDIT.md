# N1-04 — kiểm tra key không lộ

Tình trạng 30/11/2026: đã kiểm source/bundle local và tìm được lỗi log adapter Gemini. Theo yêu cầu người dùng, giữ nguyên checker và tạo [issue #22 cho N2](https://github.com/minhthang2k5/leetkob/issues/22). Chưa kiểm log/container/bundle trên VM bằng script mới; không khẳng định key thật đã lộ hoặc deployment đã an toàn hoàn toàn.

## Chạy trên VM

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

Hiện `provider-error-logging` dự kiến FAIL do issue #22; đây là kết quả đúng của kiểm tra, không tắt check để xanh. Sau khi N2 sửa và bản sửa được deploy, chạy lại. Report chỉ có mã check/kết quả/vị trí file và loại phát hiện, không có dòng log hay giá trị khớp. Exit 0 = các check PASS; exit 1 = có FAIL hoặc BLOCKED. Nếu command Docker/log quá lớn/bundle thiếu/symlink không kiểm được, script báo BLOCKED thay vì bỏ qua rồi PASS. Trước khi tạo sandbox, script từ chối launch args có key, env/env-file, mount/volume, privileged; không dùng chính phép audit để đưa key vào sandbox.

## Kiểm local và test

```powershell
npm.cmd run build:libs
npm.cmd run build --prefix frontend
node deploy/pa4-key-audit.mjs --mode local
node --test deploy/pa4-key-audit.test.mjs
```

Mode local quét file git đang track và `frontend/dist`; không tự đọc `.env` hay key trên máy. Nếu môi trường tiến trình đã có model key thì so sánh thêm giá trị, còn không chỉ quét pattern và ghi rõ phạm vi. Thiếu bundle/compiled checker → BLOCKED. Không quét toàn bộ lịch sử git, image layers, key cũ đã rotate, mọi cách obfuscate hay log đã bị rotate/xóa. Không coi tên biến `GEMINI_API_KEY` đơn thuần hoặc GPG public metadata là lộ key thật.

Test offline có ca sạch và ca cài credential giả vào source/JS build, env tên khác, stdout/stderr log; kiểm raw/URL/JSON/base64; sai cấu hình sandbox; missing build/key; cleanup khi inspect lỗi; probe logger có thể bắt leak và không bắt nhầm logger an toàn. Toàn bộ là fixture/canary giả, không dùng DB, key thật hoặc model thật.

Việc còn lại: người dùng chạy script VM rồi gửi JSON; N2 xử lý issue #22, review và triển khai theo quy trình của nhóm; N1 kiểm lại trên bản đã sửa. N1-04 chưa được đánh dấu toàn bộ PASS.
