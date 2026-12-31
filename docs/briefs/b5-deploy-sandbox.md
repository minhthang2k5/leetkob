# B5 — Cho phép `update-vm2.sh` cập nhật và rollback sandbox

## Mục tiêu

Bỏ giới hạn chặn thay đổi `sandbox/` trong `deploy/update-vm2.sh` để từ PA#6 có thể build, activate và rollback image `leetkob-sandbox` cùng luồng deploy trên VM2, và cập nhật `deploy/UPDATE-VM2.md`.

## Được sửa

- `deploy/update-vm2.sh`
- `deploy/UPDATE-VM2.md`
- `AI-LOG.md`

## Không được

- Không chạy deploy trực tiếp lên VM2 hay đụng `deploy/.env`, VM SSH, Docker host thật.
- Không hạ các cờ bảo mật của sandbox container (`--network none`, `--read-only`, `--cap-drop ALL`, `--security-opt no-new-privileges`, `1000:1000`, `memory == memory-swap`).
- Không làm hỏng rollback khi `prepare` hoặc `activate` thất bại giữa chừng.

## Xong khi

- `prepare` phát hiện thay đổi ở `sandbox/src`, `sandbox/Dockerfile` hoặc `sandbox/native`: build `leetkob-sandbox:$release` khi `Dockerfile`/`native` đổi (và ghi nhận thay đổi `sandbox/src`).
- `activate` (sau khi dừng `worker` và trước khi khởi động lại stack) lưu ID image `leetkob-sandbox:pa3` trước đó, retag `leetkob-sandbox:$release` thành `leetkob-sandbox:pa3` nếu có bản chuẩn bị mới, và khôi phục lại tag cũ trong `rollback_on_err` nếu activate lỗi.
- `rollback` kiểm tra và retag `leetkob-sandbox:$target` về `leetkob-sandbox:pa3` nếu bản phát hành mục tiêu có build sandbox mới.
- `bash -n deploy/update-vm2.sh` và các kiểm tra repo (`format:check`, `lint`, `typecheck`) đều đạt; PR được mở cho N0 review.
