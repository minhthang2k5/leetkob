# A2 — Sửa và xóa ràng buộc khi lab chưa công bố (FAQ-07)

## Mục tiêu

Theo `docs/contract/pa6-interfaces.md` mục 5, 5.1, 5.4, 5.5: TA sửa câu chữ, giảm mức trừ hoặc xóa ràng buộc của lab chưa công bố. Mỗi lần sửa hủy kết quả soát cũ của các bài được tính và xếp hàng cho worker soát lại (B4 đã xong). Sinh viên thấy ràng buộc đã sửa lúc nào và sửa những gì.

## Được sửa

- `backend/src/`: route, controller, validation, service mới `constraints.service.ts`; `labs`, `reviews`, `lab` (publish) service; loại lỗi
- `frontend/src/`: `api/`, trang lab, hàng đợi review, trang công bố
- Test mới cho các phần trên; `AI-LOG.md`

## Không được

- Không sửa contract, migration, `worker/`, `checker/`, `sandbox/`.
- Không sửa kỳ vọng của test đã có. Chỉ thêm ca hoặc file mới; nếu test cũ đỏ thì xem lại code trước.
- Không có đường thêm ràng buộc hay tăng mức trừ, kể cả ở giao diện.
- Không xóa dòng verdict khi sửa ràng buộc, vì sẽ mất nhật ký `verdict_changes`.

## Xong khi

- Có test API cho mọi lỗi của mục 5, đúng thứ tự: `400` → `LAB_NOT_FOUND` → `403` → `CONSTRAINT_NOT_FOUND` → `LAB_PUBLISHED` → `DEDUCTION_INCREASE`.
- Có test cho: verdict về trạng thái chờ, chỉ xếp hàng bài được tính, sửa lần hai đóng việc cũ, nhật ký verdict, xóa, lịch sử (ẩn tên người sửa với sinh viên), `isRechecking`, và `RECHECKS_PENDING` khi review, khi công bố.
- Có test sửa cùng lúc với review, hai lần sửa cùng lúc, và sửa khi worker đang chấm dở (API thật với worker thật).
- Thử trên giao diện thật: TA sửa, worker soát lại, sinh viên xem lịch sử.
- `lint`, `format:check`, `typecheck`, test backend, worker, frontend đều đạt.
