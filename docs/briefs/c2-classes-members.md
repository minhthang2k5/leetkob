# C2 — Quản lý lớp học và thành viên (FAQ-01)

Người phụ trách: Quang (N2). Người duyệt: Minh Thắng (N0) / Hữu Thắng (N1).
Brief này được commit trước khi sửa mã nguồn trong `backend/` và `frontend/`.

## Mục tiêu

Triển khai trọn vẹn mục 2 của [`docs/contract/pa6-interfaces.md`](../contract/pa6-interfaces.md) (`FAQ-01`):
- **Backend**: 5 endpoint `/v1/classes`, `/v1/classes/{classId}/members`, `/v1/classes/{classId}/tas`, `/v1/classes/{classId}/tas/{userId}`, `/v1/classes/{classId}/students` cùng 3 mã lỗi RFC 9457 của mục 1 (`CLASS_CODE_EXISTS`, `USER_NOT_FOUND`, `USER_ROLE_MISMATCH`).
- **Frontend**: bổ sung client API (`types.ts`, `http.ts`, `mock.ts`, `problem.ts`) và màn hình quản lý Lớp học & Thành viên (`ClassesPage.tsx`) cho Admin (tạo lớp, gán/gỡ TA, thêm SV) và TA của lớp (xem thành viên, thêm SV bằng `username`).

## Được sửa

- `backend/src/types/problem.ts`
- `backend/src/middlewares/validate-uuid.middleware.ts`
- `backend/src/validation/class.validation.ts` (mới)
- `backend/src/services/classes.service.ts` (mới)
- `backend/src/controllers/classes.controller.ts` (mới)
- `backend/src/routes/classes.routes.ts` (mới)
- `backend/src/routes/index.ts`
- `backend/tests/contract/classes.contract.spec.ts` (file test mới)
- `frontend/src/api/types.ts`, `frontend/src/api/http.ts`, `frontend/src/api/mock.ts`, `frontend/src/api/problem.ts`
- `frontend/src/api/classes.test.ts` (file test mới)
- `frontend/src/components/ui.tsx`, `frontend/src/components/Layout.tsx`, `frontend/src/App.tsx`, `frontend/src/pages/ClassesPage.tsx` (mới), `frontend/src/styles.css`
- `AI-LOG.md`

## Không được sửa

- Không sửa contract (`docs/contract/pa6-interfaces.md`), migration hay `prisma/schema.prisma` (các bảng `classes`, `class_tas`, `class_students` đã có sẵn từ PA#3).
- Không sửa bất kỳ file test, fixture hay nhãn đã có nào:
  - `backend/tests/contract/labs.contract.spec.ts`
  - `backend/tests/contract/reviews.contract.spec.ts`
  - `backend/tests/contract/constraints.contract.spec.ts`
  - `frontend/src/api/http.test.ts`
  - `frontend/src/api/mock.test.ts`
  - `frontend/src/api/mock.constraints.test.ts`
  - `eval/leetkob-eval/` và `eval/own-cases/labels.jsonl`
- Không tạo đường dẫn xóa sinh viên khỏi lớp hay tạo mã mời (theo mục 2 contract).

## Xong khi

- Mọi endpoint và thứ tự ưu tiên lỗi khớp chính xác `docs/contract/pa6-interfaces.md` mục 1–2:
  - `POST /v1/classes`: `400 -> 403 -> 409 CLASS_CODE_EXISTS`
  - Các đường dẫn thành viên: `400 -> 404 CLASS_NOT_FOUND -> 403 FORBIDDEN -> 404 USER_NOT_FOUND -> 409 USER_ROLE_MISMATCH`
- Gán trùng hoặc gỡ TA không tồn tại trong lớp là idempotent; TA bị gỡ mất quyền ngay ở request kế tiếp mà không cần đăng nhập lại.
- `backend/tests/contract/classes.contract.spec.ts` và `frontend/src/api/classes.test.ts` xanh; `format:check`, `lint`, `typecheck`, `vite build` và `node scripts/test-guard.mjs origin/feat/pa6-n0` đều đạt.
