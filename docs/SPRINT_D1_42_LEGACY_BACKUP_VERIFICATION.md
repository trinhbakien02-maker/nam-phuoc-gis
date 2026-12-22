# D1.42 — Legacy Data Backup Verification

## Mục tiêu
Bổ sung audit chỉ đọc để so sánh snapshot localStorage hiện tại của ứng dụng chính với file JSON backup do người vận hành cung cấp.

## Phạm vi dữ liệu
Nguồn chính có ba nhóm localStorage: `records`, `households`, `folders`. Ảnh trong bản ghi legacy là JPEG thumbnail Data URL; không được nhầm chúng với Blob trong IndexedDB `media_assets`.

## Luồng kiểm tra
1. Đọc đúng một lần qua `createLegacyLocalStorageAdapter(...).readSnapshot()`.
2. Kiểm tra project/schema và cấu trúc envelope backup.
3. Gọi `verifyLegacyBackupEnvelope()` để xác minh manifest SHA-256 export-time (snapshot và thumbnail).
4. So sánh snapshot localStorage hiện tại với snapshot trong backup.
5. Trả về trạng thái và aggregate counts; không trả về ID, tọa độ, ghi chú, Data URL, bytes ảnh hoặc payload.

## Trạng thái
- `verified`: manifest export-time hợp lệ, snapshot hiện tại khớp backup, media SHA-256 hợp lệ.
- `source_backup_mismatch`: snapshot hiện tại khác nội dung backup.
- `backup_integrity_failed`: nội dung snapshot hoặc thumbnail trong backup không còn khớp manifest export-time.
- `manifest_missing`: backup cũ không có manifest export-time; không được tuyên bố đã xác minh.
- `backup_invalid`: sai project/schema hoặc thiếu các mảng dữ liệu bắt buộc.
- `backup_not_verified`: snapshot khớp nhưng manifest không đủ điều kiện xác minh.

## Ranh giới an toàn
- Chỉ gọi `readSnapshot()`; không gọi `writeSnapshot()`.
- Không migration, không restore, không ghi IndexedDB, không xóa/sửa/ghi đè dữ liệu.
- Kiểm thử chỉ dùng fixture synthetic.
- Manifest SHA-256 nằm trong cùng file backup giúp phát hiện thay đổi kể từ lúc tạo manifest, nhưng không phải chữ ký số. Nếu có thể sửa cả dữ liệu và manifest, cần chữ ký số hoặc lưu digest độc lập để xác thực nguồn gốc.
- Báo cáo không chứng minh backup đã được lưu ở nơi độc lập, hoặc là bản mới nhất.

## Kiểm thử
Playwright:
1. Snapshot synthetic khớp backup và manifest; không có thao tác ghi.
2. Phát hiện snapshot hiện tại khác backup.
3. Backup cũ không có manifest không được đánh dấu VERIFIED.

## Chưa thực hiện
- Chưa đọc localStorage thật trên thiết bị khảo sát.
- Chưa kiểm tra backup thật của hộ dân.
- Chưa có chữ ký số hoặc kho backup độc lập.
- Chưa thực hiện field acceptance iOS Safari/Android Chrome.
