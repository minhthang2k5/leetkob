# Phase 5 — trạng thái kiểm chứng 29/11/2026

## Trạng thái hiện tại: Japan East, Gemini thật

URL: <https://ctt5.japaneast.cloudapp.azure.com>. VM `leetkob-vm-2`, IP `20.89.18.85`, Standard_B2ls_v2, 2 vCPU/4 GiB, Ubuntu 24.04 x64 (thông tin Portal người dùng cung cấp). Application image tag `dcb650adf071` được đọc trực tiếp từ Compose; worker xác nhận `MODEL_OFF=0`, provider `gemini`, model `gemini-2.5-flash`, cap cấu hình $3/lab. Người dùng chạy script upload/prepare/start-new, áp dụng thành công bốn migration và seed năm tài khoản.

Nghiệm thu live qua HTTPS/API thật, không dùng Vitest/Supertest trên DB deploy và không phải eval dev set. Credentials được đọc riêng trong maintenance; Gemini key chỉ ở worker. Một lab preorder riêng được tạo, giữ lại sau nghiệm thu; không sửa các lab có sẵn.

| Bước                    | Kết quả quan sát                                                                                                |
| ----------------------- | --------------------------------------------------------------------------------------------------------------- |
| Login                   | `admin`, `ta.a`, `ta.b`, `sv.an`, `sv.binh` đều trả 200                                                         |
| Tạo lab / nộp           | API tạo lab 201; nộp source C++ hoàn chỉnh trả 202/QUEUED                                                       |
| Sandbox thật            | JUDGED/ACCEPTED, 6/6: rỗng, một nút, cân bằng, lệch trái, lệch phải, giá trị âm/trùng                           |
| C1 cấm `std::sort`      | PASS, source HARD_RULE                                                                                          |
| C2 preorder bằng đệ quy | PASS, source MODEL; evidence được checker chấp nhận                                                             |
| Quyền riêng tư          | SV nhận tests rỗng, không có deduction trong constraints; submission trước publish không chứa verdict/deduction |
| Phân quyền              | TA lớp khác đọc lab bị 403 problem details; SV publish bị 403 problem details                                   |
| TA review               | Confirm cả hai verdict qua API, `isReviewed=true`, pendingCount=0                                               |
| Publish / replay        | PUBLISHED; gọi lại trả cùng publishedAt và `Idempotent-Replayed: true`                                          |
| SV đọc kết quả          | Đọc được lab PUBLISHED và submission ACCEPTED                                                                   |

Lab: [`7919dca0-a688-40ec-a5ff-dca6aa59053b`](https://ctt5.japaneast.cloudapp.azure.com/labs/7919dca0-a688-40ec-a5ff-dca6aa59053b). Submission: `3c453647-8e81-4ac2-b86a-f0c384525951`.

Metadata từ đúng một ModelCall của submission này:

```json
{
  "provider": "gemini",
  "model": "gemini-2.5-flash",
  "requestId": "rcALa92YG9by2roP8vu3wAM",
  "status": "OK",
  "inputTokens": 722,
  "outputTokens": 114,
  "ms": 3707,
  "costUsd": 0.0005016
}
```

`costUsd` là giá trị adapter ghi nhận, không phải hóa đơn được đối chiếu từ provider. Đây là lời gọi thật có request ID, không mock. Lần nghiệm thu này không phát sinh review bắt buộc từ hai PASS, nên không kiểm chứng lại nhánh 409 REVIEWS_PENDING trên deployment hiện tại; nhánh đó đã có unit/contract tests và smoke model-off trong các lần chạy trước. Không gọi kết quả API là đã tự động kiểm thử GUI.

## PR và kiểm tra mới nhất

[PR #15](https://github.com/minhthang2k5/leetkob/pull/15), commit `232c0e7`: cả 9 checks PASS ở [CI run 46230998397](https://github.com/minhthang2k5/leetkob/actions/runs/46230998397): lint, format-check, typecheck, test, frontend, sandbox, checker, eval-data và SonarCloud. Sonar Quality Gate trả OK; security/reliability/maintainability rating đều A, duplication 0.4%, hotspots reviewed 100%.

Sửa Sonar đã kiểm tra local: 4 test bảo vệ request (fetch mock, không credentials/mạng), 10 test worker config/Gemini (mock HTTP), worker lint/typecheck/format, cú pháp Bash/Node và Compose config --quiet. Caddy non-root được build riêng và chạy trong container tạm local, UID/GID 10001, drop ALL capabilities, sysctl cho phép bind 80; frontend trả HTTP 200. Container tạm đã gỡ sau kiểm tra. Chưa deploy thay đổi Caddy/helper từ PR lên application release đang chạy; hướng dẫn nâng cấp quyền volume có trong README.

## Các lần kiểm chứng trước — giữ làm lịch sử

Các số liệu dưới đây thuộc release/môi trường được ghi ở từng mục, không phải trạng thái runtime hiện tại. Không dùng chúng để khẳng định backup, cron, restart hoặc benchmark đã được kiểm chứng trên deployment Japan.

Nhánh `codex/pa3-azure-deploy`, nền `origin/main@8815b4a` (checker thật) được merge với `origin/codex/pa3-person1-contract@417b92a` (PR #11 sandbox/worker). PR #11 đã merge vào nhánh contract, nên main một mình chưa chứa implementation Người 1. Không ghi đè checker, backend, schema, CI hoặc eval.

### Lần tích hợp Gemini trước nghiệm thu live

Release ở lần tích hợp này: `0968e2019a86`, thay release khởi tạo `809e7365b6b0` bên dưới. Đã fetch và xác nhận main `8815b4a` là ancestor; checker không có diff với main. Contract/AGENTS.md được đồng bộ sau xác nhận của người dùng; worker chỉ tạo adapter GeminiJudge có sẵn và truyền vào checkSubmission. Provider auto giống CLI: chỉ có Gemini key thì chọn Gemini; còn lại Anthropic. Khi cấu hình Gemini bằng env, phải ghi model cụ thể hoặc bỏ hẳn biến; chuỗi rỗng không được adapter coi là undefined.

Đã chạy 10 test worker cho cấu hình/provider và luồng checker/Gemini adapter (chỉ mock HTTP), 10 test regression checker; worker lint/typecheck và format đạt. Chưa chạy lại full suite DB/Docker của các workspace cho lần chỉnh config này, không cộng kết quả targeted vào số test full-suite bên dưới.

VM đã backup trước update, build tuần tự 4 image tag mới rồi recreate dịch vụ, giữ DB/credentials/sandbox image. Bốn service chạy, backend/Postgres/web healthy; HTTPS public `/health` và `/` vẫn 200. Factory ngay trong worker mới trả GeminiJudge với env test, không gọi mạng. Tên biến Gemini còn thiếu được thêm trống vào `.env.worker`, không ghi đè giá trị có sẵn. `MODEL_OFF=1` được giữ; chưa dùng key thật hoặc thực hiện lời gọi Gemini thật. Lệnh build đầu có flag `--tag` không hợp lệ, dừng trước build; chạy lại đúng bằng RELEASE_TAG trong môi trường Compose thành công. Chưa push/PR hoặc thiết lập tự động deploy.

## Đã chạy local

| Kiểm tra                                  | Kết quả quan sát                                                                                                                                                        |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Root lint, format:check, typecheck        | Đạt                                                                                                                                                                     |
| Root npm test, MODEL_OFF=1                | 254/254 test, 29 file, không skip: shared 3, sandbox 74, checker 52, worker 37, backend 88                                                                              |
| Frontend lint/format/typecheck/test/build | Đạt; 11/11 test; lint có 2 warning Fast Refresh sẵn có                                                                                                                  |
| Eval integrity script                     | SHA prefix eval.mjs c836edd8713521bb, labels.jsonl 262cda7b0ef5612e đúng                                                                                                |
| Linux multi-stage build                   | backend, worker, tools và web build thành công; frontend production mode                                                                                                |
| Compose migration và account seed         | 4 migration chính thức, đủ admin/2 TA/2 SV; password ngẫu nhiên, không log giá trị                                                                                      |
| HTTP qua Caddy trên loopback local        | Trang frontend trả 200; API health và healthcheck web/backend/Postgres đạt                                                                                              |
| Smoke qua reverse proxy                   | PASS: 5 login, API 202 queue, Docker/GCC thật, AST hard rule VIOLATION, semantic model-off UNSURE, tenant/privacy errors đúng problem details, review và publish/replay |
| Restart local services                    | Backend/worker/web restart; account và lab cũ còn; smoke tiếp theo PASS                                                                                                 |
| Profile nhỏ                               | Smoke lặp lại PASS với Postgres 160 MiB, backend 160 MiB, worker 256 MiB, web 64 MiB; pool/heap giảm; không đổi sandbox limits                                          |
| Backup/restore drill                      | Custom dump restore vào DB mới `_restore_test`: 5 users/1 submission; sau profile nhỏ: 5 users/2 submissions; không overwrite DB gốc                                    |
| Scripts                                   | Node syntax và Bash syntax kiểm tra; PowerShell export script parser không lỗi                                                                                          |

Môi trường: Windows + Docker Desktop Linux Engine 29.9.2, cgroup v2, Docker VM local có 3.5 GiB RAM. Các test root chỉ dùng `leetkob_test`; smoke dùng stack riêng `leetkob-deploy-check` và DB của nó, không chạy Vitest trên DB deploy/dev. Worker integration bổ sung test judge thật → checker thật model-off → lưu hard rule/guardrail và test cấu hình model opt-in không gọi provider.

Snapshot sau smoke profile nhỏ: web 13.31 MiB, worker 110.8 MiB, backend 92.72 MiB, Postgres 27.76 MiB; tổng khoảng 245 MiB. **Đây là snapshot, không phải peak, không gồm OS/Docker daemon hoặc sandbox đang chấm; không phải benchmark VM Azure 1 GiB.** Sandbox vẫn runtime CPU 2s/wall 5s/RAM 256 MiB/no swap, compile 10s/20s và mọi cờ cách ly giữ nguyên.

Lỗi packaging phát hiện/sửa trong quá trình thử: tmpfs flow-list YAML cần quote cả chuỗi chứa dấu phẩy; đã sửa để engine không hiểu `mode=1777` là mount riêng. Prisma generate trên Windows ban đầu bị giới hạn mạng; chạy lại với truy cập mạng thành công. Không thay test/fixture/timeout để làm xanh.

Root/FE dependency install dùng lockfile, không upgrade. npm audit hiện báo vấn đề trong dependency đã có (root 12, frontend 14 trong lượt cài); stage runtime sau prune báo 0. Không chạy audit fix/force hoặc coi việc build được là một cuộc audit bảo mật đầy đủ.

## Đã chạy trên Azure VM 4 GiB

URL: <https://ctt5ttq.eastasia.cloudapp.azure.com>, IP `20.205.43.217`. Metadata xác nhận `eastasia`, `Standard_B2als_v2`, 2 CPU; SSH xác nhận Ubuntu 24.04.5 LTS x86-64, RAM 3.8 GiB, filesystem root 29 GiB. Docker 29.10.1, Compose v5.8.1, cgroup v2; Docker enabled lúc boot. Dùng production compose, `DEPLOY_SMALL=0`, không bật swap.

Người dùng đối chiếu ED25519 qua Azure Run Command: `SHA256:JYNzbdTARrlTdkn645aMfq9Sgih24QemB4TEbvOjwCg`; chỉ sau khi khớp mới lưu known_hosts. SSH `azureuser` thành công, các kết nối sau dùng strict checking. Key mới có ACL chỉ chủ file, không đọc/log key. Windows ssh-keyscan lỗi KEX nên dùng hộp thoại SSH chuẩn và nhập đúng fingerprint đã xác minh; không tắt kiểm tra.

Source release `809e7365b6b0`, SHA-256 archive `eaa704bbb403938d2922e8cc4a581fc52e0110331a565d9f1619d6a3e9bf6199` khớp trên VM. Build tuần tự backend/worker/web/tools/sandbox; GCC digest giữ nguyên. Credentials tạo riêng trên VM, `.env*` mode 600, không cấp secret cho image build. Helper restart được tải riêng, chạy qua stdin maintenance, không thay image ứng dụng.

| Kiểm tra trên VM 4 GiB | Kết quả quan sát                                                                                                                                         |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Database               | 4 migration chính thức thành công; seed admin/2 TA/2 SV với password ngẫu nhiên                                                                          |
| Public HTTPS từ PC     | Node fetch với TLS validation: `/health` 200 JSON, `/` 200 HTML; HTTP redirect 308; Caddy cấp chứng chỉ Let's Encrypt                                    |
| Smoke HTTPS            | PASS 5 login, API 202/QUEUED, GCC/Docker thật, hard rule VIOLATION, semantic UNSURE model-off, tenant/privacy/problem details, review, publish và replay |
| Queue khi worker dừng  | Nộp merge sort đệ quy hoàn chỉnh, xác nhận còn QUEUED; bật worker → ACCEPTED 5/5, hard rule PASS, semantic GUARDRAIL UNSURE                              |
| Restart stack          | Stop/start Postgres/backend/worker/web, giữ volumes; verify đúng lab/submission cũ PASS; public HTTPS health/frontend vẫn 200                            |
| DB đối chiếu           | 5 users, 2 labs, 2 submissions JUDGED/ACCEPTED, mỗi bài 1 attempt, 4 verdict không trùng cặp submission/constraint; 0 ModelCall                          |
| Backup/restore         | Dump custom mode 600; restore vào DB mới `drill_20261129_4g_restore_test` đủ 5 users/2 submissions, không ghi đè DB gốc                                  |
| Backup ngoài VM        | Người dùng cho phép tải về `deploy/backups/azure-4g-20261129T030939.dump`; checksum khớp, gitignored và ACL chỉ chủ file                                 |
| Backup tự động         | Root cron 02:15 UTC mỗi ngày (09:15 UTC+7), giữ 7 bản; cron active. Chưa chờ đến lần chạy theo lịch đầu tiên                                             |
| Trạng thái cuối        | Postgres/backend/web healthy, worker running; 4 container OOMKilled=false/RestartCount=0; inventory chỉ còn 4 service, không có sandbox                  |

Lab smoke đã publish: `e5d51956-8ce2-4562-ae64-7ccdde01fe0f`. Lab restart còn DRAFT để demo/review: `20a05717-b917-4d95-922e-ce8f7054bee6`, submission `d787764d-2779-4a0e-b1db-5345df70c6c1`. Bài helper có 5 input: rỗng, một phần tử, số âm/trùng, đảo ngược và đã sắp xếp; không sửa fixture/timeout/expected để làm pass.

Backup nguồn `leetkob-20261129T030939-12766.dump`, SHA-256 `c11c29d561f70277c095191870ca3a82be5159b58a127c900a778f74517fda05`. Automatic approval review ban đầu chặn xuất DB; chỉ tải lại sau khi người dùng cho phép đúng file và đích. Không tải `.env`/key hoặc in payload DB. Cron ở `/etc/cron.d/leetkob-backup`.

Snapshot sau bài merge sort: web 16.1 MiB, worker 203.1 MiB, backend 95.69 MiB, Postgres 35.81 MiB, tổng khoảng 351 MiB. Sau restart/verify: web 11.46 MiB, worker 21.47 MiB, backend 41.14 MiB, Postgres 44.64 MiB; host còn 3.0 GiB available, disk còn 21 GiB. **Đây là snapshot, không phải peak hoặc benchmark nhiều người, không gồm sandbox đang chạy.** Giữ một worker và toàn bộ giới hạn sandbox.

Lỗi thao tác đã sửa: Compose không hỗ trợ `run --no-build`; dùng `run --pull never` khi image đã build. Lần lỗi xảy ra trước migration, lệnh đúng sau đó thành công. curl Schannel trên PC lỗi LSA cục bộ; dùng Node fetch với TLS validation, không dùng `-k` hay tắt kiểm tra chứng chỉ.

## Phần còn lại hiện tại

- Người dùng tự mở GUI TA/SV; không tuyên bố đã chạy browser test public.
- Gemini thật và E2E API đã đạt như mục đầu; không yêu cầu thêm một lần gọi Anthropic để chứng minh cùng luồng. Azure credit không trả phí model provider.
- N0 còn cần chốt chặn publish khi QUEUED/RUNNING; smoke chỉ publish khi đã JUDGED.
- Chưa đo peak/tải nhiều người/CPU credit hoặc reboot/crash trên deployment Japan. Giá Portal/resource group/thời gian demo chưa đối chiếu; các số đo và restart ở phần lịch sử không thay thế kiểm chứng môi trường hiện tại.
- Backup/restore/cron, restart và rollback trên deployment Japan chưa được nghiệm thu lại. PR và CI từ xa đã đạt; tag `pa3`/CI trên tag, video tối đa 5 phút và tài liệu nộp chung còn chưa hoàn thành.

## Lịch sử VM 1 GiB — không áp dụng cho VM 4 GiB

Trước khi chuyển mục tiêu, người dùng chọn VM 2 vCPU/1 GiB với Ubuntu 22.04 LTS để demo vài ngày. Lần tạo tại Australia East bị policy vùng chặn; sau đó tạo thành công VM và gắn public IP tại region/SKU chưa đối chiếu. Các quan sát sau chỉ thuộc lần thử này:

- Đã sửa ACL riêng của file SSH key trên Windows: bỏ quyền kế thừa cho nhóm khác, chỉ tài khoản hiện tại được truy cập; không đọc hoặc log nội dung key. SSH thành công với host-key checking bật, Ubuntu 22.04.5 LTS x86-64, RAM khoảng 891 MiB.
- Source release `3d2e126edcf5` đã upload và giải nén; SHA-256 source `f0acbbe8c670841fac2b3824c74c6caf293a2d5837eec9955c2b6c55599755c3` khớp. Bundle image đã upload đủ và SHA-256 `a67b9765a21142fd6b594e948792f02f4d9e9acfdc3d84f2bb802b0835409c58` khớp.
- Đã cài Docker Engine 29.10.1, Compose v5.8.1; cgroup v2. Swap host 2 GiB đã bật. Tại lần kiểm tra cuối, Docker load báo backend/worker/web Loaded nhưng chưa xác nhận hoàn tất toàn bộ bundle. Chưa tạo credentials hoặc chạy ứng dụng trên VM này. Một số SSH kiểm tra thêm bị timeout trong lúc nạp; chưa kết luận nguyên nhân.
- Không tiếp tục chẩn đoán/deploy VM 1 GiB trong plan mới. Chưa xác nhận VM cũ đã deallocate hay tài nguyên cũ đã được xử lý; không tự xóa tài nguyên.

Hướng dẫn thao tác: [deploy/README.md](README.md). Các thông tin Azure cập nhật trực tiếp từ Portal và tài liệu chính thức được dẫn trong hướng dẫn, không coi SKU/giá ở region khác là giá thực tế subscription này.
