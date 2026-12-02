# Cập nhật VM từ source archive

Chỉ dành cho deployment hiện có tại `~/leetkob`, cùng schema/migration/sandbox với main mới. Không dùng uploader dựng VM rỗng để ghi đè deployment đang có dữ liệu.

Trên PowerShell tại root repo:

```powershell
.\deploy\update-vm2.ps1 -KeyPath "D:\university\advanced-web-development\leetkob-vm-2_key.pem"
```

Uploader fetch và đóng gói `origin/main`, kiểm tên file riêng tư, upload archive và helper theo thư mục riêng, kiểm checksum helper. Không deploy source branch PR hoặc file uncommitted. SSH chỉ chấp nhận host đã có trong known_hosts. Không tự chạy prepare/activate.

Chạy lệnh `prepare` được in ra trên VM. Nó kiểm checksum, schema/migration và sandbox chưa đổi, rồi build tuần tự 4 image release mới, ghi label full SHA. Nếu build/schema/checksum lỗi thì dừng; dịch vụ đang chạy giữ nguyên. Sau PREPARE_OK gửi output trước khi activate.

`activate` sao lưu DB và cấu hình private vào thư mục upload mode 700/600, dừng worker có thời gian drain, giải nén source public, cập nhật riêng RELEASE_TAG, rồi bật backend/worker/web với image mới. Không seed, không đổi mật khẩu/key, không xóa volume hay chạy migration. Nếu kích hoạt lỗi, thử phục hồi cấu hình image cũ; source public mới vẫn nằm trên host, cần đối chiếu trước lần deploy sau. Backup nằm trên cùng VM, chưa thay thế backup ngoài VM.

Sau ACTIVATE_OK, chạy audit và health; kiểm injection A7–A9 sau khi xác định image mới và Gemini thực hoạt động. Task N1-02 còn gồm review/publish/UI và sample đúng quy tắc; cập nhật runtime này không đồng nghĩa nghiệm thu toàn bộ PA4.

Trạng thái 02/12: đã kiểm cú pháp PowerShell/Bash, so sánh schema/migrations/sandbox giữa 427b526 và main 7e5f7d0 không khác. Chưa chạy uploader/prepare/activate trên VM, chưa nghiệm thu rollback thực tế. Không gọi đây là deployment đã thành công.
