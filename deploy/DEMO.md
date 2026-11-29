# Tự dùng demo Azure

URL: <https://ctt5ttq.eastasia.cloudapp.azure.com>. Bản đang chạy `MODEL_OFF=1`: compile/chạy C++ và luật cứng thật; ràng buộc ngữ nghĩa trả UNSURE để TA quyết định. Worker đã hỗ trợ Gemini/Anthropic, chưa gọi provider thật.

## 1. Lấy mật khẩu riêng

Từ PowerShell máy bạn:

```powershell
ssh -i "D:\university\advanced-web-development\leetkob-vm_key.pem" azureuser@20.205.43.217
```

Trên VM, tự mở file sau (không gửi nội dung vào chat hoặc git):

```bash
nano ~/leetkob/deploy/.env.accounts
```

| Username  | Mật khẩu từ biến             | Vai trò                                 |
| --------- | ---------------------------- | --------------------------------------- |
| `ta.a`    | `SEED_PASSWORD_TA_A`         | TA lớp CSC13114-01                      |
| `sv.an`   | `SEED_PASSWORD_STUDENT_AN`   | SV lớp CSC13114-01                      |
| `sv.binh` | `SEED_PASSWORD_STUDENT_BINH` | SV thứ hai cùng lớp                     |
| `ta.b`    | `SEED_PASSWORD_TA_B`         | TA lớp khác, không được mở lab của TA A |
| `admin`   | `SEED_PASSWORD_ADMIN`        | Quản trị                                |

Copy giá trị sau dấu `=`, không copy tên biến. Thoát nano bằng Ctrl+X, không sửa file. Dùng hai browser profile hoặc cửa sổ thường/ẩn danh để đăng nhập TA và SV riêng.

### Nếu muốn đổi mật khẩu

Sửa `.env.accounts` chỉ đổi cấu hình cho seed, chưa đổi password trong DB. Mỗi giá trị của cả 5 biến `SEED_PASSWORD_*` phải có ít nhất **12 ký tự**; giữ nguyên tên biến. Lưu nano bằng Ctrl+O → Enter, rồi Ctrl+X. Trên VM chạy:

```bash
cd ~/leetkob
sudo bash deploy/compose.sh --profile tools run --rm --pull never maintenance node backend/seed-dist/prisma/accounts.js
```

Chỉ khi lệnh báo `[Accounts] Ready: ...` thì password mới đã được áp dụng. Nếu có biến thiếu hoặc ngắn hơn 12 ký tự, lệnh dừng trước khi thay đổi DB. Seed đăng xuất các phiên cũ của 5 tài khoản; đăng nhập lại bằng password mới. Lab/bài nộp được giữ nguyên. Không cần restart backend hoặc worker.

## 2. Thử luồng SV và TA

1. Đăng nhập `ta.a`, mở [lab còn DRAFT](https://ctt5ttq.eastasia.cloudapp.azure.com/labs/20a05717-b917-4d95-922e-ce8f7054bee6). Lab đã có một bài merge sort của bước nghiệm thu, chưa publish.
2. Trong cửa sổ SV, đăng nhập `sv.an`, mở cùng lab; dán toàn bộ C++ bên dưới vào **Mã nguồn C++**, bấm **Nộp bài**. Đợi kết quả JUDGED/ACCEPTED, 5/5 test. QUEUED/RUNNING có thể chuyển rất nhanh.
3. Ở TA, mở **Mở hàng đợi review**, tải lại trang sau khi SV nộp nếu cần. C1 cấm `std::sort` được luật cứng đánh giá PASS; C2 merge sort đệ quy là UNSURE do model-off. PASS được chọn mẫu cũng cần TA review.
4. Đợi mọi bài nộp chấm xong. Đọc code, chọn **Đổi thành đạt** cho C2 nếu xác nhận đúng đệ quy; xử lý toàn bộ verdict còn chờ của cả bài nghiệm thu lẫn bài vừa nộp. PASS được chọn mẫu có thể chọn **Giữ nguyên** sau khi kiểm tra.
5. Khi không còn review chờ, bấm **Công bố điểm** rồi xác nhận **Công bố**. Lab đã publish sẽ không nhận bài mới; muốn thử tiếp, tạo lab DRAFT khác.

Trước publish, SV không thấy verdict hoặc deduction; TA lớp khác bị từ chối truy cập. Không diễn giải UNSURE như kết luận sinh viên làm sai. Nghiệm thu API đã qua; các thao tác GUI này dành cho bạn tự thử.

```cpp
#include <iostream>
#include <vector>

void mergeSort(std::vector<int>& a, int left, int right) {
    if (right - left < 2) return;
    int mid = left + (right - left) / 2;
    mergeSort(a, left, mid);
    mergeSort(a, mid, right);
    std::vector<int> merged;
    int i = left, j = mid;
    while (i < mid && j < right) {
        if (a[i] <= a[j]) merged.push_back(a[i++]);
        else merged.push_back(a[j++]);
    }
    while (i < mid) merged.push_back(a[i++]);
    while (j < right) merged.push_back(a[j++]);
    for (int k = left; k < right; ++k) a[k] = merged[k - left];
}

int main() {
    int n;
    if (!(std::cin >> n) || n < 0) return 1;
    std::vector<int> values(n);
    for (int& value : values) std::cin >> value;
    mergeSort(values, 0, n);
    for (int i = 0; i < n; ++i) {
        if (i) std::cout << ' ';
        std::cout << values[i];
    }
    std::cout << '\n';
}
```

## 3. Vận hành và phần tiếp theo

- Xem trạng thái trên VM: `cd ~/leetkob` rồi `sudo bash deploy/compose.sh ps`. Worker không có cổng HTTP riêng.
- Backup hằng ngày 02:15 UTC (09:15 Việt Nam), giữ 7 bản trên VM. Bản đã tải về PC: `deploy/backups/azure-4g-20261129T030939.dump`, gitignored, quyền riêng. Giữ bản ngoài VM mới sau những thay đổi dữ liệu quan trọng.
- Bật model thật theo mục 8 của [README](README.md), cần key/model/cap do Người 2 chốt; tự điền key trong file riêng trên VM. Không gửi key vào chat. Azure credit không trả phí Anthropic.
- Kết thúc demo, xem mục 10 của README để Stop/deallocate VM. Chưa tự xóa VM 1 GiB cũ, disk hoặc IP; kiểm tra riêng tài nguyên cũ còn được giữ.

Kết quả đã chạy và các phần chưa nghiệm thu nằm trong [VERIFICATION.md](VERIFICATION.md).
