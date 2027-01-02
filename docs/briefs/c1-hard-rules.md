# C1 — Nâng cấp AST hard rules: chống bắt oan cục bộ, cấm header/từ khóa và alias namespace

Người phụ trách: Quang (N2). Người duyệt: Minh Thắng (N0) / Hữu Thắng (N1).
Brief này được commit trước khi sửa mã nguồn trong `checker/`.

## Mục tiêu

Nâng độ chính xác của bộ kiểm tra luật cứng (`checker/src/hard-rules.ts`) theo hai hướng:
1. **Giảm bắt oan (False Positive)** khi sinh viên dùng `using namespace std;` nhưng tự khai báo biến/lambda cục bộ hoặc hàm trong namespace riêng trùng tên hàm bị cấm (ví dụ `auto sort = [&](...) { ... }; sort(...)`, hoặc `namespace my { void sort(...) {} } using namespace my; sort(...)`).
2. **Giảm lách luật (False Negative)** đối với:
   - Các từ khóa C++ bổ sung: `new`, `delete`, `switch`.
   - Cấm nạp thư viện theo tên header dạng ``Do not use `<algorithm>` `` (kiểm tra node `preproc_include`).
   - Alias namespace nhiều cấp (ví dụ `namespace rg = std::ranges; rg::sort(...)` hoặc `std::ranges::sort(...)` khi ràng buộc cấm `` `std::sort` `` / `` `std::ranges::sort` ``).

## Được sửa

- `checker/src/hard-rules.ts`
- `checker/tests/hard-rules-pa6.spec.ts` (file test mới)
- `AI-LOG.md`

## Không được sửa

- Không sửa bất kỳ file test, fixture hay nhãn đã có nào:
  - `checker/tests/hard-rules.spec.ts`
  - `checker/tests/classify.spec.ts`
  - `checker/tests/check-submission.spec.ts`
  - `eval/leetkob-eval/` (toàn bộ thư mục)
  - `eval/own-cases/labels.jsonl`
- Không sửa `docs/contract/`, `backend/`, `worker/`, `sandbox/`, `frontend/`.
- Không nêu tên hay chép mã nguồn của ca dev set vào mã nguồn hoặc test.
- Không gọi model thật trong unit test.

## Xong khi

- Mọi bẫy chống bắt oan mới đều trả `PASS` (local lambda/biến `sort`, hàm trong `namespace` riêng kèm `using namespace`, comment/string chứa `<algorithm>` hoặc `new`/`delete`).
- Mọi ca vi phạm mới đều trả `VIOLATION` kèm đúng số dòng `evidence` (`new`, `delete`, `switch`, `#include <algorithm>`, `namespace rg = std::ranges; rg::sort(...)`).
- `checker/tests/hard-rules-pa6.spec.ts` và toàn bộ test cũ (`MODEL_OFF=1 npm test -w @leetkob/checker`) đều xanh.
- `npm run format:check`, `npm run lint`, `npm run typecheck` và `node scripts/test-guard.mjs origin/feat/pa6-n0` đều đạt.
