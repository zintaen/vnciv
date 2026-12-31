# (marks on a wall stand on the front line that was read, not on the machine's guess of it)
# pictures for the second reader: up to two cuts a question (joint/questions.json) out of the photos, red mark where the question points -> FOLDER/ID.jpg, FOLDER/views.json (the same cuts as photo id, direction and marks). look.py FOLDER [--round]
import sys,json; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
import numpy as np; from PIL import Image; from flat import allcams; from towers import view; from surface import ground_z; from geo import ao,xy; from axis import KX,KY; from auto_boards import wallline; from gameframe import at,kx,ky,put; from entry import mark
def world(a,o): x,y=at(a,o); return np.array([x/kx*KX,y/ky*KY])  # game frame -> metres of the axis
WIDE=("storeys","joint","name"); UP={"storeys":5.,"joint":5.,"name":3.5,"trees":1.,"lamps":2.}; HALF={"storeys":9.,"joint":6.,"name":4.,"code":.8,"trees":2.5,"lamps":4.}
def main(out,rnd=False):
    C=allcams(); V={}
    for q in json.load(open("joint/questions.json")):
        k=q["kind"]; wide=k in WIDE; L=[]; own=lambda p:tuple(float(v[0]) for v in ao([p[0]],[p[1]]))
        if "side" in q:
            aa,oo=wallline(q["side"]); g=np.isfinite(oo); FR=[f for f in json.load(open("street.json"))["fronts"] if f["side"]==q["side"]] if Path("street.json").exists() else []; m=(q["a"]+q.get("a1",q["a"]))/2; o=lambda a:min(FR,key=lambda f:max(f["a0"]-a,a-f["a1"]))["o"] if FR else put(*xy(a,float(np.interp(a,aa[g],oo[g])))[0])[1]; m_,o_=m,o(m); E=[(a,o(a)) for a in(q["a"],*([q["a1"]] if "a1" in q else []))]
        else: m_,o_=q["a"],q["o"]; E=[(m_,o_)]
        z=lambda p:float(ground_z(*(np.array([v]) for v in own(p)))[0]); p=world(m_,o_); X=np.r_[p,z(p)+(q.get("y") or UP.get(k,2.6 if k=="code" else 0.))]
        face=next((s.get("face") for s in json.load(open("street.json")).get("signs",[]) if s.get("code") and abs(s["a"]-q["a"])+abs(s["o"]-q["o"])<.1),None) if k=="code" and Path("street.json").exists() else None  # (1: read by who goes the way of a, -1: against it; from abeam or behind nobody can)
        for c in C:
            r=float(np.linalg.norm(c.C-X)); ok=c.px(X[None])[2]
            if ok[0] and (5 if wide else 2.)<r<18 and (not face or (m_-own(c.C)[0])*face>.5*r) and c.light>60 and (c.pano or not rnd): L.append((c.date>="2025",-abs(r-(9 if wide else 5)),c.name,c,r))
        L.sort(key=lambda t:t[:3],reverse=True); days=[]; I=Image.new("RGB",(1400,700)); V[q["q"]]=[]
        for *_,c,r in L:
            if c.date in days: continue
            f=min(110.,float(np.degrees(2*np.arctan(HALF.get(k,1.6)/r)))); im,px=view(c,X,f,700,700); M=[]
            for a,o in E:
                w=world(a,o); h=0 if k in("name","code") else 12 if wide else 2.2 if k in("trees","lamps") else .01
                if h: x,y,ok=px(np.array([np.r_[w,z(w)+t] for t in np.linspace(0,h,9)])); P=[[round(float(i)),round(float(j))] for i,j,t in zip(x,y,ok) if t and abs(i)<3000 and abs(j)<3000]; P and M.append([7,*(P if h>.1 else P[:1])])
            if k=="code": M.append([90,[350,350]])
            d=X-c.C; e=d/np.linalg.norm(d); x=np.cross(e,[0,0,1]); x/=np.linalg.norm(x); V[q["q"]].append(dict(photo=Path(c.name).stem,M=(np.array([x,np.cross(e,x),e])@c.R.T).round(5).ravel().tolist(),fov=round(f,2),marks=M)); I.paste(mark(im.convert("RGB"),M),(len(days)*700,0)); days.append(c.date)
            if len(days)==2: break
        I.save(Path(out)/(q["q"]+".jpg"),quality=88)
    json.dump(V,open(Path(out)/"views.json","w")); print(len(V),"questions,",sum(not v for v in V.values()),"without a photo")
if __name__=="__main__": main(sys.argv[1],"--round" in sys.argv)
