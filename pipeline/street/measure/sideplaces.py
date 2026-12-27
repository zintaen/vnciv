# side.jsonl (looks across) + the tree boxes of det.jsonl -> trees and furniture, one place each -> joint/side.json
import sys,json,collections; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
import numpy as np; from places import load,group,ao
FURN=[("cabinet","cabinet"),("trash bin","bin"),("bin","bin"),("bollard","bollard"),("kiosk","booth"),("parasol","parasol"),("plant","planter"),("cart","cart"),("board","board")]
V=lambda v:np.array(v)
def read():
    D=collections.defaultdict(list)
    for l in open("joint/side.jsonl"):
        d=json.loads(l)
        for b in d["box"]:
            x0,y0,x1,y1=b["b"]; k="tree" if "trunk" in b["l"] else next((n for w,n in FURN if w in b["l"]),None)
            if not k or x0<4 or x1>936 or (x1-x0>(260 if k=="tree" else 420)): continue
            D[k].append(dict(id=d["id"],date=d["day"],side=d["side"],s=b["s"],C=V(d["C"]),mid=V(b["mid"]),top=V(b["top"]),bot=V(b["bot"]),wid=float(np.arccos(np.clip(V(b["lft"])@V(b["rgt"]),-1,1)))))
    return D
def main():
    D=read(); old=load(); O=[]
    for l in old["tree"]: l["side"]=None
    D["tree"]+=old["tree"]
    for k,L in D.items():
        for x,m,e in group(L,k=="tree",rng=(1.5,20),need=3):
            a,o=(float(v[0]) for v in ao([x[0]],[x[1]])); q=[L[i] for i in m]; wd=[np.linalg.norm(x[:2]-l["C"][:2])*l["wid"] for l in q]; z=lambda key:[l["C"][2]+np.hypot(*(x[:2]-l["C"][:2]))*l[key][2]/np.hypot(*l[key][:2]) for l in q]
            O.append(dict(kind=k,a=round(a,2),o=round(o,2),xy=[round(float(v),2) for v in x[:2]],n=len({l["id"] for l in q}),ids=sorted({l["id"] for l in q}),days=len({l["date"] for l in q}),dates=sorted({l["date"] for l in q}),conf=round(float(np.mean([l["s"] for l in q])),2),rms=round(e,2),wid=round(float(np.median(wd)),2),top=round(float(np.median(z("top"))),2),bot=round(float(np.median(z("bot"))),2)))
    json.dump(sorted(O,key=lambda p:(p["kind"],p["a"])),open("joint/side.json","w"),indent=0); print({k:(len(L),sum(o["kind"]==k for o in O)) for k,L in D.items()})
if __name__=="__main__": main()
