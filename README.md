# GKM Tính giá vốn

App chạy offline hoàn toàn trên trình duyệt (Chrome / Edge / Cốc Cốc), không cần cài đặt, không cần mạng.

## Cách chạy để kiểm tra
1. Giữ nguyên cả thư mục `gkm-tinh-gia-von` (gồm `index.html`, `app.js`, thư mục `lib`…).
2. Bấm đúp `index.html` để mở bằng Chrome hoặc Edge.
3. Dữ liệu (bảng giá, bộ nhựa, ảnh) lưu ngay trong trình duyệt trên máy đó. Lần sau mở lại vẫn còn.
   Lưu ý: luôn mở cùng một file `index.html` ở cùng chỗ, vì nếu chuyển thư mục đi nơi khác, trình duyệt coi đó là app mới. Đừng xóa dữ liệu duyệt web của trình duyệt, vì dữ liệu app nằm trong đó.

## Các bước dùng
1. **📦 Lấy bảng giá & tồn kho KiotViet** (nút cam trên cùng): app tự lấy giá vốn, giá bán, tên hàng và tồn kho mới nhất từ KiotViet, dùng chung cho cả hóa đơn và bộ nhựa. Không cần nhập tay bảng giá hóa đơn.
2. **🧾 Hóa đơn**: kéo thả file `ChiTietHoaDon_….xlsx`. File có nhiều sheet thì app tính theo **sheet đầu tiên** có cột Mã hàng và Số lượng; muốn tính sheet khác thì đổi ở ô **📑 Đang tính theo sheet** phía trên kết quả. App hiện giá vốn, giá bán (lấy từ hóa đơn, thiếu thì lấy theo bảng giá), tiền vốn, tiền bán và chênh lệch từng món và tổng. Cột **Tồn** cạnh SL là số tồn KiotViet hiện tại của từng món (hết hoặc âm kho thì tô đỏ, có ghi giờ lấy số liệu ở trên bảng); file Xuất Excel cũng có cột này. Sửa SL trong ô, ✕ để bớt, ô ➕ để thêm món. Khi đã thêm/bớt sẽ có khung vàng thông báo ở dưới, có nút khôi phục bản gốc. Muốn tạo đơn bằng tay: gõ tên hoặc mã vào ô **🔍 Tìm sản phẩm thêm vào đơn**, chọn món, nhập số lượng rồi bấm Thêm. Dòng trên cùng của tab ghi giá vốn KiotViet đang dùng cập nhật lúc nào.
3. **🏍️ Bộ nhựa**: nhập file bộ nhựa, rồi bấm **🔄 Cập nhật bảng giá vốn bộ nhựa** (bảng giá Honda, chỉ một bảng) ở đầu tab. Mã không có trên KiotViet được gắn nhãn tím **Chưa mở bán**.
   - Nút **🙈 Ẩn giá vốn**: chế độ cho khách xem, chỉ hiện giá bán.
   - Thanh **dòng xe** (SH Mode, Vision, Lead, Wave Alpha…) phía trên danh sách: bấm để lọc nhanh theo dòng xe.
   - Nút **🔍 Mã thay thế** cạnh nhãn *Chưa mở bán*: gợi ý các mã đang bán có phần đầu giống nhất, bấm *Chọn* để thay. Nếu mã cũ còn ở bộ nhựa khác (kể cả phiên khác), app hỏi *Thay tất cả* hay *Chỉ món này*. Chọn *Thay tất cả* thì app nhớ lại và tự thay cả khi nhập file bộ nhựa mới sau này.
   - Tồn kho lấy cùng lúc với nút **📦 Lấy bảng giá & tồn kho KiotViet**: cột *Tồn* cho từng món (hết hoặc thiếu thì tô đỏ). Cần cài chương trình **GKM Tồn kho** một lần trên mỗi máy: vào thư mục `tonkho`, bấm đúp `cai-dat.bat`. Địa chỉ cửa hàng (mặc định `ptxmgkk`), đăng nhập và đổi tài khoản KiotViet nằm ở **⚙️ Cài đặt**. Chương trình dùng cửa sổ Edge **riêng**, không đụng tới Chrome đang dùng, không lưu mật khẩu. Gỡ: bấm đúp `go-cai-dat.bat`.
   - Nút **🖨️ In phiếu nhặt hàng** và **🖼️ Ảnh phiếu nhặt (Zalo)**: danh sách mã để đi nhặt nhựa trong kho, không có giá (xem mục bên dưới).
   - Hóa đơn: món bán thấp hơn giá vốn tô cam, có nhãn *Bán lỗ* và bộ lọc *Chỉ món lỗ*.
   - Ô *Thêm sản phẩm*: gõ vài chữ của mã hoặc tên là ra gợi ý, dùng ↑ ↓ Enter để chọn.
4. **Tính giá bán**: mặc định là phép nhân (giá vốn × hệ số, vd 1,3), không làm tròn. Muốn đổi sang + − ÷ +% thì bấm vào dấu × để hiện các phép khác. Ảnh bộ nhựa lấy nguyên từ file bộ nhựa, không sửa trong app.

## Làm mới
Nút **🧹 Làm mới** góc trên: đưa mọi bộ nhựa đã sửa (mã thay thế, thêm / bớt món, số lượng) về bản gốc trong file, quên các mã thay thế đã nhớ, và xóa hóa đơn đang làm. Bảng giá vốn, các phiên bộ nhựa, ảnh xe và giá vốn tự điền tay được giữ nguyên.

## Cập nhật bản mới
Vào **⚙️ Cài đặt** → *Cập nhật app* → **Kiểm tra bản mới** (cần có mạng, dùng Chrome hoặc Edge). Nếu có bản mới, bấm **⚡ Cập nhật ngay**, chọn thư mục app (thư mục đang chứa `index.html`) và bấm *Cho phép* khi trình duyệt hỏi. App tự tải bản mới, ghi đè đúng chỗ và mở lại. Bảng giá, bộ nhựa, ảnh xe vẫn giữ nguyên.

## Mật khẩu hiện giá vốn
Vào **⚙️ Cài đặt** → *Mật khẩu hiện giá vốn*, gõ mỗi dòng một mật khẩu (dùng được nhiều mật khẩu, để trống là không cần). Khi đang ẩn giá vốn, bấm **👁 Hiện giá vốn** phải nhập đúng một mật khẩu. Tồn kho vẫn hiện khi ẩn giá vốn. Quên mật khẩu: ở ô nhập bấm *Quên mật khẩu?* để xem gợi ý, hoặc chọn thư mục app để xóa hết mật khẩu rồi đặt lại.

## Biểu tượng trên màn hình
Bấm đúp file `tao-bieu-tuong.bat` trong thư mục app. Màn hình Desktop sẽ có biểu tượng **GKM Tính giá vốn** (logo thẻ giá màu cam), từ sau bấm đúp vào đó để mở app.

## Gửi phiếu nhặt hàng qua Zalo
Trong chi tiết bộ nhựa, bấm **🖼️ Ảnh phiếu nhặt (Zalo)**. App tạo ảnh danh sách mã cần nhặt (mã hàng chữ to, tên, số lượng, tồn kho, không có giá) và chép sẵn: mở Zalo, bấm vào ô chat rồi nhấn `Ctrl+V`. Có nút *Chép mã dạng chữ* để gửi dạng tin nhắn, và *Tải ảnh* để lưu file.

## In phiếu nhặt hàng
Trong chi tiết bộ nhựa, bấm **🖨️ In phiếu nhặt hàng** để in danh sách mã đi nhặt nhựa trong kho: ô tích, mã hàng chữ to, tên, số lượng, tồn kho (nếu đã lấy) và cột ghi chú. Phiếu không có giá. Món thiếu hàng hoặc chưa mở bán được tô xám để dễ thấy.

## Bảng giá & tồn kho KiotViet (một nút)
Nút **📦 Lấy bảng giá & tồn kho KiotViet** (nút cam trên cùng, cạnh nút Làm mới) tự vào KiotViet xuất danh sách hàng hóa, rồi cùng lúc: cập nhật tồn kho, và **thay bảng giá vốn hóa đơn mặc định** bằng giá vốn, giá bán, tên hàng mới nhất. Không cần nhập tay bảng giá hóa đơn nữa. Anh chỉ tự nhập **bảng bộ nhựa** và **bảng giá Honda** (bảng giá vốn bộ nhựa).

Khi KiotViet hết hạn đăng nhập, chương trình **tự điền tài khoản đã lưu và bấm Đăng nhập** rồi lấy tồn kho luôn. Chỉ khi chưa lưu tài khoản hoặc KiotViet báo lỗi (sai mật khẩu, mã xác nhận…) thì cửa sổ Edge riêng mới hiện **giữa màn hình** để anh tự đăng nhập; xong cửa sổ **tự ẩn đi**. Tài khoản anh đăng nhập được lưu **mã hóa** bằng Windows trên máy đó (chỉ tài khoản Windows đó mở được); *Đổi tài khoản* trong ⚙️ Cài đặt sẽ xóa nó. Nếu ⚙️ Cài đặt báo GKM Tồn kho là *bản cũ*, bấm đúp `tonkho\cai-dat.bat` một lần để chạy bản mới.

Tên chi tiết trong bộ nhựa lấy theo tên hàng trên KiotViet; mã nào KiotViet không có mới dùng tên trong file bộ nhựa.

## Cập nhật bảng giá vốn bộ nhựa
App chỉ dùng **một** bảng giá vốn bộ nhựa (bảng giá Honda). Ở đầu tab Bộ nhựa bấm **🔄 Cập nhật bảng giá vốn bộ nhựa**, chọn file mới: bảng cũ được thay luôn và các bộ nhựa tính lại theo giá mới. Dòng bên dưới ghi bảng giá cập nhật lúc nào, từ file nào.

## Ghi chú cạnh mã bộ nhựa (ít dùng, tính 2 lần)
App lấy cột **Ghi chú** trong file bộ nhựa Honda và hiện ngay cạnh tên chi tiết:
- ⚠️ đỏ: mã ghi **ít dùng / ít bán / không bán**, nên gạt bỏ trừ khi khách cần.
- 🔀 vàng: mã **theo phiên bản xe** (SH 125 / SH 150, đĩa / cơ, CBS / ABS, có tem / không tem…). File thường liệt kê cả các loại nên cộng hết là tính tiền 2 lần.
- 🏷️ Có tem / Không tem: mã ghi “Có tem”, “Ko tem”, “0 tem”… (kể cả mã cùng vị trí không ghi tem, vd “Cánh trong phải” đi cặp “Cánh trong 0 tem phải”) được gom thành 2 loại. Bộ có cả hai loại thì khung cảnh báo có nút **Chỉ giữ loại này** cho Có tem và Không tem, giống chọn SH 125 / SH 150.
- ⧉ vàng: 2 mã cùng tên chi tiết và cùng 5 số đầu mã (cùng một chi tiết, khác màu / đời) trong một bộ. Cặp trái / phải không bị báo trùng.
- 📝 xanh: ghi chú khác (Cánh yếm phải, Gầm nằm…), chỉ để biết.
- ♻️ xanh nhạt: mã **dùng chung** (lấy từ cột Thay thế).

Ghi chú nằm ở cột riêng **Ghi chú** ngay sau Tên chi tiết, ghi y như trong file kèm lý do cảnh báo.

Mỗi mã có ghi chú có nút **🚫 Gạt bỏ** (không tính tiền, vẫn giữ trong danh sách) và **↩ Giữ lại**. Khung cảnh báo trên bảng có nút gạt hết mã ít dùng, **Chỉ giữ loại này** cho từng phiên bản xe, và **Giữ lại hết**. Mã đã gạt không vào phiếu nhặt hàng và được ghi là “Bớt” trong phần lưu ý. Bộ nhựa đã nhập từ trước: bấm **Chọn file gốc** ở đầu tab Bộ nhựa để lấy ghi chú, không cần nhập lại.

## Chép riêng ảnh xe
Trong chi tiết bộ nhựa, ngay dưới ảnh xe có nút **📋 Chép ảnh xe**: chép đúng ảnh đang xem (không kèm danh sách mã), mở Zalo bấm vào ô chat rồi nhấn `Ctrl+V` để gửi khách. Có nhiều ảnh thì bấm ảnh nhỏ để chọn trước.

## Chế độ máy nhân viên
Trên máy của nhân viên: vào **⚙️ Cài đặt** → *Máy nhân viên* → **👥 Bật chế độ máy nhân viên**, đặt mật khẩu quản lý và hệ số giá bán (mặc định 1,3). App hiện **mã khôi phục**: chụp lại, cất riêng.

- Khi khóa, nhân viên chỉ thấy tab **Bộ nhựa**: ảnh xe, mã, số lượng, **tồn kho**, **giá bán** (giá vốn × hệ số). Vẫn dùng được nút lấy tồn kho KiotViet, phiếu nhặt, chép ảnh xe. Không thấy giá vốn, không vào Hóa đơn, không sửa bảng giá hay bộ nhựa.
- Anh bấm **🔓 Quản lý** và nhập mật khẩu là dùng đủ chức năng. Bấm **🔒 Khóa** để khóa ngay; app cũng tự khóa sau 15 phút không dùng hoặc khi đóng app.
- Quên mật khẩu: ở ô nhập bấm *Quên mật khẩu?* rồi nhập mã khôi phục để đặt mật khẩu mới.
- Lưu ý: bảng giá vốn vẫn nằm trong máy nhân viên; mật khẩu chặn được người dùng bình thường nhưng không chặn được người rành máy tính tự mở dữ liệu trình duyệt.

## Nhận diện xe từ ảnh (📷)
Ở tab **🏍️ Bộ nhựa**, bấm **📷 Nhận diện xe từ ảnh** để đoán dòng xe và đời xe từ ảnh khách gửi.
1. Lần đầu bấm, app hỏi tải bộ nhận diện (khoảng 32 MB, cần mạng, chỉ tải 1 lần). Sau đó dùng không cần mạng, không tốn phí.
2. Đưa ảnh vào: trong Zalo chuột phải vào ảnh → **Sao chép**, rồi bấm **Ctrl+V** trong khung nhận diện. Hoặc kéo thả file ảnh, hoặc bấm vào khung để chọn ảnh.
3. App hiện dòng xe có khả năng nhất và **5 đời xe gần nhất** kèm ảnh mẫu. Bấm đời đúng: danh sách bộ nhựa lọc ra các bộ (các màu) của đời đó.
4. Trên thanh lọc: **✕ Bỏ lọc** để xem lại tất cả, **Xem cả dòng …** để xem mọi đời của dòng xe đó (khi chưa chắc đời), **↩ Chọn nhầm đời** để bỏ ảnh vừa lưu và nhận diện lại.
5. Không có đời nào đúng thì bấm **Không có đời nào đúng…** và chọn đời đúng trong danh sách (có cả các đời chỉ có trong bảng bộ nhựa, ví dụ SH Mode 2022).
- Mỗi lần anh chọn, app nhớ ảnh đó. Bấm **Xuất ảnh đã xác nhận** (dưới khung nhận diện) để lấy file zip gửi lại, dùng để huấn luyện bản nhận diện mới chính xác hơn.
- Ảnh chụp cả xe nhận tốt nhất. Ảnh cận một chỗ vỡ thì nên xem cả 5 gợi ý; khi app hiện "chưa chắc lắm" thì nên dùng **Xem cả dòng**.
- Ảnh HEIC của iPhone có thể không đọc được: mở ảnh trên Zalo, sao chép rồi dán lại.
- Khi có bản nhận diện mới, app tự tải ngầm phần thay đổi lúc mở (nếu có mạng), không làm gián đoạn công việc.

## Trang khách tự tra bộ nhựa (🌐)
Khách mở `bonhuahonda.giakhanhmotor.com`, nhập mã bí mật và tự xem giá bán **tổng** của bộ nhựa. Trang này đặt trên mạng nên tắt máy khách vẫn xem được.
- **Chỉ một máy chủ** được phát mã và đưa dữ liệu lên. Trên máy đó vào **⚙️ Cài đặt** → *Trang khách*, dán khóa kết nối rồi bấm **Kết nối máy chủ**. Các máy khác để trống, vẫn chạy như cũ.
- **Phát mã:** bấm **🌐 Trang khách** → **🎫 Phát mã mới** → **📋 Chép link và mã gửi khách**, dán vào Zalo. Mã dùng được 12 giờ, trên 1 điện thoại. Mỗi mã xem giá được tối đa **10 xe** khác nhau (sửa số được, hoặc tích **Không giới hạn** trước khi phát); mở lại xe đã xem hay gạt món không mất thêm lượt. Khách thấy số lượt đã dùng trên đầu trang. Đủ lượt là mã khóa: khách xem nốt xe cuối, thoát ra thì về màn hình nhập mã. Khách đổi điện thoại hoặc đổi trình duyệt thì bấm **🔁 Cho đổi máy**; muốn chặn thì bấm **Khóa mã**.
- **Khách gửi xe qua Zalo:** khách bấm Copy rồi dán, tin gồm tên xe dạng chữ, loại đã chọn và link có ảnh xe (link chỉ có tên và ảnh, không có giá). Sao chép cả tin rồi dán vào ô tìm ở tab Bộ nhựa là app mở đúng bộ đó.
- **Cập nhật giá:** đổi bảng giá vốn bộ nhựa hoặc nhập file bộ nhựa mới thì app tự đưa giá mới lên trang khách, tiến độ hiện trên nút **🌐 Trang khách**. Giá trung bình lệch hơn 20%, số bộ giảm nhiều, đổi hệ số hoặc có thêm bộ đang sửa thì app hỏi trước khi gửi. Đổi hệ số hoặc sửa riêng một bộ thì bấm **⬆️ Cập nhật trang khách**. Tắt tự cập nhật bằng ô tích trong cửa sổ này. Mất mạng giữa chừng thì khách vẫn xem bản cũ.
- **Lấy mã bằng Telegram:** tạo bot mới ở @BotFather, dán mã bot vào **⚙️ Cài đặt** → *Trang khách* → **Kết nối bot**. Thêm bot vào nhóm, đặt làm quản trị viên, gửi `/bnhd` rồi vào lại chỗ đó bấm **Cho phép**. Từ đó gửi `/bnhd` là bot trả tin nhắn có mã 6 số và nút copy; `/bnhd 20` cho xem 20 xe, `/bnhd 0` không giới hạn. Bot chạy cả khi máy chủ tắt. Không dùng chung bot của app đặt hàng.
- **Xem khách đã xem xe nào:** bấm **Đã xem …/… xe** ở từng mã. Tab **Mã đã hết hạn** giữ các mã trong 7 ngày qua, tab **Xe được xem nhiều** xếp theo số mã đã xem (tính từ bản 4.3).
- **Ảnh xe:** app tự đóng logo và số điện thoại Gia Khánh Motor vào chân ảnh gửi lên trang khách. Ảnh gốc trong máy không đổi.
- Khách chỉ gạt được món ít dùng, thùng đồ và món theo phiên bản (125 / 150, đĩa / cơ, có tem / không tem). Giá vốn, mã phụ tùng và giá từng món không được gửi lên trang.
