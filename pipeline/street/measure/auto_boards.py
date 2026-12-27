# words on the fronts, found and read by itself: both sides in windows of 6.5 x 6 m cut square-on out of the best photos of several dates, read by ocr (macOS), put back on the wall, voted -> joint/auto_boards.json
import sys,os; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
import json,re,subprocess,unicodedata,difflib,time,shutil,numpy as np
from concurrent.futures import ThreadPoolExecutor as T
SW,Z0,Z1,STEP=6.5,1.5,7.5,3.
plain=lambda s:re.sub(r"[^\w]","","".join(c for c in unicodedata.normalize("NFD",s.replace("đ","d").replace("Đ","D")) if not unicodedata.combining(c))).lower()
sim=lambda a,b:difflib.SequenceMatcher(None,plain(a),plain(b)).ratio()
PHONE=re.compile(r"(?:\d[ .()\-]*){7,}"); PRIV=re.compile(r"\b(DS|DSDH|LH|L/H|Liên hệ|ĐT|DT|Tel|Hotline|Mr|Mrs|Ms|GPKD|MST)\b[.:]?",re.I)
def wallline(side):  # middle depth of the front, every metre, out of fronts_depth.json
    D=[d for d in json.load(open("joint/fronts_depth.json")) if d["side"]==side and 2<d["y"]<9]; aa=np.arange(min(d["a"] for d in D),max(d["a"] for d in D)+1); return aa,np.array([np.median([d["o"] for d in D if abs(d["a"]-a)<=2] or [np.nan]) for a in aa])
def windows():
    from geo import xy; from surface import ground_z
    for side in("left","right"):
        aa,oo=wallline(side); ok=np.isfinite(oo); s=1 if side=="left" else -1
        for a in np.arange(aa[0],aa[-1]-1,STEP):
            o=float(np.interp(a+SW/2,aa[ok],oo[ok])); g=float(ground_z(np.array([a+SW/2]),np.array([o]))[0]); q=[np.r_[xy(x,o)[0],g+z] for x,z in((a,Z0),(a+SW,Z0),(a+SW,Z1),(a,Z1))]
            yield side,float(a),o,q if s>0 else [q[1],q[0],q[3],q[2]]
def cut():
    import boards; W=Path("joint/win"); W.mkdir(exist_ok=True); L=list(windows()); t=time.time()
    def one(q):
        side,a,o,P=q; r=[]
        for k,v in enumerate(boards.views(P,8)):
            f=W/f"{side[0]}{a:.0f}_{k}.jpg"; boards.crop(v[1],P,0,0,W=1300,cap=1200).save(f,quality=92); r.append(dict(f=str(f),side=side,a=a,o=round(o,2),date=v[1].date,ppm=round(min(v[2],v[3]))))
        return r
    with T(3) as e: R=[x for r in e.map(one,L) for x in r]
    json.dump(R,open("joint/win.json","w")); print(len(L),"windows",len(R),"cuts",round(time.time()-t),"s",flush=True)
def read():
    t=time.time(); F=[r["f"] for r in json.load(open("joint/win.json"))]; o=subprocess.run([cfg.OCR],input="\n".join(F),text=True,capture_output=True).stdout; Path("joint/win_ocr.jsonl").write_text(o); print("read",len(F),"cuts",round(time.time()-t),"s",flush=True)
def join():
    M={r["f"]:r for r in json.load(open("joint/win.json"))}; B=[]
    for l in Path("joint/win_ocr.jsonl").read_text().splitlines():
        d=json.loads(l); m=M[d["f"]]; L=m["side"]=="left"
        for s,c,x0,y0,x1,y1 in d["t"]:
            if x0<.01 or x1>.99 or len(plain(s))<2: continue  # cut off at the window's edge: a neighbour has it whole
            a0,a1=(m["a"]+SW*x0,m["a"]+SW*x1) if L else (m["a"]+SW*(1-x1),m["a"]+SW*(1-x0)); B.append(dict(s=s,c=c,side=m["side"],a0=a0,a1=a1,z0=Z1-(Z1-Z0)*y1,z1=Z1-(Z1-Z0)*y0,date=m["date"],f=d["f"]))
    G=[]  # one group = one line of words on the wall, whatever each photo made of it
    for b in sorted(B,key=lambda b:-b["c"]*(b["z1"]-b["z0"])):
        ca,cz,h=(b["a0"]+b["a1"])/2,(b["z0"]+b["z1"])/2,b["z1"]-b["z0"]; best=None
        for g in G:
            q=g[0]; qh=q["z1"]-q["z0"]
            if q["side"]!=b["side"] or not .5<h/qh<2: continue
            s=sim(q["s"],b["s"]); ov=min(q["a1"],b["a1"])-max(q["a0"],b["a0"]); near=ov>.5*min(q["a1"]-q["a0"],b["a1"]-b["a0"]) and abs(cz-(q["z0"]+q["z1"])/2)<.6*max(h,qh)
            wide=abs(ca-(q["a0"]+q["a1"])/2)<2 and abs(cz-(q["z0"]+q["z1"])/2)<.6 and s>.7 and len(plain(b["s"]))>3
            if (near and s>.35) or wide:
                if best is None or s>best[0]: best=(s,g)
        if best: best[1].append(b)
        else: G.append([b])
    O=[]
    for g in G:
        day=sorted({b["date"] for b in g}); w=lambda b:b["c"]*(1.5 if b["date"]>="2025" else 1); v=max(g,key=lambda b:sum(w(x)*sim(x["s"],b["s"]) for x in g)*(.6+.4*b["c"])*(1+.02*len(b["s"]))); n=len({b["f"] for b in g}); like=[b for b in g if sim(b["s"],v["s"])>.7]
        if PHONE.search(v["s"]) or PRIV.search(v["s"]): continue
        md=lambda k:round(float(np.median([b[k] for b in like])),2); O.append(dict(side=v["side"],a0=md("a0"),a1=md("a1"),z0=md("z0"),z1=md("z1"),t=v["s"],n=n,n_like=len(like),dates=sorted({b["date"] for b in like}),conf=round(min(.99,1-.75**sum(b["c"] for b in like)),2)))
    json.dump(sorted(O,key=lambda q:(q["side"],q["a0"])),open("joint/auto_boards.json","w"),ensure_ascii=False,indent=0); print(len(B),"readings ->",len(O),"lines,",sum(o["conf"]>=.5 for o in O),"with conf >= .5")
if __name__=="__main__":
    for k in(sys.argv[1:] or ["cut","read","join"]): globals()[k]()
