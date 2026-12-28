# Brief A1 — Contract PA#6 và migration

Người phụ trách: Minh Thắng (N0). Người duyệt migration: Hữu Thắng (N1).
Bản brief này do trợ lý soạn từ kế hoạch nhóm đã chọn, và được commit trước khi viết contract hay migration.

## Mục tiêu

Chốt API và database cho FAQ-01, FAQ-02, FAQ-05, FAQ-07 và trần chi phí theo lab, để ba người làm song song
mà không phải sửa schema thêm lần nữa.

## Được sửa

- `docs/contract/pa6-interfaces.md` (mới), và dòng dẫn tới file đó trong `pa3-interfaces.md`, `pa5-interfaces.md`
- `backend/prisma/schema.prisma`, đúng **một** migration mới
- `backend/tests/schema/pa6-schema.spec.ts` (mới)
- `AI-LOG.md`

## Không được

- Sửa test, fixture, nhãn hay migration đã có.
- Viết code tính năng (route, service, worker, sandbox, giao diện).
- Xóa, đổi tên hay đổi kiểu cột đang có. Bản `pa5` phải chạy được trên database đã migrate, để còn rollback.
- Push, mở PR, deploy.

## Xong khi

- Contract nằm trong commit riêng, trước commit migration.
- Migration chạy được trên database trống và trên database đang có dữ liệu ở schema `pa5`; dữ liệu cũ còn nguyên.
- `prisma migrate diff` không thấy lệch giữa migration và `schema.prisma`.
- Test schema mới và toàn bộ test backend cũ đều xanh; `lint`, `format:check`, `typecheck` đạt.
