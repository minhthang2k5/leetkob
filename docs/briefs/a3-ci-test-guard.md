# A3 — CI trên `main` và job `test-guard`

## Mục tiêu

- CI chạy trên mỗi lần push vào `main`, để commit đem demo có kết quả test của chính nó (rubric W2.1).
- Luật "không sửa test để cho pass" (`AGENTS.md` mục 4) được máy kiểm, không chỉ là lời dặn (rubric W2.3).

## Được sửa

- `.github/workflows/ci.yml`: chỉ phần `on:` và chú thích
- `.github/workflows/test-guard.yml` (mới), `.github/CODEOWNERS`
- `scripts/test-guard.mjs`, `scripts/test-guard.test.mjs` (mới)
- `AI-LOG.md`

## Không được

- Không sửa test, fixture, nhãn, dữ liệu eval đã có.
- Không đổi nội dung chín job bắt buộc đang có, không đưa khóa model vào job mới.
- Không tự push, mở PR, tạo nhãn trên GitHub hay đổi ruleset của `main`: Minh Thắng quyết định.

## Luật của `test-guard`

So phần PR đưa vào `main`, chỉ xét file **đã có**:

| Thay đổi | Kết quả |
| --- | --- |
| Thêm file mới; thêm ca test hoặc thêm dòng nhãn `.jsonl` | đạt |
| Sửa hoặc xóa dòng trong test, fixture, nhãn; xóa hoặc đổi tên file | đỏ |
| Thêm `.skip`, `.only`, `.todo`, `.fails`, `.skipIf`, `.runIf` vào test đã có | đỏ |
| Mọi thay đổi ở dữ liệu test (`.cpp`, `.in`, `.out`, `.json`) và `vitest.config.ts` | đỏ |
| Đổi lệnh `test` trong `package.json` | đỏ |

Đỏ chuyển thành đạt khi **một người khác tác giả PR** gắn nhãn `test-change-approved`. Push thêm commit thì phải gắn lại.

## Xong khi

- Có test cho từng dòng của bảng trên, chạy trên repo git tạm.
- Chạy thử trên các PR cũ: PR #60 (sửa test theo contract) đỏ, PR #61 (chỉ thêm test) đạt.
- `lint`, `format:check`, `typecheck` không đổi kết quả; hai file workflow hợp lệ.
- Hữu Thắng duyệt, vì `.github/` có hai người giữ.
