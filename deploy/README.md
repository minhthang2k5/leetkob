# Phase 5 — Deploy LeeTKOB lên Azure Linux VM

Hướng dẫn ngày 29/11/2026 cho Azure for Students còn $100 credit. Mục tiêu là bản thật: frontend production → API → Postgres queue → worker → Docker sandbox → checker → TA review/publish. Không dùng frontend mock và không triển khai checker giả. Mặc định `MODEL_OFF=1`: AST hard rules chạy thật; semantic thành UNSURE để TA review, chưa gọi provider.

Trạng thái kiểm chứng được ghi riêng trong `VERIFICATION.md`. Chuẩn bị file/build local không có nghĩa VM đã được tạo, HTTPS đã hoạt động hoặc phase 5 đã nghiệm thu.

**Lựa chọn thực tế của bạn:** Azure chỉ cho size 2 vCPU/1 GiB giá $8.69/tháng tại Australia, Ubuntu 22.04 LTS. Bạn đã chọn dùng cấu hình này cho demo vài ngày. Không build trên VM; dùng luồng image có sẵn dưới đây và `DEPLOY_SMALL=1`. Cấu hình 4 GiB trong phần tham khảo vẫn phù hợp hơn nếu quota thay đổi. Giá $8.69 là giá bạn đọc trên Portal, chưa gồm disk/IP và không đủ giữ VM chạy trọn năm bằng $100 credit.

## Luồng dành riêng cho VM 1 GiB (ưu tiên làm theo)

1. Tạo VM như mục 1, dùng đúng SKU/region khả dụng đã xác nhận, SSH key và NSG chỉ mở 22 từ IP quản trị, 80/443 cho web. Copy FQDN thật.
2. Trên Windows, sau khi code phase 5 đã commit/review và Docker Desktop đang chạy: `./deploy/export-release.ps1`. Script build Linux amd64 images ở máy bạn, export source archive từ git và image bundle nén vào thư mục `%TEMP%/leetkob-release`, in SHA-256 và SHA release. Nó không upload `.env*`/key hoặc build secret vào image. Lưu lại tag release được in ra. Local `.env` là cấu hình verification riêng, không chép lên VM.
3. SCP cả `leetkob-source-SHA.tar` và `leetkob-images-SHA.tar.gz` tới `azureuser@DNS:~/`. Xem mẫu scp/SSH ở mục 3, thay tên file thật. Tạo `~/leetkob` mode 700 rồi `tar -xf ~/leetkob-source-SHA.tar -C ~/leetkob`.
4. Trên VM: `cd ~/leetkob`, `sudo bash deploy/bootstrap-ubuntu.sh`, `sudo bash deploy/enable-swap.sh`. Script swap chỉ tạo file mới `/swapfile-leetkob` 2 GiB, không ghi đè file đã có. Không tắt swap limit của sandbox: container SV vẫn RAM = memory-swap = 256 MiB.
5. `sudo docker image load --input ~/leetkob-images-SHA.tar.gz`. Không chạy `npm ci`, TypeScript/Vite build hoặc `docker compose build` trên VM 1 GiB.
6. Tạo cấu hình/mật khẩu riêng theo mục 4, dùng đúng `RELEASE_TAG` của bundle. Sau đó `printf '\nDEPLOY_SMALL=1\n' >> deploy/.env`. Wrapper `deploy/compose.sh` tự chọn cả compose.prod và compose.small cho mọi lệnh sau.
7. `sudo bash deploy/compose.sh up -d --no-build postgres`; `sudo bash deploy/compose.sh --profile tools run --rm --no-build maintenance`; `sudo bash deploy/compose.sh --profile tools run --rm --no-build maintenance node backend/seed-dist/prisma/accounts.js`.
8. `sudo bash deploy/compose.sh up -d --no-build backend worker web`. Theo dõi `sudo bash deploy/compose.sh ps`, `free -h`, `sudo docker stats --no-stream`. Tiếp tục HTTPS, smoke và backup/restore như mục 6–9. VM nhỏ chỉ dành cho ít người và một job tại một thời điểm; phải nghiệm thu trên VM thật trước khi hứa mức tải.

Profile nhỏ giới hạn Postgres 160 MiB, backend 160 MiB, worker 256 MiB, web 64 MiB; giảm shared_buffers/connection pool và heap Node. Các giới hạn này không bao gồm container judge tạm thời 256 MiB hoặc hệ điều hành/Docker daemon. Swap có thể làm wall time chậm hơn, không thay thế RAM hoặc cho phép nới timeout/fixture để làm bài qua. Luôn giữ bản backup ngoài VM trước khi nộp.

## 1. Tạo VM trong Azure Portal

1. Vào <https://portal.azure.com> → **Subscriptions**, kiểm tra subscription Students còn hoạt động và credit còn lại. Không nâng subscription sang Pay-As-You-Go.
2. **Virtual machines → Create → Azure virtual machine**. Subscription: Students. Resource group mới: `rg-leetkob-demo`; VM name: `vm-leetkob-demo`.
3. Region: ưu tiên Southeast Asia nếu quota/capacity và giá phù hợp; Australia cũng dùng được nếu subscription chỉ cho vùng đó. Image: **Ubuntu Server 24.04 LTS hoặc 22.04 LTS, x64 Gen2**. Không chọn ARM. Availability options: không cần redundancy cho demo; không bật Spot.
4. Size: mục tiêu **Standard_B2als_v2, 2 vCPU/4 GiB**. Đây là cấu hình tiêu credit, không hứa miễn phí theo hạn mức free VM. Nếu không có SKU, dừng ở đây để chọn lại; không tự chuyển sang VM đắt hơn. B-series dùng CPU credit, cần theo dõi khi chấm nhiều bài.
5. Authentication: **SSH public key**, username `azureuser`, tạo key mới hoặc dùng public key có sẵn. Private key lưu riêng trên máy bạn, không đưa vào repo/chat. Không bật password authentication.
6. OS disk: Standard SSD, 32 GiB nếu image cho phép; tăng khi thật sự cần. Không thêm data disk lúc đầu. Tắt dịch vụ trả phí không cần cho demo như Bastion/Backup plan; backup DB làm ở bước 9. Giữ boot diagnostics mặc định miễn phí nếu Portal ghi là miễn phí.
7. Networking: public IP **Standard, static**; không public DB. NSG chỉ cho TCP 80/443 từ Internet và TCP 22 từ **IP public của bạn `/32`**. Nếu wizard chỉ cho mở SSH từ Any, sửa NSG ngay sau khi tạo, trước khi đưa ứng dụng lên. Không mở 3000, 5432 hoặc Docker API 2375/2376.
8. **Review + create**: ghi lại giá VM theo giờ/tháng, cộng disk/public IP và dự kiến số ngày demo trước khi bấm Create. Không dùng toàn bộ $100 như ngân sách mặc định. Tạo budget/cảnh báo chi phí phù hợp credit; cảnh báo không tự dừng VM. Tải key nếu Azure tạo mới.
9. VM → Public IP → Configuration → DNS name label, ví dụ `leetkob-<ten-ban>`. Copy **FQDN thật Portal trả về** (có thể có suffix bảo vệ tên), không tự đoán hostname. Ví dụ minh họa: `leetkob-demo.southeastasia.cloudapp.azure.com`.
10. Gửi lại Size, region, FQDN/IP và mức giá Portal để tiếp tục cùng nhau. Không cần gửi private key/password.

Nguồn: [tạo VM Ubuntu](https://learn.microsoft.com/en-gb/azure/virtual-machines/linux/quick-create-portal), [DNS label](https://learn.microsoft.com/en-us/azure/virtual-machines/create-fqdn), [Basv2](https://learn.microsoft.com/en-us/azure/virtual-machines/sizes/general-purpose/basv2-series).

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

Thay đường dẫn key và DNS thật:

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
tar -xf ~/leetkob-release.tar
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
```

Đây là container quản trị tạo file cấu hình, **không phải sandbox sinh viên**. Script không overwrite file đã tồn tại, không in secret. Ba file đều gitignore:

- `deploy/.env`: DB URL/password, sampling seed ổn định, release tag, DNS, model-off/cap.
- `deploy/.env.accounts`: 5 password ngẫu nhiên cho `admin`, `ta.a`, `ta.b`, `sv.an`, `sv.binh`. Xem bằng editor trên VM khi cần đăng nhập, lưu vào password manager riêng; không paste vào chat/log/README.
- `deploy/.env.worker`: key/model Anthropic; mặc định để trống. Chỉ worker được nhận file này. API/web/Postgres/sandbox không nhận key.

Không chạy `docker compose config` không có `--quiet`, vì nó có thể in secret đã resolve. Không đổi DB password trong `.env` sau khi volume đã có dữ liệu mà không làm quy trình rotate tương ứng trong PostgreSQL.

## 5. Build image và chuẩn bị database

**Chỉ dùng lệnh build ở mục này cho VM đủ RAM hoặc máy build local. Với VM 1 GiB, bỏ phần build và làm luồng image có sẵn bên trên.**

```bash
cd ~/leetkob
sudo bash deploy/compose.sh --profile tools config --quiet
sudo bash deploy/compose.sh --profile tools build
sudo docker build -t leetkob-sandbox:pa3 sandbox
sudo bash deploy/compose.sh up -d postgres
sudo bash deploy/compose.sh --profile tools run --rm maintenance
sudo bash deploy/compose.sh --profile tools run --rm maintenance node backend/seed-dist/prisma/accounts.js
```

Maintenance mặc định chỉ chạy migration chính thức `prisma migrate deploy`; lệnh thứ hai seed 5 tài khoản thật, không seed token mock/lab test. Seed chạy lại sẽ đổi password theo file và xóa session cũ. Không dùng `prisma migrate dev`, reset database hoặc chạy Vitest trên DB deploy.

Các image backend/worker/web/tools mang tag release, không đưa key vào build args/layers. Node 20 giữ đúng stack repo; cần kế hoạch nâng runtime riêng sau bài nộp. Docker CLI được đặt trong worker để gọi Docker Engine **của host** qua socket. Chỉ worker mount socket; container code SV không mount socket/host/env. Hạ tầng cần Linux cgroup v2.

## 6. Bật dịch vụ và HTTPS

```bash
sudo bash deploy/compose.sh up -d backend worker web
sudo bash deploy/compose.sh ps
sudo bash deploy/compose.sh logs --tail 50 worker web
curl --fail "https://$SITE_ADDRESS/health"
```

DNS phải trỏ về VM và NSG cho 80/443. Caddy tự xin/gia hạn chứng chỉ công khai và redirect HTTP sang HTTPS; volume `caddy_data` giữ chứng chỉ. Không bỏ qua cảnh báo chứng chỉ để demo. [Điều kiện automatic HTTPS](https://caddyserver.com/docs/automatic-https).

API `/health` và healthcheck web chỉ chứng minh service sống; chưa chứng minh worker chấm được. Postgres không publish port ra host. Worker không có HTTP port; xem trạng thái container và kiểm chứng bằng một bài nộp thực tế ở bước 7.

## 7. Nghiệm thu bằng API và giao diện thật

Giữ `MODEL_OFF=1`, chạy:

```bash
sudo bash deploy/compose.sh --profile tools run --rm maintenance node deploy/smoke.mjs "https://$SITE_ADDRESS"
```

Lệnh tạo một lab có tên `Deployment verification ...` qua API thật, thử 5 login, nộp bài, đợi worker/Docker chấm, kiểm tra luật cứng/UNSURE, tenant và privacy, publish bị chặn trước review, TA review rồi publish/replay. Nó không gọi model, không sửa/xóa dữ liệu sẵn có; lab nghiệm thu được giữ trong DB để xem lại. Chỉ chấp nhận thông báo PASS sau khi lệnh thật chạy xong.

Mở browser cùng URL: login `ta.a` bằng password riêng → lớp `CSC13114-01` → tạo lab hoặc mở lab nghiệm thu → review queue. Login `sv.an` trong browser profile khác → nộp C++ hoàn chỉnh → thấy QUEUED/RUNNING/JUDGED. Trước publish SV không thấy verdict/deduction. TA review mọi VIOLATION/UNSURE/sampled PASS rồi publish.

Kiểm tra restart: nộp một bài khác vào lab còn DRAFT, restart worker, xác nhận vẫn có một bộ verdict; restart stack, xác nhận tài khoản/lab còn nguyên. Không publish một lab khi vẫn còn job đang chấm: chính sách chặn QUEUED/RUNNING ở backend còn cần N0 chốt, không tự coi review count = 0 là đã xử lý hết hàng đợi.

## 8. Bật model thật sau nghiệm thu offline

Contract hiện yêu cầu Anthropic, dù package N2 có thêm adapter Gemini. Worker deploy chỉ nối Anthropic theo contract; không tự đổi provider. Cần key deploy riêng và model do N2 chốt, có budget phía provider. Azure credit không trả tiền Anthropic API.

1. Backup trước. Edit `deploy/.env.worker` trên VM: điền key deploy và tên model đã thống nhất; không gửi key cho assistant. Giữ file mode 600.
2. Edit `.env`: `MODEL_OFF=0`, cap/timeout theo nhóm. Sampling seed và DB password giữ nguyên.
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

Copy ít nhất một bản dump ra máy cá nhân qua scp sau nghiệm thu và trước nộp. File do root cron tạo có mode 600; để tải qua tài khoản SSH, dùng `sudo install -o "$(id -u)" -g "$(id -g)" -m 600 deploy/backups/TEN_FILE.dump "$HOME/leetkob-backup.dump"`, rồi scp file đó về máy bạn. Bản chỉ nằm trên cùng OS disk không bảo vệ khi mất VM/disk. Backup secret `.env*` riêng trong kho an toàn; chúng không nằm trong DB dump. Không upload backup hoặc credentials vào git.

## 10. Cập nhật, rollback và dừng tính phí

- Trước update: backup, ghi lại image ID/tag đang chạy và cấu hình. Giữ image cũ. Build release mới thành tag mới; chạy migration deploy sau khi review tác động schema, rồi recreate service. Không dùng `docker system prune` để dọn tùy tiện.
- Rollback app: đặt `RELEASE_TAG` về tag cũ còn lưu, chạy `up -d --no-build backend worker web`. Chỉ làm khi schema còn tương thích. Không tự đảo migration/restore ghi đè DB; khôi phục dữ liệu là một thao tác riêng phải được xác nhận và kiểm chứng.
- `sudo bash deploy/compose.sh stop` dừng app và giữ data. **VM Azure vẫn có thể tiếp tục tính phí.**
- Kết thúc demo: Azure Portal → VM → Stop, xác nhận trạng thái **Stopped (deallocated)**. Disk/public IP có thể còn tính phí. Muốn xóa resource group để dừng các khoản đó, tải backup/secret ra trước và xác nhận riêng thao tác xóa. Không tự xóa VM/resource group/volume.
- Chưa push tag `pa3`, quay video hoặc gọi phase 5 hoàn thành cho đến khi HTTPS, E2E, restart và restore drill trên VM thật đều được quan sát. Không tự merge PR hoặc bỏ qua approval/checks.

[Nguồn billing theo trạng thái VM](https://learn.microsoft.com/en-us/azure/virtual-machines/states-billing).
