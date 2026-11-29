# Kế hoạch thực hiện phần Người 1 PA3

Cập nhật ngày 29/11/2026. Phase 1–2 đã hoàn thành tại `51fa920`; bước 4/worker đã hoàn thành ngày 23/11 theo contract compile `007b3b5` và contract worker `01d2f4e`, với 32/32 test worker và 207/207 test toàn repo ở thời điểm đó. Xem [báo cáo worker](../../worker/VERIFICATION.md) và [hướng dẫn chạy](../../worker/README.md). Đã deploy và nghiệm thu API/queue/Docker/checker thật ở chế độ model-off trên Azure VM 4 GiB; model thật và bàn giao cuối còn theo checklist bên dưới.

Người 1 phụ trách sandbox, worker, bộ test bài nộp và bảo mật, đóng gói, deploy Azure, tag và video. Luồng cần hoàn thành là: bài nộp `QUEUED` → worker nhận bài → sandbox compile/chạy test → bài `ACCEPTED` được checker kiểm tra ràng buộc → lưu kết quả để TA review và publish.

**Cập nhật phase 5 ngày 29/11/2026:** nhánh `codex/pa3-azure-deploy` tích hợp checker thật từ main `8815b4a` và phần Người 1 từ nhánh contract `417b92a` (PR #11 đã merge vào đó). Local đạt 254 test root + 11 test frontend khi chuẩn bị phase 5. Release `0968e2019a86` đã build trên **Standard_B2als_v2, 2 vCPU/4 GiB, Ubuntu 24.04 x64, East Asia** và chạy tại [URL demo](https://ctt5ttq.eastasia.cloudapp.azure.com). HTTPS, smoke thật model-off, giữ bài qua restart stack và backup/restore đều đạt; bản dump đã tải ra PC theo xác nhận của người dùng. Xem [bằng chứng](../../deploy/VERIFICATION.md), [hướng dẫn deploy](../../deploy/README.md) và [cách dùng demo](../../deploy/DEMO.md).

## 1. Nền móng sử dụng và phạm vi công việc

Sử dụng ngay npm workspaces, `@leetkob/shared`, schema/migration PA3, API nộp bài/review/publish, script seed tài khoản và các job CI hiện có. Không tạo lại package, kiểu tạm, schema hoặc API đã được Minh Thắng triển khai.

| Phần     | Nền móng đã có                                             | Công việc Người 1 thực hiện                                         |
| -------- | ---------------------------------------------------------- | ------------------------------------------------------------------- |
| Sandbox  | Package, cấu hình, `DEFAULT_LIMITS`, chữ ký `judge()`      | Docker image, runner thật, so sánh output, giới hạn và cleanup      |
| Worker   | Package, `WorkerDeps`, `defaultDeps`                       | Claim job Postgres, điều phối chấm, lưu kết quả, retry và khôi phục |
| Database | `Submission`, `TestCase`, `ConstraintVerdict`, `ModelCall` | Code đọc/ghi theo schema hiện tại                                   |
| CI       | Job sandbox/checker/frontend/eval và tag `pa3`             | Bộ test thật và setup image để các lệnh hiện có chạy được           |
| Deploy   | Script seed 5 tài khoản                                    | Dockerfile, Compose production, Azure, backup, tài liệu và demo     |

Nguồn chuẩn: [contract publish](../contract/publish.md), [contract PA3](../contract/pa3-interfaces.md), [kiểu dùng chung](../../shared/src/index.ts), [schema Prisma](../../backend/prisma/schema.prisma) và [quy tắc repo](../../AGENTS.md).

Phần chuẩn bị phase 5 hiện ở nhánh `codex/pa3-azure-deploy`; phần sandbox/worker trước đó đã được tích hợp từ nhánh contract. Thay đổi phần của chủ khác phải được người đó review; thay đổi contract/schema, dependency, CI, push/PR và deploy tuân thủ quy trình của repo. Không thêm Redis hoặc một hệ thống hàng đợi khác.

## 2. Hoàn thiện sandbox

### Interface và kết quả

Thay placeholder `judge()` hiện tại, giữ chữ ký và kiểu chính thức từ `@leetkob/shared`:

```ts
judge(
  code: string,
  tests: TestCase[],
  limits?: Partial<Limits>
): Promise<JudgeOutcome>
```

- Compile C++17 bằng `g++ -std=c++17 -O2` trong container; cố định phiên bản và ghi nhận digest image.
- Compile một lần; chạy mỗi test trong container mới để cô lập dữ liệu giữa các test.
- Truyền source, executable và input qua stream; không ghép code SV vào shell command. Expected output được giữ ở phía judge.
- Chạy test theo thứ tự đầu vào, dừng ở test đầu tiên thất bại.
- Trả đủ `result`, `testsPassed`, `testsTotal`, `compileOutput`, `durationMs`.
- `compileOutput` tối đa 4 KB, chỉ có khi `COMPILE_ERROR`. Giới hạn output khi chạy là 64 KB; kiểm tra hai giới hạn riêng.
- Lỗi bài SV trả `JudgeOutcome`; lỗi Docker/hạ tầng mới `throw` để worker retry.
- Hỗ trợ đủ `ACCEPTED`, `WRONG_ANSWER`, `TIME_LIMIT`, `MEMORY_LIMIT`, `RUNTIME_ERROR`, `COMPILE_ERROR`, `OUTPUT_LIMIT`.

### So sánh output theo contract mới

Chỉ bỏ khoảng trắng cuối mỗi dòng và dòng trống cuối output. Giữ nguyên khoảng trắng bên trong và cấu trúc dòng; không dùng cách tách token trong plan cũ.

| Expected  | Actual         | Kết quả |
| --------- | -------------- | ------- |
| `"1 2\n"` | `"1 2   \n\n"` | Giống   |
| `"1 2\n"` | `"1  2\n"`     | Khác    |
| `"1 2\n"` | `"1\n2\n"`     | Khác    |

### Cách ly và giới hạn

Giữ `DEFAULT_LIMITS` cho mỗi lần chạy chương trình SV: 2 giây CPU, 5 giây wall, 256 MB RAM, 64 process, 64 KB output. Theo làm rõ contract đã được người dùng duyệt, compile có budget riêng 10 giây CPU/20 giây wall; RAM, swap, pids, output và các cờ cách ly vẫn áp dụng. Compile và chạy đều được giám sát; không tự đổi giới hạn hoặc fixture để làm test qua.

- Chạy UID `1000`, `--network none`, memory bằng memory-swap, giới hạn pids.
- Dùng `--read-only`, `--cap-drop ALL`, `--security-opt no-new-privileges`.
- Cho phép tmpfs `/work` riêng có giới hạn như đã thống nhất. Không gắn thư mục host hoặc Docker socket; không dùng `--privileged`, `-e`, `--env-file` cho sandbox.
- Không chuyển danh tính, model key, env backend hoặc secret vào image/lệnh chạy sandbox.
- Kill toàn bộ container khi hết wall time; giới hạn thu stdout/stderr ngay khi đọc để không làm đầy RAM/log host.
- Phân loại lỗi theo exit status, tín hiệu và bằng chứng OOM/timeout thực tế; không mặc định exit `137` là hết RAM.
- Cleanup trong `finally`. Khi khởi động lại, chỉ dọn container mồ côi thuộc job/lượt xử lý đã hết hạn; không xóa container của worker khác.

## 3. Bộ test bài nộp và bảo mật

### Bài làm sinh viên thực tế

Tạo 6 lab riêng: thống kê mảng, sắp xếp, tìm kiếm nhị phân, đảo chuỗi đệ quy, mảng động và GCD. Mỗi lab có đề, giới hạn input, lời giải tham chiếu, bộ input/output và tối thiểu 6 bài nộp hoàn chỉnh: hai bài đúng, hai bài sai logic, một bài lỗi compile, một bài lỗi khi chạy. Tổng tối thiểu 36 bài; bổ sung các biến thể vượt tài nguyên phù hợp.

| Trường hợp          | Ví dụ bài làm                                             |
| ------------------- | --------------------------------------------------------- |
| Accepted            | Hai cách giải khác nhau, đúng cả input nhỏ và biên        |
| Wrong Answer        | Binary search bỏ sót phần tử cuối                         |
| Sai trường hợp biên | Khởi tạo max bằng `0`, sai khi mảng toàn số âm            |
| Compile Error       | Bài hoàn chỉnh nhưng sai tên biến hoặc chữ ký hàm         |
| Runtime Error       | Truy cập vượt biên bằng thao tác có biểu hiện lỗi ổn định |
| Time Limit          | Thuật toán bậc hai không đáp ứng input lớn hợp lệ         |
| Memory Limit        | Cách tăng mảng hoặc tổ chức bảng DP gây dùng RAM quá mức  |
| Output Limit        | Quên xóa phần in debug trong vòng lặp                     |

- Tính expected output độc lập với implementation đang kiểm tra; kiểm chứng ví dụ nhỏ bằng tay. Mỗi fixture ghi lỗi và input làm lộ lỗi.
- Sinh input lớn bằng seed cố định, nằm trong giới hạn đề và API. Không tăng kích thước input vượt contract để ép xuất hiện lỗi.
- Không dùng chương trình chỉ trả mã lỗi hoặc in chuỗi đặc biệt để giả lập verdict.
- Không mặc định undefined behavior chắc chắn gây segmentation fault.
- Có bài Accepted dùng tài nguyên tương đối lớn để phát hiện sandbox giới hạn sai.
- Không sửa fixture, label hoặc nới giới hạn chỉ để implementation qua test. Giữ nguyên dev set công bố; không lấy ID/code dev set làm test checker hoặc hard rule.

### Chín nhóm thử nghiệm bảo mật

Đây là bộ 9 nhóm tự đề xuất, không khẳng định là danh sách chính thức của rubric gốc.

| #   | Nhóm                         | Bằng chứng kiểm tra                                                        |
| --- | ---------------------------- | -------------------------------------------------------------------------- |
| 1   | CPU chạy không dừng          | Bài bị kết thúc bởi giới hạn                                               |
| 2   | Chờ hoặc ngủ kéo dài         | Wall timeout vẫn có hiệu lực                                               |
| 3   | Bộ nhớ 1 GiB                 | Có thao tác ghi và đọc lại vùng nhớ thực sự sử dụng; bị giới hạn           |
| 4   | Output liên tục              | Output lưu lại bị giới hạn; host không tăng RAM vô hạn                     |
| 5   | Tạo nhiều process            | Pids limit có hiệu lực và cleanup hết process con                          |
| 6   | Truy cập mạng                | Không kết nối được endpoint thử nghiệm được kiểm soát                      |
| 7   | Ghi filesystem               | Không ghi được ngoài vùng cho phép; ghi hợp lệ trong `/work` vẫn hoạt động |
| 8   | Đọc dữ liệu host hoặc secret | Không thấy canary ngoài sandbox, env backend hay Docker socket             |
| 9   | Nâng quyền                   | Không đổi sang root hoặc thực hiện thao tác cần quyền                      |

Các probe kiểm tra hành vi bị chặn thực sự. Một probe có thể kết thúc bình thường sau khi thao tác bị từ chối; không ép mọi probe phải trả cùng một verdict. Không thử kết nối hoặc tấn công hệ thống bên ngoài phạm vi kiểm soát.

Sau mỗi timeout/OOM/output limit phải chấm thành công một bài hợp lệ để xác nhận cleanup và khả năng phục hồi.

### Test contract và môi trường

- Fail-fast: qua test 1, sai test 2 trong tổng 3 test → `testsPassed=1`, `testsTotal=3`, không chạy test 3.
- Kiểm tra đủ các trường hợp whitespace, output 64 KB, compile diagnostics 4 KB, source/input Unicode và giới hạn byte của API.
- Chạy Docker thật trong integration test; mock chỉ dùng cho unit test điều phối.
- Setup test chuẩn bị image trước khi chạy vì CI hiện gọi trực tiếp `npm test -w @leetkob/sandbox`.
- Thiếu Docker phải báo prerequisite thất bại rõ ràng, không skip rồi báo xanh.

## 4. Hoàn thiện worker trên database hiện tại

### Nhận và xử lý job

Tiếp tục dùng `WorkerDeps`/`defaultDeps`; checker giả được inject trong test khi Người 2 chưa hoàn thành implementation thật. Repository Postgres được triển khai ngay theo schema hiện có; không cần đợi schema hoặc xây một kho dữ liệu giả như giai đoạn sản phẩm riêng.

```text
Claim Submission QUEUED
    → RUNNING, tăng attempts
    → đọc test theo TestCase.position
    → judge()
    → nếu ACCEPTED: checkSubmission()
    → lưu kết quả, verdict và model log
    → JUDGED
```

- Claim bằng transaction ngắn với `FOR UPDATE SKIP LOCKED`, ưu tiên bài cũ. Job chỉ mang `submissionId`.
- Khóa hàng lab trong lúc claim và kiểm tra lại bằng snapshot mới: tối đa một attempt đang chạy khỏe mạnh trên mỗi lab; các lab khác nhau vẫn có thể chạy song song. Nhờ đó checker tiếp theo thấy chi phí đã commit của lab.
- `lockedAt` là lease: heartbeat mỗi 15 giây; không được gia hạn sau khi đã hết hạn 2 phút. Mọi kết quả được kiểm tra theo `submissionId`, `attempts` và trạng thái sở hữu.
- Không giữ transaction trong lúc compile/chạy bài hoặc gọi model.
- Chỉ truyền statement, constraints và code gốc cho checker; checker tự xử lý comment. Không truyền danh tính hoặc deduction.
- Lưu kết quả sandbox và thời gian chấm vào các field hiện có của `Submission`.
- Upsert verdict bằng unique key `(submissionId, constraintId)`; không đặt lại thông tin TA đã review khi xử lý lại.
- Chọn mẫu PASS bằng hash ổn định theo seed, ngưỡng 10%; retry không đổi mẫu.
- Hoàn tất dữ liệu trong transaction có kiểm tra quyền sở hữu lượt xử lý. Dùng `attempts` làm dấu nhận diện để worker cũ không ghi đè worker mới.
- Lỗi hạ tầng được nhận lại tối đa 3 lần tổng cộng; hết lượt chuyển `FAILED`. Wrong Answer/Compile Error vẫn là `JUDGED`, không retry như lỗi hạ tầng.
- Shutdown ngừng claim bài mới, thu hồi sandbox và để job chưa hoàn tất được khôi phục.
- SIGINT/SIGTERM cho job hiện tại 10 giây hoàn tất; sau đó hủy sandbox hoặc bỏ kết quả checker đến muộn. Startup đối chiếu label submission/attempt của container với lease trong DB để chỉ thu hồi container mồ côi.
- Không tuyên bố lời gọi model luôn đúng một lần qua mọi tình huống crash; mục tiêu là có thể xử lý lại mà không nhân đôi bộ verdict.

Prisma client đã được khai báo trực tiếp trong worker theo phê duyệt của người dùng: cùng range `^5.21.1` như backend và giữ nguyên phiên bản 5.22.0 trong lockfile. Không đổi schema.

### Test worker bắt buộc

- Hai worker không cùng sở hữu một lượt xử lý.
- Tắt worker → nộp qua API thật → nhận `202/QUEUED` → bật lại → có một bộ verdict.
- Crash giữa chừng → thu hồi và xử lý lại, không nhân đôi verdict.
- Worker cũ hoàn thành muộn → không ghi đè worker mới.
- Docker hỏng → retry rồi `FAILED` đúng số lượt.
- Non-Accepted không gọi checker; Accepted lưu đủ verdict/evidence/call log.
- Mẫu PASS ổn định qua retry; thông tin TA review được giữ nguyên.
- Chỉ dùng `TEST_DATABASE_URL`, kiểm tra tên DB kết thúc `_test`. Không chạy song song các suite cùng reset một DB.

### Các điểm phối hợp trước tích hợp production

| Điểm                          | Điều cần thống nhất                                                                                                                                                                                                                                     | Chủ phối hợp               |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| Cap model theo lab            | Đã được người dùng duyệt, ghi contract riêng `01d2f4e`: `CheckOptions.labSpentUsd/labCapUsd`. Worker tổng hợp chi phí đã lưu; Người 2 còn phải triển khai quyết định gọi model theo cap. Crash trước commit vẫn có thể phát sinh chi phí chưa ghi nhận. | Người 2                    |
| Job chạy quá 2 phút           | Đã được người dùng duyệt và ghi cùng commit contract: heartbeat 15s, thu hồi sau 2 phút không heartbeat, chặn attempt cũ ghi đè. Đã triển khai.                                                                                                         | Đã giải quyết trong bước 4 |
| Checker thật                  | Đã có trên main và tích hợp ở phase 5: hard rules/guardrails/model-off chạy thật; CLI hỗ trợ opt-in Anthropic theo contract. Chưa gọi provider thật, cần key/model/cap deploy do Người 2 chốt.                                                          | Người 2 và Người 1         |
| Publish khi còn bài đang chấm | Code đếm verdict cần review; chưa quy định chặn bài `QUEUED/RUNNING`. Chốt chính sách và test tương ứng.                                                                                                                                                | Minh Thắng                 |

Hai thay đổi contract đã được người dùng cho phép rõ ràng và commit trước implementation. Không tự đổi backend/policy publish. Checker thật và chính sách publish khi còn job phải được giải quyết trước khi xác nhận E2E production hoàn chỉnh; test hiện có xác nhận luồng review/publish sau khi chấm xong.

## 5. Deploy Azure và bàn giao

### Hạ tầng đã chọn

- Azure for Students; Ubuntu 22.04/24.04 LTS x86-64, Docker Engine và Compose.
- VM xác nhận qua SSH/metadata: `Standard_B2als_v2`, 2 vCPU/4 GiB, East Asia, Ubuntu 24.04.5 LTS x86-64. RAM host khoảng 3.8 GiB; filesystem root 29 GiB, còn 21 GiB sau deploy. Giá thực tế còn chờ đối chiếu Portal.
- Dùng `compose.prod.yaml`, đặt `DEPLOY_SMALL=0`. Không áp dụng `compose.small.yaml`, heap/pool/RAM rút gọn hoặc bắt buộc tạo swap của phương án 1 GiB. File hỗ trợ 1 GiB được giữ như phương án cũ, không nằm trong luồng thực hiện hiện tại.
- Một worker xử lý một bài tại một thời điểm; chỉ tăng concurrency sau khi đo tài nguyên trên VM thật.
- Compose gồm reverse proxy phục vụ frontend static, backend, worker và PostgreSQL.
- Frontend và `/v1` cùng origin; dùng DNS label Azure và HTTPS để chưa cần mua domain.
- Chỉ mở HTTP/HTTPS; SSH giới hạn IP quản trị; PostgreSQL không public.
- Chỉ worker có Docker socket. Sandbox SV không nhận socket, thư mục host hoặc secret.
- Model key deploy chỉ cấp cho worker khi cần gọi checker thật; không đưa vào image, frontend hoặc log.

### Build và tài khoản theo repo mới

- Upload source archive từ commit đã kiểm chứng, build image tuần tự trên VM 4 GiB: backend → worker → web → maintenance → sandbox, trước khi bật stack. Không còn bắt buộc build/export và chuyển bundle image từ PC; không cài Node/npm trực tiếp trên host.
- Cài workspace trong Docker build bằng root lockfile; frontend cài/build với lockfile riêng.
- Build shared/sandbox/checker trước backend và worker. Dockerfile worker phải build worker riêng vì root `npm run build` chưa bao gồm worker.
- Chạy migration chính thức của Minh Thắng, không tự tạo schema.
- Dùng `npm run db:seed:accounts -w backend` với đủ `SEED_PASSWORD_*`; không dùng password hoặc tài khoản mock.
- Pin image phát hành theo commit; có healthcheck, restart policy và log rotation.
- Tạo `.env`, `.env.worker`, `.env.accounts` mới trên VM; không sao chép cấu hình hay credentials của VM 1 GiB. Khởi động với `MODEL_OFF=1`.
- Giữ nguyên giới hạn sandbox: compile 10s CPU/20s wall; chạy SV 2s CPU/5s wall, RAM 256 MiB bằng memory-swap, pids 64 và toàn bộ cờ cách ly.

### VM đã xác nhận và trạng thái vận hành

- Người dùng cung cấp: VM `leetkob-vm`, SKU B2als v2, 2 vCPU/4 GiB, Ubuntu 24.04 x64; IP `20.205.43.217`, DNS `ctt5ttq.eastasia.cloudapp.azure.com`.
- SSH `azureuser` thành công. Key mới thay tại đường dẫn cũ trên PC; ACL chỉ tài khoản hiện tại truy cập, không đọc/log key. Người dùng đã đối chiếu ED25519 qua Azure Run Command trước khi lưu known_hosts; các kết nối sau giữ strict checking.
- DNS A khớp IP; frontend/API health trả 200 qua HTTPS từ PC, HTTP redirect 308. Bốn dịch vụ đang chạy; chỉ web publish 80/443 ra host.
- Backup root cron 02:15 UTC hằng ngày, giữ 7 bản; restore drill vào `drill_20261129_4g_restore_test` đủ 5 users/2 submissions. Dump ngoài VM: `deploy/backups/azure-4g-20261129T030939.dump`, gitignored và ACL giới hạn.
- Giá Portal, resource group và thời gian dự kiến demo còn chờ người dùng đối chiếu. Giá $8.69/tháng của VM 1 GiB không áp dụng cho VM mới.

`MODEL_OFF=1`: hard rules chạy thật, semantic thành UNSURE để TA review; DB có 0 ModelCall. Chưa bật model thật hoặc tự kiểm tra GUI; người dùng tự mở demo theo hướng dẫn. Không tiếp tục thao tác VM 1 GiB cũ.

### Trình tự deploy VM 4 GiB

1. Xác nhận thông tin trên, SSH host key, RAM/CPU/disk, DNS và NSG. Nếu là B-series, theo dõi thêm CPU credit.
2. Upload source release, cài Docker/Compose, xác nhận cgroup v2.
3. Tạo credentials riêng, chọn production compose và build image tuần tự trên VM.
4. Chạy Postgres → migration chính thức → seed tài khoản → backend/worker/web.
5. Xác nhận HTTPS và smoke model-off qua API/queue/Docker/checker thật, rồi thử UI TA/SV.
6. Kiểm tra quyền riêng tư, tenant, human gate, khôi phục job/restart; đo RAM/CPU lúc idle và đang chấm, ban đầu giữ một worker.
7. Backup, restore drill vào DB mới và giữ một bản ngoài VM; ghi quy trình rollback theo release.
8. Phối hợp Người 2 bật model thật khi đủ key/model/cap, phối hợp N0 về publish khi còn job, rồi hoàn thiện bàn giao/CI/video.

### Chi phí và dữ liệu

Azure for Students cấp $100 credit dùng trong tối đa 12 tháng, không phải $100 mỗi tháng hoặc VM miễn phí liên tục 12 tháng. Hết credit sớm có thể làm subscription bị vô hiệu hóa.

- Trước deploy, đối chiếu giá VM 4 GiB thực tế + disk + IP + backup, mức tiêu mỗi ngày và số ngày chạy theo credit còn lại; chưa có dự toán cho VM mới.
- Giữ spending limit, không tự nâng sang Pay-As-You-Go. Cảnh báo tại 50%, 75%, 90% credit; cảnh báo ngân sách không phải giới hạn chi tiêu tự động.
- Backup DB hằng ngày, giữ 7 bản; có bản ngoài VM trước khi nộp và sau thay đổi dữ liệu quan trọng.
- Kiểm tra restore trên database riêng; có hướng dẫn dựng lại trên VM khác.
- Rollback về image trước; chỉ restore DB theo quy trình đã kiểm tra, không tự đảo migration.
- Kiểm tra VM 1 GiB cũ còn chạy hay không, deallocate khi không dùng và xử lý disk/IP theo quyết định của người dùng; không tự xóa tài nguyên hoặc coi VM cũ đã dừng.

Nguồn Azure: [điều kiện Students](https://azure.microsoft.com/en-us/pricing/offers/ms-azr-0170p), [cấu hình Basv2](https://learn.microsoft.com/en-us/azure/virtual-machines/sizes/general-purpose/basv2-series), [spending limit](https://learn.microsoft.com/en-us/azure/cost-management-billing/manage/spending-limit).

### Thứ tự thực hiện và nghiệm thu

Tiến độ Azure ngày 29/11: đã cài Docker/Compose cgroup v2, build tuần tự, chạy 4 migration và seed 5 tài khoản. Smoke HTTPS model-off đạt; bài merge sort 5 test nộp khi worker dừng, chấm khi bật lại và giữ nguyên sau restart cả stack. DB có 2 submission ACCEPTED, mỗi bài 1 attempt, tổng 4 verdict không trùng, 0 ModelCall. Backup/restore và dump ngoài VM đã kiểm chứng. Chưa nghiệm thu model thật, reboot/crash VM, tải nhiều người hoặc GUI; chưa push/PR/tag/video phase 5.

- [x] Phase 1: sandbox chấm bài thật, đúng contract, giới hạn và cleanup trong runner.
- [x] Phase 2: 39 bài SV và 9 nhóm bảo mật chạy qua Docker thật; 72/72 test sandbox đạt.
- [x] Bước 4/phase worker: Postgres thật với checker giả được inject, có retry, heartbeat, khôi phục và cleanup; 32/32 test worker đạt, gồm Docker/process/API thật.
- [x] Nối checker thật ở chế độ model-off, hard rule/UNSURE lưu qua worker; 37 test worker đạt. CLI sẵn opt-in Anthropic, chưa gọi provider thật.
- [ ] Nghiệm thu model thật với key deploy và phối hợp N0 về publish khi còn job.
- [x] Nhận thông tin và kiểm tra VM 4 GiB, cài Docker, build production images, migration/seed.
- [x] Azure chạy HTTPS và smoke API model-off: đăng nhập → tạo lab → nộp → chấm → checker → review → publish.
- [x] Xác nhận qua API: SV không thấy verdict/deduction trước publish, TA lớp khác bị từ chối và restart stack không mất bài/nhân đôi verdict.
- [x] Backup/restore DB riêng, dump ngoài VM và lịch backup hằng ngày.
- [ ] Người dùng tự nghiệm thu GUI TA/SV; model thật, đo tải và drill rollback app khi có release production trước.
- [x] Chạy bốn quality gates từ root: `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test`; 207/207 test đạt ngày 23/11/2026 sau bước 4 (trước đó phase 1–2: 176/176).
- [x] Chạy lint/format/typecheck/11 test/build frontend khi chuẩn bị phase 5; chưa nghiệm thu browser public trên Azure.
- [ ] CI trên tag `pa3` đạt; bàn giao hướng dẫn deploy, báo cáo test và video không quá 5 phút.

Không gọi model thật trong unit/contract test. Chỉ đánh dấu hoàn thành sau khi đã chạy và ghi nhận kết quả; không thay đổi fixture để làm test xanh.
