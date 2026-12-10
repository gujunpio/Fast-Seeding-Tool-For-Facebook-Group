# Fast-Seeding-Tool-For-Facebook-Group

**Trợ lý đăng tin tuyển dụng (Team WebApp)** — Ứng dụng WebApp Full-Stack giúp team tuyển dụng tạo biến thể nội dung bằng AI (Google Gemini / OpenRouter), kiểm soát chi phí theo từng khóa API riêng của mỗi thành viên và hỗ trợ đăng bài thủ công nhanh vào danh sách nhóm Facebook.

> **Nguyên tắc an toàn:** Ứng dụng **không** tự động hóa Facebook (không auto login, click, gõ phím hay cào dữ liệu). Người dùng tự dán (`Ctrl+V`) và đăng bài trong cửa sổ Facebook song song.

## Tính năng chính
- **Tài khoản Admin & Thành viên riêng (Per-Member API Key):**
  - Admin chọn nhà cung cấp AI (`Google Gemini` hoặc `OpenRouter`) và chốt model cố định cho toàn team.
  - Admin tạo tài khoản riêng cho từng nhân viên kèm **khóa API riêng** (mã hóa `AES-256-GCM` trên máy chủ) để tách bạch và kiểm soát chi phí AI trên từng người.
- **Soạn bài & Ghép tổ hợp biến thể (3 dải kéo ngang):**
  - Tách riêng 3 phần **Mở đầu (Hook)**, **Nội dung (Body)**, **CTA** — mỗi phần sinh biến thể độc lập bằng quy tắc định dạng riêng (`{part_rule}`), không chồng lấn nội dung.
  - Kéo ngang xem, duyệt xoay vòng, sửa trực tiếp và ghép tổ hợp nhanh.
- **Prompt cá nhân & Thuật toán thay từ sau AI:**
  - Mỗi tài khoản có trang **Prompt** và **Thư viện từ cần tránh** riêng (mặc định có sẵn 5 từ: `Thưởng`, `Lương`, `Thu Nhập`, `Hồ Sơ`, `Tiền`).
  - Thay thế chạy bằng thuật toán trực tiếp sau khi AI tạo xong (bảo toàn chữ HOA/thường tiếng Việt, không bị AI bỏ sót).
- **Đăng hôm nay (Cửa sổ song song & Sao chép giữ định dạng):**
  - Sao chép bài giữ nguyên H1, H2, Đậm, Nghiêng, gạch đầu dòng gọn gàng không cách dòng thừa.
  - Hỗ trợ sao chép ảnh đính kèm vào clipboard (`Ctrl+V` thẳng vào Facebook).
  - Tự mở nhóm Facebook ở cửa sổ song song tách riêng với WebApp.
- **Quản lý nhóm tối giản:** Dán hàng loạt link nhóm Facebook (mỗi dòng 1 link, tự lọc trùng và bỏ dòng trống).

## Yêu cầu & Cài đặt nhanh
- **Node.js 22.5+ / 24+** (sử dụng `node:sqlite` tích hợp sẵn, không cần cài database ngoài).

```bash
npm install
npm run build
npm start
```

Mở trình duyệt tại `http://localhost:3000`.
- Tài khoản Admin mặc định lần đầu: `admin` / `admin123` (khuyến nghị đổi ngay trong tab **Cài đặt** hoặc đặt biến môi trường `ADMIN_PASSWORD`).

## Chạy bằng Docker
```bash
docker build -t fast-seeding-webapp .
docker run -d -p 3000:3000 -v webapp_data:/app/.data -e ADMIN_PASSWORD=matkhaumanh fast-seeding-webapp
```

## Kiểm thử
```bash
npm run typecheck
npm test
```
