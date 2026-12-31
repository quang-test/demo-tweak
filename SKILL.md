# SKILL: Khởi tạo Repo Tweaks Sạch cho jinsb (iOS 27.x / arm64e)

## 1. Mục tiêu (Objective)
Hướng dẫn AI Agent tạo một repository **sạch, chưa chứa bất kỳ tweak nào**, sẵn sàng để developer tự viết và thêm tweak dưới dạng **JavaScript + JSON source** cho ứng dụng **jinsb** (repo tham chiếu: `34306/jinsb`).

- **Không sử dụng Theos / Logos / file `.deb` / MobileSubstrate.**
- Tweak sau này được nạp động thông qua file JSON nguồn và các script `.js`.
- Repo sau khi build có thể host tĩnh trên GitHub Pages hoặc HTTP server bất kỳ.

## 2. Ràng buộc kỹ thuật quan trọng (Hard Constraints)
Agent và developer PHẢI tuân thủ các giới hạn của runtime jinsb:

1. **Kiến trúc & Môi trường**:
   - Chỉ hoạt động với tiến trình/app biên dịch kiến trúc `arm64e`.
   - Không hỗ trợ `LiveContainer` (chuyển sang `arm64`).
   - Hỗ trợ dải iOS 27.0 – 27.2.1 (beta 3 trở đi).
2. **Luồng thực thi (Threading)**:
   - Hook chạy trên **main thread** của SpringBoard/app mục tiêu.
   - Chi phí mỗi lần gọi hook ~1ms → **Cấm** hook các phương thức gọi hàng nghìn lần/giây.
   - Luôn gọi `orig(...)` nếu không muốn phá vỡ luồng UI.
3. **Giới hạn tham số & Kiểu dữ liệu**:
   - Tối đa **8 tham số nguyên (int/pointer)** và **8 tham số thực (float/double)** cho mỗi hook.
   - **Không truyền Objective-C block/closure** từ JS vào đối tượng SpringBoard.
4. **Debug & An toàn**:
   - Luôn kiểm tra null/undefined trước khi thao tác đối tượng (`if (!obj) return ...`).
   - Không gọi API private không tồn tại trên iOS 27 mà không có fallback.

## 3. Cấu trúc thư mục bắt buộc (Directory Structure)
Agent phải tạo chính xác cấu trúc sau tại thư mục gốc repo:

```text
jinsb-tweaks-repo/
├── SKILL.md                         # File hướng dẫn này
├── README.md                        # Giới thiệu, URL source, hướng dẫn cài đặt
├── .gitignore
├── source_template/                 # Thư mục nguồn chính (chứa metadata)
│   ├── source.json                  # Metadata gốc của source
│   ├── icon.png                     # Icon source (512x512 PNG)
│   └── tweaks/                      # ĐỂ TRỐNG - chỉ chứa .gitkeep
│       └── .gitkeep
├── tools/
│   └── make_source.py               # Script build đóng gói ra public/
├── public/                          # Output sau khi build (dùng để deploy)
│   └── .gitkeep
└── .github/
    └── workflows/
        └── deploy-pages.yml         # CI tự động build & deploy lên GitHub Pages