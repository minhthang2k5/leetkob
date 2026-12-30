# B4 — Worker chạy `constraint_rechecks`, đổi thứ tự khóa `finish()` và rút lại mẫu (`FAQ-07`)

## Mục tiêu

Triển khai phần worker của tính năng sửa/xóa ràng buộc ở lab đang mở (**B4**, `FAQ-07` / [`docs/contract/pa6-interfaces.md`](../contract/pa6-interfaces.md) mục 5.2–5.4) tách biệt hoàn toàn trên nhánh xuất phát từ `main`.

## Được sửa

- `worker/src/store.ts`
- `worker/src/runner.ts`
- `worker/src/index.ts`
- `worker/tests/recheck.integration.spec.ts`
- `AI-LOG.md`

## Không được

- Không sửa `docs/contract/pa6-interfaces.md`, schema Prisma hay `eval/leetkob-eval/`.
- Không sửa code backend API hay frontend của A2/A3 trên nhánh này.
- Không chạy sandbox khi xử lý `constraint_rechecks`; chỉ gửi đúng một ràng buộc đã sửa tới `checkSubmission()`.
- Không gửi bình luận, danh tính sinh viên hay dữ liệu ngoài `CheckInput` cho model.

## Xong khi

- `finish()` khóa hàng `labs` (`FOR UPDATE`) TRƯỚC khi khóa hàng `submissions` (`FOR UPDATE`), phát hiện ràng buộc bị xóa (bỏ verdict) hoặc bị sửa revision giữa chừng khi đang chấm (ghi verdict chờ `UNSURE`/`GUARDRAIL` với `constraint changed` và tạo job `constraint_rechecks` ở revision mới).
- `claimRecheck()` chỉ nhận job `QUEUED` (bằng `FOR UPDATE OF r SKIP LOCKED`, theo `seq ASC`) ở lab `DRAFT` khi không còn `Submission` nào đang `QUEUED`; xử lý không chạy sandbox, giữ lease + heartbeat 2 phút, dùng `attempt = 1000 + 10 * seq + attempt` trong `spend_reservations` với trần `min(lab.costCapUsd ?? Infinity, CHECKER_LAB_COST_CAP_USD)`.
- `finishRecheck()` chỉ lưu verdict mới và rút lại `refreshPassSample()` nếu `constraints.revision` vẫn khớp `lease.revision`; ngược lại đánh dấu `DONE` và bỏ kết quả cũ; `failRecheck()` / `recoverExpiredRechecks()` thất bại tối đa 3 lần rồi chuyển `FAILED` và đặt verdict về `UNSURE`/`GUARDRAIL` với lý do `recheck failed` (nếu revision vẫn khớp).
- `processResampleRequests()` xử lý `labs.resampleRequestedAt` bằng cách khóa lab, rút lại mẫu 10% và xóa cờ.
- `worker/tests/recheck.integration.spec.ts` kiểm chứng đủ các ca trên; mọi kiểm tra lint, typecheck, format, unit/integration CI xanh; mở PR cho N0 review.
