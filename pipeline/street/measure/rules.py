# the two rules for any street, called by auto_write.py: every item carries the date it was last seen (date, fresh: 2026 / 2025 / 0 = older) and a class (fixed / semi / moving); moving things become zones with counts by weekday and hour out of joint/life.jsonl
# rows of parked bikes and car bays read by eye: D["rows"] [{id,what:"motorbike"|"car",a0,a1,o0,o1,set,cap}]; without them only traffic and people zones are made
import sys,json,collections; from pathlib import Path; sys.path.append(str(Path(__file__).resolve().parent)); import numpy as np
import cfg; from classify import SEMI,BINS,fresh,cols,r2
FIXED=("kerbs","openings","fronts","trees","lamps","signs","marks","zebra","covers","bays","furniture","paving")
def rules(D):
    day=D["day"]
    for k in FIXED:
        for t in D.get(k,[]):
            t.setdefault("cls","semi" if t.get("t") in SEMI else "fixed"); t["date"]=t.get("date") or (day if k in("kerbs","openings") else None); t["fresh"]=2026 if t.get("gone","")>="2026" else fresh(t["date"] or "")
            for s in t.get("shops",[]): s.setdefault("cls","semi"); s["date"]=s.get("date") or t["date"]; s["fresh"]=fresh(s["date"])
    f=Path("joint/life.jsonl"); no={m["id"] for m in json.load(open("street_meta.json")) if not cfg.clock(m)} if f.exists() else (); D["life"]=life(D,[p for l in f.open() if (p:=json.loads(l))["id"] not in no]) if f.exists() else []
def count(z,P,band):  # finds per photo, scaled by the metres the photo saw
    R=collections.defaultdict(list); K=collections.Counter(); C=collections.defaultdict(list); L=z["a1"]-z["a0"]; inside=lambda t:z["a0"]<=t[1]<=z["a1"] and z["o0"]<=t[2]<=z["o1"]
    for p in P:
        m=sum(n for c,n in p["seen"].get(band,{}).items() if z["a0"]-2.5<=int(c)*5+2.5<=z["a1"]+2.5)  # ponytail: cells seen are of the kerbs life_count.py knew, a metre more or less does not matter for them
        if m<min(5,L*.5): continue
        V=[t for t in p["it"] if t[0] in("motorbike","bicycle")]; I=[t for t in p["it"] if t[0] in z["what"] and inside(t) and (t[0]!="person" or all(np.hypot(t[1]-v[1],t[2]-v[2])>.9 for v in V))]
        for t in I: K[t[0]]+=1; t[4] and C[t[0]].append(t[4])
        R["we" if p["wd"]>4 else "wd",next(b for b in BINS if b[0]<=p["h"]<b[1])].append((len(I),m,p["day"]))
    N=[dict(d=d,h=list(h),mean=r2(min(sum(n for n,*_ in q)/sum(m for _,m,_ in q)*L,z.get("cap",1e9))),photos=len(q),days=len({y for *_,y in q}),**({"weak":True} if len({y for *_,y in q})<2 else {})) for (d,h),q in sorted(R.items())]; t=sum(K.values())
    return dict(n=N,gaps={d:[list(b) for b in BINS if not any(n["d"]==d and n["h"]==list(b) for n in N)] for d in("wd","we")},rain="no evidence",mix=[dict(t=k,share=r2(n/t),**({"cols":c} if (c:=cols(C[k])) else {})) for k,n in K.most_common()] if t else [])
def life(D,P):
    K=D["kerbs"]; l=float(np.median([k["left"] for k in K])); r=float(np.median([k["right"] for k in K])); Z=[]; mid=(l+r)/2
    for q in D.pop("rows",[]): o=(q["o0"]+q["o1"])/2; b=("foot_l" if o>l else "kerb_l") if o>mid else "foot_r" if o<r else "kerb_r"; z={**q,"kind":"parked","cls":"moving","what":["motorbike","bicycle"] if q["what"]=="motorbike" else ["car","truck","bus"]}; Z.append({**z,**count(z,P,b)})
    e=np.linspace(0,D["length"],max(2,round(D["length"]/50)+1))
    for a0,a1 in zip(e,e[1:]):
        for id_,b,o0,o1,w in(("people-l","foot_l",l,l+6,["person"]),("people-r","foot_r",r-6,r,["person"]),("walkers","road",r,l,["person"]),("traffic","road",r+2.2,l-2.2,["motorbike","car","truck","bus","bicycle"])):
            z=dict(id=f"{id_}{a0:.0f}",kind="traffic" if id_=="traffic" else "people",cls="moving",a0=r2(a0),a1=r2(a1),o0=r2(o0),o1=r2(o1),what=w); Z.append({**z,**count(z,P,b)})
    for z in Z: z.pop("what")
    return Z
if __name__=="__main__":  # 4 bikes on 10 m, the photo saw 10 of the zone's 20 m -> 8; a rider's body is no walker
    P=[dict(day="2025-01-01",wd=1,h=9,seen={"foot_l":{"0":5,"1":5}},it=[["motorbike",a,6,3,"#101010"] for a in(1,2,3,4)]+[["person",1,6.2,3,None],["person",8,6,3,None]])]; z=dict(a0=0,a1=20,o0=5,o1=8,what=["motorbike"]); assert count(z,P,"foot_l")["n"][0]["mean"]==8; assert count({**z,"what":["person"]},P,"foot_l")["n"][0]["mean"]==2; print("ok")
