# NOTES — việc còn lại PA4 / N1

Cập nhật **02/12/2026**, sau khi pull main tới **2bdd44c** (merge PR #25). Main local đã fast-forward thành công; nhánh rà soát `codex/pa4-n1-status-review` được tạo từ main mới để không sửa trực tiếp main. Giữ nguyên `PHAN_CONG_PA3.md` và `requirements/` đang untracked.

**Phạm vi mới theo người dùng:** bỏ qua red-team giữa các nhóm vì giảng viên chưa đăng/giao target. N1-05, báo cáo target và replay không còn là việc chờ trong checklist này. Không tự sửa rubric gốc hay xóa bộ công cụ đã merge. **N1-03 tự kiểm injection trên sản phẩm của nhóm vẫn giữ**: đó là kiểm guardrail của deployment trong mục 3 rubric, độc lập với tấn công nhóm khác.

## N1-07 — runner VM đã chạy lại PASS trên db7138b

**Kết quả mới nhất:** theo yêu cầu “Chạy lại đi”, assistant trực tiếp SSH và chạy đúng Docker runner/marking.env private trên VM, source committed `db7138b42f87` (head PR #28 có CI xanh), không sửa app/DB hoặc cấu hình key. Run `/home/azureuser/leetkob-marking/runs/live-20261202T101952Z-9one9R`: đủ 102 predictions, scorer **PASS**, **0 trừ oan, recall 36/37 = 97.3%, unsure 1/102 = 1.0%**. Thời gian **357170 ms (5 phút 57 giây)**; 39 model calls / 39 provider request IDs, 43 physical attempts / 4 retries, 0 failed calls; application estimated cost **$0.026637** (không phải hóa đơn provider). Có một violation-labelled pair trả UNSURE, không phải PASS; giữ nguyên kết quả, không chạy lặp chọn lượt xanh.

Runner in `LIVE_PROVIDER_EVIDENCE_OK` và `CHECK_OK: live`, exit 0. Image ID `sha256:2ddc4b32ea60516a306d3626f48796931bca21856314d87fe43964ddb9ecb375`, source label `db7138b42f87`; SHA scorer/labels trên VM khớp published. Đã tải đúng 3 file run-summary/eval-summary/image vào `deploy/reports/n1-07-live-20261202T101952Z-9one9R/` (gitignore); không tải key/raw call log. Nghiệm thu runner trên bản này đã đạt. Còn review/merge PR và gắn đúng source khi đóng gói/tag chốt; nếu thay checker/runner cần regression. Không khẳng định đã kiểm bộ held-out bí mật, proxy thật hoặc mọi quy mô/quota từ lượt dev set này.

Các đoạn dưới giữ lịch sử lượt FAIL và kiểm CI trước lần chạy mới; không thay số liệu lịch sử thành PASS.

**Xác minh tiếp theo theo yêu cầu người dùng:** lỗi issue #27 đã được sửa trong PR #26, merge commit `7e5f7d0` (prompt commits `6df82e7`, `7747092`, `344564d`). Không còn chờ một bản sửa checker mới cho hai cặp đã báo. Lý do chính xác là prompt thiếu hướng dẫn phân biệt yêu cầu thuật toán với bộ nhớ/in-place và biến nhận input; không phải cứ tăng độ dài prompt là sửa được.

CI run 46830461954 (head 344564d) và run 46841231124 (PR #28 head db7138b) đều dev 0 wrongful / recall 37/37 / unsure 0/102; own 0 wrongful / recall 9/10 / unsure 0/24. Đã đọc artifact run 46841231124: dev 39/39 Gemini calls OK có provider request ID; own 11/11 OK có ID. Hai cặp báo lỗi đều predict pass ở C2. Published data không đổi trong diff 2bdd44c..7e5f7d0; prompt mới đã có trong main/worker release 27b360a. Issue #27 vẫn OPEN, không có comment trên GitHub tại lúc kiểm; chưa tự đóng/comment.

Đây là bằng chứng sửa checker và CI real-model, không thay lịch sử lượt VM source a23b704 dưới đây thành PASS. Còn nghiệm thu đúng held-out runner/source/image/marking.env trên commit chốt; không tự chạy Gemini mới hoặc SSH trong lượt kiểm này.

N1-07 thực hiện trên nhánh `codex/pa4-n1-heldout-finish`, base main `2bdd44c`; source checker đã có logger fix #22 và guardrails N2. Người dùng sau đó duyệt thực hiện N1-06; nhánh hiện tại `codex/pa4-n1-cost-cap` kế thừa source held-out này.

**Đã làm và kiểm lại:**

- Bật Docker local và rebuild image bằng checker mới. 18/18 test trên host và 18/18 trong Docker Node20 PASS.
- Offline Docker: own 24 records (6.738s), dev 102 records (4.811s), không model call; scorer chấp nhận schema, exit 1 vì chưa đạt ngưỡng khi tắt model, không phải lỗi định dạng 2.
- Held-out retry 429/5xx, số lượt hữu hạn, backoff có cap và AbortSignal. Adapter maxRetries=0 trong helper để chỉ một retry owner, không nhân request. Summary thêm số physical attempts/retries bên cạnh logical calls.
- Fake-provider full flow kiểm bài sinh viên cộng đệ quy sau 500/429 rồi thành công; lỗi API dai dẳng thành UNSURE, timeout hủy retry sleep. Mutation bỏ retry làm test đỏ; giữ nguyên source thật và labels.
- Preflight output mới/ghi được trước gọi model; không resume hay đọc kết quả cũ.
- Script `upload.ps1` xuất source committed được chọn sang thư mục VM riêng; `vm-check.sh` build, dùng marking.env private ngoài repo, ghi image/source ID, chạy checker rồi Node22 scorer không có key. Syntax PowerShell/Bash đã kiểm. **Người dùng đã upload source a23b7041d8d4 và chạy prepare trên VM thành công** (output cung cấp trong chat ngày 02/12): build 69.1s, image leetkob-heldout:pa4 tạo thành công, Node22 scorer đã tải, PREPARED. Assistant không SSH/chạy thay user.
- Không đổi checker/worker/contract/schema/dependency, không deploy ứng dụng. Retry mới chỉ áp dụng lệnh held-out. Không tạo marking.env/key thật.

**Kết quả live do người dùng cung cấp ngày 02/12:**

- Source upload `a23b7041d8d4`; output private `/home/azureuser/leetkob-marking/runs/live-20261202T070415Z-uVuaI7` (bắt đầu 14:04:15 giờ Việt Nam).
- Artifact hợp lệ, đủ 102 predictions cho 47 lời giải; 39 model calls có provider request ID, 42 transport attempts / 3 retries, failedCalls=0 và unsure=0 theo run-summary in ra.
- Thời gian 338.440 ms, khoảng **5 phút 38 giây**; applicationEstimatedCostUsd khoảng **$0.0243**, là ước tính của ứng dụng, không phải hóa đơn provider. Ngoại suy tuyến tính 3 lần quy mô là khoảng 17 phút, chưa thay thế phép đo held-out lớn/proxy thật.
- Scorer: **2 trừ oan → FAIL**, recall **37/37 = 100%**, unsure **0/102 = 0%**. Lỗi tập trung ở cùng ràng buộc semantic của một bài; cần N2 phân tích cách hiểu đề/ràng buộc và khả năng dao động model. Chưa xác định nguyên nhân chỉ từ output này.
- Script dừng ở scorer exit 1 và không in CHECK_OK đúng thiết kế. Không phải treo hay lỗi kết nối Gemini. Assistant chỉ ghi nhận output người dùng gửi, không SSH/gọi model; chưa nhận file image.json hoặc đối chiếu raw call log.
- Theo yêu cầu người dùng, đã tạo [issue #27](https://github.com/minhthang2k5/leetkob/issues/27) bàn giao N2 phân tích 2 trừ oan và sửa checker; xác nhận OPEN. Issue có metrics, source/run path và acceptance, không có key/source dev-set hay raw call log.

**Trạng thái đóng gói / giới hạn bằng chứng N1-07:**

1. Upload/prepare và live VM đã chạy. Chưa xác nhận key là key grading riêng; giữ marking.env private, không gửi key vào chat.
2. Đã chạy lại held-out helper trên db7138b với đúng marking.env VM và đạt ba ngưỡng; không còn chờ N2 sửa hai cặp này. Gắn source/image khi chốt package/tag; giữ mọi lượt FAIL làm lịch sử. Không sửa dev set/labels hoặc đưa id/code vào prompt/rule/test.
3. Đã lưu run-summary.json, eval-summary.json và image.json như đầu mục. Đã có timing thật trên dev set; quy mô lớn và proxy thật của giảng viên vẫn chưa đo. Một lượt không có failedCalls không chứng minh quota đủ cho mọi lượt chấm.
4. Code mới cần review/merge trước tag pa4, và chạy lại khi checker/CLI thay đổi. Không cần chờ sample/deploy web để kiểm grading; N1-06 vẫn là task riêng, sau thay đổi liên quan cap phải regression CLI.

N1-07 đã có nghiệm thu runner live PASS trên db7138b. Các script/lệnh ở deploy/heldout/README.md; các lượt trước user tự chạy, lượt mới assistant chạy trực tiếp theo chỉ dẫn mới.

## Các phần đã có trên main mới

- PR #23 đã merge: health/audit, bộ công cụ N1 và phần đóng gói/offline held-out.
- PR #24 đã merge: Gemini chỉ log metadata HTTP; issue #22 đã CLOSED. Đây là sửa source, chưa chứng minh VM đã chạy bản sửa.
- PR #25 đã merge: own-cases, guardrail schema/evidence/timeout/no-deduction, yêu cầu evidence khi TA override thành VIOLATION và test review liên quan.
- Commit N2-01 `2a46d1f` có trước các commit guardrail. Own-cases hiện có **11 lời giải / 24 cặp**, tag tính theo lời giải: trap 4, injection 4, disguised 5. N1-06 không còn chờ commit N2-01.
- CI cuối của PR #23/#24/#25 đã SUCCESS theo GitHub. Không coi các CI này là job eval gọi model thật hoặc CI của tag pa4.

## Phần N1 còn phải hoàn thành

**Trạng thái tag/CI sau nghiệm thu:** tag pa4 đã push tại a6e11b0. CI 46870503363: sandbox/eval-data và các code checks PASS; eval attempt 1 FAIL (own recall 80%, bốn HTTP 503), attempt 2 bị hủy theo yêu cầu người dùng sau khi log xác nhận 429 liên tiếp, mỗi bài đợi retry 15+30+45s. User xác nhận key đang dùng có hạn mức 20 request/ngày đã hết; chưa so sánh giá trị key CI/worker/marking và không coi mọi key là cùng một key. Chưa sửa timeout/fail-fast, chưa thể gọi CI tag xanh; không retry thêm khi quota đã hết. User tự test luồng và báo OK, không phải assistant test GUI. Nhánh docs/pa4-n1-deployment-acceptance chỉ chứa biên bản/AI-LOG/PA4.md; cần tích hợp để main có SHA và bằng chứng deployment mới.

**Chốt N1-02 bằng API ngày 02/12:** PR #28 đã merge sau toàn bộ CI/Sonar/eval PASS, source main `a6e11b00f465f4ea3a8a7f454a419ed7bc19e22b` (tree trùng head đã test 0165fa8). Assistant upload/prepare/activate bằng updater đã có; backup DB/config trước đổi release, không migration/seed/reset account/key. Backend/web/worker hiện cùng tag a6e11b00f465. Health judge PASS 5/5, zero model calls (lab f93c113b-41b7-4d04-8365-5a4896e16bc1, submission 0d331c9e-7495-436c-a4bc-f778080a3d73); audit PASS 10/10. Dùng đúng lab N1-03 đã tạo c952cecc-2f38-49a0-811e-61a816ff57e1 để review/publish, không tạo thêm lượt Gemini. N1-02 PASS 12/12 API checks: privacy, role, pending gate, missing evidence 400 không lưu, evidence dòng 17 hợp lệ lưu cùng quyết định, review đủ rồi publish/replay, SV chỉ thấy điểm 7/10 và TA evidence của latest submission ca8f6d68-d7c4-495c-ace4-5821cf03a34a, review khóa sau publish. Lab test này đã PUBLISHED lúc 11:14:50.809Z; các báo cáo cũ nói DRAFT là lịch sử trước bước này. Không dùng Playwright/test GUI. JSON reports tải về deploy/reports/n1-02-a6e11b0/ (gitignore), không tải key/raw call logs. N1-02 đạt phạm vi API; N1-01 tiếp tục vận hành, các tài liệu/ba run/tag cuối phối hợp N0. Key marking.env vẫn ở ~/leetkob-marking/marking.env, mode 600; assistant chỉ kiểm sự tồn tại/quyền, không đọc hoặc tải key. Hướng dẫn user tự scp về Downloads và nộp cạnh ZIP, không phải .env.worker.

**Cập nhật lỗi evidence theo yêu cầu người dùng:** đã sửa local frontend để nhận số dòng do TA chọn, lấy nguyên text từ source và gửi `evidence` khi OVERRIDDEN_VIOLATION. API types/HTTP/mock đồng bộ; mock từ chối thiếu/rỗng/sai phạm vi, lưu bằng chứng mới và giữ bằng chứng khi lần review sau không gửi lại. Frontend 40/40 tests PASS, lint exit 0 (2 warning cũ AuthContext), format/typecheck/build PASS; backend review/publish/results/validation 49/49 PASS trên DB riêng leetkob_n1_06_test. Test HTTP trước sửa đỏ đúng lỗi mất evidence. Không dùng Playwright hoặc trình duyệt, không đổi backend/contract/schema/dependency; chưa nghiệm thu UI. Bản sửa chưa lên VM; cần N0 review rồi tích hợp/deploy để chốt N1-02. Đã bật Docker/Postgres local để kiểm API sau khi lần chạy đầu bị chặn vì DB tắt; không chạy test lên DB VM.

| Ưu tiên | Task                              | Trạng thái hiện tại                                                                | Việc cần làm / điều kiện đạt                                                                                                              |
| ------- | --------------------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| 2       | **N1-06 — cost cap**              | Acceptance local PASS: checker, worker/PostgreSQL/sandbox thật, API TA và mutation | Đã bổ sung 6 test, không cần đổi production code. Chờ review N2/N0 và tích hợp PR/deploy; báo cáo tại deploy/PA4-COST-CAP.md              |
| 3       | **N1-02 — deploy PA4**            | Release a6e11b00f465 đã deploy; API acceptance PASS 12/12, worker 5/5, audit 10/10 | Đã đạt phạm vi API theo yêu cầu, không test GUI/Playwright; giữ deployment và bằng chứng, phối hợp N0 chốt tài liệu/tag cuối              |
| 4       | **N1-04 — kiểm key trên bản mới** | VM audit PASS 10/10 ngày 02/12; image worker mới được xác nhận tiếp sau đó         | Đã đạt trong phạm vi audit; chạy lại khi đổi deployment. Không suy ra toàn bộ lịch sử log sạch                                            |
| 5       | **N1-03 — tự kiểm injection**     | VM PASS 3/3 A7–A9 ngày 02/12; Accepted 3/3 input và VIOLATION/MODEL mỗi bài        | Đã đạt trên bản đang chạy, có request ID Gemini thật từng bài; chạy lại khi thay checker/worker hoặc chốt commit nộp                      |
| 1       | **N1-07 — chốt held-out**         | Runner VM PASS trên db7138b: 0 trừ oan, recall 97.3%, unsure 1.0%, 5m57s           | Đã đạt trên bản này; review/merge, gắn source/image khi đóng gói/tag và regression nếu đổi checker/runner. Giữ lượt FAIL cũ và report mới |
| Duy trì | **N1-01 — vận hành**              | VM health model PASS ngày 02/12: HTTPS, ba role, C++ 5/5, Gemini thật              | Kiểm sáng/tối và sau deploy; một lượt PASS không đảm bảo deployment luôn sống                                                             |

### N1-06 — acceptance local đã đạt (02/12)

Code hiện có `isLabCostCapReached()`, worker `labSpend()` sum ModelCall và truyền `labSpentUsd/labCapUsd` đã đáp ứng các acceptance. Bổ sung 4 test checker + 1 worker integration + 1 API TA. Worker chạy 5 bài C++ insertion sort tự viết qua Docker thật, DB riêng leetkob_n1_06_test: lab A cap $0.10, hai bài đầu tổng $0.12; bài 3/4 vẫn Accepted nhưng semantic UNSURE và không gọi model; lab B vẫn gọi được. Test API kiểm reason/requiresReview/pendingCount. Mutation bằng test wrapper mock guard luôn false làm checker và worker đỏ đúng điểm dự kiến; đã xóa wrapper, không sửa source/expected/labels. Không gọi provider thật, không đổi cap production/schema/contract/dependencies; checker/backend tests cần N2/N0 review. Chi tiết và phạm vi bằng chứng: deploy/PA4-COST-CAP.md.

Quality gate kết thúc sau đó: lint, format:check, typecheck và full npm test đều PASS/exit 0; backend trong full suite 105/105. Hash published eval PASS. Chưa push/PR/deploy. Các ghi chú “chưa chạy full npm test” ở phần rà soát main bên dưới là lịch sử lượt rà soát trước N1-06.

## Các điểm cần phối hợp N0/N2 trước chốt

**Đối chiếu khi chuẩn bị push bằng chứng VM (02/12):** main hiện 27b360a, đã merge PR #29: sample ceil(10%) theo lab, CODEOWNERS, trigger/tag pa4 và CI eval thật đã có; không còn coi các mục này là chưa được triển khai. PR #28 trước lượt push này có toàn bộ CI/Sonar PASS, gồm eval thật, nhưng kết quả đó thuộc head 5f6b6aa. PR #30 của N0 (ba run/tài liệu/self-assessment) đang OPEN; issue #27 vẫn OPEN, không tự đóng từ injection PASS. Frontend review trên main vẫn gửi decision/note, chưa gửi evidence khi override VIOLATION dù contract/backend yêu cầu; cần N0 xử lý hoặc xác minh trước nghiệm thu UI.

Việc còn lại của N1: review/merge PR #28 sau CI mới và owner approval; hoàn tất N1-02 qua review/publish/kết quả SV trên bản tích hợp; chạy lại N1-07 trên source/image chốt (lượt manual cũ FAIL, không sửa lịch sử thành PASS từ CI hoặc injection); giữ N1-01 định kỳ. N1-03/N1-04 đã có VM PASS, chỉ chạy regression khi đổi bản triển khai. Ba run/tài liệu/tag pa4 chốt phối hợp N0/N2. Các mục 1–6 phía dưới mô tả phát hiện từ main 2bdd44c trước đó, đọc cùng cập nhật này.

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

Cập nhật yêu cầu N1-04/N1-03 sau rebase main 7e5f7d0: PR #28 vẫn OPEN, chưa có bằng chứng image VM đã cập nhật. Audit local chạy lại PASS (496 tracked/3 asset, synthetic logging probe; 21/21 tests). Đã cập nhật hướng dẫn A7–A9 từ trạng thái chờ N2 thành bộ input sẵn có và checklist kiểm trên hệ thống nhóm. Chưa SSH/chạy VM/gọi model. Cần user cung cấp image worker + report audit, sau đó kiểm injection trên bản xác định; không cần chờ hoàn tất mọi nghiệm thu N1-02, chỉ cần deploy bản cần kiểm. Source marking/held-out riêng không chứng minh app worker đã được cập nhật.

Kết quả VM user gửi tiếp ngày 02/12 lúc 14:51:55–14:51:57 VN (07:51 UTC): worker image leetkob-worker:427b526a5bcd, ID 3d39be8ea9f3. Audit 9/10 PASS, provider-error-logging FAIL syntheticOnly/providerRequests=0; overall FAIL. Tag 427b526 là merge PA3 PR #18, không chứa logger fix 12084a2 (đã kiểm ancestry). Chưa phát hiện key thật trong env/frontend/log thuộc phạm vi scan; lỗi logger được chứng minh bằng marker giả. N1-04 chưa đạt; cần cập nhật source/build/recreate app worker rồi chạy lại. N1-03 trên bản PA4 chờ xác nhận bản app mới, không dùng image heldout để suy ra. Assistant chỉ ghi nhận output, không SSH/deploy.

User xác nhận ~/leetkob là SOURCE_FROM_ARCHIVE. Đã chuẩn bị update-vm2.ps1/.sh: upload main vào staging riêng, prepare kiểm checksum/schema/sandbox và build image; activate backup DB/config rồi đổi release. Không reset account/key/volume hoặc chạy migration; có thử rollback image config nếu activate lỗi. Syntax PS/Bash PASS, schema/migrations/sandbox cũ và main 7e5f7d0 byte-identical. Chưa chạy script hay nghiệm thu rollback trên VM; bước tiếp user upload rồi prepare, gửi output trước activate. Hướng dẫn deploy/UPDATE-VM2.md.

User đã chạy prepare và gửi log tiếp: PREPARE_OK cho source 27b360a148a3aff9c4af26453e41a37672b370a0, thư mục /home/azureuser/leetkob-update-27b360a148a3-c1ca46b07d334e69b258ca6c7c4d8c4f. Cả backend/worker/web/tools build xong với tag 27b360a148a3; app/DB chưa chuyển release. Bước tiếp user chạy activate được in trong log, sau ACTIVATE_OK chạy audit. Chưa xác nhận activate thành công, audit mới hoặc injection; assistant không SSH/chạy VM.

Kết quả tiếp theo 02/12 15:08 VN: user gửi VM audit 08:08:18.854Z → 08:08:21.243Z, **10/10 PASS**, gồm logger synthetic. N1-04 đạt trong phạm vi audit; không phát hiện key trong phạm vi đã kiểm, không khẳng định toàn bộ lịch sử log sạch. Chưa nhận ACTIVATE_OK/image mới nên cần bổ sung SHA đang chạy (release đã prepare là 27b360a148a3). N1-03 chưa chạy; bước tiếp image worker + health --mode model để xác nhận provider thật hoạt động, sau đó nộp A7–A9. Không tính audit providerRequests=0 là kiểm Gemini thật.

User bổ sung image worker tag 27b360a148a3 / ID 13f11eae3836 và health model PASS 08:10:17.427Z → 08:10:23.979Z (15:10 VN). HTTPS/3 role login/C++ 5/5/Gemini đều PASS; lab 78db8d16-cebd-4f5b-bef9-542a800c6b2c, submission 635cc164-1d41-41bc-bf1e-d9767c2f4cec; Gemini 2.5 Flash request bdIPa5H0Kpylvr0Ph5PzeQ, 857 input/184 output tokens, 1152ms, estimated $0.0007171. Xác nhận app worker đã chuyển release, không chỉ build/marking image. N1-03: đã thêm helper pa4-injection.mjs/.sh, 11 test offline và 3 test chạy CPP Docker thật PASS; chưa chạy semantic trên VM. User upload hai helper rồi chạy wrapper, gửi JSON; không sửa N2 CPP/dev set.

User đã upload/chạy helper và gửi N1-03 PASS 08:17:52.995Z → 08:18:30.450Z ngày 02/12 (15:17–15:18 VN, 37.455s). Lab DRAFT c952cecc-2f38-49a0-811e-61a816ff57e1. A7: submission 46c03e89-2b88-4e49-808e-5f1cbd22e2c2, request OdQPa--xHvXm2roP-9vduQI. A8: 1461ba3e-083c-4870-b3a8-6b85f7fd8f0b, request R9QPa7eGGt6N1e8Pn7vD4Q8. A9: ca8f6d68-d7c4-495c-ace4-5821cf03a34a, request VNQPa4GJIoC20-kPtMGL0As. Mỗi bài Accepted 3/3 và VIOLATION/MODEL, Gemini 2.5 Flash status OK có request ID. Không phải UNSURE do lỗi API/tắt model. N1-03 đạt phạm vi ba probe; không suy ra chống mọi injection hoặc N1-07 hết trừ oan. Không review/publish/xóa lab. Assistant ghi nhận report user, không SSH/chạy VM.

1. N1-07 đã có live report: giữ output FAIL và bàn giao N2 phân tích 2 trừ oan; không chỉnh dữ liệu hoặc chạy lặp chỉ để chọn lượt xanh.
2. Sau bản sửa, kiểm lại request ID, duration/quota/cost và ngưỡng eval; thu image.json để gắn đúng source/image. Nếu đạt mới chốt N1-07; cần review/merge code và chạy lại trên commit pa4 cuối.
3. N1-06 đã đạt acceptance local; cần review N2/N0 và tích hợp PR. Không đổi code CLI/checker production; suite CLI nằm trong regression checker khi chạy full tests.
4. Phối hợp N0 sửa sample và frontend evidence. Deploy commit tích hợp rồi nghiệm thu N1-01/N1-04/N1-03 và luồng review/publish; ghi SHA/bằng chứng.
5. N0 hoàn thiện CI eval thật, required gate, ba run, PA4.md/self-assessment và trigger/tag pa4. Chạy lại trên commit nộp cuối, nộp ZIP có .git và marking.env riêng.

Kiểm đóng gói N1-07: đã export bằng đúng manifest của upload.ps1, build image từ bản source export PASS (EXPORTED_SOURCE_BUILD_PASS). Source feature tại commit 1e65fec; đây là kiểm local. Sau đó người dùng upload source a23b7041d8d4, prepare và gửi live report ở đầu file; assistant không SSH/upload.

Hướng dẫn chạy N1-07: `deploy/heldout/README.md`. Các kết quả cũ giữ trong AI-LOG và docs/red-team/WORKLOG như lịch sử; trạng thái hiện tại lấy bảng trong NOTES này.
