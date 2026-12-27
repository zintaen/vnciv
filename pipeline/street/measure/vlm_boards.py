# second reading of every other window of auto_boards.py (they overlap by half) where the plain reader saw a line on two photos: up to 4 cuts, a different photo day each, newest first -> joint/vlm_boards.json
# tried on two streets: all windows 17 and 36 names in 1329 and 2286 s, this choice 17 and 33 in 400 and 846 s, one tight cut a board 16 and 25 in 184 and 403 s
import sys,os,json,time; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
import vlm; from concurrent.futures import ThreadPoolExecutor as T
S=dict(type="object",properties=dict(signs=dict(type="array",maxItems=8,items=dict(type="object",properties=dict(text=dict(type="string")),required=["text"]))),required=["signs"])
Q="Read the names on the shop signs in this street photo exactly as written, with Vietnamese accents. Only text you can really read; an empty list if none. No phone numbers."
W=json.load(open("joint/win.json")); G={}
B=[b for b in json.load(open("joint/auto_boards.json")) if b["n"]>=2]; first={s:min((w["a"] for w in W if w["side"]==s),default=0) for s in("left","right")}
for w in W:
    if round((w["a"]-first[w["side"]])/3)%2==0 and any(b["side"]==w["side"] and w["a"]<(b["a0"]+b["a1"])/2<w["a"]+6.5 for b in B): G.setdefault((w["side"],w["a"]),[]).append(w)
J=[]
for k,L in G.items():
    d={}
    for w in L:
        if w["ppm"]>=45 and w["ppm"]>d.get(w["date"],dict(ppm=0))["ppm"]: d[w["date"]]=w
    J+=sorted(d.values(),key=lambda w:(w["date"]>="2025",w["ppm"]),reverse=True)[:4]
t=time.time()
with T(1) as e: R=list(e.map(lambda w:dict(f=w["f"],side=w["side"],a=w["a"],date=w["date"],t=[s["text"] for s in (vlm.ask([w["f"]],Q,S,250) or {}).get("signs",[])]),J))
json.dump(R,open("joint/vlm_boards.json","w"),ensure_ascii=False); print(len(J),"cuts read",round(time.time()-t),"s")
