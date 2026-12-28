# traffic signs and plates: one tight cut per sign (not per pole) and photo day out of the places of places.py; kind by the local image model, bars of the blue discs by a second question, words by ocr -> joint/auto_signs.json [{a,o,z,code,votes,of,text,F}]. code None: no traffic sign (shop board, back of a sign)
import sys,json,time,subprocess,collections; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
import numpy as np
KIND={"P.102":"no entry: red disc with one white bar","P.123a":"no left turn: arrow bent to the left, struck through, no vehicle in it","P.123b":"no right turn: arrow bent to the right, struck through, no vehicle in it","P.103a":"no cars: a car seen from the front, struck through, no arrow","P.103b":"no right turn for cars: arrow to the right and a small car","P.103c":"no left turn for cars: arrow to the left and a small car","P.104":"no motorbikes: a motorbike","P.106a":"no lorries: a lorry seen from the side","P.124a":"no U-turn: arrow turning back","P.127":"speed limit: a number in a white disc with red rim","P.138":"red ring with an arrow straight on and to the left","BLUE":"blue disc with a red rim and red bars: no parking or stopping","R.301":"blue disc with a white arrow","R.403":"blue square with a white car","I.408":"blue square with a white P","R.411":"blue plate with several white lane arrows","I.423":"blue square with a walking person","S.508":"white plate with hours or black words, a rider under a sign","S.502":"white plate with a distance in m","name":"street name: small blue plate beginning with ĐƯỜNG","text":"blue or red plate with several lines of words of the authorities","none":"shop board, advertising, back of a sign, or no sign in the middle"}
S=dict(type="object",properties=dict(sign=dict(type="string",enum=list(KIND.values()))),required=["sign"]); BACK={v:k for k,v in KIND.items()}
BARS=dict(type="object",properties=dict(bars=dict(type="string",enum=["one slanting bar","two bars crossing like an X"])),required=["bars"])
def main():
    from flat import allcams; from towers import view; import vlm
    t0=time.time(); P=[p for p in json.load(open("joint/places.json")) if p["kind"] in("sign","plate") and (p["z"] or 9)<6.5]; G=[]
    for p in sorted(P,key=lambda p:-p["n"]):
        g=next((g for g in G if np.hypot(g[0]["xy"][0]-p["xy"][0],g[0]["xy"][1]-p["xy"][1])<.9 and abs(g[0]["z"]-p["z"])<.3),None); g.append(p) if g else G.append([p])
    W=Path("joint/sign1"); W.mkdir(exist_ok=True); O=[]
    for n,g in enumerate(G):
        X=np.array([*np.mean([p["xy"] for p in g],0),np.mean([p["z"] for p in g])]); ids={i for p in g for i in p["ids"]}; V=[]
        for c in allcams():
            i=Path(c.name).stem; r=float(np.linalg.norm(c.C-X)); u,v,ok=c.px(X[None])
            if i in ids and ok[0] and 1.8<r<16: V.append((c.date>="2025",-r*(1.6 if c.pano else 1),i,c,r))
        V.sort(key=lambda t:t[:3],reverse=True); d={}; [d.setdefault(v[3].date,v) for v in V]; L=(list(d.values())+[v for v in V if v not in d.values()])[:4]; A=[]; F=[]
        for k,(_,_,_,c,r) in enumerate(L):
            im,_=view(c,X,float(np.degrees(2*np.arctan(.65/r))),384,384); f=W/f"{n}_{k}.jpg"; im.save(f,quality=93); F.append(str(f))
            if k==3 and len(set(A))==1: break  # three alike are enough
            q=BACK.get((vlm.ask([str(f)],"A sign on a pole in a street in Vietnam. Which sign is in the middle of the picture?",S,60) or {}).get("sign"),"none")
            if q=="BLUE": q="P.130" if "two" in str((vlm.ask([str(f)],"A round blue sign with a red rim is in the middle of the picture. How many red bars cross its blue face?",BARS,30) or {}).get("bars")) else "P.131a"
            A.append(q)
        v=collections.Counter(A).most_common(); c,k=v[0] if v else ("none",0); O.append(dict(n=n,a=round(float(np.mean([p["a"] for p in g])),2),o=round(float(np.mean([p["o"] for p in g])),2),z=round(float(X[2]),2),code=None if c=="none" or (k<2 and len(A)>1) else c,votes=dict(v),of=len(A),seen=len(ids),F=F,dates=[v[3].date for v in L],ids=[v[2] for v in L],said=A))
    o=subprocess.run([cfg.OCR],input="\n".join(f for j in O for f in j["F"]),text=True,capture_output=True).stdout; TX={d["f"]:[(t[0],round(t[1],1)) for t in d["t"]] for d in map(json.loads,o.splitlines())}
    for j in O: j["text"]=[TX.get(f,[]) for f in j["F"]]
    json.dump(O,open("joint/auto_signs.json","w"),ensure_ascii=False,indent=0); print(len(P),"places,",len(O),"signs,",sum(j["code"] is not None for j in O),"with a code",round(time.time()-t0),"s")
if __name__=="__main__": main()
