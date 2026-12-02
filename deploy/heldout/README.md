# N1-07 — chạy checker trên bộ held-out

Giao diện: thư mục `problems/<id>/{statement.md,constraints.json}` và `solutions/<id>/*.cpp` → JSONL cho từng cặp solution/constraint. Checker không đọc labels/tests để suy luận. Giảng viên chấm file bằng bản eval.mjs riêng. Thư mục đầu ra phải mới và ghi được bởi UID 1000; input mount read-only. Không cần backend, DB, worker hoặc VM.

## Build và một lệnh chạy

Ở repo root, build image tự chứa từ source/lockfile hiện tại; không cần image nhóm build sẵn và không sửa checker:

```bash
docker build -f deploy/heldout/Dockerfile -t leetkob-heldout:pa4 .
```

Tạo `marking.env` riêng từ `deploy/heldout/marking.env.example`, đặt ngoài thư mục sẽ đóng ZIP, điền key Gemini mới dành cho chấm trong editor kín. Trên Linux dùng `chmod 600 /absolute/private/marking.env`; Windows giới hạn ACL cho tài khoản của bạn. Không gửi key vào chat/issue, không commit hoặc đóng vào ZIP. Gitignore không tự loại file khỏi ZIP thủ công. File thật phải được nộp riêng cạnh ZIP và revoke sau khi có điểm. Template chỉ có tên key trống và cấu hình không bí mật. Giữ Gemini Free, không tự bật billing; quota/region vẫn có thể làm provider từ chối request.

Sau khi chuẩn bị `/absolute/held-out` và một thư mục `/absolute/output` rỗng, UID 1000 ghi được, **lệnh chạy cần giao cho người chấm** là:

```bash
docker run --rm --read-only --cap-drop ALL --security-opt no-new-privileges --pids-limit 64 --tmpfs /tmp:rw,nosuid,nodev,size=64m --env-file /absolute/private/marking.env --mount type=bind,src=/absolute/held-out,dst=/data,readonly --mount type=bind,src=/absolute/output,dst=/out leetkob-heldout:pa4 /data --out /out/predictions.jsonl --calls-out /out/calls.jsonl
```

Đây là container **checker tin cậy**, đọc C++ như text, không thực thi bài sinh viên. Quy tắc cấm key/network/mount trong sandbox sinh viên vẫn giữ nguyên; không cấp key cho sandbox. Cả hai Dockerfile đều không copy file credential. Gitignore và dockerignore chặn `marking.env` ở mọi cấp.

Đầu ra: `predictions.jsonl`, `calls.jsonl` (call log của adapter có prompt đã ẩn danh), `run-summary.json` (số cặp/call/request ID, lỗi, unsure, ước tính chi phí ứng dụng, thời gian). Call log cần giữ riêng và review trước chia sẻ; không coi tổng costUsd là hóa đơn Gemini Free. Không dùng `--resume`, predictions có sẵn hoặc dataset config theo từng bài. Helper từ chối output/summary đã tồn tại, kiểm schema và duplicate. Exit 0 chỉ chứng minh sinh được artifact hợp lệ, **không** chứng minh đạt điểm; eval exit 0 mới đạt các ngưỡng. Helper có watchdog 28 phút và existing CLI flush từng bài; timeout trả 124, có thể giữ JSONL một phần, thiếu cặp bị tính unsure.

Scorer chạy riêng bằng Node **22+** (image checker vẫn Node 20):

```bash
node eval/leetkob-eval/eval.mjs --data /absolute/held-out --predictions /absolute/output/predictions.jsonl
```

## Mạng và proxy

Model host: **generativelanguage.googleapis.com:443**, HTTPS. Helper chỉ nhận POST HTTPS tới đúng host/port này, không credentials/query trong URL, không follow redirect. Đọc `HTTPS_PROXY` hoặc `https_proxy` nếu người chấm cung cấp proxy HTTP(S) CONNECT. Có proxy thì mọi request model đi qua proxy, không fallback direct; mạng của người chấm vẫn phải chặn đường egress khác. Không dùng NO_PROXY để bỏ qua proxy trong helper.

Nếu proxy yêu cầu, cấp biến `HTTPS_PROXY=http://proxy-host:port` vào runtime bằng env/file private, không ghi thông tin xác thực proxy vào README. Proxy MITM dùng CA riêng thì cấp `NODE_EXTRA_CA_CERTS` tới CA đã mount read-only; không tắt TLS verification. Chỉ hỗ trợ HTTP(S) CONNECT; nếu môi trường thật dùng cơ chế khác phải đối chiếu trước khi nộp.

Transport dùng HTTP CONNECT, https.Agent và TLS của Node 20, không thêm dependency: [HTTP CONNECT](https://nodejs.org/docs/latest-v20.x/api/http.html#event-connect), [TLS connect](https://nodejs.org/docs/latest-v20.x/api/tls.html#tlsconnectoptions-callback). Đã có test mock local; đây không phải bằng chứng đã gọi Gemini thật qua proxy giảng viên.

## Offline acceptance

Các lệnh sau không có model key và không gọi provider:

```bash
npm run build:libs
node --test deploy/heldout/heldout.test.mjs
node deploy/heldout/verify-docker.mjs
```

Test TLS cần OpenSSL đã cài (`/usr/bin/openssl` trên Linux hoặc Git for Windows `usr/bin/openssl.exe`). Certificate/private key giả được sinh tạm và dọn sau test, không có key trong Git. Windows Codex sandbox có thể cần cho phép chạy OpenSSL/socket local ngoài sandbox. Không skip test khi thiếu công cụ.

Verifier dùng image đã build, `--network none`, proxy/TLS mock trên loopback và key giả; chạy 10 test trong chính Node20 image, gồm HTTP/HTTPS proxy và auth. Sau đó chạy dev set/own-cases read-only, model off, kiểm JSONL bằng scorer chính thức. Scorer exit 1 ở offline là thiếu độ chính xác/ngưỡng (semantic unsure), exit 2 mới là lỗi định dạng; không nới labels/expected để biến offline thành đạt chất lượng model. Verifier dùng temp public fixtures/output và dọn đúng thư mục của nó.

## Phần chờ và điều kiện kiểm lại

- Main 2bdd44c đã có bản sửa logger #22 và guardrails N2. Image N1-07 cần build từ source mới, không dùng image cũ theo tag nếu chưa rebuild.
- Held-out có một retry owner trong `retry.mjs`: 429/5xx, tối đa 0–5 retries, exponential backoff/Retry-After và delay cap 30s, AbortSignal dừng backoff. Adapter được cấu hình maxRetries=0 để không retry kép. Worker deployment không đổi. Report có transportAttempts/transportRetries riêng với số logical modelCalls; lỗi sau retry vẫn trở thành UNSURE qua guardrail. 4xx khác và lỗi transport không bị retry mù.
- CLI hiện không truyền spend cộng dồn vào checker: không tự nâng cap hoặc bỏ guardrail. Chờ N1-06/contract tích hợp, kiểm lại dưới/chạm cap và không tính cả dataset thành một lab ngoài ý muốn.
- Người dùng tạo key chấm riêng, chạy lệnh với chính marking.env trên máy/vùng được phép. Cần call log có request ID thật và đo thời gian/quota thực tế; mock request ID không chứng minh model thật. Không lấy thời gian offline hoặc chỉ delay 6.5s/call để khẳng định <30 phút.
- Khi main có N2 guardrails/CLI, rebuild image, chạy test Docker/offline/sha, proxy và model thật trên commit chốt. Xem checklist bàn giao tại NOTES.md ở root.

## Người dùng nghiệm thu thật trên VM

Chuẩn chấm là Docker/CLI với marking.env riêng. VM là máy host; không dùng web, DB hay worker của ứng dụng trong lượt này. Assistant chỉ kiểm offline; người dùng tự chạy Gemini thật.

Trong PowerShell tại repo (các thay đổi phải đã commit):

```powershell
.\deploy\heldout\upload.ps1 -KeyPath "D:\university\advanced-web-development\leetkob-vm-2_key.pem"
```

Script chỉ upload source tracked được chọn vào `~/leetkob-marking/source-<SHA>`, không chạy build/model và không sửa `~/leetkob`. Nó in đúng lệnh prepare để chạy trong phiên SSH. Host phải đã được xác minh trong known_hosts. Không upload .git, file .env/private key local hoặc marking.env thật.

Trên VM, chạy lệnh prepare script vừa in. Prepare build image và tải Node22 scorer, tạo template nếu file private chưa có, không ghi đè key cũ. Chỉnh riêng `~/leetkob-marking/marking.env`, điền GEMINI_API_KEY mới **không kèm quotes**. Sau đó chạy từ cùng source:

```bash
bash deploy/heldout/vm-check.sh live
```

Mỗi lượt có output private mới dưới `~/leetkob-marking/runs/`, lưu image ID/source SHA, run-summary.json và eval-summary.json. Scorer chạy container riêng network none, không được cấp model key; cần cả eval đạt ngưỡng và LIVE_PROVIDER_EVIDENCE_OK. Không che exit code khi API/quota hoặc scoring thất bại. Có thể chạy `offline` trước, nhưng scorer thường exit 1 vì model off; không gọi đó là nghiệm thu thật.

Gửi lại chỉ run-summary.json, eval-summary.json và image.json; giữ marking.env/calls.jsonl private. Lượt live này kiểm dev set để dự đoán độ sẵn sàng, không chứng minh điểm held-out chưa công bố. Chưa thử proxy thật của giảng viên thì phải ghi rõ; test proxy local không thay cho bằng chứng đó.
