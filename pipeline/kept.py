"""What takes long to count is answered at once with the last count, and counted again behind the answer (HQ's library, rules and overview:
on a computer that is busy one count took 20 to 80 seconds, and the page waited for it)."""
import contextlib
import json
import os
import threading
import zlib
from pathlib import Path

ALL = {}
LATER = 4  # s: the page that asks gets its other files first


class Kept:
    """make(): what is kept, plain JSON. stamp(): names what it was made from; the same stamp: nothing is counted (without it: always).
    file: where it stays for the next start of the server; its folder is not made. code: the files that say how it is counted."""

    def __init__(self, make, stamp=None, file=None, code=()):
        self.make, self.stamp, self.file = make, stamp, file
        self.code = zlib.crc32(b"".join(Path(f).read_bytes() for f in code))
        self.value, self.at, self.old, self.busy = None, None, False, threading.Lock()

    def get(self):
        if self.value is None:
            self._load()
        if self.value is None or self.old:  # (nothing yet, or this server itself has just written: the person waits for what is true)
            with self.busy:
                if self.value is None or self.old:
                    self._count()
        elif self.busy.acquire(blocking=False):
            (t := threading.Timer(LATER, self._behind)).daemon = True
            t.start()
        return self.value

    def _load(self):
        with contextlib.suppress(OSError, ValueError, KeyError, TypeError):
            d = json.loads(self.file.read_text(encoding="utf-8")) if self.file else {}
            if d.get("code") == self.code:
                self.at, self.value = d["at"], d["value"]

    def _count(self, at=None):
        self.old = False  # (first: what is written while this counts makes it old again)
        try:
            at = at or (self.stamp() if self.stamp else None)
            self.value, self.at = self.make(), at
        except BaseException:
            self.old = True
            raise
        if self.file and self.file.parent.is_dir():
            tmp = self.file.with_suffix(f".{os.getpid()}")
            with contextlib.suppress(OSError):  # (a full disk: the next start counts again)
                tmp.write_text(json.dumps({"code": self.code, "at": self.at, "value": self.value}, ensure_ascii=False), encoding="utf-8")
                tmp.replace(self.file)

    def _behind(self):
        try:
            at = self.stamp() if self.stamp else None
            if self.old or at is None or at != self.at:
                self._count(at)
        except Exception as e:  # (the last count stays; the next question tries again, and says what is wrong)
            self.old = True
            print("kept:", type(e).__name__, e, flush=True)
        finally:
            self.busy.release()


def kept(key, *a, **k):
    """the one of that name"""
    return ALL.get(key) or ALL.setdefault(key, Kept(*a, **k))


def old():
    """this server has written something: whoever asks next waits for a new count"""
    for k in list(ALL.values()):
        k.old = True


def stamp(*places):
    """names the state of files and folders (with everything in them): how many, how big, the times"""
    def walk(p):
        try:
            with os.scandir(p) as D:
                for e in D:
                    if e.is_dir():
                        yield from walk(e.path)
                    else:
                        s = e.stat()
                        yield e.path, s.st_mtime_ns, s.st_size
        except NotADirectoryError:
            s = os.stat(p)
            yield str(p), s.st_mtime_ns, s.st_size
        except FileNotFoundError:
            pass
    return zlib.crc32(repr(sorted(x for p in places for x in walk(p))).encode())
