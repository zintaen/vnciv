"""What a builder reads from the commands: Vietnamese, or English with VNCIV_LANG=en. Never both in one line."""
import os


def say(vi: str, en: str) -> str:
    return en if os.environ.get("VNCIV_LANG", "") == "en" else vi


def signed_in() -> str:
    return say("Chưa đăng nhập GitHub (Sign in first): bạn gõ `gh auth login` trong cửa sổ dòng lệnh của chính mình.",
               "Sign in first: the person runs `gh auth login` in a terminal of their own.")


def dirty() -> str:
    return say("Thư mục có việc chưa cất (The working copy has changes): `git status` cho biết tệp nào. Cất bằng `git commit -s` rồi gõ lại lệnh này.",
               "The working copy has changes: `git status` names the files. Commit them (`git commit -s`), then type this again.")


def held(what: str, n: int, mine: bool = False) -> str:
    if mine:
        return say(f"Bạn đang giữ {what} rồi: bài #{n}. Làm tiếp, từ máy nào cũng được: gh pr checkout {n}", f"{what} is yours already: #{n}. Go on with it, from any computer: gh pr checkout {n}")
    return say(f"{what} đang có người giữ, bài #{n}: hãy chọn việc khác.", f"{what} is held by #{n}: choose another")


def publishes(b: str, title: str, days: int) -> str:
    """Before a claim: everything that becomes public, and the question."""
    return say(f"""Nhận việc này là đưa lên GitHub, ai cũng xem được, dưới tên GitHub của bạn:
  - nhánh (bản riêng cho việc này) {b}, nằm trong một bản sao công khai của dự án, lệnh này tạo nó trong tài khoản GitHub của bạn
  - một bài nháp tên '{title}', để người khác biết bạn đang làm. {days} ngày không gửi gì thì người khác nhận được
  - trong mỗi lần gửi: tên và thư điện tử mà git đang ghi. Xem bằng: git config user.name; git config user.email
    Không muốn lộ thư thật thì dùng địa chỉ kín GitHub cho mỗi người: trên trang GitHub bấm hình của bạn, Settings, Emails, chép địa chỉ
    có chữ noreply, rồi gõ: git config user.email ĐỊA-CHỈ-KÍN
  - dòng ký tên của bạn. Ký là bạn nói rằng: đây là việc của chính bạn hay từ nguồn được phép; ai cũng được dùng, sửa và đem bán nó
    (mẫu vật: giấy phép MIT; số liệu phố: ODbL và CC BY-SA, phải ghi nguồn); trong đó không có ảnh chụp, không nhận ra người riêng nào
Đưa lên rồi thì lịch sử không xóa hẳn được. Chưa có gì được gửi cả.
Bạn có đồng ý không? Đồng ý thì gõ lại đúng lệnh này, thêm --person-agreed. Trợ lý: hãy hỏi người dùng, đừng tự thêm.""",
               f"""This publishes under the person's GitHub name, for everybody to see:
  - a branch {b} in a public copy of the project (a fork) that this makes in their account; those who may write here have it in this repository
  - a draft pull request '{title}'; {days} days without a push and others may take it
  - in every commit the name and e-mail that git has for them (git config user.name; git config user.email).
    GitHub gives everybody a private address (Settings, Emails): git config user.email THAT-ADDRESS
  - their sign-off: own work or allowed sources, given to everybody to use, change and sell (models MIT; street data ODbL and CC BY-SA), no photo, no private person
    (docs/CONTRIBUTING.md, "Your sign-off")
What was published stays in the history. Nothing has been sent yet.
Ask the person now. Only when they say yes, run it again with --person-agreed.""")
