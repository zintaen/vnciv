# the street at work: its folder is env STREET (default: the trial street's, beside the scripts); cfg.json there: {name, x0, y0, day, kl, kr} (kl, kr = kerb lines [[a,o]..], auto_kerbs.py)
import os,json,collections
CORES=max(1,(os.cpu_count() or 2)//2)  # half of the machine at most; read before numpy, torch and OpenCV start
for k in("OMP_NUM_THREADS","OPENBLAS_NUM_THREADS","VECLIB_MAXIMUM_THREADS","OPENCV_FOR_THREADS_NUM"): os.environ.setdefault(k,str(CORES))
from pathlib import Path
H=Path(__file__).resolve().parent; MODELS=Path(os.environ.get("VNCIV_STREET_MODELS") or H/"models"); OCR=os.environ.get("VNCIV_STREET_OCR") or str(H/"ocr"); KEY=Path(os.environ.get("VNCIV_MAPILLARY_KEY_FILE") or "~/.config/vnciv/mapillary_token").expanduser(); DIR=Path(os.environ.get("STREET") or H).resolve(); os.chdir(DIR)
S=json.loads(Path("cfg.json").read_text()) if Path("cfg.json").exists() else {}
def day():  # the day with the most round photos in the reconstruction: it is measured from, the others check and update it
    if S.get("day"): return S["day"]
    C=json.load(open("joint/cams.json")); return collections.Counter(c["date"] for c in C if c["pano"] or not any(q["pano"] for q in C)).most_common(1)[0][0]  # flat photos stand in where no round one is
def mid():  # o of the middle of the road: left and right of the street are told apart here
    kl,kr=S.get("kl"),S.get("kr"); return (sum(o for _,o in kl)/len(kl)+sum(o for _,o in kr)/len(kr))/2 if kl and kr else -2.
def put(**k): S.update(k); Path("cfg.json").write_text(json.dumps(S,ensure_ascii=False,indent=1))
def clock(m): return "gopro" not in str(m.get("make") or "").lower()  # is the hour of this photo to be believed? (rule by camera: all GoPro drives held against the sun were wrong, most by the 7 hours to UTC, some by other amounts; phones were right)
