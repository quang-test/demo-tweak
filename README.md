# jinsb Tweaks Repo

Repository tweak **JavaScript + JSON** chuẩn **`34306/jinsb`** (iOS 27.x / `arm64e`).

- Không sử dụng Theos, Logos, `.deb` hay MobileSubstrate.
- Build ra thư mục tĩnh `public/` (`repo.json`, `packages/`, `icons/`) để host trên GitHub Pages.

## Tweaks

| Tweak | ID | Mô tả |
|---|---|---|
| **VisibleIsland** | `com.tweakdemo.visibleisland` | Port từ `ethxnn88/VisibleIsland`: chỉnh vị trí, scale, màu nền, độ trong suốt, viền Dynamic Island & đẩy banner thông báo xuống dưới. |

## Build

```bash
python tools/make_source.py source_template -o public
```

## Source URL (GitHub Pages)

Sau khi bật **GitHub Pages** (Source: **GitHub Actions**), thêm địa chỉ sau vào tab **Sources** trong `jinsb`:

```text
https://<username>.github.io/<repo-name>/repo.json
```

(Hoặc chỉ cần `https://<username>.github.io/<repo-name>/`, `jinsb` sẽ tự nối `repo.json`.)

## Ghi chú kỹ thuật
- Kiểm tra runtime trong `jinsb` bằng `Documents/rl_cmd.txt` (`inject cmd`):
  `js cls("SBSystemApertureWindow")._shortMethodDescription()`
- Mỗi hook trên main thread tốn ~1ms; tránh hook các class gọi quá dày như `SBFTouchPassThroughView`.
- Không truyền Objective-C block/closure từ JS vào SpringBoard.
- Luôn kiểm tra `null`/`undefined` và dùng `whenGone(...)` để SpringBoard tự khôi phục khi thoát `jinsb`.
