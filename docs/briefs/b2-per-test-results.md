# B2 — Kết quả từng test cho mỗi bài nộp (`FAQ-02`)

## Mục tiêu

Triển khai chấm toàn bộ mọi test (trừ `COMPILE_ERROR`) và lưu/trả danh sách `testResults: TestResult[] | null` có thứ tự từ `sandbox` → `worker` → `backend` → `frontend` theo [`docs/contract/pa6-interfaces.md`](../contract/pa6-interfaces.md) mục 4 (`FAQ-02`).

## Được sửa

- `shared/src/index.ts`, `shared/tests/types.spec.ts`
- `sandbox/src/docker.ts`, `sandbox/src/index.ts`, `sandbox/tests/judge.integration.spec.ts`
- `worker/src/store.ts` (và fixture `JudgeOutcome` trong `worker/tests/` nếu cần)
- `backend/src/services/submissions.service.ts`, `backend/tests/contract/submissions.contract.spec.ts`
- `frontend/src/api/types.ts`, `frontend/src/api/mock.ts`, `frontend/src/lib/testOutcomes.ts`, `frontend/src/lib/testOutcomes.test.ts`
- `AI-LOG.md`

## Không được

- Không sửa `docs/contract/pa6-interfaces.md`, schema Prisma hay `eval/leetkob-eval/`.
- Không trả `input`, `expectedOutput` hoặc `output` của test về cho sinh viên.
- Không bỏ logic fallback cho bài nộp trước PA#6 (`testResults === null`).

## Xong khi

- `shared` export `TestResult = Exclude<JudgeResult, 'COMPILE_ERROR'>` và `JudgeOutcome.testResults: TestResult[]`.
- `sandbox` `judge()` chạy hết mọi test (trừ `COMPILE_ERROR` -> `testResults: []`), đếm `testsPassed` là tổng số test `ACCEPTED`, gán `result` là kết quả đầu tiên không phải `ACCEPTED` (hoặc `ACCEPTED`), và giữ `testResults` theo đúng thứ tự test.
- Worker lưu `submissions.testResults` khi `finish()`.
- Backend `Submission` luôn có `testResults: TestResult[] | null` (cả sinh viên và staff), giữ `null` trước khi chấm hoặc với bài trước PA#6.
- Frontend `testOutcomes()` ưu tiên hiển thị trực tiếp theo `testResults` khi khác `null`, và giữ nguyên quy tắc cũ khi `testResults === null`.
- Mọi kiểm tra và CI trên PR (stacked lên `feat/pa6-b1-b3-limits-costcap`) đều xanh; mở PR chờ N0 review.
