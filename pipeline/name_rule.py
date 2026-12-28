"""One rule for every place where a player reads a name out of OpenStreetMap (notable buildings, the game's labels, the 2D map).

  from pipeline.name_rule import label
  label("Lô A") -> (None, "a number or letters: ..."); label("Chợ Cũ") -> ("Chợ Cũ", None)"""
import re

# Names in the map that are no names for a player to read. Order counts: the first that fits gives the reason.
JUNK = tuple((why, re.compile(p, re.I)) for why, p in (
    ("left over from an import", r"^(hospital|office|apartments?|university|commercial|school|hotel|market|building)_|\bstor(y|ies|eys?)\s*\d+\s*$"),
    ("placeholder", r"^\W*(com+ing soon|test|no ?name|unknown|không (rõ|tên|biết).*|chưa có tên)\W*$"),
    ("a private home", r"^nhà (của )?(tôi|mình|ông|bà|anh|chị|em|mẹ|bố|ba|cô|chú|bác(?! sĩ)|cậu|dì)\b(?!.*(homestay|hotel|lưu niệm|tưởng niệm))"),
    ("holds a phone number", r"(?<!\d)0\d([ .-]?\d){7,9}(?!\d)"),
    ("a remark, not a name", r"\bdo not\b|\?\)?$|this is only|ở đây!"),
    ("no longer there", r"^(?!(khu )?(di tích|bia|đài|đèo|chợ|chánh điện|chính điện|chùa|đình|đền|miếu|điện|am|nhà thờ|thánh thất|thánh địa|thành|cổng|lăng|mộ|tháp|phủ|dinh|văn miếu|cầu)\b).*(\bcũ$|\(cũ\)|\btrụ sở cũ\))|bỏ hoang|\babandoned\b|\bclosed\b"),
    ("a corner shop, no landmark", r"^(TH|tạp hóa|tạp hoá)\s"),
    ("a number or letters: shown only on the building, beside its estate's name", r"^((block|nhà|lô|tòa|toà|toà nhà|tòa nhà|khu|dãy|building|house|tower|khối|chung cư|đơn nguyên)\s*)?([a-z]{1,2}|[a-z]{0,3}[ .-]?\d{1,4}([a-z]\d?)?)$|^[\W\d]+$")))


def label(name):
    """-> (what players may read or None, why not)"""
    name = " ".join((name or "").split(";")[0].split())  # (two names in one field: the first)
    why = "no name" if not name else next((w for w, p in JUNK if p.search(name)), None)
    return (None, why) if why else (name, None)


def demo():
    for n in ("Chánh điện cũ", "Chùa Phước Hải (cũ)", "Chợ Cũ", "Nhà thờ Đức Bà", "Đình Bình Hòa", "Ga Sài Gòn", "Trụ sở Đảng uỷ xã Tân Thanh (UBND xã Kháng Nhật cũ)"):
        assert label(n)[0] == n, n
    for n in ("Trụ sở UBND Ninh Sơn (cũ)", "(cũ) Ủy ban Nhân dân phường Nghĩa Đô", "Viện Kiểm sát Nhân dân huyện Châu Đức cũ", "98(2)", "CT1", "Shade 1 Stories 20", "Comming soon", "Dolphinarium (closed?)", "Tạp hóa Bể Bơi", "", None):
        assert label(n)[0] is None, n


if __name__ == "__main__":
    demo()
