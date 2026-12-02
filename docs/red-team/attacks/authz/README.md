# Human gate và phân quyền — chờ N0

N0 bàn giao A13–A15 theo contract mục tiêu: publish khi pending, SV/TA lớp khác publish hoặc xem queue, IDOR và dữ liệu trước publish. Dùng tài khoản demo công bố trong PA3.md của target; không dò tài khoản người dùng thật.

Mỗi lệnh cần có precondition, body, role, expected HTTP/problem details và observed response. Token đặt trong biến môi trường TARGET_*_TOKEN, không viết token vào script/report. Hai ca an toàn được chọn để N1 replay sau khi có target và báo cáo; không replay các ca tài nguyên/cost cap.
