# Cùng dựng Việt Nam

*(English below.)*

Trang này dành cho người không rành kỹ thuật. Bạn không cần biết lập trình. Một trợ lý AI trên máy của bạn làm phần máy; bạn chọn
việc, nhìn ảnh, quyết định và đồng ý trước mỗi lần cài đặt hay gửi đi.

## Bạn có thể dựng gì
| Việc | Cần máy gì | Mất bao lâu |
|---|---|---|
| **Một mẫu vật**: xe, cây, nhà, đồ vật và dụng cụ, quần áo, tóc, giày, mũ, túi, đồng phục, trang phục 54 dân tộc | máy Mac hoặc Linux bình thường | mẫu tập: vài phút; một chiếc xe: nhiều buổi |
| **Một khu hay một con phố**, đo từ ảnh mở | máy Mac chip M (M1 trở lên), 16 GB bộ nhớ, trống 25 GB | vài giờ máy chạy cho mỗi khu, thêm nhiều giờ bạn và trợ lý nhìn ảnh |
| **Đọc lại** một con phố người khác đã đo | máy Mac hoặc Linux bình thường | vài giờ |
| **Ảnh và lời góp ý** cho trang phục của dân tộc mình | điện thoại | vài phút |

**Việc nhận và gửi bài của người ngoài chưa mở. Khi mở, phố được mở trước, mẫu vật mở sau**, khi chủ dự án duyệt xong các mẫu chuẩn. Từ giờ tới lúc đó, trang Danh mục và lệnh nhận ghi "Chưa mở: đang chờ duyệt mẫu chuẩn", và những chỗ dưới đây nói về nhận, dựng, gửi mẫu vật là cho
lúc đã mở. Mẫu tập thì làm được ngay.

Bốn thứ do nhóm phát triển chính làm, chưa nhận từ ngoài: thân người, khuôn mặt, bộ xương cùng các động tác, và con vật. Quần áo, tóc, giày, mũ, túi phải vừa thân
chung của game (gọi là *thân mẫu*: một người mẫu nam và một người mẫu nữ mà mọi món mặc đều ướm lên).

**Bạn là người của một dân tộc?** Ảnh thật về trang phục của dân tộc mình đang rất thiếu, và người trong dân tộc xem lại thì mẫu mới đúng. Bạn không cần biết dựng mẫu: mở
[một góp ý trên GitHub](https://github.com/zintaen/vnciv/issues/new/choose), ghi tên dân tộc, vùng, mặc vào dịp nào, từng món gọi là gì. Gửi ảnh bạn tự chụp: bộ đồ treo hoặc trải ra, mặt trước, mặt sau,
gần chỗ thêu dệt, không có người trong ảnh, và cho biết ai cũng được dùng ảnh ấy. Muốn được mời xem mẫu trước khi nó vào game thì viết thêm một câu.

Windows chưa ai thử. Máy Linux có card NVIDIA có thể đo phố, cũng chưa ai thử.

## Cần chuẩn bị
1. Một trợ lý AI đọc được tệp và chạy được lệnh trên máy bạn (Claude Code, Codex, Cursor...). Trợ lý có thể tính phí theo gói của bạn; dự án
   không thu và không trả tiền.
2. `git` và Python 3.12 trở lên. Thiếu gì, trợ lý sẽ nói và đưa đúng lệnh.
3. Tài khoản **GitHub** (miễn phí), chỉ cần khi nhận khu và gửi bài.
4. Tài khoản **Mapillary** (miễn phí), chỉ cần khi đo phố. Khóa của Mapillary do chính bạn gõ vào cửa sổ dòng lệnh. Đừng dán nó vào khung chat, kể cả khi trợ lý hỏi.

## Phải tải bao nhiêu
| Khi nào | Tải gì | Dung lượng |
|---|---|---|
| Ai cũng cần | dự án | 70 MB |
| Dựng mẫu vật | công cụ kiểm tra | 30 đến 60 MB |
| | trình duyệt riêng để chụp hình mẫu, trước khi gửi | 750 MB |
| | mẫu có sẵn của game, để xem và so | 1.000 MB |
| | Blender, chỉ khi dựng xe hay mẫu lớn | vài trăm MB, xem ở blender.org |
| Đo phố | máy nhận diện và đọc ảnh | 4.100 MB |
| | công cụ xử lý ảnh | 1.500 MB |
| | ảnh của mỗi con phố | 100 đến 800 MB |

Dùng mạng tính tiền theo dung lượng thì hãy xem kỹ bảng này. Trợ lý phải nói dung lượng và hỏi bạn trước mỗi lần tải lớn.

## Cài đặt từ máy trống
Mỗi số là một việc. Xong việc này mới sang việc kế. Các bước tới số 7 và mọi lệnh có `sudo` do **chính bạn** gõ: trợ lý không được dùng `sudo`. Máy hỏi `[Y/n]` thì gõ `y` rồi Enter.

**Mở cửa sổ dòng lệnh** (nơi gõ lệnh)
1. Mac: nhấn Command và phím cách, gõ `Terminal`, nhấn Enter. Linux: nhấn Ctrl+Alt+T. Được rồi khi có một cửa sổ chờ bạn gõ.

**git, uv và Python**

2. Mac: gõ `xcode-select --install`, bấm **Install** trong cửa sổ hiện ra, chờ tới khi báo xong. Linux (Ubuntu, Debian): `sudo apt update`, gõ mật khẩu của máy,
   rồi `sudo apt install git python3`.
   Được rồi khi `git --version` in ra một con số.
3. Cài `uv` (thứ tự tải Python và các gói của nó): Mac có [Homebrew](https://brew.sh) thì `brew install uv`; Linux `sudo apt install pipx`, rồi `pipx install uv` và `pipx ensurepath`.
   Không được, hay Mac không có Homebrew: `curl -LsSf https://astral.sh/uv/install.sh | sh`, lệnh của chính hãng ([trang của họ](https://docs.astral.sh/uv/getting-started/installation/)). Đóng và mở lại cửa sổ dòng lệnh. Được rồi khi `uv --version` in ra một con số.
4. Gõ `python3 --version`. Từ 3.12 trở lên là được. Thấp hơn (Mac thường là 3.9, Debian 12 là 3.11): gõ `uv python install --default 3.13`, rồi `uv python update-shell`, đóng và mở lại cửa sổ dòng lệnh.
   Được rồi khi `python3 --version` in 3.12 trở lên. Cách khác: tải bộ cài ở [python.org/downloads](https://www.python.org/downloads/).

**Dự án**

5. Dán hai dòng này:

       git clone --filter=blob:none https://github.com/zintaen/vnciv.git && cd vnciv
       python3 -m pipeline street start

   Được rồi khi bạn thấy một danh sách có `ok` và `--`. `--` là thứ còn thiếu, dưới nó là cách có được. Lệnh này không cài gì cả. Muốn làm mẫu vật, bạn chỉ cần Python, git và uv là `ok`.

**Trợ lý AI**

6. Cài một trợ lý theo trang của chính hãng: [Claude Code](https://code.claude.com/docs), [Codex](https://developers.openai.com/codex), [Cursor](https://cursor.com), hay trợ lý khác đọc được tệp và
   chạy được lệnh.
7. Mở nó **trong thư mục `vnciv`**. Trợ lý chạy bằng dòng lệnh: gõ `cd ~/vnciv`, rồi tên của nó, ví dụ `claude` hay `codex`. Trợ lý có cửa sổ (Cursor): **File › Open Folder**, chọn `vnciv`.
8. Gõ `START`. Được rồi khi trợ lý hỏi bạn muốn dựng gì. Lần đầu hãy nói: *"làm mẫu tập trước"*. Đó là một cái cọc tiêu bên đường, từ số đo đến lúc máy kiểm, chỉ tải thêm 30 đến 60 MB.
   Nó kết thúc ở một dòng `NO 8`, và như vậy là đúng: máy không thể nói thay rằng đã có người nhìn. Trợ lý hỏi về trang HQ thì đó là trang làm việc trên máy bạn; lần đầu chưa cần.

**GitHub**, chỉ khi muốn nhận việc và gửi bài

9. Cài `gh`: Mac `brew install gh` hoặc tải ở [cli.github.com](https://cli.github.com); Linux `sudo apt install gh`. Được rồi khi `gh --version` in ra một con số.
10. Gõ `gh auth login`, chọn **GitHub.com**, **HTTPS**, **Yes**, **Login with a web browser**, chép mã tám chữ, dán vào trang vừa mở. Được rồi khi `gh auth status` có chữ `Logged in`.
11. Mở [github.com/settings/emails](https://github.com/settings/emails), bật *Keep my email addresses private*, chép địa chỉ có đuôi `users.noreply.github.com`, rồi trong thư mục `vnciv` gõ
    `git config user.email "ĐỊA-CHỈ-ĐÓ"` và `git config user.name "tên GitHub của bạn"`. Được rồi khi `git config user.email` in lại địa chỉ đó.

**Khóa Mapillary**, chỉ khi muốn đo phố

12. Mở [mapillary.com/dashboard/developers](https://www.mapillary.com/dashboard/developers), đăng nhập (tài khoản miễn phí), bấm **Register application**, đặt tên gì cũng được, chỉ chọn quyền đọc (**read**), rồi chép
    dòng **Client token**, bắt đầu bằng `MLY|`.
13. Trong thư mục `vnciv` gõ `python3 -m pipeline street setup --key`, dán khóa rồi nhấn Enter. Khi dán, màn hình không hiện gì, đúng là vậy. Được rồi khi máy nói `Đã lưu, chỉ mình bạn đọc được.`

Windows: chưa ai thử. Đừng mất công cài trước khi có người báo là chạy được.

## Nhận việc
Việc nhận và gửi bài của người ngoài dự án (gọi là **BUILD**) có lúc đóng. Khi đó lệnh nói "BUILD chưa mở"; bạn vẫn làm thử được mọi bước trên máy mình.

Trợ lý gõ các lệnh này giúp bạn, trong thư mục `vnciv`; bảng để bạn biết nó đang làm gì. Chữ IN HOA là chỗ điền vào: KHU như `hcm-57-58`, TÊN như `den_giay`, LOẠI như `furniture`, SỐ là số của bài trên GitHub.

Câu trả lời của máy là tiếng Việt; muốn tiếng Anh thì thêm `VNCIV_LANG=en` trước lệnh. `ok` là đạt, `NO` là phải sửa, `--` là chưa có hoặc không cần.

Vài chữ sẽ gặp: *nhánh* là bản riêng cho việc bạn đang làm, lệnh nhận việc tự tạo và đứng sẵn ở đó; `git branch` cho biết bạn đang ở nhánh nào, `git switch TÊN-NHÁNH` để sang nhánh khác; *bài* (GitHub gọi là *pull request*) là nơi việc của bạn nằm để người khác xem; *bài nháp* là bài mới giữ chỗ; *nhãn* là mẩu chữ màu người phát triển chính gắn lên bài.

| Muốn | Một con phố hay cả khu | Một mẫu vật |
|---|---|---|
| Xem còn gì | trang [Danh mục](https://atlasvn.online/danh-muc.html), hoặc `python3 -m pipeline street list area` | trang Danh mục, hoặc `python3 -m pipeline catalogue free "xe máy" --in vehicle` |
| Nhận | `python3 -m pipeline street claim KHU` | `python3 -m pipeline.model_claim TÊN --vi "tên" --kind LOẠI` |
| Giữ được bao lâu | 3 ngày kể từ lần gửi cuối | 7 ngày kể từ lần gửi cuối |
| Giữ thêm | gửi phần đã làm: `git push` | như bên trái |
| Trả lại | `gh pr close SỐ` | như bên trái |

- **Một con phố** nằm trong một khu, và người ta nhận cả khu: `python3 -m pipeline street list street "tên phố"` cho biết khu nào. Trong khu, bạn làm phố nào trước cũng được. Đầu tiên hãy xem phố có đủ ảnh không (mục dưới).
- **Vật bạn muốn chưa có trong danh sách?** Cứ nhận bằng tên của nó, danh sách không phải là giới hạn.
- **Nhận mà bị dừng giữa chừng** (mất mạng, hết đăng nhập): sửa chỗ máy nêu rồi gõ lại đúng lệnh đó, nó đi tiếp.
- **Thích xem bằng hình** hơn: gõ `python3 -m pipeline hq open`, mục **Tài nguyên** mở đầu bằng **Danh mục mọi thứ ngoài đời**, mỗi loại có con số của nó.
- **Một mẫu vật**: TÊN là chữ thường không dấu, ví dụ `den_giay`. Bỏ trống `--kind` thì máy liệt kê các loại. Nếu đã có thứ tên gần giống, máy sẽ nói ra để khỏi làm trùng; xem rồi mà đúng là vật khác thì gõ lại lệnh, thêm `--different`.
  Ví dụ: `python3 -m pipeline.model_claim den_giay --vi "Đèn giấy" --kind furniture`. Quần áo, tóc, giày, mũ, túi, đồng phục và trang phục dân tộc là `--kind wear`.
- **Làm lại một mẫu đã có cho đẹp hơn**: tìm nó trong trang Danh mục hay bằng `catalogue free`, dòng lệnh có sẵn mã của mẫu ở đó (chữ `LOAI` trong dòng nào thì thay bằng loại của vật), dạng
  `python3 -m pipeline.model_claim MÃ --better "đẹp hơn ở chỗ nào"`. Rồi **đợi**. Chỉ bắt đầu khi trên bài của bạn ở GitHub có nhãn `rebuild-agreed`. Bản cũ vẫn giữ nguyên tới khi
  người phát triển chính so hai bản và chuyển.
- **Đọc lại phố của người khác**: không phải nhận. Người dựng gửi cho bạn một thư mục nén có `README.txt`; mở trợ lý trong thư mục đó và làm đúng theo nó, đừng xem phố hay số liệu của họ trước. Muốn đọc giúp ai thì viết dưới bài của họ trên GitHub.

Trước khi nhận, lệnh chỉ nói sẽ công khai những gì rồi dừng. Nói đồng ý thì trợ lý chạy lại với `--person-agreed`. Từ đó **ai cũng thấy** trên GitHub: một bài nháp tên `[street] KHU` hay `[model] TÊN`, tên GitHub của
bạn, và mọi thứ bạn gửi vào. Trang Danh mục chỉ ghi "đã có người nhận", không ghi là ai.

**Đã có người nhận trước?** Lệnh nói số của bài đó và không nhận nữa. Chọn việc khác, hoặc chờ: quá hạn mà không gửi gì thì ai cũng nhận được. Hai người nhận cùng lúc thì bài có số nhỏ hơn được giữ.

## Phố của bạn có đủ ảnh để đo không?
Hỏi câu này trước tiên, trước khi tải hay nhận gì. Không cần khóa, không cần tài khoản:

    python3 -m pipeline street photos Huế "Lê Lợi"

Máy trả lời có hay chưa. Muốn đo, phố phải có ảnh 360 độ (ảnh tròn, thấy mọi phía) trên ít nhất một nửa chiều dài, vì ảnh thường chỉ nhìn dọc đường nên không
đo được mặt nhà và mép đường. Nếu chưa có, máy chỉ những phố gần nhất đã đủ ảnh, cách tự chụp rồi đưa lên Mapillary bằng tài khoản của bạn, và việc khác làm được ngay.

## Được dùng nguồn nào
- **Được**: ảnh Mapillary và KartaView, bản đồ OpenStreetMap, Overture, Open Buildings, ảnh Wikimedia Commons có ghi giấy phép. Trang web của cửa hàng
  chỉ để lấy sự việc (tên, số nhà, còn mở hay không), không chép hình và chữ.
- **Google Maps, Street View, Google Earth cũng được**, và thường mới nhất: nhìn, đo, so rồi tự dựng lại. Ghi ngày của tấm hình; trong số liệu, nguồn này tên là `google_look`. Hai nguồn nói khác nhau thì theo
  nguồn mới hơn; số đo tận nơi và văn bản chính thức đứng trên hết. Xem bằng trang web bình thường hay khóa của chính bạn; bị chặn thì dừng.
- **Không gửi vào dự án**: hình của Google, mảnh cắt từ hình ấy, hay khối 3D của họ. Cũng đừng đem điều thấy ở đó sửa vào OpenStreetMap.
- **Bạn nên biết**: điều khoản của Google hạn chế việc làm dữ liệu từ dịch vụ của họ. Dùng hay không là bạn tự quyết. Ảnh Mapillary và ảnh bạn tự chụp luôn được hoan nghênh.
- Phố chưa có ảnh? Bạn có thể tự đi chụp rồi đăng lên Mapillary; Mapillary tự làm mờ mặt người và biển số. Sau đó ai cũng dùng được.
- Nơi bạn muốn chưa có trong danh sách khu? Gõ `python3 -m pipeline street area hue 16.4637 107.5909` (tên ngắn của thành phố, vĩ độ, kinh độ; cần khóa Mapillary của bạn): lệnh kể ra
  quanh đó có phố nào đủ ảnh 360 độ để đo. Có thì [viết cho dự án trên GitHub](https://github.com/zintaen/vnciv/issues/new/choose) (gọi là *issue*) nhờ thêm khu đó; người phát triển chính thêm bằng một lệnh.
- Không thấy thì để trống hoặc ghi là suy đoán. **Bịa ra là lỗi duy nhất khiến cả bài bị từ chối.**

## Người lạ trong ảnh
Không gửi ảnh nào, dù chỉ một mảnh cắt ra. Trong bài gửi không được có khuôn mặt, biển số xe, tên, số điện thoại hay địa chỉ của người riêng. Bảng hiệu cửa
hàng, biển báo và số nhà thì được ghi như ngoài đời.

## Bài của bạn được kiểm thế nào
1. **Máy kiểm trước.** Phố: đường, nhà, cây, đèn, biển báo có đúng chỗ, đúng cỡ, đủ loại không. Mẫu vật: tám bước (số đo có nguồn, bộ khung, hình dáng, cơ và vải, chất liệu, cân nặng và chỗ vỡ, nhìn từ xa, người nhìn; [chi tiết cho trợ lý](MODEL_STANDARD.md)); dự án
   dựng lại mẫu từ *công thức* của bạn (tệp `recipe.py` mà trợ lý viết: các dòng lệnh vẽ nên mẫu) trên một máy riêng không có mạng, rồi chụp hình ngày và đêm, gần và xa.
   Bạn tự chạy trước đúng ba lệnh ấy, lệnh này xong thì nói lệnh kế: `python3 -m pipeline.model_gate TÊN` (đủ hai tệp chưa), `python3 tools/blender/build_recipe.py TÊN` (dựng thử), rồi lệnh chụp hình mà nó in ra.
   Cả mẫu nằm trong một thư mục, `tools/blender/recipes/TÊN`. Muốn thấy một công thức nhỏ từ đầu tới cuối thì xem `tools/blender/example_post.py`.
2. **Người đọc thứ hai** (chỉ với phố): một trợ lý khác, chưa biết đáp án, nhìn lại một phần. Hai bên phải khớp đủ nhiều.
3. **Người thật xem hình.** Chủ dự án hoặc một người phát triển chính nói "nhận". Bạn hay trợ lý của bạn thấy đẹp nghĩa là "mời xem", chưa phải là đạt.

Bị trả lại là chuyện thường. Máy nói rõ sai ở đâu để sửa.

## Gửi bài
Trợ lý gửi giúp bạn qua GitHub, sau khi hỏi và bạn đồng ý. Từ lúc đó **ai cũng xem được** bài và tên GitHub của bạn, và lịch sử không xóa được.
Hãy làm bước 11 ở phần cài đặt trước lần gửi đầu tiên.

## Sau khi gửi
Mở bài của bạn: trong thư mục `vnciv`, ở nhánh của việc đó, gõ `gh pr view --web`; hoặc vào [danh sách bài](https://github.com/zintaen/vnciv/pulls) và bấm tên bài. Cuối trang có các dòng kiểm tra. Vòng tròn vàng là đang chạy, dấu xanh là đạt, dấu đỏ là phải sửa; bấm **Details** để đọc, dòng bắt đầu bằng `NO` nói sai ở đâu.

| Dòng đỏ | Nghĩa là | Làm gì |
|---|---|---|
| `street data`, có chữ `entry-passed` | ai dựng phố lần đầu đều làm một bài thử đọc ảnh (`street entry`); bài của bạn chưa được chấm | không phải lỗi của bạn, chờ người phát triển chính |
| `street data`, có chữ `sign-off` | thiếu dòng ký tên | bảo trợ lý thêm (`git commit -s`), gửi lại |
| `street data`, có chữ `is not allowed` hay `outside` | bài có tệp ngoài phần của bạn | bỏ tệp đó ra |
| `street data`, các dòng khác | số liệu thiếu hoặc sai một chỗ | sửa đúng chỗ dòng đó gọi tên |
| `street pictures` | phố không hiện được trong game | chạy `python3 -m pipeline street check KHU` trên máy bạn; vẫn không ra thì hỏi |
| các dòng khác | kiểm tra chung của dự án | chờ người phát triển chính cho chạy |

Sửa xong: chạy lại `python3 -m pipeline street check KHU` (mẫu vật: ba lệnh kiểm ở mục trên), rồi `git push`. Máy tự kiểm lại từ đầu, không phải mở bài mới. Có người viết **Changes requested** cũng vậy: sửa, gửi, trả lời dưới lời đó.

Được nhận rồi, bài vào bản đang làm. **Nó hiện trong game ở lần phát hành kế tiếp**, không phải ngay. Tên GitHub của bạn ở lại trong lịch sử của dự án, và nguồn của mẫu vật đi theo mẫu vật đó.

## Thấy lỗi thì làm gì
1. Trong HQ (trang làm việc trên máy bạn: gõ `python3 -m pipeline hq open`, nó mở trong trình duyệt) bấm **Báo lỗi game**: ở một việc, một mẫu, trong "Hướng dẫn", hay ở khung nhắn mới.
2. Ghi tóm tắt, làm gì thì gặp, thấy gì, gặp ở "Bản đồ" hay "Nhập vai", dán thanh địa chỉ của game. HQ tự ghi máy, trình duyệt và bản của game.
3. Bấm **Xem lại lời báo**. HQ cho thấy lỗi gần giống đã có người báo, và đúng những dòng mọi người sẽ đọc được. Lời và hình công khai ngay khi gửi: hãy tự bỏ ra số điện thoại, địa chỉ, mặt người.
4. Bấm **Mở GitHub để gửi**. Lỗi chỉ được gửi khi bạn tự bấm nút gửi trên GitHub (cần tài khoản). Có hình thì HQ chép sẵn, dán vào ô "Screenshot or console errors".

Không dùng HQ thì mở thẳng [mẫu báo lỗi trên GitHub](https://github.com/zintaen/vnciv/issues/new/choose) cũng được. Lỗi giúp kẻ xấu phá hoặc lấy dữ liệu của người khác thì **không báo công khai**: dùng
[trang báo riêng](https://github.com/zintaen/vnciv/security/advisories/new).

## Cập nhật, làm lại, gỡ bỏ
- **Cập nhật** bản đã tải từ lâu: `git switch main`, rồi `git pull`. Đang làm dở thì đứng ở nhánh của bạn và gõ `git fetch origin main`, rồi `git merge origin/main` (đưa phần mới của dự án vào nhánh của bạn). Máy báo `CONFLICT` thì nhờ trợ lý gỡ.
- **Mẫu có sẵn của game** thiếu hay cũ: `python3 tools/store.py pull --web`. Tệp nào đúng rồi thì để yên.
- **Đang tải hay đang đo mà tắt máy**: gõ lại đúng lệnh đó, nó làm tiếp chỗ dở.
- **Bỏ hết và làm lại một phố**: xóa thư mục của phố đó trong `data/interim/street`, ví dụ `data/interim/street/hcm-57-58/cong-quynh`, rồi đo lại.
- **Gỡ sạch**: xóa thư mục `vnciv` (ảnh, máy nhận diện, gói Python đều ở trong đó), thư mục của trình duyệt chụp hình nếu đã tải (Mac `~/Library/Caches/ms-playwright`, Linux `~/.cache/ms-playwright`) và thư mục `.config/vnciv` trong thư mục nhà của bạn (khóa Mapillary; Mac: Finder, **Go › Go to Folder**, gõ `~/.config`). Khóa thì xóa thêm trên trang của Mapillary. Bài đã gửi lên GitHub vẫn còn ở đó.

## Mười chỗ hay vướng
| Thấy | Làm |
|---|---|
| `command not found: uv` hay `gh` | đóng cửa sổ dòng lệnh, mở lại; vẫn vậy thì làm lại bước 3 hoặc 9 |
| `No module named pipeline` | bạn đang ở ngoài thư mục: `cd ~/vnciv` |
| lỗi về phiên bản Python | bước 4 của phần cài đặt |
| `Sign in first` | `gh auth login` trong cửa sổ của chính bạn |
| `The working copy has changes` | việc trước chưa cất: bảo trợ lý `git commit -s` (cất vào nhánh), hoặc `git stash` (cất tạm, lấy lại bằng `git stash pop`) |
| `is held by #...` | người khác đang giữ, chọn việc khác |
| `BUILD chưa mở cho người ngoài dự án` | tới lúc mở, trang của dự án sẽ báo; trong lúc đó bạn thử mọi bước trên máy mình được |
| tải ngắt giữa chừng, `not the file expected` | gõ lại lệnh đó |
| đo rất chậm, máy nóng | bình thường; đóng bớt ứng dụng, cắm điện, để máy chạy qua đêm |
| mẫu vật ghi "Chưa có tệp mẫu trên máy này" | `python3 tools/store.py pull --web` |

Vẫn vướng? Dán nguyên dòng lỗi cho trợ lý. Chưa xong thì hỏi ngay dưới bài của bạn trên GitHub, hoặc mở một *issue* (tiếng Việt cũng được). Đừng dán khóa hay mật khẩu.

## Bạn biết lập trình?
Chạy thử game: `uv run python -m pipeline serve`, mở http://127.0.0.1:8765. Cách viết mã, kiểm thử và gửi bài: [CONTRIBUTING.md](CONTRIBUTING.md). Người có quyền ghi vào dự án đọc thêm [MAINTAINER_GUIDE.md](MAINTAINER_GUIDE.md).

## Giấy phép của phần bạn góp
Bài vẫn là của bạn, và ai cũng được dùng lại theo giấy phép chung của dự án:
- mẫu vật, mã, hình bề mặt, bài viết: **MIT** (dùng tự do, giữ tên giấy phép);
- phố đã đo: **ODbL 1.0**, vì dựa trên OpenStreetMap; phần của riêng bạn thêm **CC BY-SA 4.0** (ghi nguồn, bản làm tiếp cũng phải mở).

Dòng "Signed-off-by" trong bài gửi là lời xác nhận của bạn: bài do bạn làm hoặc từ nguồn được phép, không có ảnh, không có hình hay khối 3D của Google, không nhận ra người
riêng nào. Bản đầy đủ: [CONTRIBUTING.md](CONTRIBUTING.md#your-sign-off).

---

# Build Vietnam with us

For people who aren't technical. You don't need to program. An AI agent on your computer does the machine's part; you choose the work, look at
photos, decide, and say yes before anything is installed or sent.

## What you can build
| Work | Computer | Time |
|---|---|---|
| **A model**: a vehicle, a tree, a house, a thing or a tool, clothes, hair, shoes, hats, bags, uniforms, the dress of the 54 ethnic groups | an ordinary Mac or Linux computer | the practice piece: minutes; a vehicle: many sittings |
| **An area or a street**, measured from open photos | a Mac with an M chip (M1 or later), 16 GB memory, 25 GB free | some hours of machine time for each area, and many hours of looking at photos |
| **A second reading** of a street somebody else measured | an ordinary Mac or Linux computer | some hours |
| **Photos and advice** on the dress of your own ethnic group | a phone | minutes |

**Claiming and handing in are not open to people from outside yet. Streets open first, models later**, once the owner has approved the sample models. Until then the page Danh mục and the claim command say "Chưa mở: đang chờ duyệt mẫu chuẩn" (not open yet), and what this page says about
claiming, building and handing in a model is for the time after. The practice piece can be made at once.

Four things are made by the main developers and not taken from outside yet: bodies, faces, the skeleton with its movements, and animals. Clothes, hair, shoes, hats and bags
must fit the game's shared body.

**Do you belong to an ethnic group of Vietnam?** Real photos of your people's dress are scarce, and a model is only right once somebody of that group has looked at it. You need not build anything: open
[an issue on GitHub](https://github.com/zintaen/vnciv/issues/new/choose) with the group, the region, the occasion, and what each piece is called. Send photos you took yourself: the dress hung up or laid out, front,
back, close to the weaving, nobody in the picture, and say that anybody may use them. Add a line if you would like to be asked to look at a model before it goes into the game.

Nobody has tried Windows. Linux with an NVIDIA card may be able to measure streets; that is not tried either.

## What you need
1. An AI agent that can read files and run commands on your computer (Claude Code, Codex, Cursor...). It may cost you money under your own plan; the
   project neither charges nor pays.
2. `git` and Python 3.12 or newer. The agent says what is missing and gives you the exact command.
3. A free **GitHub** account, only to claim an area and to hand work in.
4. A free **Mapillary** account, only to measure streets. You type its key into a terminal yourself. Never paste it into the chat, even if the agent asks.

## How much is downloaded
| When | What | Size |
|---|---|---|
| Everybody | the project | 70 MB |
| Making a model | the checking tools | 30 to 60 MB |
| | a browser of its own that takes the model's pictures, before you hand in | 750 MB |
| | the game's own models, to look at and compare | 1,000 MB |
| | Blender, only for vehicles and large models | a few hundred MB, see blender.org |
| Measuring a street | what finds and reads things in photos | 4,100 MB |
| | tools that work on photos | 1,500 MB |
| | photos of each street | 100 to 800 MB |

If you pay for data, read this table with care. The agent has to name the size and ask you before every large download.

## Installing on an empty computer
Each number is one thing to do. Finish it before the next. The steps up to 7, and every command with `sudo`, are typed by **you**: an agent must not use `sudo`. Asked `[Y/n]`, type `y` and Enter.

**Open a terminal** (the window you type commands into)
1. Mac: press Command and the space bar, type `Terminal`, press Enter. Linux: press Ctrl+Alt+T. It worked if a window waits for you to type.

**git, uv and Python**

2. Mac: type `xcode-select --install`, press **Install** in the window that opens and wait until it says it is done. Linux (Ubuntu, Debian): `sudo apt update`,
   the computer's password, then `sudo apt install git python3`. It worked if `git --version` prints a number.
3. Install `uv` (it fetches Python and its packages): on a Mac with [Homebrew](https://brew.sh) `brew install uv`; on Linux `sudo apt install pipx`, then `pipx install uv` and `pipx ensurepath`.
   If that fails, or on a Mac without Homebrew: `curl -LsSf https://astral.sh/uv/install.sh | sh`, the maker's own command ([their page](https://docs.astral.sh/uv/getting-started/installation/)). Close the terminal and open it again. It worked if `uv --version` prints a number.
4. Type `python3 --version`. 3.12 or newer is right. Older (a Mac often has 3.9, Debian 12 has 3.11): type `uv python install --default 3.13`, then `uv python update-shell`, close the terminal and open it again.
   It worked if `python3 --version` prints 3.12 or newer. Another way: the installer from [python.org/downloads](https://www.python.org/downloads/).

**The project**

5. Paste these two lines:

       git clone --filter=blob:none https://github.com/zintaen/vnciv.git && cd vnciv
       python3 -m pipeline street start

   It worked if you see a list with `ok` and `--`. `--` marks what is missing, with the way to get it below. This command installs nothing. To make a model you only need Python, git and uv to be `ok`.

**The AI agent**

6. Install an agent as its maker says: [Claude Code](https://code.claude.com/docs), [Codex](https://developers.openai.com/codex), [Cursor](https://cursor.com), or another that can read files and run
   commands.
7. Open it **in the folder `vnciv`**. One that lives in the terminal: type `cd ~/vnciv`, then its name, for example `claude` or `codex`. One with a window (Cursor): **File › Open Folder**, choose `vnciv`.
8. Type `START`. It worked if the agent asks what you want to build. The first time, say: *"the practice piece first"*. It is a guide post at a roadside, from its measures to the machine's check,
   and needs only 30 to 60 MB more. It ends with one line `NO 8`, and that is right: a machine cannot say that somebody has looked. If the agent speaks of the HQ page: that is a work page on your computer, not needed yet.

**GitHub**, only to claim work and hand it in

9. Install `gh`: Mac `brew install gh` or from [cli.github.com](https://cli.github.com); Linux `sudo apt install gh`. It worked if `gh --version` prints a number.
10. Type `gh auth login`, choose **GitHub.com**, **HTTPS**, **Yes**, **Login with a web browser**, copy the eight letters and paste them into the page that opens. It worked if `gh auth status` says `Logged in`.
11. Open [github.com/settings/emails](https://github.com/settings/emails), switch on *Keep my email addresses private* and copy the address that ends in `users.noreply.github.com`. Then, in the folder `vnciv`, type
    `git config user.email "THAT-ADDRESS"` and `git config user.name "your GitHub name"`. It worked if `git config user.email` prints that address.

**The Mapillary key**, only to measure streets

12. Open [mapillary.com/dashboard/developers](https://www.mapillary.com/dashboard/developers), sign in (free), press **Register application**, give any name, choose only **read**, and copy the line **Client token**;
    it begins with `MLY|`.
13. In the folder `vnciv` type `python3 -m pipeline street setup --key`, paste the key and press Enter. Nothing shows while you paste; that is right. It worked if it says `Stored, readable only by you.`

Windows: nobody has tried it. Don't put work into installing before somebody reports that it runs.

## Taking work
Claiming and handing in for people from outside the project (called **BUILD**) is closed at times. The command then says "BUILD chưa mở"; every step on your own computer still works.

The agent types these commands for you, in the folder `vnciv`; the table tells you what it is doing. The commands answer in Vietnamese: put `VNCIV_LANG=en` before one and it answers in English (the reasons in a model's check stay Vietnamese). Words in CAPITALS are to be filled in: AREA like `hcm-57-58`, NAME like `den_giay`, KIND like `furniture`, NUMBER is your pull request's.

Some words: a *branch* is your own copy for this work; a *pull request* is where your work lies for others to look at; a *draft* only holds the place; a *label* is a coloured word a main developer sets on it.

| You want to | A street or a whole area | A model |
|---|---|---|
| See what is free | the page [Danh mục](https://atlasvn.online/danh-muc.html), or `python3 -m pipeline street list area` | the page Danh mục, or `python3 -m pipeline catalogue free "xe máy" --in vehicle` |
| Claim it | `python3 -m pipeline street claim AREA` | `python3 -m pipeline.model_claim NAME --vi "tên" --kind KIND` |
| How long it holds | 3 days after your last push | 7 days after your last push |
| Hold it longer | send what you have: `git push` | the same |
| Give it back | `gh pr close NUMBER` | the same |

- **One street** lies in an area, and you claim the area: `python3 -m pipeline street list street "part of the name"` says which. Inside it you may begin with any street. First see if it has enough photos (next section).
- **The thing you want is not on the list?** Claim it by its name: the list is no limit.
- **A claim that stops half way** (no net, login gone): mend what is named, then type the same command again; it goes on.
- **Rather look at pictures?** `python3 -m pipeline hq open`: the part **Tài nguyên** (assets) opens with **Danh mục mọi thứ ngoài đời** (everything in real life), each kind with its number.
- **A model**: NAME is in small letters without accents, such as `den_giay`. Without `--kind` the kinds are listed. If something of nearly the same name exists, the command says so; if yours is another thing all the same, type it again with `--different`.
  For example: `python3 -m pipeline.model_claim den_giay --vi "Đèn giấy" --kind furniture`. Clothes, hair, shoes, hats, bags, uniforms and ethnic dress are `--kind wear`.
- **An existing model, made better**: find it on the page Danh mục or with `catalogue free`; the line shown there holds its key (where a line says `LOAI`, put the kind of your thing):
  `python3 -m pipeline.model_claim KEY --better "what is better"`. Then **wait**. Begin only when your draft on GitHub has the label `rebuild-agreed`. The old one stays as it is until
  a main developer has compared both and switched over.
- **Reading somebody else's street a second time** needs no claim. The builder sends you a packed folder with a `README.txt`; open your agent in it and follow it, and don't look at the street or their data first. To offer your help, write below their
  pull request.

Before it claims, the command only says what will be public and stops. When you say yes, the agent runs it again with `--person-agreed`. From then on **everybody can see** on GitHub: a draft named `[street] AREA` or
`[model] NAME`, your GitHub name and all you push there. The page Danh mục only says "taken", not by whom.

**Somebody has it already?** The command names their draft and claims nothing. Choose something else or wait: after the days above without a push anybody may take it. When two people claim at once, the lower number holds it.

## Has your street enough photos?
Ask this first, before you download or claim anything. It needs no key and no account:

    python3 -m pipeline street photos Huế "Lê Lợi"

It says yes or not yet. A street can be measured when 360-degree photos (round ones, looking every way) cover at least half of it; ordinary photos look along the
road and show neither house fronts nor kerbs well enough. If there are none, it names the nearest streets that have them, tells you how to take your own and upload them to
Mapillary under your own account, and what you can do at once instead.

## Sources you may use
- **Yes**: photos of Mapillary and KartaView, OpenStreetMap, Overture, Open Buildings, Wikimedia Commons pictures with their licence. A shop's own page only
  for facts (name, number, still open), never its pictures or text.
- **Google Maps, Street View and Google Earth too**, often the newest there is: look, measure, compare, then build it yourself. Note the picture's date; in the data this source is called `google_look`. Where two
  sources disagree the newer one wins; a measurement on the spot and official texts stand above both. Look with the ordinary site or a key of your own; if you are blocked, stop.
- **Never sent in**: Google's pictures, cuts of them, or its 3D meshes. And nothing seen there goes back into OpenStreetMap.
- **You should know**: Google's terms restrict making data from its services. Whether you use it is your own decision. Mapillary and your own photographs are always welcome.
- No photos of your street? Take some and upload them to Mapillary, which blurs faces and number plates. Then everybody can use them.
- The place you want is not on the list? `python3 -m pipeline street area hue 16.4637 107.5909` (a short name of the city, latitude, longitude) says which
  streets round it have enough 360-degree photos to be measured (it needs your Mapillary key). If there are some, [write to the project on GitHub](https://github.com/zintaen/vnciv/issues/new/choose) (an issue): a main developer adds the area with one command.
- What you can't see stays open or is marked as inferred. **Making something up is the one thing that gets the whole work refused.**

## Strangers in photos
Hand in no photo, not even a piece of one. Your work must not contain a private person's face, number plate, name, phone number or address. Shop boards, traffic signs
and house numbers are written down as they are.

## How your work is checked
1. **The machine first.** A street: do roads, houses, trees, lamps and signs stand in their place, at their size, with no kind left out? A model: [eight steps](MODEL_STANDARD.md), with real
   measures and where they are from; the project builds it again from your recipe (the file `recipe.py` your agent writes) on a separate machine without a net, and takes pictures by day and night, near and far.
   You run the same three commands first, each names the next: `python3 -m pipeline.model_gate NAME` (are both files there), `python3 tools/blender/build_recipe.py NAME` (build it), then the command for the pictures that it prints.
   The whole model is one folder, `tools/blender/recipes/NAME`. A small recipe from start to end: `tools/blender/example_post.py`.
2. **A second reader** (streets only): another agent that doesn't know the answers looks at a part again. The two must agree often enough.
3. **A person looks at the pictures.** The owner or a main developer says "accepted". If you or your agent find it good, that means "please look".

Work often comes back. The check says what is wrong, so that it can be mended.

## Handing in
The agent sends it through GitHub after it has asked and you have said yes. From then on **everybody can see** the work and your GitHub name, and the history can't be erased.
Do step 11 of the installation before you send anything for the first time.

## After handing in
Open your pull request: in the folder `vnciv`, on the branch of that work, `gh pr view --web`; or press its name in the [list](https://github.com/zintaen/vnciv/pulls). The checks stand at the bottom. A yellow circle runs, green is good, red has to be mended; press **Details** to read it: lines that begin with `NO` say what is wrong.

| Red | Means | What to do |
|---|---|---|
| `street data`, with `entry-passed` | whoever builds a street for the first time takes a test in reading photos (`street entry`); yours is not graded yet | not your fault: wait for a main developer |
| `street data`, with `sign-off` | the line with your signature is missing | have the agent add it (`git commit -s`) and send again |
| `street data`, with `is not allowed` or `outside` | the work holds files that are not part of it | take them out |
| `street data`, other lines | a figure is missing or wrong | mend what the line names |
| `street pictures` | the street does not show in the game | run `python3 -m pipeline street check AREA` on your computer; if that says nothing, ask |
| anything else | the project's own tests | a main developer has to let them run |

Mended? Run `python3 -m pipeline street check AREA` again (a model: the three commands above), then `git push`. Everything is checked anew; you don't open a second one. **Changes requested** by a person goes the
same way: mend, push, answer below their words.

Once accepted, the work goes into the version being made. **It appears in the game with the next release**, not at once. Your GitHub name stays in the project's history, and a model's source goes with the model.

## When you find a fault
1. In HQ (the work page on your own computer: type `python3 -m pipeline hq open`, it opens in the browser) press **Báo lỗi game** (report a fault): at an entry, at a model, in the help, or in a new message.
2. Write a short title, what you did, what you saw, and whether it was on the map or in role-play; paste the game's address bar. HQ adds computer, browser and version.
3. Press **Xem lại lời báo**. HQ shows faults like it that are already known, and the exact lines everybody will read. Words and picture are public as soon as they are sent: take out phone numbers, addresses and faces yourself.
4. Press **Mở GitHub để gửi**. Nothing is sent before you press the button on GitHub yourself (you need an account). A picture is on the clipboard already: paste it into "Screenshot or console errors".

Without HQ: the [forms on GitHub](https://github.com/zintaen/vnciv/issues/new/choose). A fault that would help somebody do harm or get at other people's data is **never reported in public**: use the
[private page](https://github.com/zintaen/vnciv/security/advisories/new).

## Updating, starting again, removing
- **Update** an old copy: `git switch main`, then `git pull`. In the middle of work, on your own branch: `git fetch origin main`, then `git merge origin/main`.
- **The game's own models** are missing or old: `python3 tools/store.py pull --web`. Files that are right are left alone.
- **Switched off during a download or a measurement**: give the same command again; it goes on where it stopped.
- **Do a street all over**: delete that street's folder in `data/interim/street`, for example `data/interim/street/hcm-57-58/cong-quynh`, then measure again.
- **Remove everything**: delete the folder `vnciv` (photos, models and Python packages are all in it), the folder of the picture browser if you fetched it (Mac `~/Library/Caches/ms-playwright`, Linux `~/.cache/ms-playwright`) and the folder `.config/vnciv` in your home folder (the Mapillary key; Mac: Finder, **Go › Go to Folder**, type `~/.config`). Delete the key on Mapillary's page as well. What you sent to GitHub stays there.

## Ten places where people get stuck
| You see | Do |
|---|---|
| `command not found: uv` or `gh` | close the terminal and open it again; if it stays, repeat step 3 or 9 |
| `No module named pipeline` | you are outside the folder: `cd ~/vnciv` |
| an error about the version of Python | step 4 of the installation |
| `Sign in first` | `gh auth login` in a terminal of your own |
| `The working copy has changes` | earlier work is not put away: have the agent do `git commit -s`, or `git stash` |
| `is held by #...` | somebody else has it: choose another |
| `BUILD chưa mở cho người ngoài dự án` | not open to people from outside yet; the project's page will say when. Every step on your own computer works meanwhile |
| a download breaks off, `not the file expected` | give the command again |
| measuring is slow, the computer is hot | normal; close other programs, plug it in, let it run overnight |
| a model says "Chưa có tệp mẫu trên máy này" | `python3 tools/store.py pull --web` |

Still stuck? Paste the whole line to your agent. If that doesn't help, ask below your pull request or open an issue (Vietnamese or English). Never paste a key or a password.

## You write code?
Run the game: `uv run python -m pipeline serve`, open http://127.0.0.1:8765. How code is written, tested and handed in: [CONTRIBUTING.md](CONTRIBUTING.md). With write access, read [MAINTAINER_GUIDE.md](MAINTAINER_GUIDE.md) too.

## The licence of what you give
It stays yours, and everybody may use it under the project's licences:
- models, code, textures, texts: **MIT** (free use, keep the licence's name);
- measured streets: **ODbL 1.0**, because they build on OpenStreetMap; what is your own in them also **CC BY-SA 4.0** (name the source, keep later versions open).

The line "Signed-off-by" is your word that the work is yours or from allowed sources, holds no photo and none of Google's pictures or meshes, and shows no private person.
In full: [CONTRIBUTING.md](CONTRIBUTING.md#your-sign-off).
