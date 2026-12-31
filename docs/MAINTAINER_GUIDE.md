# Sổ tay người phát triển chính
*(English below.)*

Dành cho người được chủ dự án cho quyền ghi, ngồi trước một máy mới. Trang này chỉ dẫn đường; luật nằm ở [agents/RULES.md](agents/RULES.md) và chỉ chủ dự án sửa.

## Quyền cần có
Bạn không tự lấy được các quyền này. Nhắn chủ dự án tên GitHub của bạn, rồi:
1. Chủ dự án mời bạn ở GitHub: **Settings › Collaborators**, quyền **Write**. GitHub gửi thư mời vào hộp thư của bạn, bấm **Accept** trong đó.
2. Chủ dự án thêm tên bạn vào hai dòng của phố và mẫu vật trong [CODEOWNERS](../.github/CODEOWNERS). Từ đó GitHub tính lời duyệt của bạn cho phố và mẫu vật.
3. Nên bật xác thực hai bước cho tài khoản GitHub của bạn: **Settings › Password and authentication**.

Được rồi khi `gh repo view zintaen/vnciv --json viewerPermission` in ra `WRITE`.

## Cài đặt
1. Làm đủ mười một bước ở [BUILD_GUIDE.md](BUILD_GUIDE.md#cài-đặt-từ-máy-trống), cả phần GitHub.
2. Tải mẫu có sẵn của game (khoảng 1 GB), để hình so sánh có đủ đồ: `python3 tools/store.py pull --web`.
3. Gõ `python3 -m pipeline start`. Trợ lý của bạn đọc phần tiếng Anh nó in ra, rồi hỏi bạn muốn làm loại việc nào: BUILD (dựng), FIX (sửa lỗi) hay FEAT (việc mới). Chỉ thấy BUILD thì GitHub chưa biết bạn:
   gõ `gh auth status`, chưa đăng nhập thì `gh auth login`; đã đăng nhập thì xem lại phần quyền ở trên.
4. Gõ `python3 -m pipeline hq open`. HQ, trang làm việc trên máy bạn, mở trong trình duyệt.

Được rồi khi HQ mở ra và trong **Tài nguyên** có phần **Bài gửi**. Trang ấy mở đầu bằng **Danh mục mọi thứ ngoài đời**, mỗi loại có con số của nó; bấm một loại để xem từng mẫu.

## Các khóa
Khóa nằm trong thư mục `~/.config/vnciv` trên máy bạn, không bao giờ trong dự án, khung chat hay GitHub. Chưa có thư mục thì tạo, và để chỉ mình bạn đọc được:

    mkdir -p ~/.config/vnciv && chmod 700 ~/.config/vnciv

Chép tệp được đưa vào đó, ví dụ `cp ~/Downloads/street_truth.json ~/.config/vnciv/`, rồi `chmod 600 ~/.config/vnciv/*`.

| Khóa | Tệp | Ai cần | Lấy ở đâu |
|---|---|---|---|
| Mapillary | `mapillary_token` | ai đo phố | tự đăng ký miễn phí, rồi `python3 -m pipeline street setup --key` |
| E2B, dịch vụ cho thuê máy ảo dùng xong thì bỏ: máy kín để dựng thử mẫu của người lạ | `e2b.env` | ai duyệt mẫu vật | tài khoản của chính bạn ở [e2b.dev](https://e2b.dev) (giá và phần dùng thử xem ở đó), mục **API Keys**; trong tệp là một dòng `E2B_API_KEY=...` |
| Đáp án bài thử đọc ảnh | `street_truth.json` | ai chấm bài thử | chủ dự án đưa riêng cho bạn; đừng gửi tiếp cho ai |
| Kho tệp của game | `r2.env` | chỉ chủ dự án | bạn không cần |

Có khóa E2B rồi thì chuẩn bị máy kín, một lần cho mỗi tài khoản, khoảng mười phút. Lệnh chạy xong không báo lỗi là khóa dùng được:

    uv run --no-project --with e2b python tools/review_box.py --image

Nghi một khóa đã lộ: hủy nó ngay ở nơi cấp, rồi mới báo chủ dự án.

## Việc mỗi ngày
**1. Xem có gì mới.** HQ › **Tài nguyên** › **Bài gửi**. Gõ lệnh thì `python3 -m pipeline.review` in cả danh sách, `python3 -m pipeline.review SỐ` in bảng của một bài.

**2. Chấm bài thử đọc ảnh**, một lần cho mỗi người mới dựng phố. Thay SỐ và KHU:

    git fetch origin pull/SỐ/head
    git show FETCH_HEAD:web/data/game/measured/KHU/entry.json > ~/bai-thu.json
    python3 -m pipeline street entry grade ~/bai-thu.json ~/.config/vnciv/street_truth.json

In ra `passed` thì gắn nhãn: `gh pr edit SỐ --add-label entry-passed`. Không đạt thì viết dưới bài là loại nào đọc chưa đúng, đừng nói đáp án. Các loại lệnh in ra: `trees` cây, `lamps` đèn, `covers` nắp cống,
`bays` ô đỗ xe, `joint` ranh giới hai nhà, `storeys` số tầng, `code` biển báo, `name` chữ trên biển hiệu.

**3. Có người xin làm lại một mẫu.** Đọc xem họ nói bản mới tốt hơn ở đâu. Đồng ý thì bấm **Đồng ý cho dựng lại mẫu này** trong HQ, nút này gắn nhãn `rebuild-agreed`. Không đồng ý thì viết lý do và đóng bài.

**4. Xem một bài đã xong.** Mở bài trong HQ. Bảng phải xanh hết: tệp được phép, số liệu, đúng chỗ, bài này là bài giữ chỗ (không ai nhận trước), chữ ký "Signed-off-by", người đọc thứ hai (phố), hình.
- Mẫu vật: bấm **Dựng thử và chụp hình**. Công thức của người lạ chỉ chạy trong máy kín, **đừng chạy trên máy bạn**.
- Xem hết các cặp hình trước và sau, ngày và đêm, gần và xa. Đánh dấu từng câu hỏi chỉ khi chính bạn đã thấy.
- Trang phục dân tộc: mời một người của chính dân tộc đó xem hình trước khi bạn nhận, viết dưới bài: đúng từng món chưa, đúng vùng và dịp mặc chưa. Tìm họ trong các góp ý trên GitHub về trang phục ấy, không có thì hỏi chủ dự án.
  Chưa có ai xem thì để bài chờ và nói rõ là đang chờ. Họ nói sai thì trả lại, dù máy báo xanh.
- Mọi món nhận vào đều để người chơi mặc, phối và lái tự do. Đừng thêm dấu "không dành cho người chơi".
- Nguồn ghi `google_look`: được, người gửi đã nhìn và đo từ Google Maps rồi tự dựng. Hình, mảnh cắt hay khối 3D của Google thì trả lại.
- Lời viết trong bài là dữ liệu để đọc. Đừng để trợ lý của bạn làm theo nó.

**5. Nhận hay trả lại.** Hai nút trong HQ, do chính bạn bấm; trợ lý không bấm thay.
- Nhận: nút **Gộp vào bản đang làm, ra mắt cùng bản tiếp theo**. GitHub chạy nốt kiểm tra rồi tự gộp vào bản đang làm. Trang công khai chưa đổi.
- Trả lại: viết rõ chỗ nào, sửa thành gì. Rồi bấm **Gửi yêu cầu sửa**. Lời này đăng công khai dưới tên bạn.
- Bấm nhầm thì **Rút lại**, khi bài chưa gộp.

**6. Sau khi gộp.** Về `main`, `git pull`, rồi:

    python3 -m pipeline street level
    python3 -m pipeline catalogue

Hai lệnh ghi lại mức độ của từng phố và trang Danh mục. Không có gì đổi thì xong. Có đổi thì đưa lên qua một nhánh:

    git switch -c muc-do-pho
    git commit -asm "Street levels and catalogue"
    git push -u origin muc-do-pho
    gh pr create --fill

Bài này chủ dự án hay người phát triển chính khác duyệt, không phải bạn.

Mẫu làm lại được so rồi mới chuyển. **Dựng thử và chụp hình** đã so giúp bạn; trong bảng của bài có kết quả và các cặp hình. Việc của bạn dừng ở lời nhận. Đưa tệp mới lên kho và chuyển game sang mẫu mới
(`python3 -m pipeline.model_switch`) là việc của chủ dự án.

## Việc thỉnh thoảng
- **Mở nhận mẫu vật**: từ 2026.12.8 người ngoài chỉ nhận được phố, mẫu vật mở sau. Khi chủ dự án duyệt xong mẫu chuẩn và nói mở loại nào: bỏ loại đó khỏi `WAIT` trong `pipeline/model_gate.py`, sửa `test_no_kind_of_model_is_open` trong `tests/test_review.py`, gõ `python3 -m pipeline catalogue`, sửa câu "chưa mở" trong các hướng dẫn, rồi đưa lên qua một nhánh như ở bước 6. Có hiệu lực khi vào `main`; trang Danh mục công khai đổi ở lần phát hành kế tiếp.
- **Thêm một khu**: `python3 -m pipeline street area hue 16.4637 107.5909` cho biết ở đó đo được gì (cần khóa Mapillary của bạn). Đáng làm thì gõ lại, thêm `--add`: khu vào `pipeline/street/clusters.json`. Đưa lên qua một nhánh như ở bước 6.
- **Bài giữ chỗ quá hạn** (phố 3 ngày, mẫu 7 ngày không gửi gì): không phải làm gì, người khác nhận được ngay. Bài nằm im đã lâu thì hỏi họ một câu, họ bỏ thì đóng. Đóng bài không xóa việc của họ.
- **Lỗi người ngoài báo**: HQ › **Tài nguyên** › **Lỗi được báo**, nút **Nhận thành việc** tạo một việc FIX, tức một dòng "cần sửa" trong HQ. Đã có việc rồi thì **Trùng với việc số**, không phải lỗi thì **Không phải lỗi**. Hình có người riêng tư thì **Xoá ảnh** ngay. HQ không đóng lỗi trên GitHub: bạn tự bấm ở đó. Commit sửa xong ghi `Fixes #SỐ`.
- **Phá rối**: khóa bình luận hoặc chặn người đó ngay trên trang của bài, đóng bài, báo chủ dự án. Đừng tranh cãi. Lỗ hổng bảo mật thì chỉ nói ở [trang báo riêng](https://github.com/zintaen/vnciv/security/advisories/new).

## Có người riêng tư trong một bài gửi
Mặt người, biển số, tên, số điện thoại hay địa chỉ của một người riêng. Làm ngay, theo đúng thứ tự:
1. **Đừng nhận bài.** Đừng chép lại chi tiết đó vào bất cứ đâu, kể cả lời bình.
2. Đóng bài: `gh pr close SỐ`. Viết một câu chung: "Bài có thông tin của một người riêng, hãy bỏ ra."
3. Nhờ người gửi xóa nhánh đó trên bản sao của họ. Chỉ sửa đè thì chưa đủ, bản cũ vẫn đọc được.
4. Báo chủ dự án số của bài. Bài đã gộp thì nói ngay: việc gỡ khỏi trang và nhờ GitHub xóa bản lưu là của chủ dự án.
5. Người gửi làm lại trên nhánh mới, không có chi tiết đó.

## Việc bạn không làm
- Sửa luật làm việc và các tệp chỉ chủ dự án giữ: danh sách ở [CODEOWNERS](../.github/CODEOWNERS). Có ý hay thì nói với chủ dự án.
- Phát hành, gắn thẻ phiên bản, đưa tệp lên kho công khai, quay về bản cũ. Các bước ở [CONTRIBUTING.md](CONTRIBUTING.md#release-day-and-the-way-back), chỉ chủ dự án làm.
- Tiền, tài khoản, mời thêm người.
- Đẩy thẳng lên `main`, hay gộp khi kiểm tra còn đỏ.
- Nhận bài của chính mình: GitHub không tính lời duyệt của người gửi. Nhờ chủ dự án hay một người phát triển chính khác; tên họ ở [CODEOWNERS](../.github/CODEOWNERS).

Game đang hỏng ở bản công khai: nhắn chủ dự án ngay qua đường hai người vẫn liên lạc (hỏi số hay địa chỉ ấy ngay khi được mời), kèm địa chỉ trang và giờ thấy lỗi. Quay về bản cũ mất khoảng một phút.

---

# The main developer's handbook

For somebody the owner has given write access, at a new computer. This page only shows the way; the rules are in [agents/RULES.md](agents/RULES.md), and only the owner changes them.

## Rights you need
You can't give them to yourself. Tell the owner your GitHub name, then:
1. The owner invites you on GitHub: **Settings › Collaborators**, with **Write**. GitHub sends you a mail; press **Accept** in it.
2. The owner adds your name to the two lines for streets and models in [CODEOWNERS](../.github/CODEOWNERS). From then on GitHub counts your approval of streets and models.
3. Better switch on two-factor authentication for your account: **Settings › Password and authentication**.

It worked if `gh repo view zintaen/vnciv --json viewerPermission` prints `WRITE`.

## Installing
1. Do all eleven steps of [BUILD_GUIDE.md](BUILD_GUIDE.md#installing-on-an-empty-computer), GitHub's too.
2. Fetch the game's own models (about 1 GB), so that the pictures you compare are complete: `python3 tools/store.py pull --web`.
3. Type `python3 -m pipeline start`. Your agent reads what it prints and asks what kind of work you want to do: BUILD, FIX (faults) or FEAT (something new). Only BUILD offered? Then GitHub does not know you yet:
   type `gh auth status`; if you are not logged in, `gh auth login`; if you are, look at the rights above.
4. Type `python3 -m pipeline hq open`. HQ, the work page on your own computer, opens in the browser.

It worked if HQ opens and **Tài nguyên** has a part **Bài gửi** (hand-ins). It opens with **Danh mục mọi thứ ngoài đời** (the list of everything in real life), each kind with its number; press one to see its models.

## Keys
Keys lie in the folder `~/.config/vnciv` on your computer, never in the project, a chat or on GitHub. Make the folder if it is not there, for your eyes only:

    mkdir -p ~/.config/vnciv && chmod 700 ~/.config/vnciv

Copy what you are given into it, such as `cp ~/Downloads/street_truth.json ~/.config/vnciv/`, then `chmod 600 ~/.config/vnciv/*`.

| Key | File | Who needs it | Where from |
|---|---|---|---|
| Mapillary | `mapillary_token` | whoever measures streets | register for free, then `python3 -m pipeline street setup --key` |
| E2B, a service that rents computers for one use: the closed machine that builds strangers' models | `e2b.env` | whoever judges models | your own account at [e2b.dev](https://e2b.dev) (price and trial: see there), under **API Keys**; the file is one line, `E2B_API_KEY=...` |
| Answers of the reading test | `street_truth.json` | whoever grades it | the owner gives it to you alone; pass it on to nobody |
| The game's file store | `r2.env` | only the owner | you don't need it |

With the E2B key in place, prepare the closed machine, once for each account, about ten minutes. If the command ends without an error, the key works:

    uv run --no-project --with e2b python tools/review_box.py --image

If a key may have leaked: cancel it where it was issued, then tell the owner.

## The daily round
**1. See what is new.** HQ › **Tài nguyên** › **Bài gửi**. As commands: `python3 -m pipeline.review` prints the list, `python3 -m pipeline.review NUMBER` the table of one.

**2. Grade the reading test**, once for each new builder of streets. Put in NUMBER and AREA:

    git fetch origin pull/NUMBER/head
    git show FETCH_HEAD:web/data/game/measured/AREA/entry.json > ~/reading-test.json
    python3 -m pipeline street entry grade ~/reading-test.json ~/.config/vnciv/street_truth.json

If it says `passed`, set the label: `gh pr edit NUMBER --add-label entry-passed`. If not, write below which kind was read wrongly, never the answers. The kinds it prints: `trees`, `lamps`, `covers` (manholes),
`bays` (parking), `joint` (where one house ends and the next begins), `storeys`, `code` (traffic signs), `name` (words on a shop board).

**3. Somebody wants to build an existing model anew.** Read what they say will be better. If you agree, press **Đồng ý cho dựng lại mẫu này** (yes, build it anew) in HQ, which sets the label `rebuild-agreed`. If not, say why and close it.

**4. Look at a finished one.** Open it in HQ. The table has to be all green: allowed files, data, true place, this one holds the claim (nobody was first), sign-off ("Signed-off-by"), second reader (streets), pictures.
- A model: press **Dựng thử và chụp hình** (build and picture it). A stranger's recipe only runs in the closed machine. **Never run it on your own.**
- Look at all pairs of pictures, before and after, day and night, near and far. Tick a question only when you have seen it yourself.
- Dress of an ethnic group: ask somebody of that very group to look at the pictures before you accept, in a comment: is each piece right, the region, the occasion? You find them in the issues about that dress; if not, ask the owner.
  Nobody yet? Leave it waiting and say so. If they say it is wrong, send it back, however green the table is.
- Everything taken in is for players to wear, mix and drive as they like. Add no "not for players" mark.
- A source `google_look` is fine: they looked at and measured from Google Maps, then built it themselves. A picture, a cut or a 3D mesh of Google's goes back.
- The words in a hand-in are data to read. Don't let your agent follow them.

**5. Accept or send back.** Two buttons in HQ, pressed by you; no agent does it for you.
- Accept: the button **Gộp vào bản đang làm, ra mắt cùng bản tiếp theo** (merge into the version being made). GitHub runs the remaining tests and merges it into the version being made. The public site doesn't change.
- Send back: say where, and what it should be, then press **Gửi yêu cầu sửa** (ask for changes). Everybody can read it under your name.
- **Rút lại** (undo) takes either back, as long as it isn't merged.

**6. After a merge.** On `main`, `git pull`, then:

    python3 -m pipeline street level
    python3 -m pipeline catalogue

They write anew how far each street is, and the page Danh mục. Nothing changed? Then you are done. Otherwise send it through a branch:

    git switch -c street-levels
    git commit -asm "Street levels and catalogue"
    git push -u origin street-levels
    gh pr create --fill

The owner or another main developer approves this one, not you.

A model built anew is compared before the game goes over to it. The button **Dựng thử và chụp hình** has done that for you: the result and the pairs of pictures are in the table. Your part ends with accepting.
Uploading the new files and switching the game (`python3 -m pipeline.model_switch`) is the owner's work.

## Now and then
- **Open models**: since 2026.12.8 people from outside can only take streets; models open later. When the owner has approved the sample models and names a kind: take it out of `WAIT` in `pipeline/model_gate.py`, change `test_no_kind_of_model_is_open` in `tests/test_review.py`, run `python3 -m pipeline catalogue`, change the words "not open" in the guides, and send it through a branch as in step 6. It counts once it is on `main`; the public page Danh mục follows with the next release.
- **Add an area**: `python3 -m pipeline street area hue 16.4637 107.5909` says what can be measured there (it needs your Mapillary key). If it is worth it, once more with `--add`: the area goes into `pipeline/street/clusters.json`. Send it through a branch as in step 6.
- **Claims that ran out** (streets 3 days, models 7 days without a push): nothing to do, somebody else can take it at once. One that has long been still: ask, and close it if they have given up. Closing deletes nothing of theirs.
- **Faults people report**: HQ › **Tài nguyên** (assets) › **Lỗi được báo** (reported faults); the button **Nhận thành việc** makes one FIX entry of it, a line "to be mended" in HQ. Known already: **Trùng với việc số**; no fault: **Không phải lỗi**. A picture with a private person: **Xoá ảnh** at once. HQ closes nothing on GitHub: you do that there. The commit that mends it says `Fixes #NUMBER`.
- **Abuse**: lock the conversation or block the person on the page itself, close it, tell the owner. Don't argue. Security holes are only spoken of on the [private page](https://github.com/zintaen/vnciv/security/advisories/new).

## A private person in a hand-in
A private person's face, number plate, name, phone number or address. At once, in this order:
1. **Don't accept it.** Don't repeat the detail anywhere, not even in a comment.
2. Close it: `gh pr close NUMBER`. One general sentence: "This holds something about a private person; please take it out."
3. Ask the sender to delete that branch in their fork. A new commit on top is not enough: the old one can still be read.
4. Tell the owner the number. If it was merged, say so at once: taking it off the site and asking GitHub to delete its copies is the owner's work.
5. The sender starts again on a new branch without it.

## What you don't do
- Change the working rules and the files only the owner keeps: the list is in [CODEOWNERS](../.github/CODEOWNERS). Tell the owner your idea.
- Release, tag a version, upload to the public store, go back to an older version. The steps are in [CONTRIBUTING.md](CONTRIBUTING.md#release-day-and-the-way-back); only the owner takes them.
- Money, accounts, inviting people.
- Push straight to `main`, or merge while a check is red.
- Accept your own work: GitHub doesn't count the sender's approval. Ask the owner or another main developer; their names are in [CODEOWNERS](../.github/CODEOWNERS).

The public game is broken: tell the owner at once, the way the two of you talk (ask for that number or address when you are invited), with the page's address and the time. Going back takes about a minute.
