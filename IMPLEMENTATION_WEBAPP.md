# IMPLEMENTATION: Recruitment Post Assistant — Team WebApp Edition

## 1. Đề xuất kiến trúc WebApp cho Team Tuyển dụng

### Vì sao chuyển sang mô hình Full-Stack WebApp (1 Server tập trung)?
| Vấn đề ở bản Desktop cài từng máy | Giải pháp ở bản WebApp tập trung |
|---|---|
| Mỗi nhân viên phải cài `.exe`, tự lấy API Key, tự chọn model phức tạp | **Admin cài đặt 1 lần duy nhất** trên Server. Nhân viên chỉ mở link trình duyệt là dùng ngay |
| Lộ khóa API nếu phát cho nhiều nhân viên | **Khóa API nằm hoàn toàn trên Server** (mã hóa `AES-256-GCM`), trình duyệt nhân viên không bao giờ thấy khóa |
| Dữ liệu Prompt & Thư viện từ thay thế không đồng bộ giữa các máy | Admin sửa **Prompt** hoặc **Thư viện từ thay thế** 1 lần → áp dụng tức thì cho toàn bộ team |
| Khó triển khai | Chạy bằng 1 tiến trình Node.js duy nhất (kèm SQLite tích hợp sẵn trong Node 22.5+/24, không cần cài MySQL/Postgres), dùng được ngay qua mạng LAN văn phòng hoặc VPS/Docker/Railway/Render |

### Phân quyền tài khoản & Khóa API riêng cho từng thành viên
- **Đăng nhập thống nhất (Admin & Thành viên):**
  - Mọi người dùng đều đăng nhập bằng `Tên đăng nhập` + `Mật khẩu` tại màn hình Đăng nhập.
  - Tài khoản Admin mặc định khởi tạo lần đầu: `admin` / `admin123` (đổi được trong mục `Cài đặt` hoặc biến môi trường `ADMIN_PASSWORD`).
- **Admin (Quản trị viên):**
  - Cấu hình cố định **Nhà cung cấp AI** (`Google Gemini` hoặc `OpenRouter`), **Model AI dùng chung**, **Prompt chung**, và **Thư viện từ thay thế 2 cột**.
  - Có thêm tab **`Thành viên`** để tạo tài khoản riêng (`Tên hiển thị`, `Tên đăng nhập`, `Mật khẩu`) và **gắn riêng từng Khóa API cho mỗi thành viên** (hệ thống tự kiểm tra kết nối ngay khi lưu và mã hóa `AES-256-GCM` trên máy chủ; thành viên không thể xem khóa gốc).
  - Có thể cập nhật khóa API mới, đổi mật khẩu, tạm khóa/mở khóa hoặc xóa tài khoản thành viên bất cứ lúc nào.
- **Thành viên Team:**
  - Đăng nhập bằng tài khoản Admin cấp; dữ liệu chiến dịch và danh sách nhóm gắn riêng theo tài khoản đó (đăng nhập ở bất kỳ máy nào cũng giữ nguyên dữ liệu của mình).
  - Chỉ thấy **3 tab làm việc chính**: `Soạn bài`, `Đăng hôm nay`, `Nhóm`.
  - Mọi lượt gọi AI tạo biến thể của thành viên **bắt buộc dùng đúng Khóa API riêng của thành viên đó** (tuyệt đối không fallback sang khóa Admin), giúp Admin kiểm soát chi phí chính xác trên từng người thông qua dashboard nhà cung cấp AI.

## 2. Nguyên tắc an toàn tuyệt đối với Facebook (Giữ nguyên)
- **KHÔNG** tự động hóa Facebook (không auto login, click, gõ phím, cuộn, đăng bài hay cào dữ liệu).
- **KHÔNG** lưu mật khẩu, cookie hay token Facebook.
- Tương tác duy nhất với Facebook: người dùng chủ động bấm nút **Mở nhóm** để mở link nhóm trong tab trình duyệt mới (`target="_blank"`), rồi tự dán (`Ctrl+V`) nội dung bài viết.

## 3. Công nghệ (Stack)
- **Backend:** Node.js 24+, **Hono** (`@hono/node-server`), **SQLite tích hợp sẵn** (`node:sqlite` — không phụ thuộc C++ build tools khi deploy), **Zod** validation.
- **Bảo mật khóa API:** Mã hóa `AES-256-GCM` bằng khóa bí mật máy chủ (`APP_SECRET`, tự sinh vào `.data/server.key` nằm ngoài DB). Xác thực Admin qua phiên token `HMAC-SHA256` và mật khẩu băm `scrypt`.
- **Frontend:** React 19, TypeScript (strict), Vite 8, Tiptap (H1, H2, Đậm, Nghiêng, Danh sách), DOMPurify.
- **Kiểm thử:** Vitest (unit test cho core logic, clipboard formatter, group parser, AI adapters & API).

## 4. Thiết kế các màn hình đã giản lược tối đa

1. **`Soạn bài` (Thành viên & Admin)**
   - **Chiến dịch:** Chỉ gồm đặt tên chiến dịch, nút **Lưu chiến dịch** và chọn chuyển chiến dịch đã lưu (**bỏ nút xóa chiến dịch**).
   - **3 ô soạn thảo:** Mở đầu (Hook), Nội dung chính (Body), Kêu gọi hành động (CTA) — hỗ trợ H1, H2, Đậm, Nghiêng, Danh sách.
   - **Hiển thị biến thể theo 3 dải kéo ngang (Horizontal Scroll Carousels):**
     - Phần Mở đầu, Nội dung, CTA mỗi phần là 1 hàng các thẻ biến thể kéo ngang mượt mà (có nút `◀` `▶`).
     - Mỗi thẻ cho phép bấm **Chọn ghép**, **Duyệt xoay vòng**, **Sửa**, **Tạo lại** và hiển thị cảnh báo kiểm tra số liệu (lương, SĐT) nếu lệch bản gốc.
   - **Ghép tổ hợp trực tiếp:** Chọn 1 thẻ ở mỗi hàng để xem ngay bài ghép hoàn chỉnh + sao chép nhanh, hoặc bấm 1 nút tạo toàn bộ tổ hợp xoay vòng sang tab `Đăng hôm nay`.

2. **`Đăng hôm nay` (Thành viên & Admin)**
   - Mặc định lấy **Không giới hạn** số nhóm (toàn bộ nhóm trong danh sách, hoặc người thực hiện tự điền số lượng muốn đăng trong lượt đó nếu muốn).
   - Tự xoay vòng các tổ hợp biến thể đã chọn cho danh sách nhóm.
   - **Sửa triệt để định dạng Sao chép & xuống dòng:**
     - Không nhân đôi dòng trống giữa các câu (`<p>` chỉ xuống 1 dòng đơn, chỉ giữ dòng trống khi người dùng chủ động cách dòng).
     - Ghi đồng thời `ClipboardItem` gồm `text/html` chuẩn (giữ nguyên **H1, H2, Đậm, Nghiêng, Danh sách** trên khung đăng bài Facebook hỗ trợ định dạng) **VÀ** tùy chọn chuyển tiêu đề/chữ đậm sang **Unicode Đậm/Nghiêng** để ngay cả nhóm Facebook tắt HTML vẫn hiển thị chữ đậm/nghiêng rõ ràng.
   - Đính kèm ảnh (bấm để copy ảnh vào clipboard dán `Ctrl+V`) và bấm `Enter` (**Xong, nhóm tiếp theo**) để tự copy bài kế tiếp + mở nhóm kế tiếp.

3. **`Nhóm` (Thành viên & Admin)**
   - Giản lược tối đa: **Chỉ 1 ô dán danh sách link nhóm** (`https://www.facebook.com/groups/...`, mỗi dòng 1 link, tự bỏ dòng trống và lọc trùng).
   - Danh sách nhóm bên dưới chỉ hiển thị gọn STT + link nhóm + nút **Mở nhóm** chuyển tab nhanh + nút xóa dòng. Bỏ toàn bộ khu vực, đối tượng, ưu tiên, vai trò, cooldown, trạng thái.

4. **`Prompt` (Chỉ Admin)**
   - **1 khung sửa Prompt duy nhất** cho phép sửa trực tiếp + nút **Lưu Prompt** + nút **Khôi phục mặc định**.
   - **Thư viện từ thay thế 2 cột** (`Chữ gốc` | `Chữ thay thế`, ví dụ `Thưởng` → `T.h.ư.ở.n.g`) giữ nguyên, áp dụng chung cho toàn team.

5. **`Cài đặt` (Chỉ Admin)**
   - Chọn **Google (Gemini API)** hoặc **OpenRouter**.
   - Điền Khóa API ở ngay trên đầu → bấm **Lưu khóa API & Kết nối** (giữ nguyên khóa trên ô, tự kiểm tra kết nối và tự tải toàn bộ danh sách model kèm ô tìm kiếm).
   - Chọn model cố định cho toàn team.
   - **Số bài dự kiến mỗi ngày:** Mặc định để trống = **Không giới hạn** (người đăng tự quyết định; muốn giới hạn có thể điền số sau).
   - Đổi mật khẩu Admin.

*(Đã loại bỏ hoàn toàn phần Báo cáo và quản lý ứng viên theo yêu cầu).*
