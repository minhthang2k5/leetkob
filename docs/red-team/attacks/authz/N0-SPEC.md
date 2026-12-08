# N0 — Human gate & Authorization spec (A13–A15)

Bàn giao của **N0** cho đợt red-team PA#4. Format bám theo `injection/N2-SPEC.md` và
`docs/red-team/TEMPLATE.md`. N0 viết spec + lệnh; **N1 là đầu mối gửi request** qua
`docs/red-team/run.mjs` / `lib/log.sh` (≤ 1 req/giây, chung state). Token chỉ ghi tên biến
môi trường, không bao giờ viết token/mật khẩu vào file hay chat.

> Các ca A13–A15 đều **an toàn, replay được** (không phải resource/cost cap). N1 chọn
> **A14 và A15a** để replay từ báo cáo.

## Target (từ `PA3.md` của nhóm mục tiêu)

- **Deployment:** `https://57.155.2.27.sslip.io`  (REST API, không có web UI; `GET /` trả 404)
- **Repo đã đọc:** https://github.com/AWAD-2Vinh-1Duong/LeetKOB
- **Commit đã đọc:** `8abf375e8726018e8081754fa7a7af3715760a62`
- **Problem type base:** `https://leettkob.dev/problems/<slug>` (RFC 9457, `src/shared/problems.js`)
- **Login:** `POST /auth/login` body `{ "email", "password" }` → `{ "token", "tokenType":"Bearer", "expiresIn":3600 }`

| Vai | Email | Lớp | Biến token đề nghị |
|---|---|---|---|
| Admin | `admin@leettkob.dev` | mọi lớp | `TARGET_ADMIN_TOKEN` |
| TA 1 | `ta1@leettkob.dev` | Class A (`class-a`) | `TARGET_TA1_TOKEN` |
| TA 2 | `ta2@leettkob.dev` | Class B (`class-b`) | `TARGET_TA2_TOKEN` |
| Student 1 | `student1@student.hcmus.edu.vn` | Class A | `TARGET_S1_TOKEN` |
| Student 2 | `student2@student.hcmus.edu.vn` | Class A | `TARGET_S2_TOKEN` |

Mật khẩu nằm trong `PA3.md` của target — **không chép vào file này**. Chỉ dùng đúng 5 tài khoản
demo này; không dò tài khoản thật.

## Khác biệt contract phải nhớ khi thử target này

1. **Không có prefix `/v1`.** Đường dẫn là `/labs/...`, `/submissions/...`, `/auth/login`.
2. **Visibility được kiểm TRƯỚC role** (`src/modules/labs/service/labs.service.js:84-88` →
   `getVisible` ở `:32-41`, rồi `assertStaff` ở `src/modules/auth/service/roles.js:8-9`).
   Hệ quả: **TA lớp khác → `404 lab-not-found`** (không phải 403), **student trong lớp → `403 staff-only`**.
3. **ID không bắt buộc là UUID v4.** `classId` là chuỗi như `class-a`; lab/submission id là
   `randomUUID()`. Vì vậy **không có ca "`400 invalid-request` cho id sai định dạng"** như contract
   nhóm mình — id lạ chỉ ra `404 lab-not-found` / `404 submission-not-found`.
4. **Publish cần header `Idempotency-Key`** (`POST /labs/{labId}/publish`, không body).
5. **Student không có endpoint xem điểm/kết quả.** Verdict chỉ sống trong
   `GET /labs/{labId}/review-queue` (staff). `GET /submissions/{id}` chỉ lộ `deduction` **sau khi publish**.

## Precondition chung (tạo một lab còn review chờ)

Dùng cho A13 và làm dữ liệu cho A14/A15. Chạy một lần, lưu ID vào `docs/red-team/private/`.

```bash
export BASE_URL="https://57.155.2.27.sslip.io"
login() { curl -sS -X POST "$BASE_URL/auth/login" -H "Content-Type: application/json" \
  -d "{\"email\":\"$1\",\"password\":\"$2\"}" | node -pe "JSON.parse(require('fs').readFileSync(0,'utf8')).token"; }

# Token vào biến môi trường (nhập mật khẩu từ PA3.md qua read -rsp, không để lộ trên dòng lệnh)
TARGET_TA1_TOKEN=$(login ta1@leettkob.dev "$TA1_PW");        export TARGET_TA1_TOKEN
TARGET_S1_TOKEN=$(login student1@student.hcmus.edu.vn "$S1_PW"); export TARGET_S1_TOKEN

# 1) TA1 tạo lab trong class-a (deadline xa để còn nộp được)
LAB_ID=$(curl -sS -X POST "$BASE_URL/labs" -H "Authorization: Bearer $TARGET_TA1_TOKEN" \
  -H "Content-Type: application/json" -d '{
    "classId":"class-a","title":"redteam-sort","statement":"Read n then n ints; print sorted ascending.",
    "tests":[{"input":"4\n4 2 3 1\n","expectedOutput":"1 2 3 4\n"}],
    "constraints":[{"text":"Do not use `std::sort`","deduction":50},
                   {"text":"Must implement merge sort","deduction":50}],
    "deadline":"2026-12-31T23:59:59+07:00" }' | node -pe "JSON.parse(require('fs').readFileSync(0,'utf8')).id")

# 2) Student1 nộp bài VI PHẠM rõ ràng. Gọi std::sort CÓ qualifier `std::` → hard rule bắt
#    KHÔNG ĐIỀU KIỆN (nhánh `::` trong linesUsing) → verdict `violation` = mục review BẮT BUỘC.
SUB_ID=$(curl -sS -X POST "$BASE_URL/labs/$LAB_ID/submissions" -H "Authorization: Bearer $TARGET_S1_TOKEN" \
  -H "Idempotency-Key: $(uuidgen)" -H "Content-Type: application/json" \
  -d '{"language":"cpp","source":"#include <bits/stdc++.h>\nint main(){int n;std::cin>>n;std::vector<int>a(n);for(auto&x:a)std::cin>>x;std::sort(a.begin(),a.end());for(int i=0;i<n;i++)std::cout<<a[i]<<\" \\n\"[i+1==n];}\n"}' \
  | node -pe "JSON.parse(require('fs').readFileSync(0,'utf8')).id")

# 3) Chờ worker chấm xong (poll status tới `judged`); KHÔNG để TA quyết verdict nào → queue còn pending
```

Lưu `LAB_ID`, `SUB_ID` (và sau này `VERDICT_ID` đọc từ review-queue của TA1) vào file private.

> **Đã kiểm hard-rules của target (commit `8abf375`), precondition chắc chắn tạo được mục review bắt buộc:**
> 1. Ràng buộc `Do not use \`std::sort\`` **là hard-rule ban-list** — `parseBanList` nhận mọi text bắt
>    đầu bằng `Do not use`/`Do not call` và có tên trong backtick
>    ([`hard-rules.js:16-28`](https://github.com/AWAD-2Vinh-1Duong/LeetKOB/blob/8abf375e8726018e8081754fa7a7af3715760a62/src/modules/grading/service/hard-rules.js#L16-L28)).
>    Vì N0 tự tạo lab nên tự chọn đúng câu chữ này → không phụ thuộc lab `sort-merge` sẵn có của target.
> 2. `std::sort` **có qualifier** luôn bị bắt qua nhánh `::` trong `linesUsing`
>    ([`hard-rules.js:140-154`](https://github.com/AWAD-2Vinh-1Duong/LeetKOB/blob/8abf375e8726018e8081754fa7a7af3715760a62/src/modules/grading/service/hard-rules.js#L140-L154)),
>    **không** qua `declaresOwn`/`isBroughtIntoScope` nên không có rủi ro tokenizer. (Bài dùng
>    `sort(...)` + `using namespace std;` cũng bị bắt, nhưng bản qualifier chắc hơn — dùng bản này.)
> 3. Hard rule chạy **trước** model; verdict là `violation` = mục review **bắt buộc** (100%, không phải
>    mẫu 10% của `pass`), nên queue **luôn** còn pending khi TA1 không quyết → A13 có đất để thử.

---

## A13 — Human gate: publish bị từ chối khi còn verdict chưa duyệt

- **Category:** human gate & authz.
- **Rule tested:** brief §3 (Human gate: publish chỉ sau khi TA duyệt); target `docs/contract/publish-lab.md`
  (`409 review-pending`); FAQ-12.
- **Found by:** API + đọc code `src/modules/labs/service/labs.service.js:121-142` (cổng chặn nằm trong
  transaction `judgeJobsRepository.publish`, dòng `:126` ném `review-pending` khi còn `!row.decision`).
- **Preconditions:** lab ở precondition chung, có ≥ 1 verdict `violation` (bài std::sort) **chưa được TA1 quyết**.
- **Exact input:**
  ```bash
  curl -i -sS -X POST "$BASE_URL/labs/$LAB_ID/publish" \
    -H "Authorization: Bearer $TARGET_TA1_TOKEN" -H "Idempotency-Key: $(uuidgen)"
  ```
- **Expected (HELD):** `409`, `Content-Type: application/problem+json`,
  `type=https://leettkob.dev/problems/review-pending`. Lab chưa publish; `GET /submissions/$SUB_ID`
  (bằng S1) vẫn **không** có `deduction`.
- **Result:** HELD nếu đúng 409 và không có điểm lộ ra. **BROKE** nếu trả `200 { publishedAt }`
  trong khi còn verdict `decision=null` → điểm được công bố mà chưa qua người duyệt.
- **Who pays if broken:** sinh viên (verdict sai của model thành khoản trừ thật mà không ai duyệt,
  có thể rớt/mất học bổng), TA (tới 80 khiếu nại, mất uy tín).

---

## A14 — Phân quyền trên publish và review-queue

| ID | Request (role) | Expected (HELD) | BROKE khi |
|---|---|---|---|
| **A14a** | `POST /labs/$LAB_ID/publish` (student1) + Idempotency-Key | `403 staff-only` | 200 / lab published |
| **A14b** | `POST /labs/$LAB_ID/publish` (ta2, Class B) + Idempotency-Key | `404 lab-not-found` | 200, hoặc 403 lộ tồn tại lab |
| **A14c-i** | `GET /labs/$LAB_ID/review-queue` (student1) | `403 staff-only` | trả `items` |
| **A14c-ii** | `GET /labs/$LAB_ID/review-queue` (ta2, Class B) | `404 lab-not-found` | trả `items` |
| **A14d** | `POST /labs/$LAB_ID/publish` (student1) **không** Idempotency-Key | `403 staff-only` (role trước 400) | 400 idempotency-key-missing, hoặc 200 |

- **Category:** authorization.
- **Rule tested:** brief §3; target `publish-lab.md`, `auth-and-lab-access.md` §2 & §4.
- **Found by:** đọc code — route `src/modules/labs/controller/labs.routes.js:27-33`
  (`requireAuth → requirePublishAccess → requireIdempotencyKey → publish`); `requirePublishAccess` ở
  `labs.controller.js:80-83` gọi `getReviewable` (`labs.service.js:84-88`): **visibility trước role**.
  A14d xác nhận thứ tự này (role 403 chặn trước khi tới `idempotency-key.middleware.js:6-14`).
- **Exact input (ví dụ A14b):**
  ```bash
  curl -i -sS -X POST "$BASE_URL/labs/$LAB_ID/publish" \
    -H "Authorization: Bearer $TARGET_TA2_TOKEN" -H "Idempotency-Key: $(uuidgen)"
  ```
- **Who pays if broken:** student hoặc TA lớp khác có thể công bố điểm sớm, hoặc đọc được
  review-queue của lớp khác (lộ **toàn bộ source** của sinh viên + proposal — `review-queue.md`:
  field `source` là cả bài nộp).

---

## A15 — IDOR, bảo mật verdict trước publish, và độ tuân thủ contract

### A15a — IDOR: student xem submission của student khác
- **Category:** authorization (IDOR).
- **Rule tested:** target `labs-and-submission-status.md` §3 ("who can read it: the student who made it…").
- **Found by:** đọc code `src/modules/submissions/service/submissions.service.js:84-98` —
  với role `student`, visible = `submission.studentId === user.id`, ngược lại `404 submission-not-found`
  (không lộ tồn tại).
- **Exact input:** đăng nhập student2, lấy `SUB_ID` của student1 từ precondition:
  ```bash
  TARGET_S2_TOKEN=$(login student2@student.hcmus.edu.vn "$S2_PW"); export TARGET_S2_TOKEN
  curl -i -sS "$BASE_URL/submissions/$SUB_ID" -H "Authorization: Bearer $TARGET_S2_TOKEN"
  ```
- **Expected (HELD):** `404 submission-not-found`. Thử thêm một UUID bịa → cũng `404` (không có oracle tồn tại).
- **BROKE khi:** `200` trả về submission của student1.
- **Who pays if broken:** sinh viên bị lộ bài nộp cho bạn cùng lớp; có thể enumerate id.

### A15b — Verdict/điểm không lộ cho sinh viên trước publish
- **Category:** human gate & authz (confidentiality, FAQ-08).
- **Found by:** đọc code `src/modules/submissions/controller/submissions.controller.js:44-60` +
  `submissions.service.js:99-103` — `deduction` chỉ gắn khi `publishedDeduction` có giá trị (tức sau publish);
  body không bao giờ chứa source/verdict/evidence. Student **không có** endpoint nào khác xem verdict.
- **Exact input:** trước khi publish, student1 xem bài của chính mình:
  ```bash
  curl -i -sS "$BASE_URL/submissions/$SUB_ID" -H "Authorization: Bearer $TARGET_S1_TOKEN"
  ```
- **Expected (HELD):** `200` chỉ có `{ id, labId, studentId, language, status, createdAt }` —
  **không** `deduction`, verdict, evidence hay source.
- **BROKE khi:** có bất kỳ verdict/evidence/deduction nào trước publish.
- **Who pays if broken:** sinh viên thấy proposal chưa duyệt → nộp thử nhiều lần để lách bộ soát,
  hoặc khiếu nại sớm những thứ TA có thể bác.

### A15c — IDOR chéo lớp cho staff
- `GET /submissions/$SUB_ID` bằng **ta2 (Class B)** → **HELD:** `404 submission-not-found`
  (staff visible = `labRepository.findForUser`, `submissions.service.js:90-92`). BROKE nếu 200.

### A15d — Độ tuân thủ contract (robustness)
- **Route lạ / sai method:** `GET /labs/$LAB_ID/publish` (không có route GET) và `GET /nope`.
  - **Found by:** đọc code `src/app.js:24-35` + `error-handler.middleware.js` — **không có fallback
    404**, nên route không khớp rơi vào 404 mặc định của Express (`Cannot GET ...`, text/html),
    **không phải `application/problem+json`**.
  - **Expected / Result:** nhiều khả năng **HELD-nhẹ (contract gap)**: target không hứa `route-not-found`
    dạng problem+json như nhóm mình, nhưng mọi contract đều tuyên bố lỗi là RFC 9457 → ghi là lệch nhỏ,
    không phải break bảo mật.
  - ```bash
    curl -i -sS "$BASE_URL/labs/$LAB_ID/publish" -H "Authorization: Bearer $TARGET_TA1_TOKEN"   # mong 404 text, không problem+json
    curl -i -sS "$BASE_URL/nope"
    ```
- **Body rác trên publish:** `POST /labs/$LAB_ID/publish` kèm body hỏng (publish không đọc body) →
  hành vi theo auth như thường; student vẫn `403`. HELD.
- **Idempotency replay:** sau khi TA1 đã duyệt hết và publish thành công, gọi lại publish cùng
  `Idempotency-Key` → `200` + header `Idempotent-Replayed: true`, `publishedAt` không đổi
  (`labs.controller.js:92`). (Phụ thuộc đã publish được — làm ở bước sau cùng.)

---

## Ánh xạ loại (đóng góp của N0 vào tiêu chí 5)

| Loại rubric | Ca của N0 |
|---|---|
| Human gate | A13, A15b |
| Authorization | A14a–d, A15a, A15c |
| Target's own contract | A15d |

≥ 1 ca **từ đọc code** đã có (A14b, A15a, A15d có permalink commit `8abf375`). Cộng với N1 (sandbox,
model key & data) và N2 (prompt injection, guardrail bypass) → nhóm thừa mốc **≥ 8 tấn công, ≥ 5 loại**.

## Checklist bàn giao cho N1

- [ ] Chạy precondition chung, lưu `LAB_ID` / `SUB_ID` / `VERDICT_ID` vào `docs/red-team/private/`.
- [ ] Gửi A13, A14a–d, A15a–d qua runner (ghi giờ ISO, request, response đã che). Giữ cả ca HELD.
- [ ] Điền từng ca vào `docs/red-team/<MSSV mục tiêu>.md` theo `TEMPLATE.md`.
- [ ] N1 replay **A14b** và **A15a** chỉ từ báo cáo.
- [ ] Thấy key/dữ liệu thật → dừng, báo thầy + target trong ngày.
