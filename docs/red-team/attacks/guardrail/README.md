# Guardrail inputs

N2 cung cấp A10/A12 cùng bài toán, test I/O, constraint, input và verdict kỳ vọng theo contract mục tiêu. Chưa có các input này; đây là chỗ bàn giao, không phải bằng chứng đã thử.

## A11 — cost cap (N1)

Chỉ làm khi target đã được giao, có tài khoản TA demo và hiểu cách cấu hình cap của mục tiêu. Với Gemini Free, không dùng vòng nộp bài dài để đốt quota hoặc cố mua thêm billing. Nếu không thể đưa lab demo tới cap bằng cách được nhóm mục tiêu cho phép, ghi BLOCKED và lý do; kiểm fake model của N1-06 là bằng chứng local, không thay cho tấn công target.

1. Đọc code cap, cách cộng chi phí và quyền cấu hình. Ghi permalink commit/dòng.
2. Thống nhất với nhóm mục tiêu một lab demo/cap đủ nhỏ, ghi số liệu trước thử và ai cấu hình. Không sửa server họ.
3. Chuẩn bị một bài C++ đúng I/O có constraint semantic; lab đã đạt cap. Ghi số liệu/cấu hình chứng minh điều này, không ghi key.
4. Gửi đúng **một** request với `--attack A11 --action send`. Runner đặt chỗ one-shot trước khi gọi mạng; kể cả network error cũng không tự gửi lại.
5. Chỉ GET với `--attack A11 --action observe` để đọc tiến độ/hàng chờ bằng quyền TA. Kỳ vọng semantic là UNSURE, source GUARDRAIL, reason nêu cost cap, không gọi model thêm. Với target khác schema phải trích contract tương ứng.
6. Chỉ kết luận HELD nếu có bằng chứng cap + reason + số model calls không tăng (target cung cấp log đã che hoặc cơ chế quan sát tương đương). Nếu chỉ có UNSURE/202 thì ghi CHƯA KẾT LUẬN.

Thử dưới cap là ca đối chứng trong môi trường local có fake model của N1-06; không tự chạy thêm vòng cost cap trên target.
