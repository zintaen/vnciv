# one street, one command: python3 street.py "Name as in OpenStreetMap" LON LAT [--since 2023-01] [--from STEP] [--only STEP]
# -> ../streets/SLUG/: street.json (data file for the game), check/*.jpg (proof), doubtful.json (what to look at), times.json. Run it again to go on where it stopped.
import sys,os,re,json,time,subprocess,threading,unicodedata; from pathlib import Path
H=Path(__file__).resolve().parent; A=sys.argv[1:]
opt=lambda k,d=None:A[A.index(k)+1] if k in A else d
if "--dir" in A: D=Path(opt("--dir")).resolve(); C=json.loads((D/"cfg.json").read_text())  # a piece of a cluster (pipeline/street/work.py): the folder and its cfg.json are there
else:
    name,lon,lat=A[0],float(A[1]),float(A[2]); slug=re.sub(r"[^a-z0-9]+","-","".join(c for c in unicodedata.normalize("NFD",name.replace("Đ","D").replace("đ","d")) if not unicodedata.combining(c)).lower()).strip("-"); D=H.parent/"streets"/slug; D.mkdir(parents=True,exist_ok=True)
    C=json.loads((D/"cfg.json").read_text()) if (D/"cfg.json").exists() else {}
    C={**dict(name=name,box=[lon-.004,lat-.004,lon+.004,lat+.004],since=opt("--since","2023-01"),since_flat="2024-06",thin=6),**C}; (D/"cfg.json").write_text(json.dumps(C,ensure_ascii=False,indent=1))
for d in("joint","check"): (D/d).mkdir(exist_ok=True)
PIN={p.split("==")[0]:p for p in os.environ.get("VNCIV_STREET_PACKAGES","").split()}; PY=["--python","3.13"] if PIN else []  # tested versions
B="numpy pillow opencv-python-headless".split(); HV=os.environ.get("HEAVY")
STEPS=[("map","street_get.py osm",B,"o.json"),("heights","ob_get.py",["numpy","pyproj","rasterio"],None),("list","street_get.py meta",B,"street_meta.json"),("photos","fetch.py",B,"photos.json"),
 ("reconstruct","joint.py",["pycolmap","numpy","pillow"],"joint/sparse/0/images.bin"),("place","georef.py",["pycolmap","numpy"],"joint/cams.json"),("upright","upright.py",B,"joint/up.json"),("place2","georef.py",["pycolmap","numpy"],None),
 ("relief","relief.py",B,"joint/relief.json"),("relief2","relief.py others",B,None),("ground0","surface.py",B,"joint/surface.json"),("life","life_count.py",["torch","torchvision",*B],"joint/life.jsonl"),("kerbs","auto_kerbs.py --put",B,"joint/auto_kerbs.json"),("ground","surface.py",B,None),("groundpic","ground_pic.py",B,"check/ground0.jpg"),
 ("walls","fronts_depth.py",B,"joint/fronts_depth.json"),("detect","detect.py",["torch","torchvision","transformers",*B],None),("places","places.py",B,"joint/places.json"),("side","side.py",["torch","torchvision","transformers",*B],"joint/side.jsonl"),("trees","sideplaces.py",B,"joint/side.json"),("top","top.py",["torch","torchvision","transformers",*B],"joint/top.json"),("marks","marks.py",B,"joint/marks.json"),("bays","bays.py",B,"joint/bays.json"),
 ("read","auto_boards.py",B,"joint/auto_boards.json"),("read2","vlm_boards.py",B,"joint/vlm_boards.json"),("look","confirm.py",B,"joint/paving.json"),("signs","auto_signs.py",B,"joint/auto_signs.json"),("tops","auto_heights.py",B,"joint/auto_top.json"),("fronts","auto_fronts.py",B,"joint/auto_fronts.json"),("write","auto_write.py",[*B,"shapely","pyproj"],None)]
t0=[]
def watch(p):  # memory of the step with all its children, MB, every 3 s; of a big process the larger of ps (misses graphics memory) and macOS footprint (misses mapped model files)
    pk=0; t0.clear(); fp=lambda a:int((re.findall(r"phys_footprint: (\d+) MB",subprocess.run(["footprint","-p",a],capture_output=True,text=True).stdout) or [0])[0]) if sys.platform=="darwin" else 0
    while p.poll() is None:
        R=[l.split(None,3) for l in subprocess.run(["ps","-Ao","pid,ppid,rss,comm"],capture_output=True,text=True).stdout.splitlines()[1:]]; S={p.pid}; n=0
        while len(S)!=n: n=len(S); S|={int(a) for a,b,*_ in R if int(b) in S}
        if not t0 and any(int(a) in S and re.search(r"(^|/)uv$",q) for a,_,_,q in R): t0.append(time.time())
        pk=max(pk,sum(max(int(m)//1024,fp(a) if int(m)>3e5 else 0) for a,_,m,_ in R if int(a) in S)); time.sleep(3 if pk>400 else .5)
    return pk
T=json.loads((D/"times.json").read_text()) if (D/"times.json").exists() else {}; go=opt("--from"); only=opt("--only"); env={**os.environ,"STREET":str(D)}
for n,cmd,pk,out in STEPS:
    if only and n!=only: continue
    if go==n: go=None
    elif go: continue
    elif not only and n in T and (out is None or (D/out).exists()) and n!="write": continue
    t=time.time(); log=D/"check"/f"{n}.log"; c=["uv","run","--no-project",*PY,*sum((["--with",PIN.get(p,p)] for p in pk),[]),"python","-I",str(H/cmd.split()[0]),*cmd.split()[1:]]
    c=["nice","-n","5" if HV else "15",*c]; c=["sh",str(H/"polite.sh"),*c] if HV and n not in ("map","heights","list","photos") else c  # the first four only fetch, on less than one core; (heavy.sh gives 10 itself; every step takes a slot, one step at a time)
    r=subprocess.Popen(c,cwd=D,env=env,stdout=log.open("w"),stderr=subprocess.STDOUT); PK=watch(r)
    if t0: t=t0[0]  # waiting for the slot is not the step's time
    T[n]=round(time.time()-t); MP=json.loads((D/"peak_mb.json").read_text()) if (D/"peak_mb.json").exists() else {}; MP[n]=dict(mb=PK,load=round(os.getloadavg()[0],1)); (D/"peak_mb.json").write_text(json.dumps(MP)); (D/"times.json").write_text(json.dumps(T)); last=log.read_text().strip().splitlines()[-1:] or [""]; print(f"{n:12}{T[n]:6} s {PK:6} MB {last[0][:150]}",flush=True)
    if r.returncode: T.pop(n); (D/"times.json").write_text(json.dumps(T)); sys.exit(f"stopped at {n}: see {log}")
print("done",D,sum(T.values()),"s")
