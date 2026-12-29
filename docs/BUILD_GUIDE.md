# Cùng dựng Việt Nam

*(English below.)*

Trang này dành cho người không rành kỹ thuật. Bạn không cần biết lập trình. Một trợ lý AI trên máy của bạn làm phần máy; bạn chọn
việc, nhìn ảnh, quyết định và đồng ý trước mỗi lần cài đặt hay gửi đi.

## Bạn có thể dựng gì
| Việc | Cần máy gì | Mất bao lâu |
|---|---|---|
| **Một mẫu vật**: xe, cây, đồ vật trên phố | máy Mac hoặc Linux bình thường | mẫu tập: vài phút; một chiếc xe: nhiều buổi |
| **Một khu hay một con phố**, đo từ ảnh mở | máy Mac chip M (M1 trở lên), 16 GB bộ nhớ, trống 25 GB | vài giờ máy chạy cho mỗi khu, thêm nhiều giờ bạn và trợ lý nhìn ảnh |
| **Đọc lại** một con phố người khác đã đo | máy Mac hoặc Linux bình thường | vài giờ |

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
| Dựng mẫu vật | công cụ kiểm tra | 32 MB |
| | mẫu có sẵn của game, để xem và so | 860 MB |
| | Blender, chỉ khi dựng xe hay mẫu lớn | vài trăm MB, xem ở blender.org |
| Đo phố | máy nhận diện và đọc ảnh | 4.100 MB |
| | công cụ xử lý ảnh | 1.500 MB |
| | ảnh của mỗi con phố | 100 đến 800 MB |

Dùng mạng tính tiền theo dung lượng thì hãy xem kỹ bảng này. Trợ lý phải nói dung lượng và hỏi bạn trước mỗi lần tải lớn.

## Bắt đầu
1. Mở cửa sổ dòng lệnh (trên Mac: ứng dụng **Terminal**), dán hai dòng sau rồi nhấn Enter:

       git clone --filter=blob:none https://github.com/zintaen/vnciv.git && cd vnciv
       python3 -m pipeline street start

   Được rồi khi bạn thấy một danh sách có `ok` và `--`. `--` là thứ còn thiếu. Lệnh này không cài gì cả.
2. Mở trợ lý AI **trong thư mục `vnciv`** và gõ: `START`
3. Trợ lý hỏi bạn muốn dựng một con phố, một khu hay một mẫu vật. Lần đầu, hãy nói: *"làm mẫu tập trước"*. Đó là một cái cọc tiêu bên đường,
   từ số đo đến lúc máy kiểm, không phải tải thêm gì ngoài 32 MB.

## Được dùng nguồn nào
- **Được**: ảnh Mapillary và KartaView, bản đồ OpenStreetMap, Overture, Open Buildings, ảnh Wikimedia Commons có ghi giấy phép. Trang web của cửa hàng
  chỉ để lấy sự việc (tên, số nhà, còn mở hay không), không chép hình và chữ.
- **Không được**: Google Maps, Street View, Google Earth, kể cả chỉ mở ra xem cho nhớ. Điều khoản của họ không cho làm dữ liệu từ đó.
- Phố chưa có ảnh? Bạn có thể tự đi chụp rồi đăng lên Mapillary; Mapillary tự làm mờ mặt người và biển số. Sau đó ai cũng dùng được.
- Không thấy thì để trống hoặc ghi là suy đoán. **Bịa ra là lỗi duy nhất khiến cả bài bị từ chối.**

## Người lạ trong ảnh
Không gửi ảnh nào, dù chỉ một mảnh cắt ra. Trong bài gửi không được có khuôn mặt, biển số xe, tên, số điện thoại hay địa chỉ của người riêng. Bảng hiệu cửa
hàng, biển báo và số nhà thì được ghi như ngoài đời.

## Bài của bạn được kiểm thế nào
1. **Máy kiểm trước.** Phố: đường, nhà, cây, đèn, biển báo có đúng chỗ, đúng cỡ, đủ loại không. Mẫu vật: tám bước, có số đo thật kèm nguồn.
2. **Người đọc thứ hai** (chỉ với phố): một trợ lý khác, chưa biết đáp án, nhìn lại một phần. Hai bên phải khớp đủ nhiều.
3. **Chủ dự án xem.** Chỉ chủ dự án nói "đạt". Bạn hay trợ lý của bạn thấy đẹp nghĩa là "mời xem", chưa phải là đạt.

Bị trả lại là chuyện thường. Máy nói rõ sai ở đâu để sửa.

## Gửi bài
Trợ lý gửi giúp bạn qua GitHub, sau khi hỏi và bạn đồng ý. Từ lúc đó **ai cũng xem được** bài và tên GitHub của bạn, và lịch sử không xóa được.
Trước khi gửi, vào GitHub **Settings › Emails** bật *Keep my email addresses private* rồi bảo trợ lý dùng địa chỉ riêng mà trang đó cho. Nhận một khu
rồi thì ít nhất ba ngày gửi một lần; lâu hơn, người khác được nhận.

## Giấy phép của phần bạn góp
Bài vẫn là của bạn, và ai cũng được dùng lại theo giấy phép chung của dự án:
- mẫu vật, mã, hình bề mặt, bài viết: **MIT** (dùng tự do, giữ tên giấy phép);
- phố đã đo: **ODbL 1.0**, vì dựa trên OpenStreetMap; phần của riêng bạn thêm **CC BY-SA 4.0** (ghi nguồn, bản làm tiếp cũng phải mở).

Dòng "Signed-off-by" trong bài gửi là lời xác nhận của bạn: bài do bạn làm hoặc từ nguồn được phép, không có ảnh, không có gì từ Google, không nhận ra người
riêng nào. Bản đầy đủ: [CONTRIBUTING.md](CONTRIBUTING.md#your-sign-off).

---

# Build Vietnam with us

For people who aren't technical. You don't need to program. An AI agent on your computer does the machine's part; you choose the work, look at
photos, decide, and say yes before anything is installed or sent.

## What you can build
| Work | Computer | Time |
|---|---|---|
| **A model**: a vehicle, a tree, a thing on the street | an ordinary Mac or Linux computer | the practice piece: minutes; a vehicle: many sittings |
| **An area or a street**, measured from open photos | a Mac with an M chip (M1 or later), 16 GB memory, 25 GB free | some hours of machine time for each area, and many hours of looking at photos |
| **A second reading** of a street somebody else measured | an ordinary Mac or Linux computer | some hours |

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
| Making a model | the checking tools | 32 MB |
| | the game's own models, to look at and compare | 860 MB |
| | Blender, only for vehicles and large models | a few hundred MB, see blender.org |
| Measuring a street | what finds and reads things in photos | 4,100 MB |
| | tools that work on photos | 1,500 MB |
| | photos of each street | 100 to 800 MB |

If you pay for data, read this table with care. The agent has to name the size and ask you before every large download.

## Start
1. Open a terminal (on a Mac: the app **Terminal**), paste these two lines and press Enter:

       git clone --filter=blob:none https://github.com/zintaen/vnciv.git && cd vnciv
       python3 -m pipeline street start

   It worked if you see a list with `ok` and `--`. `--` marks what is missing. This command installs nothing.
2. Open your AI agent **in the folder `vnciv`** and type: `START`
3. The agent asks if you want to build a street, an area or a model. The first time, say: *"the practice piece first"*. It is a guide post at a roadside,
   from its measures to the machine's check, and needs only the 32 MB.

## Sources you may use
- **Yes**: photos of Mapillary and KartaView, OpenStreetMap, Overture, Open Buildings, Wikimedia Commons pictures with their licence. A shop's own page only
  for facts (name, number, still open), never its pictures or text.
- **No**: Google Maps, Street View, Google Earth, not even a look to remember something. Their terms forbid making data from them.
- No photos of your street? Take some and upload them to Mapillary, which blurs faces and number plates. Then everybody can use them.
- What you can't see stays open or is marked as inferred. **Making something up is the one thing that gets the whole work refused.**

## Strangers in photos
Hand in no photo, not even a piece of one. Your work must not contain a private person's face, number plate, name, phone number or address. Shop boards, traffic signs
and house numbers are written down as they are.

## How your work is checked
1. **The machine first.** A street: do roads, houses, trees, lamps and signs stand in their place, at their size, with no kind left out? A model: eight steps, with real
   measures and where they are from.
2. **A second reader** (streets only): another agent that doesn't know the answers looks at a part again. The two must agree often enough.
3. **The project's owner looks.** Only the owner says "approved". If you or your agent find it good, that means "please look".

Work often comes back. The check says what is wrong, so that it can be mended.

## Handing in
The agent sends it through GitHub after it has asked and you have said yes. From then on **everybody can see** the work and your GitHub name, and the history can't be erased.
Before that, switch on *Keep my email addresses private* in GitHub under **Settings › Emails** and tell the agent to use the private address shown there. Once you hold an
area, send something at least every three days; after that others may take it.

## The licence of what you give
It stays yours, and everybody may use it under the project's licences:
- models, code, textures, texts: **MIT** (free use, keep the licence's name);
- measured streets: **ODbL 1.0**, because they build on OpenStreetMap; what is your own in them also **CC BY-SA 4.0** (name the source, keep later versions open).

The line "Signed-off-by" is your word that the work is yours or from allowed sources, holds no photo and nothing from Google, and shows no private person.
In full: [CONTRIBUTING.md](CONTRIBUTING.md#your-sign-off).
