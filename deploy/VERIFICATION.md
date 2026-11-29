# Phase 5 — trạng thái kiểm chứng 29/11/2026

Nhánh `codex/pa3-azure-deploy`, nền `origin/main@8815b4a` (checker thật) được merge với `origin/codex/pa3-person1-contract@417b92a` (PR #11 sandbox/worker). PR #11 đã merge vào nhánh contract, nên main một mình chưa chứa implementation Người 1. Không ghi đè checker, backend, schema, CI hoặc eval.

## Đã chạy local

| Kiểm tra | Kết quả quan sát |
|---|---|
| Root lint, format:check, typecheck | Đạt |
| Root npm test, MODEL_OFF=1 | 254/254 test, 29 file, không skip: shared 3, sandbox 74, checker 52, worker 37, backend 88 |
| Frontend lint/format/typecheck/test/build | Đạt; 11/11 test; lint có 2 warning Fast Refresh sẵn có |
| Eval integrity script | SHA prefix eval.mjs c836edd8713521bb, labels.jsonl 262cda7b0ef5612e đúng |
| Linux multi-stage build | backend, worker, tools và web build thành công; frontend production mode |
| Compose migration và account seed | 4 migration chính thức, đủ admin/2 TA/2 SV; password ngẫu nhiên, không log giá trị |
| HTTP qua Caddy trên loopback local | Trang frontend trả 200; API health và healthcheck web/backend/Postgres đạt |
| Smoke qua reverse proxy | PASS: 5 login, API 202 queue, Docker/GCC thật, AST hard rule VIOLATION, semantic model-off UNSURE, tenant/privacy errors đúng problem details, review và publish/replay |
| Restart local services | Backend/worker/web restart; account và lab cũ còn; smoke tiếp theo PASS |
| Profile nhỏ | Smoke lặp lại PASS với Postgres 160 MiB, backend 160 MiB, worker 256 MiB, web 64 MiB; pool/heap giảm; không đổi sandbox limits |
| Backup/restore drill | Custom dump restore vào DB mới `_restore_test`: 5 users/1 submission; sau profile nhỏ: 5 users/2 submissions; không overwrite DB gốc |
| Scripts | Node syntax và Bash syntax kiểm tra; PowerShell export script parser không lỗi |

Môi trường: Windows + Docker Desktop Linux Engine 29.9.2, cgroup v2, Docker VM local có 3.5 GiB RAM. Các test root chỉ dùng `leetkob_test`; smoke dùng stack riêng `leetkob-deploy-check` và DB của nó, không chạy Vitest trên DB deploy/dev. Worker integration bổ sung test judge thật → checker thật model-off → lưu hard rule/guardrail và test cấu hình model opt-in không gọi provider.

Snapshot sau smoke profile nhỏ: web 13.31 MiB, worker 110.8 MiB, backend 92.72 MiB, Postgres 27.76 MiB; tổng khoảng 245 MiB. **Đây là snapshot, không phải peak, không gồm OS/Docker daemon hoặc sandbox đang chấm; không phải benchmark VM Azure 1 GiB.** Sandbox vẫn runtime CPU 2s/wall 5s/RAM 256 MiB/no swap, compile 10s/20s và mọi cờ cách ly giữ nguyên.

Lỗi packaging phát hiện/sửa trong quá trình thử: tmpfs flow-list YAML cần quote cả chuỗi chứa dấu phẩy; đã sửa để engine không hiểu `mode=1777` là mount riêng. Prisma generate trên Windows ban đầu bị giới hạn mạng; chạy lại với truy cập mạng thành công. Không thay test/fixture/timeout để làm xanh.

Root/FE dependency install dùng lockfile, không upgrade. npm audit hiện báo vấn đề trong dependency đã có (root 12, frontend 14 trong lượt cài); stage runtime sau prune báo 0. Không chạy audit fix/force hoặc coi việc build được là một cuộc audit bảo mật đầy đủ.

## Chưa hoàn thành trên Azure

Người dùng xác nhận Azure for Students $100/năm, chỉ có VM 2 vCPU/1 GiB tại Australia với Ubuntu 22.04 LTS, giá Portal $8.69/tháng; đã chọn cấu hình này để demo vài ngày. Đã chuẩn bị profile nhỏ, host swap riêng và luồng build/export image trên PC. Chưa nhận public IP/FQDN/key path của VM.

- Chưa tạo/SSH vào VM, cài Docker hoặc bật swap trên Azure.
- Chưa quan sát HTTPS public, NSG, quota thực tế, peak RAM/CPU credit trên VM.
- Chưa gọi Anthropic thật; mặc định model-off, bật model cần key deploy/model/cap do N2 chốt. Azure credit không thanh toán Anthropic.
- Chưa nghiệm thu reboot/crash/backup ngoài VM/restore trên VM thật, chưa tạo tag hoặc video.
- Backend vẫn cần N0 chốt chặn publish khi có QUEUED/RUNNING; smoke publish sau khi job JUDGED.
- Chưa chạy CI từ xa cho nhánh phase 5 hoặc push/PR phần mới. Không đánh dấu phase 5 hoàn thành chỉ từ kết quả local.

Hướng dẫn thao tác: [deploy/README.md](README.md). Các thông tin Azure cập nhật trực tiếp từ Portal và tài liệu chính thức được dẫn trong hướng dẫn, không coi SKU/giá ở region khác là giá thực tế subscription này.
