# everything the automatic steps found -> street.json (same fields as the hand-read file, every row src "auto" with conf and err), doubtful.json (what an eye must look at, and why), check/auto_*.jpg (walls with the found fronts and words)
import sys,os,json,glob,collections; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
import numpy as np; from gameframe import put,LEN; from axis import A,X0,Y0,KX,KY; from geo import xy; from auto_boards import sim,plain,PHONE,PRIV
J=lambda n,d=None:json.load(open(f"joint/{n}.json")) if Path(f"joint/{n}.json").exists() else d
r2=lambda v:round(float(v),2); DAY={Path(c["name"]).stem:c["date"] for c in J("cams",[])}
def src(ids,say=None):  # the newest photo a thing was really found on, and its day; nothing if the finder kept none
    i=max((i for i in ids or [] if i in DAY),key=lambda i:DAY[i],default=None); return dict(photo=i,date=DAY[i]) if i else {}
def ga(a,o): a,o=put(*xy(a,o)[0]); return r2(a),r2(o)
def words():  # ocr lines (place) + the image model's words (spelling, second witness): a line both read is sure; words only the model read, on two photos, get the window's place
    O=[dict(o) for o in J("auto_boards",[])]; V=[v for v in J("vlm_boards",[]) if v["t"]]; G=[]
    for o in O:
        hit=[t for v in V if v["side"]==o["side"] and v["a"]-1<(o["a0"]+o["a1"])/2<v["a"]+7.5 for t in v["t"] if len(plain(t))>2 and (sim(t,o["t"])>.8 or (len(plain(o["t"]))>=5 and plain(o["t"]) in plain(t)))]; o["both"]=len(hit); o["ocr"]=o["conf"]
        if hit:
            o["conf"]=r2(1-(1-o["conf"])*.6**len(hit)); same=[t for t in hit if sim(t,o["t"])>.8]
            if same: o["t"]=collections.Counter(same).most_common(1)[0][0]
    for v in V:
        for t in v["t"]:
            if len(plain(t))<4 or PHONE.search(t) or PRIV.search(t): continue
            g=next((g for g in G if g["side"]==v["side"] and abs(g["a"]-v["a"])<7 and sim(g["t"],t)>.8),None)
            if g: g["n"]+=1; g["as"].append(v["a"]); g["dates"].add(v["date"])
            else: G.append(dict(side=v["side"],a=v["a"],t=t,n=1,dates={v["date"]},**{"as":[v["a"]]}))
    for g in G:
        m=float(np.mean(g["as"]))+3.25
        if g["n"]>1 and not any(o["side"]==g["side"] and abs((o["a0"]+o["a1"])/2-m)<6 and (sim(o["t"],g["t"])>.7 or plain(o["t"]) in plain(g["t"])) for o in O): O.append(dict(side=g["side"],a0=m-1.5,a1=m+1.5,z0=2.6,z1=3.4,t=g["t"],conf=r2(min(.7,.2+.1*g["n"])),dates=sorted(g["dates"]),place="window",both=0,ocr=0))
    return [o for o in O if not PHONE.search(o["t"])]
def main():
    W=[w for w in words() if not any(m["side"]==w["side"] and m["a0"]+.5<(w["a0"]+w["a1"])/2<m["a1"]-.5 for m in J("openings",[]))]; json.dump(W,open("joint/auto_words.json","w"),ensure_ascii=False,indent=0); Q=[]; doubt=lambda k,a,o,why,**x:Q.append(dict(kind=k,a=a,o=o,why=why,**x))
    D=dict(id=cfg.DIR.name,name=cfg.S["name"],auto=True,axis=[[round(x/KX+X0,7),round(y/KY+Y0,7)] for x,y in A.tolist()],length=r2(LEN),day=cfg.day())
    kl,kr=cfg.S["kl"],cfg.S["kr"]; K=J("auto_kerbs",{}); K=K if K and len(K["kl_step"])==len(kl) else {}; D["kerbs"]=[]
    for i,((a,l),(_,r)) in enumerate(zip(kl,kr)):
        a0,a1=(a-5,a+5) if len(kl)<2 else (max(0,a-(kl[1][0]-kl[0][0])/2),min(LEN,a+(kl[1][0]-kl[0][0])/2)); s=min(K["kl_step"][i],K["kr_step"][i]) if K else 0; g=ga(a,l),ga(a,r); D["kerbs"].append(dict(a0=r2(a0),a1=r2(a1),left=g[0][1],right=g[1][1],**(dict(src="inferred",err=2,conf=0) if K and "map" in (K.get("kl_src"),K.get("kr_src")) else dict(src="auto",err=.4,conf=r2(np.clip(s/.15,0,1))))))
        if s<.03: doubt("kerb",g[0][0],None,"no clear step seen here on one side")
    # heights: the photos where most columns agree, else Google's Open Buildings 2023 (CC BY 4.0) where it covers the street
    try:
        from pyproj import Transformer; import shapely; Z=np.load("joint/ob.npz"); T=Transformer.from_crs(4326,int(Z["zone"]) if "zone" in Z else 32648,always_xy=True); B,t=Z["a"],Z["t"]
        def ob(side,a0,a1,o):
            s=1 if side=="left" else -1; p=[T.transform(q[0]/KX+X0,q[1]/KY+Y0) for q in (xy(a,o+s*d)[0] for a,d in((a0,1.5),(a1,1.5),(a1,11),(a0,11)))]; q=shapely.Polygon(p).buffer(0); x0,y0,x1,y1=q.bounds; c0,c1=int((x0-t[2])/t[0]),int((x1-t[2])/t[0])+1; r0,r1=int((y1-t[5])/t[4]),int((y0-t[5])/t[4])+1
            if min(r0,c0)<0 or r1>B.shape[1] or c1>B.shape[2]: return None
            X,Y=np.meshgrid(t[2]+(np.arange(c0,c1)+.5)*t[0],t[5]+(np.arange(r0,r1)+.5)*t[4]); m=shapely.contains_xy(q,X,Y); s=B[:,r0:r1,c0:c1][:,m]; k=s[2]>.5; return r2(np.median(s[1][k])) if k.sum()>8 else None
    except Exception as e: print("no Open Buildings:",type(e).__name__,e); ob=lambda *_:None
    F=[]; DEPTH=J("fronts_depth",[])
    for f in J("auto_fronts",[]):
        h=ob(f["side"],f["a0"],f["a1"],f["o"]); ok=f["top"] is not None and f["share"]>=.4; top=f["top"] if ok else h if h else f["top"]; g0,g1=ga(f["a0"],f["o"]),ga(f["a1"],f["o"])
        q=dict(side=f["side"],a0=g0[0],a1=g1[0],o=r2((g0[1]+g1[1])/2),kind="house",top=top,storeys=max(1,round((top or 4)/3.4)),col=dict(wall=f["col"]),shops=[],src="auto",err=.3 if ok else 1.5 if h else 3,conf=r2(min(1,min(f["joint"])/5)),**src([f.get("photo")]),top_src="photos" if ok else "open-buildings" if h else "photos, few" if top else "none",share=f["share"],ob=h); F.append(q); m=r2((q["a0"]+q["a1"])/2)
        near=[d.get("src")=="map" for d in DEPTH if d["side"]==f["side"] and f["a0"]-1<d["a"]<f["a1"]+1]
        if near and np.mean(near)>.5: q.update(src="inferred",err=2,conf=0); doubt("front",m,q["o"],"no photo shows this wall: its place and joints come from the map",side=q["side"])
        if not ok and not h: doubt("front",m,q["o"],"height not sure: columns disagree and no Open Buildings height",side=q["side"])
        elif ok and h and abs(h-top)>4: doubt("front",m,q["o"],f"heights disagree: photos {top}, Open Buildings {h}",side=q["side"])
        if q["a1"]-q["a0"]>11: doubt("front",m,q["o"],"wide: may be several fronts",side=q["side"])
    # words close together on one front = one board
    S=[]
    for w in sorted((w for w in W if w["conf"]>=.4),key=lambda w:-(w["z1"]-w["z0"])):
        s=next((s for s in S if s["side"]==w["side"] and min(s["a1"],w["a1"])-max(s["a0"],w["a0"])>.3*min(s["a1"]-s["a0"],w["a1"]-w["a0"]) and w["z0"]<s["z1"]+.35 and w["z1"]>s["z0"]-.35),None)
        if s: s["L"].append(w); s.update(a0=min(s["a0"],w["a0"]),a1=max(s["a1"],w["a1"]),z0=min(s["z0"],w["z0"]),z1=max(s["z1"],w["z1"]))
        else: S.append({**{k:w[k] for k in("side","a0","a1","z0","z1")},"L":[w]})
    for s in S:
        (a0,o),(a1,_)=ga(s["a0"],0),ga(s["a1"],0); L=sorted(s["L"],key=lambda w:-w["z1"]); c=max(w["conf"] for w in L); n=dict(y0=r2(s["z0"]-.15),y1=r2(s["z1"]+.15),text=" ".join(w["t"] for w in L),lines=[dict(t=w["t"],y0=r2(w["z0"]),y1=r2(w["z1"]),conf=w["conf"]) for w in L],date=max(d for w in L for d in w["dates"]),conf=c,src="auto"); f=next((f for f in F if f["side"]==s["side"] and f["a0"]-.5<=(a0+a1)/2<=f["a1"]+.5),None)
        if f: f["shops"].append(dict(a0=a0,a1=a1,t="open",sign=n))
        if c<.85 or any(w.get("place") for w in L): doubt("board",r2((a0+a1)/2),f["o"] if f else None,"words read on few photos" if not any(w.get("place") for w in L) else "place only known to 3 m",side=s["side"],text=n["text"])
    D["openings"]=[{**m,"a0":ga(m["a0"],0)[0],"a1":ga(m["a1"],0)[0]} for m in J("openings",[])]; D["fronts"]=F; P=J("places",[])
    kerb=lambda a:(np.interp(a,*zip(*kl)),np.interp(a,*zip(*kr)))
    def things(kinds,lim,near,kerbside=None):  # the same thing found twice counts once
        O=[]
        for p in sorted((p for p in P if p["kind"] in kinds),key=lambda p:-p["conf"]):
            if p["conf"]>=(kerbside if kerbside and p["n"]>=4 and -.3<max(p["o"]-kerb(p["a"])[0],kerb(p["a"])[1]-p["o"])<2 else lim) and all(np.hypot(p["xy"][0]-q["xy"][0],p["xy"][1]-q["xy"][1])>near for q in O): O.append(p)
        return sorted(O,key=lambda p:p["a"])
    def row(p,**k): a,o=put(*p["xy"]); return dict(a=r2(a),o=r2(o),**k,src="auto",err=max(.1,r2(p["rms"]*1.5)),conf=p["conf"],seen=p["n"],**{"date":max(p["dates"]),**src(p.get("ids"))})
    wall={s:[(f["a0"],f["a1"],f["o"]) for f in F if f["side"]==s] for s in("left","right")}
    def why(p):  # places where such a thing cannot stand
        l,r=kerb(p["a"]); 
        if r+.3<p["o"]<l-.3 and 3<p["a"]<LEN-3: return "stands in the carriageway"
        w=[o for a0,a1,o in wall["left" if p["o"]>cfg.mid() else "right"] if a0<=p["a"]<=a1]
        if w and abs(p["o"]-cfg.mid())>abs(w[0]-cfg.mid())+1: return "behind the wall"
    for key,kinds,lim,near,ex in(("trees",("tree",),.45,1.2,dict(sp="unknown")),("lamps",("lamp",),.5,1.5,dict(kind="street"))):
        D[key]=[]; sd=[]
        if key=="trees":  # rays of the looks across and of the walk-by views together: at the kerb four photos are enough, one tree a 1.5 m
            for p in sorted((p for p in J("side",[]) if p["kind"]=="tree" and p["n"]>=4),key=lambda p:-p["n"]):
                e=max(p["o"]-kerb(p["a"])[0],kerb(p["a"])[1]-p["o"])
                if -.3<e<2.6 and all(np.hypot(p["xy"][0]-q["xy"][0],p["xy"][1]-q["xy"][1])>1.5 for q in sd): sd.append(p)
            D[key]+=[row(p,**ex) for p in sd]
        for p in things(kinds,lim,near,dict(trees=.25,lamps=.35)[key]):  # (standing at the kerb is evidence too: tried on two streets)
            if any(np.hypot(p["xy"][0]-q["xy"][0],p["xy"][1]-q["xy"][1])<1.5 for q in sd): continue
            w=why(p)
            if w: doubt(key[:-1],p["a"],p["o"],w,conf=p["conf"]); continue
            if key=="lamps" and -.3<max(p["o"]-kerb(p["a"])[0],kerb(p["a"])[1]-p["o"])<2:  # the box takes in the arm over the road, so its middle lies .5 to 1 m before the pole (22 lamps of two streets): the sign on the same pole knows better, else .7 m outwards
                s_=1 if p["o"]>cfg.mid() else -1; g=min((q for q in J("auto_signs",[]) if abs(q["a"]-p["a"])<.6 and 0<(q["o"]-p["o"])*s_<1.6),key=lambda q:abs(q["a"]-p["a"]),default=None); o_=g["o"] if g else p["o"]+.7*s_; p={**p,"o":o_,"xy":xy(p["a"],o_)[0].tolist(),"rms":.1 if g else .25}
            D[key].append(row(p,**({"h":p["top"]} if p.get("top") and key=="lamps" else {}),**ex))
            if p["conf"]<.5 or p["n"]<4: doubt(key[:-1],D[key][-1]["a"],D[key][-1]["o"],"seen on few photos",conf=p["conf"])
        if key=="trees" and D[key]: doubt("trees",None,None,"species, height and crown are not measured: look once for the whole street")
    D["signs"]=[]
    for s in J("auto_signs",[]):
        a,o=ga(s["a"],s["o"]); L=[t for t,c in max(s["text"],key=lambda t:sum(c for _,c in t),default=[])] if s["code"] in("name","text","S.508","S.502","I.408") else []
        if s["code"]: D["signs"].append(dict(a=a,o=o,y=s["z"],code=s["code"],on="pole",d=.7,src="auto",err=.2,conf=r2(s["votes"][s["code"]]/max(2,s["of"])),**src([i for i,c in zip(s.get("ids",[]),s.get("said",[])) if c==s["code"]]),**({"text":" ".join(L)} if L and not PHONE.search(" ".join(L)) else {})))
        if (s["code"] and s["votes"][s["code"]]<s["of"]) or (not s["code"] and s["votes"].get("none",0)<s["of"]): doubt("sign",a,o,f"readings differ: {s['votes']}",pictures=f"joint/sign1/{s['n']}_*.jpg")
    D["marks"]=[]; D["covers"]=[]
    for m in J("marks",[]):
        if m["t"]=="bay": continue  # (bays.py knows them by their rhythm)
        (a0,o0),(a1,o1)=ga(m["a0"],m["o"]),ga(m["a1"],m["o"]); D["marks"].append(dict(t=m["t"],a0=a0,a1=a1,o=o0,w=m["w"],ang=m["ang"],src="auto",err=.1,conf=min(1,m["fill"]),**src([m.get("photo")])))
    D["bays"]=[]; D["furniture"]=[]; D["paving"]=[]
    for b in J("bays",[]):
        (a,o0),(_,o1)=ga(b["a"],b["o0"]),ga(b["a"],b["o1"]); D["bays"].append(dict(a=a,o0=min(o0,o1),o1=max(o0,o1),lean=b["lean"],w=.08,src="auto" if b["seen"] else "inferred",err=.15 if b["seen"] else .4,conf=.8 if b["seen"] else .4,**(src([b.get("photo")]) if b["seen"] else {"infer":"under parked cars: from the rhythm"})))
    for c in (c for c in J("covers",[]) if c["t"] in("grate","cover")): a,o=ga(c["a"],c["o"]); D["covers"].append(dict(a=a,o=o,l=c["l"],w=c["w"],t=c["t"],src="auto",err=.15,conf=c["conf"],**src([c.get("photo")])))
    for f in J("furn",[]):
        a,o=ga(f["a"],f["o"]); q=dict(a=a,o=o,t=f["t"],w=f["w"],h=f["h"],src="auto",err=.5,conf=min(.9,.3*f["n"]),**src(f.get("ids")))
        if f["n"]>1 and not kerb(f["a"])[1]+.3<f["o"]<kerb(f["a"])[0]-.3: D["furniture"].append(q)
        else: doubt("furniture",a,o,f"{f['t']}: seen on one photo only, or in the road")
    for side in("left","right"):  # stretches of 8 m with the same answer run together; one that differs from equal neighbours follows them
        P_=[p for p in J("paving",[]) if p["side"]==side and p["t"] and "seen" not in p["t"]]
        for x,y,z in zip(P_,P_[1:],P_[2:]):
            if x["t"]==z["t"]!=y["t"]: y["t"]=x["t"]
        for p in P_:
            q=D["paving"][-1] if D["paving"] else None; a0,a1=ga(p["a0"],0)[0],ga(p["a1"],0)[0]
            if q and q["side"]==side and q["t"]==p["t"] and a0-q["a1"]<9: q["a1"]=a1; q["_"].append(p["rgb"])
            else: D["paving"].append(dict(side=side,a0=a0,a1=a1,t=p["t"],src="auto",err=4,conf=.5,**src([p.get("photo")]),_=[p["rgb"]]))
    for q in D["paving"]: q["col"]="#%02x%02x%02x"%tuple(int(v) for v in np.median(q.pop("_"),0))
    doubt("ground",None,None,"arrows and letters on the road are not read by itself: look at check/ground")
    D["relief"]=dict(J("surface",{}),frame="axis.py, not the game's")
    if (R:=D["relief"]).get("knots"): n=len(R["knots"]); D["profile"]=profile(R["knots"],R["c"][:n],R["c"][n:])
    out=next((a for a in sys.argv[1:] if a.endswith(".json")),None)  # auto_write.py DRAFT.json: the machine's finds alone, street.json stays as it is
    if Path("eye.json").exists() and not out: eye(D,json.load(open("eye.json")))
    from rules import rules; rules(D); share(D); json.dump(D,open(out or "street.json","w"),ensure_ascii=False,indent=1); json.dump(sorted(Q,key=lambda q:(q["a"] is not None,q["a"] or 0)),open(out.replace(".json","_doubt.json") if out else "doubtful.json","w"),ensure_ascii=False,indent=1); pictures(W); print({k:len(v) for k,v in D.items() if isinstance(v,list)},"doubtful",dict(collections.Counter(q["kind"] for q in Q)))
def profile(K,Z,c):  # height of the road's middle over the lowest point of the street, in the game's frame; c = crown, fall, left and right footpath (step at the kerb, rise per metre)
    P=[(a,z) for a,z in zip(K,Z) if a<=LEN+10]; low=min(z for _,z in P); return dict(middle=[[ga(a,0)[0],r2(z-low)] for a,z in P],crown=r2(c[0]),cross_fall=r2(c[1]),kerb_h=dict(left=r2(c[2]),right=r2(c[4])),src="auto",err=.05)
def share(D):  # how much of it is guessed, and which open sources it rests on
    V=[t for k in("fronts","trees","lamps","signs","marks","covers","bays","furniture","paving") for t in D.get(k,[])]; D["inferred"]=r2(sum(t["src"]=="inferred" for t in V)/len(V)) if V else 0; D["sources"]=["mapillary","osm"]+(["openbuildings"] if any(f.get("top_src")=="open-buildings" for f in D["fronts"]) else [])
def eye(D,E):  # what was read by eye, kept apart so that a new run does not lose it: [{key:"trees", a:, o: or side:, set:{..}} | {.., drop:true} | {key:, add:{..}} | {key:, clear:true} | {key:, put:{..}}]
    for e in E:
        if "put" in e: D[e["key"]]=e["put"]; continue  # a table, not a list: centre, section, night
        L=D.setdefault(e["key"],[])
        if e.get("clear"): L.clear(); continue  # the machine's finds of this kind are of no use here
        if "add" in e: L.append({"src":"read",**e["add"]}); continue
        d=lambda x:abs((x["a"] if "a" in x else (x["a0"]+x["a1"])/2)-e["a"])+(abs(x["o"]-e["o"]) if "o" in e else 0)+(99 if e.get("side",x.get("side"))!=x.get("side") else 0); c=min(L,key=d,default=None)
        if c is None or d(c)>2: sys.exit(f"eye.json: nothing within 2 m for {e}")
        if e.get("drop"): L.remove(c)
        else: c.update(e["set"],src="read")
def pictures(W):
    import cv2; from auto_boards import wallline
    for side in("left","right"):
        f=Path(f"joint/auto_wall_{side}.npz")
        if not f.exists(): continue
        p=cv2.resize(np.load(f)["p"][...,::-1].copy(),None,fx=2,fy=2); a0=wallline(side)[0][0]; X=lambda a:int((a-a0)/.025); Y=lambda z:int((11-z)/.025); p=np.ascontiguousarray(p)
        for q in J("auto_fronts",[]):
            if q["side"]==side: cv2.line(p,(X(q["a0"]),0),(X(q["a0"]),p.shape[0]),(0,220,255),2); cv2.putText(p,f"{q['a0']:.0f} h{q['top']}",(X(q["a0"])+4,12),0,.5,(0,220,255),1)
        for w in W:
            if w["side"]==side and w["conf"]>=.4: cv2.rectangle(p,(X(w["a0"]),Y(w["z1"])),(X(w["a1"]),Y(w["z0"])),(0,255,0) if w["conf"]>=.85 else (0,120,255),2)
        for i,x in enumerate(range(0,p.shape[1],2000)): cv2.imwrite(f"check/auto_{side}{i}.jpg",p[:,x:x+2000])  # the right side is seen mirrored: a runs to the right on both
if __name__=="__main__":
    t=dict(trees=[dict(a=5,o=1),dict(a=9,o=1)]); eye(t,[dict(key="trees",a=5.4,o=1,set=dict(sp="tamarind")),dict(key="trees",a=9,o=1,drop=True),dict(key="signs",add=dict(a=1))]); assert t==dict(trees=[dict(a=5,o=1,sp="tamarind",src="read")],signs=[dict(a=1,src="read")])
    main()
