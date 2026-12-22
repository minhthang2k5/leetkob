# Cập nhật VM từ source archive

Chỉ dành cho deployment hiện có tại `~/leetkob`, cùng cấu hình sandbox với release trước. Không dùng uploader dựng VM rỗng để ghi đè deployment đang có dữ liệu.

Trên PowerShell tại root repo:

```powershell
.\deploy\update-vm2.ps1 -KeyPath "D:\university\advanced-web-development\leetkob-vm-2_key.pem"
# Hoặc chỉ định tag / nhánh cụ thể (vd tag pa5):
.\deploy\update-vm2.ps1 -KeyPath "D:\university\advanced-web-development\leetkob-vm-2_key.pem" -Ref pa5
```

1. **Upload:** Uploader fetch `origin` (kèm tags), đóng gói commit của `-Ref` (mặc định `origin/main`), chặn mọi file `.env` / `marking.env` / `ACCESS.md` / key / dump, tải archive + `update-vm2.sh` lên `~/<bundle>/`, kiểm checksum helper.
2. **Prepare (trên VM):**
   ```bash
   bash ~/<bundle>/update-vm2.sh prepare
   ```
   Kiểm checksum, đảm bảo `sandbox/` chưa đổi (nếu đổi phải rollout sandbox riêng), và build tuần tự 4 image (`backend`, `worker`, `web`, `tools`) gắn nhãn commit SHA đầy đủ. Chấp nhận `schema.prisma` và `migrations/` mới (ghi chú nếu phát hiện migration mới).
3. **Activate (trên VM):**
   ```bash
   bash ~/<bundle>/update-vm2.sh activate
   ```
   Sao lưu `deploy/.env`, danh sách image, và `pg_dump` vào `~/<bundle>/` mode `700`/`600`; dừng `worker`; giải nén source; cập nhật `RELEASE_TAG` và `APP_COMMIT_SHA` trong `deploy/.env`; chạy `prisma migrate deploy` qua profile `tools` (`maintenance`); khởi động lại `backend`, `worker`, `web`; kiểm tra `GET /version` khớp commit vừa deploy và ghi lại `.previous-release` / `.previous-sha`. Nếu lỗi giữa chừng, script tự phục hồi `previous.env` và khởi động lại release cũ.
4. **Rollback về release trước (trên VM):**
   ```bash
   bash ~/leetkob/deploy/update-vm2.sh rollback
   # Hoặc chỉ định rõ tag 12 ký tự của release trước:
   bash ~/leetkob/deploy/update-vm2.sh rollback <12-char-release>
   ```
   Vì migration PA#5 chỉ bổ sung bảng/cột nullable (additive-only), image release cũ tiếp tục chạy bình thường mà không cần khôi phục/xóa dữ liệu DB. Script dừng `worker`, khôi phục `RELEASE_TAG` + `APP_COMMIT_SHA` trong `deploy/.env`, bật lại `backend`, `worker`, `web` từ image cục bộ đã có và kiểm `/version`.
