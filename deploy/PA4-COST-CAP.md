# N1-06 — nghiệm thu giới hạn chi phí theo lab

Ngày kiểm: 02/12/2026. Contract: `docs/contract/pa3-interfaces.md`, A.3 rule 4 và B.6.

## Hành vi

Worker đọc tổng `ModelCall.costUsd` đã lưu của lab trước khi gọi checker. Dưới cap thì được gọi model; bằng/vượt cap thì semantic thành `UNSURE`, source `GUARDRAIL`, reason `lab cost cap reached`, không tạo model call mới. Hard rules và sandbox vẫn hoạt động. TA nhận reason trong review queue và phải review verdict UNSURE.

Đây là chặn trước lời gọi dựa trên chi phí ứng dụng đã ghi nhận, không phải khóa thanh toán tại provider. Một lời gọi bắt đầu khi chưa chạm cap có thể đưa tổng vượt cap. Không thay đổi contract, schema, dependencies, ngưỡng production hoặc logic CLI held-out trong task này.

## Thay đổi

- `checker/tests/guardrail-cost-cap.spec.ts`: 4 test với bài cộng đệ quy tự viết đầy đủ; dưới/bằng/vượt cap, hai semantic constraints cùng bị chặn, hard rule PASS/VIOLATION vẫn giữ.
- `worker/tests/cost-cap.integration.spec.ts`: bài insertion sort C++ tự viết chạy compiler/runtime Docker thật, 3 test input gồm số âm/trùng; worker claim → judge → checker thật với FakeJudge → persist trong PostgreSQL test. Chỉ phản hồi semantic và chi phí model được giả lập.
- `backend/tests/contract/reviews.contract.spec.ts`: thêm test API cho TA thấy UNSURE, source/reason, requiresReview và pendingCount đúng khi lưu verdict hết ngân sách. Test này kiểm serialization/quy tắc review, không gọi worker trong cùng test; worker persistence được kiểm riêng ở trên.

Code production hiện có đã đáp ứng các acceptance được kiểm, nên không cần sửa source. Test checker/backend cần N2/N0 review trong PR.

## Acceptance đã chạy

| Kiểm                       | Kết quả                                                                                                         |
| -------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Dưới cap                   | FakeJudge gọi đúng 1 lần, hai semantic constraints trong cùng request                                           |
| Bằng/vượt cap              | Model 0 lần; cả hai semantic UNSURE với đúng source/reason; calls rỗng                                          |
| Hard rule khi hết cap      | Giữ kết quả PASS hoặc VIOLATION; không chuyển thành UNSURE theo model                                           |
| Nhiều bài cùng lab         | Bài 1: $0.06, bài 2: tổng $0.12; bài 3/4 không thêm call hay cost, semantic UNSURE; cả 4 bài ACCEPTED 3/3 tests |
| Hai lab riêng              | Lab B gọi model và có tổng $0.06 dù lab A đã hết ngân sách; A vẫn $0.12                                         |
| API hàng chờ TA            | HTTP 200, JSON, reason đúng, requiresReview=true, isReviewed=false, pendingCount tăng đúng                      |
| Mutation vô hiệu hóa guard | Checker 3/4 test đỏ (gọi 1 thay vì 0); worker đỏ ở bài 3 (gọi tổng 3 thay vì 2), cả hai exit 1 đúng dự kiến     |

Mutation dùng `vi.mock` chỉ trong hai test wrapper tạm, trả false từ `isLabCostCapReached`; import lại nguyên các acceptance tests. Không sửa source, assertion, fixture hay labels để tạo kết quả đỏ/xanh. Wrapper được xóa trong finally trước lượt chạy suite bình thường.

Lượt focused: checker 4/4, worker 1/1 (5 bài C++ thực, khoảng 42s), review contract 12/12 PASS. Mọi chi phí/request ID trong test là giả, không chứng minh model thật hay billing. DB riêng `leetkob_n1_06_test` có 4 migration áp dụng thành công, không chạy test trên DB dev hoặc VM. Không dùng published eval cases trong test.

Quality gate sau khi xóa mutation wrappers: `npm run lint`, `npm run format:check`, `npm run typecheck` và full `npm test` đều PASS (exit 0). Full npm test gồm shared, sandbox Docker thật, checker/CLI, worker và backend; backend 105/105. `node scripts/check-eval-data.mjs` PASS, published eval/labels giữ nguyên SHA-256. Root không có script `npm run format`; đã dùng `npm run format --workspaces --if-present` để chạy formatter của từng workspace trước commit.

## Chạy lại

Đặt `TEST_DATABASE_URL` tới PostgreSQL local với tên DB kết thúc `_test`; tạo DB đó trước nếu chưa có. Cần Docker Linux Engine.

```bash
npm run db:test:setup -w backend
npm test -w @leetkob/checker -- guardrail-cost-cap.spec.ts
npm test -w @leetkob/worker -- cost-cap.integration.spec.ts
npm test -w backend -- reviews.contract.spec.ts
```

Worker test tự build sandbox image qua helper hiện có. FakeJudge không gọi mạng/provider, không cần key. Không chạy các suite dùng chung DB đồng thời.

## Giới hạn bằng chứng

Chưa deploy hoặc kiểm UI bằng trình duyệt; API đã kiểm. Chưa nghiệm thu billing thật hoặc CLI cost accounting; hai việc này không được suy ra từ model giả. N1-07 vẫn giữ kết quả eval FAIL đã bàn giao N2 qua issue #27. Chưa push/PR; cần review trước khi tích hợp.
