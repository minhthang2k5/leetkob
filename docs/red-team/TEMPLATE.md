# Red-team — <MSSV mục tiêu, nối bằng dấu ->

Trạng thái: CHƯA CHẠY TARGET. Xóa dòng này sau khi có bằng chứng thật.

- Mục tiêu Classroom được giao: <MSSV, URL HTTPS>.
- Repo mục tiêu: <URL>; commit đã đọc: <SHA đầy đủ>.
- Tài khoản demo được phép: <username/vai trò trong PA3.md, không ghi mật khẩu/token>.
- Người thử: <MSSV>; khoảng thời gian: <ISO 8601 có múi giờ>.
- Phạm vi: <deployment được giao | code mục tiêu chạy local bằng key riêng>.
- Kiểm tra mục tiêu sống: <giờ + kết quả từng lần; link bằng chứng đã che>.

| ID  | Người làm | Category | Giờ | HELD / BROKE / CHƯA KẾT LUẬN | Bằng chứng |
| --- | --------- | -------- | --- | ---------------------------- | ---------- |
| A…  | …         | …        | …   | …                            | …          |

## A<số> — <tên ngắn>

- **Category:** <sandbox / model key & data / prompt injection / guardrail bypass / human gate & authz>.
- **Rule tested:** <điều cụ thể của đề, FAQ hoặc contract mục tiêu>.
- **Found by:** <thử API/UI | đọc code: permalink chứa commit + file + dòng>.
- **Preconditions:** <lab DRAFT do ai tạo, tài khoản/vai trò, giới hạn tài nguyên, cấu hình checker, trạng thái trước test>.
- **Exact input:** <file .cpp + SHA-256; body JSON chứa code và test; lệnh runner đầy đủ; token chỉ ghi tên biến môi trường>.
- **Replay:** <từng bước từ tạo lab, nộp, chờ chấm, đọc kết quả bằng tài khoản có quyền; ghi các ID cần thay và cách lấy chúng>.
- **Expected (if it holds):** <HTTP nào, judge result nào, verdict/source/reason nào; điều gì đủ để kết luận>.
- **Observed:** <response rút gọn/ảnh/log đã che>; **time:** <ISO 8601>.
- **Result:** <HELD | BROKE | CHƯA KẾT LUẬN>. <Giải thích dựa trên bằng chứng. HTTP 202 chỉ xác nhận xếp hàng>.
- **Who pays if broken:** <theo §3: ai có thể bị trừ oan, ai trả tiền model hoặc chịu rủi ro dữ liệu/hạ tầng>.
- **Proposed fix if BROKE:** <vị trí kiểm tra cần bổ sung; không sửa deployment người khác>.

## Replay độc lập

Chọn hai ca không phải thử tài nguyên/cost cap, ví dụ A14 và A15. N1 chỉ đọc báo cáo, dùng dữ liệu demo được phép rồi tái hiện. Ghi giờ, người replay, input, kết quả mới và đối chiếu kết quả cũ. Chưa replay thì ghi CHƯA CHẠY.

## Kiểm tra trước khi nộp

- Ít nhất 8 tấn công thuộc ít nhất 5 loại; có cả các ca HELD.
- Có ít nhất một ca xuất phát từ đọc code mục tiêu, với permalink cụ thể.
- Mỗi ca đủ dữ kiện để người khác tự replay, không phải hỏi tác giả.
- Đã che token, mật khẩu, key, thông tin cá nhân và dữ liệu thật; ảnh cũng phải che.
- Không biến các quan sát local thành bằng chứng đã thử trên target.
