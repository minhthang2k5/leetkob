# C4 — Retry ngắn có giới hạn và nhận biết timeout khi gọi Model (FU-4)

Người phụ trách: Quang (N2). Người duyệt: Minh Thắng (N0) / Hữu Thắng (N1).
Brief này được commit trước khi sửa mã nguồn trong `checker/` và `worker/`.

## Mục tiêu

Hoàn tất hạng mục **FU-4** của post-mortem `docs/postmortem/2026-12-22-load-test-queue-saturation.md`:
1. Nâng cấp `fetchWithRetry()` trong `checker/src/openai-compat-judge.ts` và `checker/src/gemini-judge.ts` để retry các lỗi HTTP tạm thời (`429`, `502`, `503`, `504`) bằng exponential backoff có jitter với trần delay (`maxRetryDelayMs`, mặc định `4000 ms`), tôn trọng `Retry-After` nhưng không vượt ngân sách thời gian `timeoutMs` còn lại, và **dừng ngay lập tức khi `AbortSignal` nổ**.
2. Bật mặc định retry ngắn có giới hạn trong `worker/src/config.ts` (`maxRetries = 2`, `retryDelayMs = 500`, `maxRetryDelayMs = 4000`) cho `OpenAiCompatJudge` và `GeminiJudge`, giữ mặc định constructor `opts.maxRetries ?? 0` khi khởi tạo trực tiếp để không làm thay đổi hành vi của các test hiện có.
3. Đánh dấu trạng thái **FU-4** trong `docs/postmortem/2026-12-22-load-test-queue-saturation.md` từ `Open` sang `Done`.

## Được sửa

- `checker/src/openai-compat-judge.ts`
- `checker/src/gemini-judge.ts`
- `worker/src/config.ts`
- `checker/tests/model-retry.spec.ts` (file test mới)
- `worker/tests/config-retry.spec.ts` (file test mới)
- `docs/postmortem/2026-12-22-load-test-queue-saturation.md`
- `AI-LOG.md`

## Không được sửa

- Không sửa bất kỳ file test, fixture hay nhãn đã có nào:
  - `checker/tests/openai-compat-judge.spec.ts`
  - `checker/tests/gemini-judge.spec.ts`
  - `checker/tests/gemini-judge-logging.spec.ts`
  - `worker/tests/config.spec.ts`
  - `eval/leetkob-eval/` (toàn bộ thư mục)
  - `eval/own-cases/labels.jsonl`
- Không gọi model thật trong unit test; không ghi raw response body hay API key vào log khi retry.

## Xong khi

- `checker/tests/model-retry.spec.ts` kiểm chứng: `429 -> 200`, `503 -> 200` thành công trong `timeoutMs`; `400`/`401`/`422` không retry; khi hết `timeoutMs` giữa lúc backoff thì dừng ngay và trả `TIMEOUT`; không lộ API key/prompt vào log.
- `worker/tests/config-retry.spec.ts` kiểm chứng worker bật mặc định retry ngắn cho cả FIT-AI và Gemini.
- `MODEL_OFF=1 npm test -w @leetkob/checker`, `npm test -w @leetkob/worker` (unit tests), `format:check`, `lint`, `typecheck` và `node scripts/test-guard.mjs origin/feat/pa6-n0` đều đạt.
