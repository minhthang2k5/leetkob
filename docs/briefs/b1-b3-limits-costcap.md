# B1 + B3 — Giới hạn chạy bài và trần chi phí theo từng lab

## Mục tiêu

Triển khai giới hạn tài nguyên cấu hình theo từng lab (**B1**, `FAQ-05` / `docs/contract/pa6-interfaces.md` mục 3) và trần chi phí AI tuỳ chọn theo từng lab (**B3**, `docs/contract/pa6-interfaces.md` mục 6) xuyên suốt `sandbox/`, `backend/`, `worker/` và `frontend/`.

## Được sửa

- `sandbox/src/index.ts`, `sandbox/src/docker.ts`, `sandbox/tests/limits.spec.ts`, `sandbox/tests/security-config.spec.ts`, `sandbox/tests/judge.integration.spec.ts`
- `backend/src/validation/lab.validation.ts`, `backend/src/services/labs.service.ts`, `backend/src/services/lab.service.ts` (nếu map `LabSummary`/`Lab`), `backend/tests/contract/labs.contract.spec.ts`
- `worker/src/store.ts`, `worker/src/runner.ts`, `worker/tests/cost-cap.integration.spec.ts`
- `frontend/src/api/types.ts`, `frontend/src/api/mock.ts`, `frontend/src/pages/ta/CreateLabPage.tsx`, `frontend/src/pages/LabPage.tsx` (và test frontend liên quan)
- `AI-LOG.md`

## Không được

- Không sửa `eval/leetkob-eval/`, `docs/contract/pa6-interfaces.md` hay schema Prisma.
- Không nới lỏng cờ cách ly sandbox hay dùng giới hạn của lab cho bước biên dịch (`compile` luôn 10s CPU, 20s wall, 256 MB RAM, 64 processes).
- Không trả `costCapUsd` về cho sinh viên ở bất kỳ API nào.

## Xong khi

- `DEFAULT_LIMITS` đổi sang `1s` CPU, `3s` wall, `256 MB` RAM+swap, `16` processes, `1 MB` output; `judge()` nhận `Limits` tuỳ chọn và `runContainer('compile', ...)` giữ nguyên `256 MB` và `64` processes độc lập với `limits`.
- `POST /v1/classes/{classId}/labs` nhận `limits` (`cpuSeconds` 1–5 mặc định 1, `memoryMb` 64–512 mặc định 256) và `costCapUsd` (0–3 hoặc `null`); dữ liệu sai trả `400` với JSON pointer chuẩn (`/limits/cpuSeconds`, `/limits/memoryMb`, `/costCapUsd`); `Lab` luôn có `limits: { cpuSeconds, wallSeconds, memoryMb }` và chỉ staff mới thấy `costCapUsd`.
- Worker truyền `limits` của lab cho `judge()`, dùng `min(lab.costCapUsd ?? Infinity, deploymentCap)` cho `reserveSpend()` và `checkSubmission()`; với `costCapUsd = 0` không gọi model và mọi ràng buộc semantic đều là `UNSURE` với lý do `lab cost cap reached`.
- Frontend có phần nhập giới hạn + trần chi phí khi tạo lab (mặc định mở rộng gọn/rõ ràng) và hiển thị giới hạn cho mọi người dùng, hiển thị `costCapUsd` cho staff.
- Mọi kiểm tra `format:check`, `lint`, `typecheck`, unit/integration tests trên CI đều đạt; mở PR chờ N0 review.
