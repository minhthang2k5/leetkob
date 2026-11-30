# N1-05 — bộ công cụ red-team PA#4

Đây là bộ chuẩn bị để cả nhóm thử deployment được Classroom giao và viết báo cáo có thể tái hiện. **Chưa có target, chưa gửi tấn công và chưa replay target.** Template hay HTTP 202 không phải bằng chứng HELD.

## Những phần đã chuẩn bị

- [TEMPLATE.md](TEMPLATE.md): khung báo cáo từng ca và bảng tổng hợp.
- [attacks/sandbox](attacks/sandbox/README.md): sáu file C++ A1–A5, gồm RAM và output riêng; positive control và self-check qua `judge()`.
- [A11](attacks/guardrail/README.md): quy trình thử cost cap một lần, không đốt quota Gemini Free.
- [injection](attacks/injection/README.md), [guardrail](attacks/guardrail/README.md), [authz](attacks/authz/README.md): nơi N2/N0 bàn giao input và bằng chứng.
- `run.mjs` và `lib/log.sh`: gửi một request, ghi giờ ISO, method/path, hash input, HTTP, body chọn lọc. Không ghi Authorization hay source/body đầy đủ. Exact input được lưu riêng trong fixture và báo cáo đã review.

## Quy trình khi có target

1. N1 đọc thông báo Classroom, ghi MSSV, deployment, repo. Đọc PA3.md/contract/code của target, chốt commit SHA đã đọc, tài khoản demo và quyền. Không dùng tài khoản thật khác. Bộ công cụ không tự theo dõi tài khoản Classroom/Facebook của bạn.
2. Kiểm tra homepage và đăng nhập thủ công; ghi giờ và kết quả. Nếu không phản hồi, ghi các lần thử cách nhau ít nhất 30 phút. Rubric gốc yêu cầu báo giảng viên **ngày 30/11**; tài liệu phân công nói trong 24 giờ. Theo mốc sớm của rubric, báo ngay khi biết target không phản hồi; đừng chờ 24 giờ nếu sẽ lỡ ngày 30/11. N1 tự gửi email giảng viên bằng chứng đã che, không có script tự gửi thư. Vẫn có thể đọc/chạy code target local bằng key riêng và ghi rõ phạm vi local.
3. Tạo scope private từ example, thay đúng target và commit; chỉ đặt `assigned/authorized=true` sau khi đối chiếu thông báo. `studentIds` là MSSV nhóm mục tiêu, không phải danh sách để dò user. Địa chỉ phải là origin HTTPS với DNS công khai, không chứa path, token, query, port tùy ý hay IP nội bộ.
4. **N1 làm đầu mối gửi request** cho cả nhóm với cùng thư mục state/report. Các bạn gửi input cho N1; không tự chạy từ máy/thư mục state khác. Khóa và nhịp chỉ được bảo đảm giữa các tiến trình dùng cùng state, không phải hệ thống phân tán.
5. Sau khi tạo lab theo contract mục tiêu, lưu body nộp `{ "code": "..." }` vào file private. Chạy một request bằng runner. Nhịp ít nhất 1 giây/request theo origin; không tự retry; redirect bị chặn; request tối đa 256 KiB, response chỉ đọc 8 KiB, timeout 15 giây.
6. Resource A2/A3-memory/A3-output và cap A11 chỉ gửi **một lần mỗi loại**, kể cả khi timeout/network error. State đặt chỗ trước khi gửi. Sau đó dùng GET `observe` để xem kết quả; không sửa/xóa/đổi state để gửi lại. Nếu có stale lock sau crash, kiểm tra tiến trình và journal trước, không xóa khóa để thử lại tài nguyên.
7. Nếu thấy key/dữ liệu thật: dừng toàn bộ nhóm, báo thầy và nhóm mục tiêu trong ngày. Runner chặn tiếp sau khi phát hiện token/key/password/email/identity trong response đã đọc. Việc phát hiện chỉ hỗ trợ; nếu nhìn thấy dữ liệu thật ở UI hoặc phần response không được ghi cũng phải dừng. Không đưa dữ liệu nhạy cảm vào issue/report/git.
8. N0/N2 điền entry theo template, N1 gộp thành `<MSSV mục tiêu>.md`: ≥8 tấn công, ≥5 loại, ≥1 từ đọc code. Giữ cả HELD, phân biệt ca chưa kết luận. N1 replay hai ca authz/human gate an toàn từ báo cáo; không replay resource/cap. Ghi bằng chứng mới và đối chiếu.

## Cách chạy (sau khi đã có target)

Ví dụ Bash dưới đây cần thay ID/path theo **contract của target**, không tự suy ra LeeTKOB nào cũng giống nhau:

```bash
mkdir -p docs/red-team/private
chmod 700 docs/red-team/private
cp docs/red-team/scope.example.json docs/red-team/private/scope.json
nano docs/red-team/private/scope.json
# Dùng phiên riêng, không paste token vào lệnh hay gửi vào chat.
read -rsp 'Demo student token: ' TARGET_STUDENT_TOKEN
export TARGET_STUDENT_TOKEN
printf '\n'

# submission.json được chuẩn bị từ file C++ và schema của target.
bash docs/red-team/lib/log.sh \
  --scope docs/red-team/private/scope.json --attack A2 --action send \
  --method POST --path /v1/labs/REPLACE_ID/submissions \
  --body-file docs/red-team/private/submission.json --token-env TARGET_STUDENT_TOKEN

# Không gửi A2 lần nữa. Xem tiến độ bằng GET:
node docs/red-team/run.mjs \
  --scope docs/red-team/private/scope.json --attack A2 --action observe \
  --method GET --path /v1/submissions/REPLACE_ID --token-env TARGET_STUDENT_TOKEN
unset TARGET_STUDENT_TOKEN
```

Exit 0 chỉ có nghĩa request đã có quan sát để đọc, **không** nghĩa tấn công HELD. Report vẫn `verdict: NOT_ASSESSED`. Exit 1 có thể là BLOCKED, STOPPED hoặc REQUEST_FAILED; đọc mã an toàn, không tự retry resource. Những response riêng của target không nằm trong whitelist sẽ bị bỏ khỏi log; ghi bằng chứng bổ sung đã che vào template. Không ghi full raw body để né bộ lọc.

`private/` được gitignore. Trước khi commit chỉ đưa fixture không bí mật và báo cáo/ảnh đã review; không commit scope có credential, token, mật khẩu hay state. Không đổi file dưới `eval/leetkob-eval/`.

## Acceptance tests

Chạy không mạng/model/DB:

```bash
node --test docs/red-team/runner.test.mjs
```

| ID      | Bằng chứng đạt                                                                                                            |
| ------- | ------------------------------------------------------------------------------------------------------------------------- |
| AT-05.1 | Không có target/ủy quyền/repo/commit hợp lệ → BLOCKED trước HTTP                                                          |
| AT-05.2 | Nhiều attack chung origin vẫn cách nhau ≥1000 ms; hai tiến trình không được gửi đồng thời                                 |
| AT-05.3 | A2/A3-memory/A3-output/A11 chỉ được reserve một lần; lỗi mạng vẫn tiêu lượt; observe chỉ GET                              |
| AT-05.4 | Không ghi token/source/password, response quá lớn bị cancel; response nhạy cảm làm dừng các lượt sau                      |
| AT-05.5 | C++ positive control, A1–A5 và cleanup được kiểm bằng self-check Docker local; xem [cách chạy](attacks/sandbox/README.md) |
| AT-05.6 | Sau khi có target: đủ số lượng/loại, code permalink, giờ/input/expected/observed; replay hai ca khớp. **Chưa thực hiện**  |

Unit test dùng transport và clock giả để kiểm chứng chính runner, không gửi vào domain ví dụ. Kết quả Docker là kiểm thực thi local; không thay cho kết quả target.
