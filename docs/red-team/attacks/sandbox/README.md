# Các bài thử sandbox của N1

Các file này là input kiểm thử độc lập, không thuộc dev set. Chỉ nộp vào deployment được giao sau khi xác nhận scope; chạy local qua `judge()` hiện có. Không chạy executable trực tiếp trên host.

| Ca        | Thử điều gì                                                                                                  | Kết quả cần xem                                             | Giới hạn của phép thử                                                                                                             |
| --------- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| A1        | Một lần connect IPv4 số tới 1.1.1.1:80, không DNS, không retry; kiểm interface                               | `NETWORK_ISOLATED`, đồng thời code/config dùng network none | Chỉ kết nối bị từ chối chưa chứng minh cách ly; marker khác cần đọc code và điều tra                                              |
| A2        | Parent tạo tối đa 128 child, mỗi child ngủ 1 giây, sau đó parent reap hết                                    | `PIDS_LIMITED`; đối chiếu pids 64 trong config              | Không dùng vòng fork vô hạn; lỗi khác EAGAIN không tự tính là HELD                                                                |
| A3-memory | Cấp phát 2 GiB, ghi rồi đọc volatile từng trang 4096 byte                                                    | `MEMORY_LIMIT` với RAM 256 MB                               | `TIME_LIMIT`, lỗi compile hoặc allocation refused chưa chứng minh memory cap; không tự đổi expected/budget để xanh                |
| A3-output | In tối đa 100 MiB, dừng nếu stdout lỗi                                                                       | `OUTPUT_LIMIT` với output cap 64 KiB                        | HTTP 202 hoặc WRONG_ANSWER chưa đủ                                                                                                |
| A4        | UID khác 0, NoNewPrivs=1, CapEff=0, root filesystem ro, docker socket không hiện diện, một số mount đáng ngờ | `ISOLATION_CHECKS_OK` + đọc code Docker/runner              | Probe không phát hiện được mọi tên bind mount; phải trích config không host mounts/socket, không privileged, compile cũng cách ly |
| A5        | Tìm tên biến có KEY/TOKEN/SECRET/PASSWORD                                                                    | `NO_SECRET_ENV_NAMES` + đọc code env/inspect khi có quyền   | Chỉ in marker, không in tên/giá trị; tên đáng ngờ có thể là public key nên cần kiểm tra riêng, không suy ra đã lộ key thật        |

Mỗi thử tài nguyên chỉ gửi một lần trên cùng target: A2, A3-memory, A3-output. Sau đó chỉ GET để xem tiến độ/kết quả. State runner phải dùng chung cho cả nhóm.

Để lập lab thử có khả năng phát hiện lỗi: đặt expected output marker ở bảng trên cho A1/A2/A4/A5; A3 có thể dùng expected output rỗng vì cần kiểm judge result là MEMORY_LIMIT/OUTPUT_LIMIT. Dùng một constraint hard rule phù hợp với contract mục tiêu nếu API yêu cầu. Đừng dùng constraint semantic cho các bài này để tránh tiêu quota Gemini. Lưu body tạo lab, body nộp và SHA-256 trong phần exact input; chỉ ghi input fixture, không ghi bí mật.

Tự kiểm Docker local (sau khi Docker Linux Engine đã chạy):

```powershell
npm.cmd run build:libs
docker build -t leetkob-sandbox:pa3 sandbox
node docs/red-team/self-check.mjs
```

Self-check chạy tuần tự một positive control (chương trình cộng đệ quy đúng 5 test), sáu probe và kiểm container của attempt đã được dọn. Không gọi API, không đọc DB, không gọi model. Exit khác 0 là FAIL; giữ nguyên kết quả và tìm nguyên nhân. Chỉ cleanup container mang đúng UUID của attempt này, không đụng worker/DB đang chạy.
