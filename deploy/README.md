# Phase 5 — Deploy LeeTKOB lên Azure Linux VM

Kiểm tra vận hành PA#4: [N1-01 health và nghiệm thu worker/Gemini](PA4-HEALTH.md). Bộ chuẩn bị red-team: [N1-05](../docs/red-team/README.md).

Hướng dẫn ngày 29/11/2026 cho Azure for Students với credit ban đầu $100. Luồng thực tế: frontend production → API → Postgres queue → worker → Docker sandbox → checker → TA review/publish. Cài mới mặc định `MODEL_OFF=1`; bản đang chạy đã bật Gemini và nghiệm thu qua API thật.

Trạng thái kiểm chứng được ghi riêng trong `VERIFICATION.md`. Chuẩn bị file/build local không có nghĩa VM đã được tạo, HTTPS đã hoạt động hoặc phase 5 đã nghiệm thu.

**Bản đang chạy:** <https://ctt5.japaneast.cloudapp.azure.com>, application release `dcb650adf071`; VM `leetkob-vm-2`, **Standard_B2ls_v2, 2 vCPU/4 GiB, Ubuntu 24.04 x64, Japan East**, IP `20.89.18.85`. Worker dùng `MODEL_OFF=0`, `CHECKER_PROVIDER=gemini`, `GEMINI_MODEL=gemini-2.5-flash`, cap cấu hình $3/lab. Đã nghiệm thu 5 login, nộp C++ → chấm 6/6 → Gemini thật → TA review → publish/replay và SV đọc kết quả; xem [bằng chứng](VERIFICATION.md). Không coi nghiệm thu API là kiểm thử giao diện.

**Nguồn và bản chạy khác nhau:** PR #15 tại commit `232c0e7` đạt cả 9 checks, gồm SonarCloud. Bản sửa Caddy non-root và helper nghiệm thu mới trong PR chưa được triển khai lên bản chạy trên.

## Đăng nhập và nghiệm thu đang có

| Username  | Biến mật khẩu riêng trên VM  | Vai trò                    |
| --------- | ---------------------------- | -------------------------- |
| `admin`   | `SEED_PASSWORD_ADMIN`        | Admin                      |
| `ta.a`    | `SEED_PASSWORD_TA_A`         | TA lớp CSC13114-01         |
| `ta.b`    | `SEED_PASSWORD_TA_B`         | TA lớp CSC13114-02         |
| `sv.an`   | `SEED_PASSWORD_STUDENT_AN`   | Sinh viên lớp CSC13114-01  |
| `sv.binh` | `SEED_PASSWORD_STUDENT_BINH` | Sinh viên thứ hai cùng lớp |

Xem mật khẩu tại `nano ~/leetkob/deploy/.env.accounts` trong phiên SSH riêng. Chỉ sửa file chưa đổi mật khẩu DB; cả 5 giá trị phải dài ít nhất 12 ký tự, sau đó áp dụng bằng:

```bash
cd ~/leetkob
sudo bash deploy/compose.sh --profile tools run --rm --pull never maintenance node backend/seed-dist/prisma/accounts.js
```

Chờ `[Accounts] Ready` rồi đăng nhập lại; thao tác xóa session cũ của 5 tài khoản, giữ lab và bài nộp. Cả 5 tài khoản đã đăng nhập thành công trong lần nghiệm thu API cuối.

[Lab preorder đã nghiệm thu](https://ctt5.japaneast.cloudapp.azure.com/labs/7919dca0-a688-40ec-a5ff-dca6aa59053b) đã PUBLISHED; submission `3c453647-8e81-4ac2-b86a-f0c384525951` đạt 6/6. Gemini trả C2 PASS/MODEL với request ID `rcALa92YG9by2roP8vu3wAM`; C1 PASS/HARD_RULE. Lab đã công bố không nhận bài mới: tạo lab DRAFT riêng nếu muốn nộp thử tiếp.

## Luồng deploy VM 4 GiB

### Script cho VM2 Japan East

Người dùng đã chạy upload, prepare và start-new thành công; 4 migration được áp dụng và 5 tài khoản được tạo. Lỗi quyền source trong helper ban đầu đã được sửa và build lại thành công. Các lệnh sau dành cho dựng mới hoặc thao tác cụ thể theo mô tả, không phải yêu cầu chạy lại toàn bộ trên deployment đang hoạt động.

Trên PowerShell, trong repo:

```powershell
.\deploy\upload-vm2.ps1 -KeyPath "DUONG_DAN_KEY_VM2.pem"
```

Script đóng gói **HEAD local**, không pull main, không cần Docker trên Windows. Chỉ application code đã commit được export; helper `vm2.sh` mới được tải riêng, cả hai file đều kiểm tra SHA-256. Không đưa `.env`, key hoặc DB từ máy cá nhân vào archive. Nếu script báo tracked files chưa commit, review/commit trước. Kết nối lần đầu yêu cầu tự kiểm chứng SSH fingerprint bằng Azure Console/Run Command. Thư mục `~/leetkob` đích phải trống để tránh ghi đè deployment.

Sau upload, SSH vào VM2 bằng key tương ứng và chạy:

```bash
bash ~/leetkob/deploy/vm2.sh prepare
```

`prepare` cài Docker nếu chưa có, tạo credentials mode 600 nếu cả ba file chưa tồn tại và build tuần tự. Có thể chạy lại sau lỗi build, giữ credentials. Bước này dừng trước khi tạo DB/chạy app.

Nếu bản helper ban đầu đã giải nén source với `umask 077`, maintenance có thể báo `EACCES /app/package.json`: Docker COPY giữ quyền source, còn container chạy bằng user `node`. Helper đã sửa để giải nén source với umask 022, giữ secret mode 600, và kiểm tra đọc file bằng user container sau build. Với VM đã upload, tải riêng helper mới bằng SCP, rồi chạy `bash ~/leetkob/deploy/vm2.sh repair-source SHA256_CUA_ARCHIVE` và `prepare` lại trước khi thử `start-new`. `repair-source` xác minh checksum archive gốc còn lưu trên VM, chỉ khôi phục các source đầu vào Docker, không ghi đè `.env*` hoặc database. Không chạy lại uploader trên thư mục deployment đang có dữ liệu; không dùng `chmod -R 777` hoặc chuyển container sang root.

**Chỉ khi muốn demo với database mới**, chạy:

```bash
bash ~/leetkob/deploy/vm2.sh start-new
```

Lệnh chạy migration, seed năm tài khoản vào database mới, bật app và kiểm tra HTTPS; giữ `MODEL_OFF=1`. Không dùng bước này cho database khôi phục từ backup. Xem mật khẩu riêng bằng `nano ~/leetkob/deploy/.env.accounts`, không gửi nội dung file vào chat.

Sau khi app chạy, có thể tự nhập key ẩn và tên model cụ thể:

```bash
bash ~/leetkob/deploy/vm2.sh gemini
bash ~/leetkob/deploy/vm2.sh status
```

Bước `gemini` kiểm tra API metadata và tên model hỗ trợ generateContent trước khi bật `MODEL_OFF=0` và recreate worker. Không để trống model. Không gọi generateContent trong bước này; phải nộp bài demo để kiểm chứng lời gọi và verdict thật. Metadata thành công không bảo đảm model có quota/quyền generateContent. Các script không push GitHub hoặc thiết lập CD.

1. Xác nhận thông tin VM, SSH, DNS và NSG theo mục 1. Kiểm tra RAM/CPU/disk thực tế sau khi kết nối.
2. Đóng gói source của commit đã kiểm chứng trên PC, upload source và cài Docker trên VM theo mục 2–3.
3. Tạo credentials riêng trên VM; đặt `DEPLOY_SMALL=0` và dùng `compose.prod.yaml`. Không áp dụng `compose.small.yaml`, giới hạn heap/pool/RAM của profile 1 GiB hoặc bắt buộc tạo swap.
4. Build các image tuần tự ngay trên VM bằng Dockerfile hiện có, trước khi bật ứng dụng; không cần chuyển bundle image lớn từ PC. Build dùng lockfile và tag commit, không cần cài Node/npm trực tiếp lên host.
5. Chạy Postgres → migration chính thức → seed 5 tài khoản → backend/worker/web; ban đầu một worker, một job tại một thời điểm.
6. Bật HTTPS theo DNS thật; chạy smoke `MODEL_OFF=1` qua luồng API → queue → sandbox → checker thật → review/publish. Kiểm tra tiếp trên giao diện.
7. Kiểm tra khôi phục job/restart, đo RAM/CPU khi chấm, backup và restore vào DB riêng, tải backup ra ngoài VM.
8. Sau nghiệm thu offline mới cấu hình model thật cùng Người 2 và bàn giao URL, tài khoản riêng, vận hành/rollback. Chưa đánh dấu phase 5 hoàn thành trước khi quan sát kết quả trên VM này.

Sandbox SV giữ nguyên compile 10s CPU/20s wall, runtime 2s CPU/5s wall, RAM 256 MiB bằng memory-swap, pids 64 và toàn bộ cờ cách ly. RAM host tăng không làm thay đổi giới hạn chấm bài.

## 1. Thông tin VM và điều kiện trước deploy

Thông tin hiện tại đã ghi ở đầu tài liệu. Khi dựng deployment khác, xác nhận các thông tin sau:

- Tên VM/resource group, **Size/SKU**, số vCPU, RAM 4 GiB và region.
- OS/version và kiến trúc; luồng hiện có hỗ trợ **Ubuntu 22.04/24.04 LTS x86-64**. Kiểm tra trước nếu VM dùng image/kiến trúc khác.
- Public IP và **FQDN thật** từ Public IP → Configuration → DNS name label. Không suy ra hostname từ region hoặc tái sử dụng IP cũ khi chưa xác nhận.
- SSH username và **đường dẫn file key trên máy bạn**; không gửi nội dung private key/password.
- Giá VM hiển thị trên Portal, loại/dung lượng disk và thời gian dự kiến chạy demo; không dùng giá của SKU hoặc region khác để dự toán.

Điều kiện mạng: public IP Standard/static; NSG cho TCP 80/443 từ Internet, TCP 22 từ IP quản trị `/32`. PostgreSQL và Docker API không public; không mở 3000, 5432, 2375/2376. DNS phải trỏ đúng public IP để xin HTTPS. [Hướng dẫn DNS label Azure](https://learn.microsoft.com/en-us/azure/virtual-machines/create-fqdn).

## 2. Đóng gói release trên máy Windows

Chỉ đóng gói từ commit đã review/kiểm chứng, gồm sandbox/worker và checker mới. Lịch sử repo có PR #11 được merge vào nhánh contract thay vì main; nhánh phase 5 đã tích hợp prerequisite, không mặc định main cũ đủ để chấm bài.

Tại PowerShell trong repo:

```powershell
git status --short
git rev-parse --short HEAD
git archive --format=tar --output="$env:TEMP\leetkob-release.tar" HEAD
```

Ghi SHA ở dòng thứ hai làm `RELEASE_TAG`. Archive không chứa `.git`, file untracked, node_modules hoặc các `.env` bị ignore. Code deploy chưa commit sẽ không có trong archive: chỉ dùng sau khi phần chuẩn bị đã được commit. Không cần push repo hoặc token GitHub lên VM.

## 3. SSH và tải release lên

Thay đường dẫn key, SSH username (`azureuser` chỉ là ví dụ) và DNS thật của VM 4 GiB:

```powershell
ssh -i "$env:USERPROFILE\Downloads\vm-leetkob-demo_key.pem" azureuser@YOUR_AZURE_DNS
```

Kiểm tra SSH host-key fingerprint bằng Azure Run Command/Console nếu đây là lần đầu; không tắt host-key checking. Trên VM:

```bash
mkdir -p ~/leetkob
chmod 700 ~/leetkob
```

Ở PowerShell máy bạn, cửa sổ khác:

```powershell
scp -i "$env:USERPROFILE\Downloads\vm-leetkob-demo_key.pem" "$env:TEMP\leetkob-release.tar" azureuser@YOUR_AZURE_DNS:~/leetkob-release.tar
```

Trên VM:

```bash
cd ~/leetkob
(umask 022; tar --no-same-owner --no-same-permissions -xf ~/leetkob-release.tar)
sudo bash deploy/bootstrap-ubuntu.sh
```

Script cài Docker Engine + Compose plugin từ repo Docker chính thức, chấp nhận Ubuntu 22.04/24.04 amd64. Sau cài phải thấy cgroup version 2; dừng để kiểm tra nếu host báo v1. Dùng `sudo docker` trong hướng dẫn, không tự cấp thêm user vào nhóm Docker. [Nguồn cài Docker](https://docs.docker.com/engine/install/ubuntu/).

## 4. Tạo cấu hình và mật khẩu riêng trên VM

Trong `~/leetkob`, thay DNS và SHA release:

```bash
RELEASE_TAG=YOUR_VERIFIED_SHORT_SHA
SITE_ADDRESS=YOUR_AZURE_DNS
DOCKER_GID=$(stat -c '%g' /var/run/docker.sock)
sudo docker run --rm --user "$(id -u):$(id -g)" \
  --mount type=bind,src="$PWD/deploy",dst=/work -w /work \
  node:20-bookworm-slim node init-env.mjs "$SITE_ADDRESS" "$RELEASE_TAG" "$DOCKER_GID"
chmod 600 deploy/.env deploy/.env.worker deploy/.env.accounts
printf '\nDEPLOY_SMALL=0\n' >> deploy/.env
```

Đây là container quản trị tạo file cấu hình, **không phải sandbox sinh viên**. Script không overwrite file đã tồn tại, không in secret. Ba file đều gitignore:

- `deploy/.env`: DB URL/password, sampling seed ổn định, release tag, DNS, model-off/cap.
- `deploy/.env.accounts`: 5 password ngẫu nhiên cho `admin`, `ta.a`, `ta.b`, `sv.an`, `sv.binh`. Xem bằng editor trên VM khi cần đăng nhập, lưu vào password manager riêng; không paste vào chat/log/README.
- `deploy/.env.worker`: key/model Gemini hoặc Anthropic. Chỉ worker được nhận file này. API/web/Postgres/sandbox không nhận key.

Không chạy `docker compose config` không có `--quiet`, vì nó có thể in secret đã resolve. Không đổi DB password trong `.env` sau khi volume đã có dữ liệu mà không làm quy trình rotate tương ứng trong PostgreSQL.

## 5. Build image và chuẩn bị database

Trên VM 4 GiB, build từng image theo thứ tự dưới đây khi stack chưa chạy để hạn chế build đồng thời tranh RAM. Kiểm tra `free -h` và dung lượng trước khi build; nếu có lỗi tài nguyên, chẩn đoán trước khi điều chỉnh. Swap host không phải điều kiện bắt buộc và không thay thế giới hạn sandbox.

```bash
cd ~/leetkob
sudo bash deploy/compose.sh --profile tools config --quiet
sudo bash deploy/compose.sh --profile tools build backend
sudo bash deploy/compose.sh --profile tools build worker
sudo bash deploy/compose.sh --profile tools build web
sudo bash deploy/compose.sh --profile tools build maintenance
sudo docker build -t leetkob-sandbox:pa3 sandbox
sudo bash deploy/compose.sh up -d --no-build postgres
sudo bash deploy/compose.sh --profile tools run --rm --pull never maintenance
sudo bash deploy/compose.sh --profile tools run --rm --pull never maintenance node backend/seed-dist/prisma/accounts.js
```

Maintenance mặc định chỉ chạy migration chính thức `prisma migrate deploy`; lệnh thứ hai seed 5 tài khoản thật, không seed token mock/lab test. Seed chạy lại sẽ đổi password theo file và xóa session cũ, giữ lab/bài nộp. Cả 5 giá trị `SEED_PASSWORD_*` phải có ít nhất 12 ký tự; thiếu/ngắn thì script dừng trước khi sửa DB. Sửa file `.env.accounts` phải chạy lại seed mới áp dụng; không cần restart dịch vụ. Không dùng `prisma migrate dev`, reset database hoặc chạy Vitest trên DB deploy.

Các image backend/worker/web/tools mang tag release, không đưa key vào build args/layers. Node 20 giữ đúng stack repo; cần kế hoạch nâng runtime riêng sau bài nộp. Docker CLI được đặt trong worker để gọi Docker Engine **của host** qua socket. Chỉ worker mount socket; container code SV không mount socket/host/env. Hạ tầng cần Linux cgroup v2.

## 6. Bật dịch vụ và HTTPS

Web image chạy UID/GID `10001:10001`, drop toàn bộ capabilities. Sysctl `net.ipv4.ip_unprivileged_port_start=0` chỉ áp dụng trong network namespace của container web để Caddy bind cổng 80/443. Volume mới lấy quyền sở hữu từ image. Khi **nâng cấp deployment cũ đã chạy Caddy root**, dừng riêng web và chuyển quyền hai volume chứng chỉ/config trước khi bật image mới (giữ nguyên dữ liệu):

```bash
sudo bash deploy/compose.sh stop web
sudo docker run --rm --network none --cap-drop ALL --cap-add CHOWN --cap-add DAC_OVERRIDE --user 0:0 \
  --mount type=volume,src=leetkob-prod_caddy_data,dst=/data \
  --mount type=volume,src=leetkob-prod_caddy_config,dst=/config \
  caddy:2-alpine chown -R 10001:10001 /data /config
```

Đây là helper quản trị volume Caddy, không phải sandbox sinh viên. Chỉ chạy khi hai volume có đúng tên trên (`sudo docker volume inspect leetkob-prod_caddy_data leetkob-prod_caddy_config`); nếu tên khác thì đối chiếu project Compose trước. Không chạy bước này cho database volume. VM đang chạy chưa được cập nhật chỉ bằng việc push PR.

```bash
sudo bash deploy/compose.sh up -d --no-build backend worker web
sudo bash deploy/compose.sh ps
sudo bash deploy/compose.sh logs --tail 50 worker web
curl --fail "https://$SITE_ADDRESS/health"
```

DNS phải trỏ về VM và NSG cho 80/443. Caddy tự xin/gia hạn chứng chỉ công khai và redirect HTTP sang HTTPS; volume `caddy_data` giữ chứng chỉ. Không bỏ qua cảnh báo chứng chỉ để demo. [Điều kiện automatic HTTPS](https://caddyserver.com/docs/automatic-https).

API `/health` và healthcheck web chỉ chứng minh service sống; chưa chứng minh worker chấm được. Postgres không publish port ra host. Worker không có HTTP port; xem trạng thái container và kiểm chứng bằng một bài nộp thực tế ở bước 7.

Theo dõi `free -h` và `sudo docker stats --no-stream` khi idle và khi có bài đang chấm; ghi cả tài nguyên sandbox tạm thời và dấu hiệu OOM/restart. Chỉ tăng số worker sau khi đo trên VM 4 GiB thật. Không dùng snapshot profile 1 GiB local để khẳng định khả năng tải của VM này.

## 7. Nghiệm thu bằng API và giao diện thật

Smoke dưới đây chỉ dành cho lần nghiệm thu offline với worker thật sự ở `MODEL_OFF=1`. Bản hiện tại đang bật Gemini nên không chạy lệnh này để kết luận nghiệm thu model thật; bằng chứng model thật đã ghi trong `VERIFICATION.md`.

```bash
sudo bash deploy/compose.sh --profile tools run --rm --pull never maintenance node deploy/smoke.mjs "https://$SITE_ADDRESS"
```

Lệnh tạo một lab có tên `Deployment verification ...` qua API thật, thử 5 login, nộp bài, đợi worker/Docker chấm, kiểm tra luật cứng/UNSURE, tenant và privacy, publish bị chặn trước review, TA review rồi publish/replay. Nó không gọi model, không sửa/xóa dữ liệu sẵn có; lab nghiệm thu được giữ trong DB để xem lại. Chỉ chấp nhận thông báo PASS sau khi lệnh thật chạy xong.

Các helper nghiệm thu gửi mật khẩu nên chỉ chấp nhận hai DNS Azure HTTPS đã khai báo trong `verification-client.mjs`, hoặc loopback cố định `http://localhost`, `http://localhost:8080`. HTTP qua mạng container không được chấp nhận; maintenance trên VM dùng DNS HTTPS công khai như lệnh ở trên. Chúng chặn redirect và chỉ gọi các route API chứa UUID v4 hợp lệ. Khi đổi deployment hostname, phải review và cập nhật allowlist trước. Kiểm tra bảo vệ này offline bằng `node --test deploy/verification-client.test.mjs`; test dùng fetch mock, không đọc credentials hay gọi mạng.

Mở browser cùng URL: login `ta.a` bằng password riêng → lớp `CSC13114-01` → tạo lab hoặc mở lab nghiệm thu → review queue. Login `sv.an` trong browser profile khác → nộp C++ hoàn chỉnh → thấy QUEUED/RUNNING/JUDGED. Trước publish SV không thấy verdict/deduction. TA review mọi VIOLATION/UNSURE/sampled PASS rồi publish.

Kiểm tra restart: nộp một bài khác vào lab còn DRAFT, restart worker, xác nhận vẫn có một bộ verdict; restart stack, xác nhận tài khoản/lab còn nguyên. Không publish một lab khi vẫn còn job đang chấm: chính sách chặn QUEUED/RUNNING ở backend còn cần N0 chốt, không tự coi review count = 0 là đã xử lý hết hàng đợi.

Helper `deploy/restart-check.mjs` kiểm chứng bằng một bài merge sort đệ quy hoàn chỉnh với 5 input gồm rỗng, một phần tử, số âm/trùng, đảo ngược và đã sắp xếp. Chạy lúc demo chưa có người dùng, giữ `MODEL_OFF=1`:

```bash
sudo bash deploy/compose.sh stop worker
sudo bash deploy/compose.sh --profile tools run --rm --pull never -T maintenance \
  node deploy/restart-check.mjs queue "https://$SITE_ADDRESS"
# Ghi lại labId và submissionId vừa in; bài phải còn QUEUED khi worker dừng.
sudo bash deploy/compose.sh up -d --no-build worker
sudo bash deploy/compose.sh --profile tools run --rm --pull never -T maintenance \
  node deploy/restart-check.mjs verify "https://$SITE_ADDRESS" LAB_ID SUBMISSION_ID
sudo bash deploy/compose.sh stop web backend worker postgres
sudo bash deploy/compose.sh up -d --no-build --wait backend worker web
# Xác minh lại đúng bài cũ sau khi stack khởi động lại, không tạo bài thay thế.
sudo bash deploy/compose.sh --profile tools run --rm --pull never -T maintenance \
  node deploy/restart-check.mjs verify "https://$SITE_ADDRESS" LAB_ID SUBMISSION_ID
```

Helper được đóng gói trong image maintenance cùng `verification-client.mjs`; dùng image đã build từ Dockerfile có các file này. Không mount thư mục vào sandbox. Nếu bước queue gặp lỗi, bật lại worker trước khi chẩn đoán. Lab được giữ DRAFT để kiểm tra/review thủ công; helper không tự publish hoặc xóa dữ liệu. Smoke API và helper không thay thế việc người dùng tự mở giao diện demo.

## 8. Bật model thật sau nghiệm thu offline

Worker dùng lại adapter Anthropic/Gemini đã có của checker. `MODEL_OFF=0` bật model; `CHECKER_PROVIDER=auto` (mặc định) chọn Gemini nếu chỉ có `GEMINI_API_KEY`, còn lại chọn Anthropic, giống checker CLI. Có thể chọn rõ `gemini` hoặc `anthropic`. Model override là tùy chọn, adapter giữ default hiện có; không thay thuật toán checker. Key chỉ nằm trong `deploy/.env.worker` của VM, không gửi vào chat. Có budget phía provider; Azure credit không trả phí provider model.

1. Backup trước. Edit `deploy/.env.worker` trên VM: dùng `GEMINI_API_KEY`/`GEMINI_MODEL` cho Gemini hoặc `ANTHROPIC_API_KEY`/`ANTHROPIC_MODEL` cho Anthropic. Với Gemini, điền tên model cụ thể như cấu hình đã nghiệm thu `gemini-2.5-flash`; không để `GEMINI_MODEL=` rỗng, vì adapter hiện dùng `??` nên chuỗi rỗng không chọn default và tạo endpoint sai. Tự điền key, giữ file mode 600.
2. Edit `deploy/.env`: `MODEL_OFF=0`, `CHECKER_PROVIDER=gemini` để chọn Gemini rõ ràng (hoặc để auto), cap/timeout theo nhóm. Sampling seed và DB password giữ nguyên.
3. `sudo bash deploy/compose.sh up -d --force-recreate worker`.
4. Nộp đúng một bài có semantic constraint và kiểm tra verdict + ModelCall requestId/token/cost. Lỗi/timeout phải thành UNSURE, không tự động trừ điểm như một kết luận chắc chắn. Không dùng script offline smoke khi bật model thật.

Cap dựa vào chi phí đã lưu; crash sau provider call trước DB commit có thể phát sinh chi phí chưa ghi nhận. Không tuyên bố provider exactly-once hoặc hard billing cap qua crash. Không gọi model trong test tự động.

## 9. Backup và restore drill

```bash
sudo bash deploy/backup.sh
# Thay đúng tên file vừa tạo; dùng tên DB mới mỗi lần drill.
sudo bash deploy/restore-drill.sh deploy/backups/leetkob-TIMESTAMP.dump drill_20261129_restore_test
```

Backup custom-format, quyền hạn chế; script giữ 7 bản mới nhất. Restore drill chỉ tạo database mới có suffix `_restore_test`, không drop/overwrite DB hiện có. Kiểm tra số users/submissions sau restore; so sánh với bản gốc khi không có ghi đồng thời. Lên lịch root cron `sudo crontab -e`, ví dụ sửa đường dẫn thực tế:

```cron
15 2 * * * bash /home/azureuser/leetkob/deploy/backup.sh >> /var/log/leetkob-backup.log 2>&1
```

Chưa xác nhận cron backup hoặc restore drill trên deployment Japan hiện tại. Kiểm tra `/etc/cron.d/leetkob-backup` và root crontab trước khi thêm lịch để tránh chạy trùng. Kết quả backup/restore trong các lần nghiệm thu trước được ghi riêng trong `VERIFICATION.md`, không suy ra cron đã được cài trên deployment mới.

Copy ít nhất một bản dump ra máy cá nhân qua scp sau nghiệm thu và trước nộp. File do root cron tạo có mode 600; để tải qua tài khoản SSH, dùng `sudo install -o "$(id -u)" -g "$(id -g)" -m 600 deploy/backups/TEN_FILE.dump "$HOME/leetkob-backup.dump"`, rồi scp file đó về máy bạn. Bản chỉ nằm trên cùng OS disk không bảo vệ khi mất VM/disk. Backup secret `.env*` riêng trong kho an toàn; chúng không nằm trong DB dump. Không upload backup hoặc credentials vào git.

## 10. Cập nhật, rollback và dừng tính phí

- Trước update: backup, ghi lại image ID/tag đang chạy và cấu hình. Giữ image cũ. Build release mới thành tag mới; chạy migration deploy sau khi review tác động schema, rồi recreate service. Không dùng `docker system prune` để dọn tùy tiện.
- Rollback app: đặt `RELEASE_TAG` về tag cũ còn lưu, chạy `up -d --no-build backend worker web`. Chỉ làm khi schema còn tương thích. Không tự đảo migration/restore ghi đè DB; khôi phục dữ liệu là một thao tác riêng phải được xác nhận và kiểm chứng.
- `sudo bash deploy/compose.sh stop` dừng app và giữ data. **VM Azure vẫn có thể tiếp tục tính phí.**
- Kết thúc demo: Azure Portal → VM → Stop, xác nhận trạng thái **Stopped (deallocated)**. Disk/public IP có thể còn tính phí. Muốn xóa resource group để dừng các khoản đó, tải backup/secret ra trước và xác nhận riêng thao tác xóa. Không tự xóa VM/resource group/volume.
- HTTPS và E2E model thật qua API đã đạt trên bản hiện tại. Phần bàn giao còn tag `pa3`/CI trên tag, video tối đa 5 phút và xác nhận GUI; kiểm chứng vận hành restart/backup/restore trên deployment hiện tại được theo dõi riêng. Không tự merge PR hoặc bỏ qua approval/checks.

[Nguồn billing theo trạng thái VM](https://learn.microsoft.com/en-us/azure/virtual-machines/states-billing).
