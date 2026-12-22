# Megaku

Trên **YouTube**, Megaku thử tải track đang chọn hoặc track mặc định của video. Mở **Megaku CC** ở góc trên bên phải để đổi ngôn ngữ hoặc xem danh sách câu. Nếu YouTube chưa trả về tệp, bật CC gốc để Megaku nhận phụ đề khi trình phát tải chúng.

Trên **YouTube, Netflix và U-NEXT** (video.unext.jp), nếu chưa tải được cả track, bật CC gốc rồi dùng **Alt+Shift+M** khi câu đang hiện để ghi một câu. Megaku đọc chữ từ trình phát hoặc track văn bản đang bật của trình duyệt. Nếu không nhận được chữ, hãy mở **CC** và nạp SRT, VTT hoặc TTML. Cần tệp có mốc thời gian để xem danh sách câu, phân tích cả tập và ghi nhiều câu. Nội dung được bảo vệ có thể cho ảnh đen hoặc âm thanh im lặng.

Chrome extension để đọc phụ đề Prime Video, đánh dấu từ vựng và ghi âm thanh, ảnh cùng câu thoại vào bộ thẻ Anki đã có. Có thể ghi một câu hoặc gom tối đa 10 câu phụ đề vào một ghi chú. Nạp trực tiếp thư mục mã nguồn bằng **Load unpacked**.

**Megaku biết từ nào đang được rê chuột bằng cách tách câu phụ đề trước.** Khi cài đặt ngôn ngữ là tiếng Nhật, Megaku lấy ranh giới từ và dạng từ điển từ Yomitan API, rồi đặt mỗi từ vào một phần tử riêng trên trang. Lúc bấm phím tắt, Megaku lấy từ đã gắn với phần tử dưới con trỏ. [Luồng nhận diện từ và xử lý phím tắt](#megaku-nhận-diện-từ-tiếng-nhật-như-thế-nào)

## Cấu trúc thư mục

| Đường dẫn | Phụ trách |
| --- | --- |
| `manifest.json` | Điểm nạp extension và khai báo quyền của Chrome |
| `src/background/` | Tải phụ đề, gọi Yomitan API, cập nhật kho từ, ghi JSON, điều phối bản nháp và gửi thẻ |
| `src/prime-video/` | Nạp tệp phụ đề, đồng bộ với video và tô trạng thái từ vựng |
| `src/recorder/` | Trang chạy nền để chụp ảnh, ghi âm từ tab và ghi tệp JSON từ vựng |
| `src/options/` | Trang cài đặt Anki, kho từ vựng, phụ đề đang phát và bản nháp |
| `src/shared/` | Cấu hình mặc định và xử lý dữ liệu từ vựng, phụ đề, thẻ |
| `localstorage/` | Tệp từ vựng asbplayer ban đầu và cấu hình phụ đề mặc định |

## Cài đặt

1. Mở `chrome://extensions` trong Chrome 116 trở lên, bật **Developer mode**, chọn **Load unpacked** và trỏ đến thư mục `Megaku`.
2. Mở Anki Desktop. Nếu chưa có [AnkiConnect](https://ankiweb.net/shared/info/2055492159), vào **Tools → Add-ons → Get Add-ons**, nhập `2055492159` rồi khởi động lại Anki.
3. Bấm chuột phải vào biểu tượng Megaku → **Options**. Bấm **Kết nối Anki**, chọn bộ thẻ, loại ghi chú và trường tương ứng, sau đó bấm **Lưu cài đặt**. Nếu Anki hiện hộp thoại cấp quyền, xác nhận ở Anki. Nếu dùng bản AnkiConnect cũ và gặp HTTP 403, thêm đúng origin `chrome-extension://<ID>` của Megaku vào `webCorsOriginList` trong cài đặt add-on rồi khởi động lại Anki.
4. Để đánh dấu từ tiếng Nhật, cài từ điển Nhật trong Yomitan, cài thành phần Yomitan API và bật **Enable Yomitan API** trong Yomitan. Dùng nút **Test** của Yomitan để kiểm tra kết nối. Trong Megaku, chọn **Ngôn ngữ phụ đề → Tiếng Nhật**. [Hướng dẫn cài Yomitan API](https://github.com/yomidevs/yomitan-api#installation)

Trong **Cài đặt**, Megaku gửi thẻ qua AnkiConnect vào bộ thẻ và note type đã lưu. Với loại **Basic**, chọn `Front` cho câu và `Back` cho nguồn, âm thanh và ảnh. Với note type Migaku, kiểm tra các trường `Sentence`, `Target Word`, `Sentence Audio` và trường ảnh nếu có. Để trống lựa chọn **Ảnh** thì ảnh sẽ dùng chung trường **Âm thanh**. Danh sách từ đã biết của Megaku được lưu trên trình duyệt.

Với note type đang có các trường `Sentence`, `Word`, `Audio`, `Image` và `Source`, có thể chọn như sau.

| Cài đặt Megaku | Trường Anki |
| --- | --- |
| Câu phụ đề | `Sentence` |
| Từ cần học | `Word` |
| Âm thanh | `Audio` |
| Ảnh | `Image` |
| Nguồn và thời điểm | `Source`, hoặc Bỏ qua |

Chọn đúng bộ thẻ và loại ghi chú đã có, rồi bấm **Lưu cài đặt**. Trường **Nguồn và thời điểm** chứa liên kết tới trang phim, tiêu đề và mốc bắt đầu đoạn ghi. Megaku tạo ghi chú mới mỗi lần gửi. Các trường như `Definition`, `Hint`, `CreatedAt` và `URL` riêng sẽ để trống nếu chưa được gán vào một vai trò trong bảng trên.

Mở `chrome://extensions/shortcuts` để kiểm tra hoặc gán lại **Ctrl+Shift+F** và **Alt+Shift+M** nếu Chrome chưa nhận phím hoặc phím bị trùng.

## Phím tắt

| Thao tác | Phím hoặc nút |
| --- | --- |
| Bắt đầu ghi đoạn thoại, bấm lại để chốt | `Ctrl+Shift+F` |
| Ghi một câu | `Alt+Shift+M` hoặc biểu tượng Megaku |
| Đang học | `Ctrl+Z`, khi rê chuột lên từ |
| Đã học | `Ctrl+X`, khi rê chuột lên từ |
| Nhớ vĩnh viễn | `Ctrl+C`, khi rê chuột lên từ |
| Địa danh, tên riêng | `Ctrl+V`, khi rê chuột lên từ |

## Hiện từ chưa biết trên mặt sau thẻ Anki

Thêm trường `UnknownWords` vào loại ghi chú trước khi dùng mẫu [mặt sau](anki/back.html). Không gán trường này cho mục khác trong cài đặt Megaku. Tải lại tiện ích và trang Prime Video sau khi cập nhật mã.

Khi ghi câu hoặc đoạn thoại tiếng Nhật, Megaku tự điền các từ Yomitan nhận diện có trạng thái `new`, mỗi từ một lần. Megaku tra `/termEntries` để lấy cách đọc, tên từ điển và nghĩa. Nếu không tra được nghĩa, thẻ vẫn giữ từ đó. Mở **未習語** dưới **ヒント** để xem danh sách. Mục này ẩn khi trường trống. Thẻ cũ không tự cập nhật.

## Ghi đoạn thoại vào Anki

1. Mở tập phim, chờ Megaku nạp track phụ đề. Để ghi từ tiếng Nhật, bật Yomitan API và chọn **Ngôn ngữ phụ đề → Tiếng Nhật**.
2. Bấm **Ctrl+Shift+F** khi đang nghe câu đầu muốn lấy. Megaku tua về đầu câu đang phát, chụp một ảnh rồi ghi âm. Nếu bấm giữa hai câu, đoạn ghi bắt đầu ở câu kế tiếp. Biểu tượng Megaku hiện **REC** khi chuẩn bị và ghi.
3. Bấm lại **Ctrl+Shift+F** trong câu cuối muốn lấy. Megaku ghi đến cuối câu đó rồi tự gửi sang Anki. Ví dụ, muốn lấy ba câu thì bấm lần đầu trong câu thứ nhất và bấm lần hai trong câu thứ ba.
4. Nếu để chạy, Megaku tự chốt sau tối đa 10 mục câu liên tiếp của track phụ đề, hoặc khi video kết thúc. Giới hạn này tính theo mục trong tệp phụ đề. Độ dài âm thanh phụ thuộc thời lượng thoại và tốc độ phát.

Mỗi lần ghi tạo một ghi chú với các trường đã cấu hình.

| Nội dung | Cách điền |
| --- | --- |
| Câu phụ đề | Các câu thuộc đoạn ghi, theo thứ tự phát, xuống dòng giữa các câu |
| Từ cần học | Các từ **Chưa gặp** và **Đang học**, bỏ trùng và xuống dòng giữa các từ. Với tiếng Nhật, ưu tiên dạng từ điển khi có |
| Âm thanh | Đoạn âm thanh WebM từ tab phim |
| Ảnh | Một ảnh JPEG chụp vùng phim ở đầu đoạn |
| Nguồn và thời điểm | Trang phim, tiêu đề và thời điểm bắt đầu |

Văn bản lấy từ track phụ đề đã nạp. Track và **Độ trễ** cần khớp với lời thoại. Những tiếng nói không có trong track sẽ thiếu trong trường câu phụ đề.

Phím **Ctrl+Shift+F** luôn yêu cầu âm thanh và ảnh, kể cả khi **Chế độ ghi** đang là **Chỉ phụ đề**. Chọn trường **Từ cần học** để nhận danh sách từ. Nếu thiếu ảnh, âm thanh, cấu hình trường hoặc kết nối Anki, Megaku giữ bản nháp cùng phần dữ liệu đã lấy được. Mở **Bản nháp** để kiểm tra, sửa và gửi lại. Khi ghi, để video tiếp tục phát. Tua phim, tạm dừng hoặc thay track có thể làm đoạn ghi dừng và báo lỗi.

## Ghi một câu

1. Mở tập phim trên `primevideo.com`, Amazon Nhật hoặc Amazon Mỹ. Megaku tự tải tệp phụ đề khi tập bắt đầu. Ghim biểu tượng Megaku để dễ bấm khi câu hiện.
2. Bấm biểu tượng Megaku hoặc `Alt+Shift+M` lúc câu đang hiện hoặc ngay sau khi câu biến mất. Megaku dùng mốc trong tệp phụ đề để chụp một ảnh tĩnh rồi phát lại đoạn câu và ghi âm tối đa 12 giây. Thẻ Anki chứa câu phụ đề, nguồn, thời điểm, ảnh JPEG và âm thanh WebM.
3. Nếu Anki đang tắt hoặc chưa đọc được câu, mở **Bản nháp** để xem ảnh, nghe âm thanh, hoặc sửa câu và gửi lại. Với luồng ghi một câu, nếu Chrome từ chối cung cấp ảnh hoặc âm thanh, Megaku vẫn thử gửi câu phụ đề cùng phần đã ghi được. Chế độ **Chỉ phụ đề** bỏ qua chụp ảnh và ghi âm cho thao tác này.

Prime hoặc trình duyệt có thể cung cấp âm thanh im lặng hay ảnh đen khi nội dung được bảo vệ. Kiểm tra thẻ sau khi ghi lần đầu trên máy đang dùng.

## Nạp tệp phụ đề

Khi mở tập, Megaku lấy tệp phụ đề từ dữ liệu phát của Prime theo ngôn ngữ trong **Cài đặt**. Lớp chữ trên phim và mục **Phụ đề** trong Megaku dùng chung mốc thời gian của tệp. Mở **CC** để chọn track Prime khác hoặc nạp tệp SRT, VTT hay TTML/DFXP từ máy. Mở **Danh sách câu phụ đề** để xem cả tệp và bấm vào câu muốn tua tới.

Trong **CC**, bấm **Mở Từ vựng** để chuyển sang kho từ của Megaku. **Phụ đề đang phát** mở trang danh sách câu. **Từ chưa gặp trong tập** mở bảng nổi ngay trên trang phim, có nút **Đóng**.

Trang **Phụ đề đang phát** tô sáng câu theo mốc phát hiện tại. Bật **Tự cuộn theo phim** để danh sách cuộn theo câu, hoặc tắt để đọc các câu khác. Bấm một câu trong danh sách để tua phim tới câu đó và bật lại tự cuộn. Khi chỉ thay đổi trạng thái từ, Megaku cập nhật màu trên chữ đang hiển thị và giữ các phần tử đang dùng.

Trong bảng **CC**, chọn **Vị trí phụ đề** để đặt chữ ở mép trên hoặc mép dưới khung phim, hay đưa vào bảng nổi góc phải. Đóng bảng khi dùng chế độ **Trong bảng CC** sẽ trả về phụ đề Prime. Chọn **Ẩn Megaku, dùng phụ đề Prime** để tắt lớp chữ của Megaku.

Kéo nút **⠿** cạnh câu phụ đề để đặt chữ ở vị trí bất kỳ trong khung phim. Megaku lưu vị trí cho lần xem sau. Với Yomitan đã cài từ điển, giữ phím quét của Yomitan (mặc định là **Shift**) và rê chuột trực tiếp lên chữ phụ đề trên trang Prime.

Mở **Giao diện phụ đề** để chỉnh cỡ chữ, font, màu chữ, màu nền và độ đậm nền trên phim. Giá trị mặc định nằm trong `localstorage/megaku-defaults-all.json`. Megaku lưu chỉnh sửa trong Chrome. **Danh sách câu phụ đề** dùng cùng màu gạch chân với phụ đề đang phát. Sau khi nạp tệp, bấm **Xuất SRT** để tải toàn bộ phụ đề với độ trễ đã chỉnh. SRT chứa văn bản và mốc thời gian, còn màu từ vựng hiển thị trong Megaku.

Để thay tệp đang dùng, mở **CC → Nạp tệp phụ đề**. Với tệp có mốc lệch sẵn, chỉnh **Độ trễ**. Giá trị dương làm phụ đề xuất hiện muộn hơn.

## Nhập từ vựng và gạch chân phụ đề

Megaku nạp kho ban đầu từ tệp asbplayer đi kèm. Trong **Từ vựng**, nhập tệp JSON UTF-8 cùng định dạng. Megaku cập nhật mục trùng `profile` và `token`, đồng thời lưu mục mới.

Rê chuột lên một từ trong phụ đề Megaku hoặc danh sách câu của bảng **CC**, rồi bấm phím tắt để lưu trạng thái ngay vào kho. Luồng gửi Anki dùng để tạo thẻ với từ mục tiêu, câu thoại, âm thanh và ảnh chụp.

| Phím tắt | Trạng thái |
| --- | --- |
| `Ctrl+Z` | Đang học |
| `Ctrl+X` | Đã học |
| `Ctrl+C` | Nhớ vĩnh viễn |
| `Ctrl+V` | Địa danh, tên riêng |

Khi đánh dấu từ trên phim, bạn có thể xem trạng thái qua màu gạch chân. Megaku ghi thời điểm UTC, từ, trạng thái và kết quả lưu của 200 lần đánh dấu gần nhất vào `localstorage/megaku-vocabulary.log`. Khi thiếu quyền ghi thư mục, Megaku giữ nhật ký trong Chrome và ghi ra file khi đồng bộ lại sau khi được cấp quyền. Thao tác đánh dấu từ chạy âm thầm. Thông báo kết quả gửi Anki vẫn hiện sau khi ghi câu hoặc đoạn thoại.

Trong **Từ vựng → Chọn thư mục localstorage**, chọn `C:\Users\Vanni\Desktop\source\Megaku\localstorage` và cấp quyền ghi. Megaku dùng file từ vựng theo ngày gần nhất làm nguồn, kể cả mẫu tên cũ `megaku-YYYYMMDD.json`. Khi bạn thêm từ hoặc thay đổi dữ liệu từ vựng lần đầu trong một ngày mới, Megaku tạo `megaku-YYYYMMDD.json` với ngày thao tác và giữ file trước đó làm bản sao.

Megaku thử ghi JSON ngay khi thêm từ, đổi trạng thái hoặc nhập từ vựng, nếu đã có quyền truy cập thư mục. Megaku cũng đọc lại JSON khi mở Chrome, khi nạp tiện ích, khi khởi tạo tab phim hoặc trang Options và theo lịch mỗi 5 phút khi Chrome đang chạy. Lịch định kỳ đọc lại JSON và xử lý thao tác đang chờ. Bạn có thể sửa trực tiếp file gần nhất. Các lần thay đổi trong cùng ngày được ghi vào file của ngày đó.

Khi Chrome thiếu quyền ghi hoặc JSON có lỗi, Megaku giữ các thao tác chưa ghi trong Chrome để áp dụng lại lên bản đọc được tiếp theo. Bấm **Cấp lại quyền ghi** để đồng bộ ngay. Chọn cho phép mỗi lần truy cập nếu Chrome hiện tùy chọn này. **Xuất JSON kiểu asbplayer** ghi một bản riêng tên `megaku-word.json` trong cùng thư mục.

Với phụ đề tiếng Nhật, Megaku dùng Yomitan API tại `http://127.0.0.1:19633` để phân tích phụ đề bằng từ điển Yomitan và đối chiếu dạng chữ, dạng gốc với kho đã nhập. Bật API trong Yomitan, sau đó nạp tệp phụ đề. Các ngôn ngữ khác dùng bộ tách từ của trình duyệt. [Yomitan API](https://github.com/yomidevs/yomitan-api)

Sau khi tải track phụ đề, **Mới trong kho** hiển thị số dạng từ chưa gặp trên tổng số dạng từ khác nhau trong track của tập đang mở. Megaku tính cả từ có trạng thái chưa gặp và từ chưa có trong kho. Chọn một dòng trạng thái để xem và tìm trong danh sách từ tương ứng. Các dòng **Đang học**, **Đã học**, **Nhớ vĩnh viễn** và **Địa danh, tên riêng** lấy từ kho đã lưu.

```json
[
  { "profile": "Default", "token": "猫", "status": 2, "lemmas": ["猫", "ねこ"] },
  { "profile": "Default", "token": "映画", "status": 0, "lemmas": ["映画"], "states": [0] }
]
```

| Trạng thái trong Megaku | Gạch chân | Mã JSON |
| --- | --- | --- |
| Chưa gặp | Đỏ | `status: 0` hoặc `status: 1` khi nhập |
| Đang học | Vàng | `status: 2` |
| Đã học | Xanh | Nhận `status: 3` và `status: 4` khi nhập. Phím tắt ghi `status: 4` |
| Nhớ vĩnh viễn | Không gạch | `status: 5` |
| Địa danh, tên riêng | Xanh xám nhạt | Phím tắt ghi `status: 0` và thêm cờ `0` vào `states`. Cờ này được ưu tiên khi đọc |

Có thể bật/tắt **Gạch chân từ vựng** trong bảng phụ đề của tab đang xem. [Mã trạng thái của asbplayer](https://github.com/asbplayer/asbplayer/blob/main/common/settings/settings-dictionary.ts#L89-L104)

## Megaku nhận diện từ tiếng Nhật như thế nào

### Chọn ngôn ngữ và tách câu thành từ

1. Megaku lấy ngôn ngữ từ **Cài đặt → Ngôn ngữ phụ đề**, mặc định là `ja`. Mã có phần ngôn ngữ là `ja`, như `ja-JP`, dùng luồng Yomitan. Cài đặt này quyết định cách phân tích toàn bộ track, kể cả khi bạn chọn track khác hoặc nạp tệp thủ công trong bảng **CC**. Đổi track thủ công chỉ chọn nguồn chữ và mốc thời gian, nên hãy đặt ngôn ngữ phù hợp với nội dung track.
2. Khi nạp track tiếng Nhật, Megaku lấy các **câu phụ đề khác nhau theo nội dung chữ** và gửi từng nhóm tối đa 40 câu tới `POST http://127.0.0.1:19633/tokenize`. Yêu cầu dùng `parser: "scanning-parser"` và `scanLength: 10`. Yomitan dựa trên từ điển đã cài để trả các đoạn đã tách và các mục từ điển tương ứng (`headwords`). Vì tiếng Nhật thường viết liền, ranh giới từ đến từ kết quả phân tích này. [API `/tokenize` của Yomitan](https://github.com/yomidevs/yomitan-api/blob/master/docs/api_paths/tokenize.md)
3. Megaku lưu kết quả theo nguyên văn mỗi câu trong bộ nhớ của tab. Khi đổi trạng thái học, Megaku dùng lại kết quả tách câu và tính lại màu từ theo kho hiện tại. Khi đổi track hoặc đổi ngôn ngữ phân tích, Megaku tạo kết quả mới và bỏ phản hồi còn dang dở của lần phân tích trước.
4. Với ngôn ngữ khác, Megaku dùng `Intl.Segmenter` của trình duyệt theo ngôn ngữ đã chọn. Một đoạn được coi là từ khi bộ tách đánh dấu `isWordLike` và đoạn chứa ít nhất một chữ cái Unicode. Megaku cũng có thể gộp các đoạn liền nhau thành một cụm từ có sẵn trong kho, như `New York`. [Tài liệu `Intl.Segmenter`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/Segmenter)

Phím quét của Yomitan, thường là **Shift**, mở cửa sổ tra nghĩa của Yomitan. Megaku gọi API từ lúc nạp track để chuẩn bị sẵn các từ. Khi đánh dấu bằng `Ctrl+Z/X/C/V`, hãy thả **Shift** và đặt con trỏ trên chữ phụ đề Megaku hoặc chữ trong **Danh sách câu phụ đề** của bảng **CC**.

### Đối chiếu dạng trên màn hình với kho từ

- **Dạng xuất hiện** (`surface`) là đoạn chữ bạn thấy trong câu, ví dụ `食べた`. **Dạng gốc** (`lemma`) là mục từ điển mà Yomitan có thể trả về, ví dụ `食べる`. Megaku chỉ lấy `term` làm ứng viên dạng gốc khi nguồn khớp trong kết quả có `matchSource: "term"`. Nếu có nhiều ứng viên, Megaku ưu tiên ứng viên đầu tiên đã có trong kho, rồi mới dùng ứng viên đầu tiên Yomitan trả về.
- Khi tô trạng thái, Megaku tra dạng xuất hiện trước, rồi thử các dạng gốc. Nó chuẩn hóa khóa tra cứu bằng Unicode NFKC, bỏ khoảng trắng ở hai đầu và chuyển chữ hoa về chữ thường. Ví dụ `３Ｄ` và `3D` tra vào cùng một khóa. File JSON vẫn chứa cách viết của mục đã lưu. Một mục `token` tường minh được ưu tiên nếu dạng đó cũng nằm trong `lemmas` của mục khác. [Tài liệu chuẩn hóa Unicode](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String/normalize)
- Một đoạn có mục từ điển nhưng kho chưa có trạng thái tương ứng được đánh dấu **Chưa gặp**. Đây là trạng thái dựa trên dữ liệu đã lưu, nên bạn có thể đánh dấu ngay một từ mình đã biết. Một đoạn mà Yomitan chưa phân tích hoặc chưa trả mục từ điển hiện dưới dạng văn bản thường.
- Bộ đếm của tập gộp các lần lặp của cùng một **dạng xuất hiện** theo khóa đã chuẩn hóa. Hai dạng chia của cùng động từ có thể được đếm riêng, dù cả hai lấy trạng thái từ cùng một dạng gốc. Danh sách theo trạng thái trên trang **Từ vựng** tra từ chỉ mục của toàn bộ kho đã lưu.

### Xác định từ khi bấm phím

1. Khi hiển thị phụ đề, Megaku bọc mỗi đoạn đã được nhận diện trong một thẻ `<span>`. Một `WeakMap` gắn phần tử DOM đó với dữ liệu `{ surface, lemma }`. Tùy chọn **Gạch chân từ vựng** điều khiển màu hiển thị, nên tắt gạch chân vẫn có thể đánh dấu.
2. Megaku lưu tọa độ con trỏ. Khi bạn bấm phím tắt, nó dùng `elementFromPoint()` để tìm phần tử hiện nằm dưới tọa độ đó. Nếu chữ ở trong bảng **CC**, nó tìm tiếp bên trong Shadow DOM của bảng. Cách này lấy từ đang hiển thị tại thời điểm bấm, kể cả khi câu vừa đổi và chuột đứng yên.
3. Chỉ phần tử đã được gắn dữ liệu từ mới kích hoạt phím tắt. Ô nhập liệu, vùng đang dùng bộ gõ và các tổ hợp có thêm `Shift`, `Alt` hoặc `Meta` được bỏ qua. Giữ phím sẽ chỉ lưu một lần. Chữ trong cửa sổ tra nghĩa của Yomitan hoặc danh sách thống kê ở trang **Từ vựng** nằm ngoài phạm vi phím tắt.
4. Megaku gửi dạng xuất hiện, dạng gốc nếu có và trạng thái mới đến service worker qua thông điệp `set-vocabulary-status`. Worker tìm mục đã lưu theo thứ tự **`token` khớp dạng xuất hiện → `lemmas` chứa dạng xuất hiện → `token` khớp dạng gốc**. Nếu chưa có mục, worker tạo một mục thuộc profile `Default`, dùng dạng gốc nếu có và thêm dạng xuất hiện vào `lemmas`.

Ví dụ, nếu Yomitan nhận `食べた` và trả `食べる` làm dạng gốc, rê chuột trên `食べた` rồi bấm `Ctrl+Z` có thể tạo mục dưới đây khi kho chưa có cả hai dạng. Khi bạn bấm `Ctrl+X` trên cùng từ, Megaku đổi trạng thái của mục đó sang `4`. Bấm `Ctrl+V` ghi cờ địa danh, tên riêng, còn chọn một trạng thái học sẽ gỡ cờ này.

```json
{
  "profile": "Default",
  "token": "食べる",
  "status": 2,
  "lemmas": ["食べる", "食べた"]
}
```

Mã nguồn của luồng này nằm ở [`src/prime-video/content.js`](src/prime-video/content.js), [`src/shared/vocabulary.js`](src/shared/vocabulary.js) và [`src/background/worker.js`](src/background/worker.js).

### Khi rê chuột nhưng phím tắt chưa đánh dấu được

| Hiện tượng | Kiểm tra |
| --- | --- |
| Bảng **CC** báo đang phân tích hoặc không kết nối được Yomitan | Bật Yomitan API, thử **Test** trong Yomitan, rồi nạp lại track để Megaku phân tích lại |
| Đã chọn track tiếng Nhật trong **CC** nhưng từ bị tách khác dự kiến | Đặt **Ngôn ngữ phụ đề** trong **Cài đặt** thành **Tiếng Nhật**. Chọn track trong **CC** chỉ thay tệp đang phát |
| Chữ hiện lên nhưng một đoạn không bắt phím | Rê trên chữ của Megaku, thả **Shift** và thử ở một từ có mục trong từ điển. Khi nhiều câu phụ đề chồng thời gian, Megaku có thể ghép chúng thành một chuỗi khác khóa đã phân tích. Có thể thử trên từng câu trong **Danh sách câu phụ đề** của bảng **CC** |
| Từ đã đổi màu nhưng file JSON chưa cập nhật | Vào **Từ vựng → Chọn thư mục localstorage** hoặc bấm **Cấp lại quyền ghi** để đồng bộ file hiện tại |
| Không thấy CC hoặc thiếu nút sau khi cập nhật mã | Bấm **Reload** cho Megaku trong `chrome://extensions`, rồi tải lại tab phim. CC hiện khi Megaku nhận được video đang mở |
| `Ctrl+Shift+F` chưa hoạt động | Kiểm tra gán phím ở `chrome://extensions/shortcuts`, mở tab phim và nạp track phụ đề |
| Đoạn thoại nằm trong Bản nháp | Kiểm tra thông báo lỗi, các trường Anki, kết nối AnkiConnect và Yomitan API nếu dùng tiếng Nhật |

## Luồng hệ thống

```mermaid
flowchart LR
  Track["Track Prime hoặc tệp phụ đề"] --> Cues["Câu phụ đề có mốc thời gian"]
  Cues --> Parser["Yomitan API hoặc Intl.Segmenter"]
  Parser --> Words["Từ trên phụ đề Megaku"]
  Words -->|"Ctrl+Z/X/C/V"| Store["Kho từ trên Chrome"]
  Store -->|"Ghi thay đổi"| JSON["JSON theo ngày trong localstorage"]
  JSON -->|"Đọc lại định kỳ"| Store
  Store -->|"Tra trạng thái từ"| Words
  Cues -->|"Ghi câu"| Draft["Bản nháp"]
  Store -->|"Chọn từ mục tiêu"| Draft
  Draft --> Anki["Anki Desktop"]
```

### Nguồn phụ đề và đồng hồ phát

- Script `playback-metadata.js` chạy trong ngữ cảnh trang Prime để lấy danh sách track từ phản hồi phát video mà Prime đang dùng. `track-picker.js` nhận metadata, ưu tiên mã ngôn ngữ trùng hoàn toàn rồi đến cùng mã gốc. Service worker tải tệp từ các máy chủ phụ đề được khai báo. Tệp nạp thủ công đi thẳng vào bộ đọc phụ đề trong tab.
- `subtitles.js` chuyển SRT, WebVTT và TTML/DFXP thành danh sách `{ start, end, text }` theo giây. Megaku dùng `video.currentTime` để chọn câu, với một text track ẩn báo khi video đi qua mốc phụ đề. Độ trễ dương dời cả mốc bắt đầu và kết thúc về sau. Nút **Xuất SRT** cũng dùng độ trễ đó.
- Mỗi phiên track có mã phiên bản để trang **Phụ đề** biết khi nào cần tải lại danh sách. Khi đổi tập, nguồn video hoặc track, Megaku gỡ trạng thái cũ và bỏ kết quả tải của yêu cầu đã hết hiệu lực. Lớp chữ trên phim nằm trong DOM để Yomitan có thể tra chữ trực tiếp. Cỡ chữ, font, màu và vị trí được nạp từ tệp mặc định khi cần, rồi lưu lựa chọn người dùng trong Chrome. [Mã nguồn phụ đề](src/prime-video/) · [Cấu hình mặc định](localstorage/megaku-defaults-all.json)

### Kho đang dùng và file JSON theo ngày

| Nơi lưu | Dữ liệu và vai trò |
| --- | --- |
| `localstorage/megaku-YYYYMMDD.json` | Nguồn từ vựng chính theo mẫu asbplayer. Megaku đọc file có ngày gần nhất và tạo file ngày mới khi có thay đổi |
| `chrome.storage.local` → `vocabularyRows` và `vocabulary` | Bản đệm của danh sách và chỉ mục đã chuẩn hóa, dùng để tra trạng thái nhanh |
| `chrome.storage.local` → `vocabularyPending` | Các thao tác đang chờ ghi ra JSON, giữ lại khi file hoặc quyền ghi tạm thời gặp lỗi |
| `localstorage/megaku-vocabulary.log` | Nhật ký của tối đa 200 lần đánh dấu từ gần nhất |
| `chrome.storage.local` → `vocabularyLog`, `vocabularyLogPending` | Bản nhật ký trong Chrome và cờ chờ ghi ra thư mục |
| IndexedDB → `megaku-backup` | Quyền truy cập thư mục do bạn chọn, được lưu dưới dạng directory handle |
| `chrome.storage.local` → `settings`, `captionStyle`, `captionPlacement`, `captionPosition`, `draft:<id>` | Cấu hình gửi Anki, giao diện phụ đề và bản nháp |

Khi đọc lần đầu từ file gốc `megaku-20261209.json`, Megaku giữ các mục chỉ có trong kho Chrome cũ để bổ sung vào lần ghi kế tiếp. Với các mục trùng, trạng thái ban đầu lấy từ file trên đĩa. Các lần nhập JSON kiểm tra từng mục rồi gộp theo cặp `profile` và `token`.

Service worker xếp các thao tác từ nhiều tab vào một hàng đợi. Trang nền đọc file từ thư mục đã cấp quyền, kiểm tra định dạng JSON và gửi dữ liệu về worker. Worker áp dụng các thao tác đang chờ lên nội dung mới đọc. Trước khi hoàn tất ghi, trang nền kiểm tra lại nội dung nguồn. Nếu file vừa đổi trong lúc xử lý, Megaku giữ thao tác đang chờ và thử lại ở lần đồng bộ tiếp theo. Khi đồng bộ thành công, Megaku cập nhật bản đệm trên Chrome để màu từ và số đếm theo kịp file trên đĩa. [Mã nguồn đồng bộ](src/background/local-data.js) · [Quyền ghi tệp của Chrome](https://developer.chrome.com/blog/persistent-permissions-for-the-file-system-access-api)

Thao tác chờ ghi giữ lại ngày thực hiện. Khi ghi bù, Megaku dùng ngày của thay đổi gần nhất hoặc cập nhật file mới hơn đã có trên đĩa. **Xuất JSON kiểu asbplayer** ghi bản xuất thủ công vào cùng thư mục.

### Ghi câu, bản nháp và Anki

- Khi bấm biểu tượng Megaku hoặc `Alt+Shift+M`, tab chốt câu đang hiện hoặc câu vừa kết thúc trong khoảng 1,2 giây, cùng URL, tiêu đề, thời gian và vị trí vùng phim. Megaku chọn từ **Chưa gặp** hoặc **Đang học** đầu tiên của câu sau khi đối chiếu kho. Với câu Nhật chưa có kết quả Yomitan, trường từ mục tiêu để trống và có thể sửa trong bản nháp.
- Worker lưu bản nháp trước khi ghi media. Với chế độ **Ảnh tĩnh và âm thanh**, Chrome cấp luồng tab cho trang chạy nền. Trang đó chụp JPEG vùng phim. Worker điều khiển tab tua về đầu đoạn và phát lại để ghi âm WebM, tối đa 12 giây, rồi trả về trạng thái phát hoặc tạm dừng trước lúc tua. Chế độ **Chỉ phụ đề** bỏ qua bước ghi media. [Mã điều phối ghi câu](src/background/worker.js) · [Mã chụp và ghi âm](src/recorder/offscreen.js)
- Với **Ctrl+Shift+F**, worker theo dõi thời gian phát để ghi tối đa 10 mục phụ đề liên tiếp. Lần bấm thứ hai yêu cầu chốt ở cuối câu đang ghi. Luồng này lấy toàn bộ câu và tập từ chưa gặp hoặc đang học của đoạn, rồi gửi một ghi chú. Nếu kết quả phân tích tiếng Nhật chưa sẵn trong tab, worker gọi Yomitan API cho các câu đã ghi. [Mã ghi đoạn thoại](src/background/worker.js)
- AnkiConnect chạy ở `127.0.0.1:8765`. Megaku lấy danh sách bộ thẻ, loại ghi chú và trường để cấu hình, rồi gửi nội dung cùng media sang Anki. Một tag riêng theo ID bản nháp giúp nhận ra thẻ đã được tạo khi thử gửi lại. Gửi thành công sẽ xóa bản nháp trên Chrome. Nếu gặp lỗi, bản nháp giữ câu và phần media đã ghi được để có thể sửa hoặc gửi lại. Trạng thái học từ được ghi qua phím tắt hoặc nhập JSON trong Megaku, riêng với luồng tạo thẻ. [Mã kết nối Anki](src/background/anki-client.js)

## Test nhanh khi sửa mã

Chạy từ thư mục Megaku với Node.js 22.7 trở lên:

```powershell
node test/smoke.test.mjs
node test/player.test.mjs
node test/dialogue.test.mjs
```

Ba lệnh kiểm tra nhập/xuất từ vựng và JSON, phụ đề SRT/VTT, mốc ghi clip, khởi tạo CC, điều hướng, Yomitan, `Ctrl+Z/X/C/V` và luồng gửi Anki mô phỏng. Kiểm thử đoạn thoại bao gồm chốt ở câu thứ 3 và tự dừng ở câu thứ 10. Kiểm thử dùng dữ liệu và trình phát mô phỏng. Phần ghi âm, chụp ảnh và giao diện trên Prime cần kiểm tra thêm trong Chrome.

Sau mỗi lần sửa mã, bấm **Reload** trong `chrome://extensions`, tải lại tab Prime và trang Options đang mở để nạp các script mới.
