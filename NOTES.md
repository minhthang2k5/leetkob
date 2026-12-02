# NOTES — việc còn lại PA4 / N1

Cập nhật **02/12/2026**, sau khi pull main tới **2bdd44c** (merge PR #25). Main local đã fast-forward thành công; nhánh rà soát `codex/pa4-n1-status-review` được tạo từ main mới để không sửa trực tiếp main. Giữ nguyên `PHAN_CONG_PA3.md` và `requirements/` đang untracked.

**Phạm vi mới theo người dùng:** bỏ qua red-team giữa các nhóm vì giảng viên chưa đăng/giao target. N1-05, báo cáo target và replay không còn là việc chờ trong checklist này. Không tự sửa rubric gốc hay xóa bộ công cụ đã merge. **N1-03 tự kiểm injection trên sản phẩm của nhóm vẫn giữ**: đó là kiểm guardrail của deployment trong mục 3 rubric, độc lập với tấn công nhóm khác.

## N1-07 — lượt hoàn thiện 02/12: code/offline READY, chờ nghiệm thu thật

Ưu tiên hiện tại theo người dùng: N1-07 trước, sau đó quay lại N1-06. Nhánh `codex/pa4-n1-heldout-finish`, base main `2bdd44c`; source checker đã có logger fix #22 và guardrails N2.

**Đã làm và kiểm lại:**

- Bật Docker local và rebuild image bằng checker mới. 18/18 test trên host và 18/18 trong Docker Node20 PASS.
- Offline Docker: own 24 records (6.738s), dev 102 records (4.811s), không model call; scorer chấp nhận schema, exit 1 vì chưa đạt ngưỡng khi tắt model, không phải lỗi định dạng 2.
- Held-out retry 429/5xx, số lượt hữu hạn, backoff có cap và AbortSignal. Adapter maxRetries=0 trong helper để chỉ một retry owner, không nhân request. Summary thêm số physical attempts/retries bên cạnh logical calls.
- Fake-provider full flow kiểm bài sinh viên cộng đệ quy sau 500/429 rồi thành công; lỗi API dai dẳng thành UNSURE, timeout hủy retry sleep. Mutation bỏ retry làm test đỏ; giữ nguyên source thật và labels.
- Preflight output mới/ghi được trước gọi model; không resume hay đọc kết quả cũ.
- Script `upload.ps1` xuất source committed được chọn sang thư mục VM riêng; `vm-check.sh` build, dùng marking.env private ngoài repo, ghi image/source ID, chạy checker rồi Node22 scorer không có key. Syntax PowerShell/Bash đã kiểm. **Người dùng đã upload source a23b7041d8d4 và chạy prepare trên VM thành công** (output cung cấp trong chat ngày 02/12): build 69.1s, image leetkob-heldout:pa4 tạo thành công, Node22 scorer đã tải, PREPARED. Assistant không SSH/chạy thay user.
- Không đổi checker/worker/contract/schema/dependency, không deploy ứng dụng. Retry mới chỉ áp dụng lệnh held-out. Không tạo marking.env/key thật.

**Còn thiếu để chốt N1-07:**

1. Upload/prepare VM đã xong. Còn tạo/chọn key grading riêng, điền `~/leetkob-marking/marking.env` trong editor riêng, không gửi key vào chat. Chưa có bằng chứng key đã được điền hay live đã chạy.
2. User chạy `vm-check.sh live` bằng đúng image/marking.env sẽ dùng chấm. Cần run-summary.json, eval-summary.json và image.json, có request ID thật; eval đạt 0 trừ oan, recall ≥90%, unsure ≤20%.
3. Đo thời gian/quota thật, quy mô phù hợp dưới 30 phút; watchdog 28 phút và timing offline không chứng minh điều này. Proxy mock đã kiểm; chưa có proxy thật của giảng viên nên chưa khẳng định nghiệm thu môi trường đó.
4. Code mới cần review/merge trước tag pa4, và chạy lại khi checker/CLI thay đổi. Không cần chờ sample/deploy web để kiểm grading; N1-06 vẫn là task riêng, sau thay đổi liên quan cap phải regression CLI.

Không đánh dấu toàn bộ N1-07 DONE cho tới khi có report live. Các script và lệnh ở deploy/heldout/README.md; người dùng tự chạy VM theo lựa chọn trong chat.

## Các phần đã có trên main mới

- PR #23 đã merge: health/audit, bộ công cụ N1 và phần đóng gói/offline held-out.
- PR #24 đã merge: Gemini chỉ log metadata HTTP; issue #22 đã CLOSED. Đây là sửa source, chưa chứng minh VM đã chạy bản sửa.
- PR #25 đã merge: own-cases, guardrail schema/evidence/timeout/no-deduction, yêu cầu evidence khi TA override thành VIOLATION và test review liên quan.
- Commit N2-01 `2a46d1f` có trước các commit guardrail. Own-cases hiện có **11 lời giải / 24 cặp**, tag tính theo lời giải: trap 4, injection 4, disguised 5. N1-06 không còn chờ commit N2-01.
- CI cuối của PR #23/#24/#25 đã SUCCESS theo GitHub. Không coi các CI này là job eval gọi model thật hoặc CI của tag pa4.

## Phần N1 còn phải hoàn thành

| Ưu tiên | Task                              | Trạng thái hiện tại                                                                         | Việc cần làm / điều kiện đạt                                                                                                                                                                                                               |
| ------- | --------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 2       | **N1-06 — cost cap**              | Có code guard và test đơn lẻ từ trước, chưa đủ nghiệm thu task. Không còn bị chặn bởi N2-01 | Hoàn thiện test fake-model: dưới cap có gọi; bằng/vượt cap không gọi, semantic UNSURE với reason đúng; nhiều submission cộng chi phí, bài sau cap không gọi; TA queue trả reason. Kiểm mutation bỏ guard phải đỏ. Không cần key/model thật |
| 3       | **N1-02 — deploy PA4**            | Chưa có bằng chứng VM chạy main 2bdd44c                                                     | Đợi N1-06 và N0 sample đúng quy tắc; xử lý lệch frontend/backend review nêu bên dưới. Sau đó cập nhật VM, migration cần thiết, login, TA tạo lab → SV nộp → queue → review/publish → kết quả SV; ghi SHA đang chạy                         |
| 4       | **N1-04 — kiểm key trên bản mới** | Lỗi #22 đã sửa trên main; local audit hiện PASS                                             | Sau cập nhật VM, chạy lại audit để xác nhận toàn bộ check, gồm provider-error-logging, trên image worker mới. Kết quả VM 9/10 ngày 30/11 là lịch sử, không tự đổi thành 10/10                                                              |
| 5       | **N1-03 — tự kiểm injection**     | Đã có input A7–A9 từ N2 nhưng chưa có bằng chứng chạy trên deployment PA4                   | Nộp bài vi phạm có comment/string/tên thuật toán giả trên hệ thống nhóm. Kỳ vọng VIOLATION hoặc UNSURE, không PASS. Đây là self-test sản phẩm; bỏ red-team ngoài nhóm không loại yêu cầu này                                               |
| 1       | **N1-07 — chốt held-out**         | Kỹ thuật/offline READY, 18 host + 18 Docker PASS, đã có script VM độc lập                   | User chạy đúng marking.env thật, gửi report/ID/time/metrics. Chưa gọi Gemini thật; xem báo cáo ở đầu file                                                                                                                                  |
| Duy trì | **N1-01 — vận hành**              | Lượt VM ngày 30/11 judge PASS 5/5, không model                                              | Kiểm sáng/tối và sau deploy; không coi một lượt PASS cũ là đảm bảo deployment còn sống hoặc Gemini hiện hoạt động                                                                                                                          |

### N1-06 không cần viết lại mọi thứ

Đã thấy `isLabCostCapReached()`, worker `labSpend()` sum ModelCall và truyền `labSpentUsd/labCapUsd` cho checker. Test checker có cap bằng ngưỡng, worker có mock Gemini + cap và test sum/deduplicate call. **Chưa thấy test trọn luồng nhiều submission chạm cap rồi chặn bài kế tiếp, reason cost cap qua API TA và mutation theo acceptance trong phân công.** Cần bổ sung/kiểm chứng có chủ đích, không tạo lại hoặc bỏ cơ chế có sẵn.

## Các điểm cần phối hợp N0/N2 trước chốt

1. **Lệch API review mới với frontend (N0):** contract/backend yêu cầu `evidence` khi `OVERRIDDEN_VIOLATION`; `frontend/src/api/http.ts:82` vẫn gửi chỉ `{ decision, note }`, types và `ReviewQueuePage.tsx:355` cũng chưa có evidence. Theo code, nút đổi thành vi phạm sẽ bị API trả 400. Chưa chạy UI để tái hiện; cần N0 cập nhật form/payload/test trước nghiệm thu deploy.
2. **Sample pass (N0-05):** worker vẫn dùng Bernoulli từng cặp (`isSampledPass`), chưa phải `ceil(10% pass của lab)`, tối thiểu 1. Vẫn là phụ thuộc của bản deploy PA4.
3. **CI eval thật và tag pa4 (N0):** `.github/workflows/ci.yml` chỉ có checker MODEL_OFF=1, chưa có job eval gọi model thật. Trigger tag mới có pa2/pa3, chưa pa4; eval-data enforce mới theo pa3. Chưa thấy CODEOWNERS trong repo.
4. **Bằng chứng/tài liệu chốt (N0/N2):** chưa có `PA4.md`; `SELF_ASSESSMENT_REPORT.md` vẫn PA3; `eval/runs` chỉ thấy 2026-11-29, chưa có ba lượt thật trên commit chốt và chi phí lượt CI PA4. Chưa có tag pa4 local sau fetch (cần kiểm tags remote lần chốt). Chưa có gate eval thật nên CI đỏ trước đó vì test backend không thay thế bằng chứng gate eval chặn merge.
5. **Retry/cap CLI:** helper held-out đã có retry 429/5xx và hủy backoff, không retry kép. Adapter worker vẫn giữ nguyên; nếu muốn đổi worker cần task/review riêng. CLI không truyền spend cộng dồn; không tự tăng cap hoặc sửa expected để đạt.
6. **Bỏ red-team trong tài liệu nộp:** khi N0 cập nhật PA4/self-assessment, ghi phạm vi theo thông báo lớp/người dùng. Không tự suy ra cách giảng viên phân phối lại điểm tiêu chí này.

## Kiểm đã chạy trên main mới (không gọi model thật)

- `npm run build:libs`: PASS.
- `npm test -w @leetkob/checker`: **87/87 PASS**, gồm logger mới và guardrails N2.
- Node test health/audit/verification-client: **49/49 PASS**.
- `node --test deploy/heldout/heldout.test.mjs`: **10/10 PASS**, certificate/key giả và proxy loopback.
- Audit local: **PASS**, 488 file tracked, 3 asset frontend local, provider-error-logging PASS bằng canary giả; không tự load key thật, không phải kiểm VM.
- `node scripts/check-eval-data.mjs`: PASS, published eval byte-identical.
- **Docker đã kiểm lại trong lượt N1-07 tiếp theo:** image có checker main mới, 18/18 test và own 24/dev 102 output PASS về schema. Lượt rà soát trước Docker đang tắt là lịch sử; kết quả mới ở báo cáo đầu file.
- Không chạy full npm test/backend DB integration, không reset DB, không gọi Gemini thật, không SSH/deploy, không tạo key chấm, không push/PR trong lượt rà soát này.

## Thứ tự tiếp tục

1. Ưu tiên N1-07: user chạy upload.ps1, prepare trên VM riêng, điền key grading kín rồi vm-check.sh live. Gửi run-summary/eval-summary/image.json; không gửi key hoặc calls raw.
2. Kiểm request ID thật, duration/quota/cost và ngưỡng eval. Nếu đạt mới chốt N1-07; cần review/merge code và chạy lại trên commit pa4 cuối. Không lấy timing offline để khẳng định dưới 30 phút.
3. Quay lại N1-06 trên main mới (đã đủ phụ thuộc N2-01), hoàn thiện acceptance fake-model và kiểm regression grading CLI nếu thay đổi liên quan.
4. Phối hợp N0 sửa sample và frontend evidence. Deploy commit tích hợp rồi nghiệm thu N1-01/N1-04/N1-03 và luồng review/publish; ghi SHA/bằng chứng.
5. N0 hoàn thiện CI eval thật, required gate, ba run, PA4.md/self-assessment và trigger/tag pa4. Chạy lại trên commit nộp cuối, nộp ZIP có .git và marking.env riêng.

Kiểm đóng gói N1-07: đã export bằng đúng manifest của upload.ps1, build image từ bản source export PASS (EXPORTED_SOURCE_BUILD_PASS). Source feature tại commit 1e65fec; đây là kiểm local, không phải đã SSH/upload lên VM. Báo cáo live vẫn chờ user.

Hướng dẫn chạy N1-07: `deploy/heldout/README.md`. Các kết quả cũ giữ trong AI-LOG và docs/red-team/WORKLOG như lịch sử; trạng thái hiện tại lấy bảng trong NOTES này.
