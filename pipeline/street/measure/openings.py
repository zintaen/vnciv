# mouths of side streets and alleys: ways of the map that meet the street's axis; how wide they are: the gap between the map's houses, else by lanes -> openings(side, o) = [(a0,a1,name,way id)]
import sys,json; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
import numpy as np; from axis import O,m,ao,CUM,NAME,nd
for w in O:  # (older map files name the corner points by number)
    if w["type"]=="way" and "geometry" not in w: w["geometry"]=[dict(lon=nd[n][0],lat=nd[n][1]) for n in w.get("nodes",[]) if n in nd]
NO={"footway","steps","pedestrian","cycleway","path","corridor","busway","construction","proposed"}
def houses(side,o):  # stretches of a that the map's houses cover along the line 2-7 m behind the front line o (sorted cells of .25 m)
    s=1 if side=="left" else -1; g=np.arange(-15,CUM[-1]+15,.25); c=np.zeros(len(g),bool)
    for w in O:
        if w["type"]!="way" or "building" not in w.get("tags",{}) or "geometry" not in w: continue
        P=np.array([m(q["lon"],q["lat"]) for q in w["geometry"]]); t=np.linspace(0,1,60)[:,None]; P=np.vstack([p+(q-p)*t for p,q in zip(P,P[1:])]); a,b=ao(*P.T); k=(abs(b-o)<12)&((b-o)*s>1.)&((b-o)*s<8)
        if k.sum()>3: c|=(g>=a[k].min())&(g<=a[k].max())
    return g,c
def openings(side,o):
    s=1 if side=="left" else -1; R=[]; g,c=houses(side,o)
    for w in O:
        t=w.get("tags",{})
        if w["type"]!="way" or "geometry" not in w or t.get("highway") in(None,*NO) or t.get("name")==NAME: continue
        P=np.array([m(q["lon"],q["lat"]) for q in w["geometry"]]); n=np.linspace(0,1,40)[:,None]; P=np.vstack([p+(q-p)*n for p,q in zip(P,P[1:])]); a,b=ao(*P.T)
        if not (abs(b)<1.5).any(): continue  # it does not meet the axis
        k=(abs(b-o)<1.5)&(a>-1)&(a<CUM[-1]+1)
        if not k.any(): continue
        x=float(np.median(a[k])); i=int(np.argmin(abs(g-x))); half={"service":2.}.get(t["highway"],3.+1.5*max(0,int(t.get("lanes") or 1)-1))
        if c[i]: a0,a1=x-half,x+half  # (a house drawn over the way: only its lanes)
        else:
            l,r=i,i
            while l>0 and not c[l-1] and x-g[l]<12: l-=1
            while r<len(g)-1 and not c[r+1] and g[r]-x<12: r+=1
            a0=g[l] if x-g[l]<11.9 else x-half-3; a1=g[r] if g[r]-x<11.9 else x+half+3
        if x>4 and x<CUM[-1]-4: R.append((round(float(a0),1),round(float(a1),1),t.get("name"),w["id"]))
    R.sort(); M=[]
    for q in R:  # the same mouth met by two ways (both directions of one road)
        if M and q[0]<M[-1][1]: M[-1]=(M[-1][0],max(M[-1][1],q[1]),M[-1][2] or q[2],M[-1][3])
        else: M.append(q)
    return M
def seen(side,M,D):  # the photos decide: where wall patches (fronts_depth.json) keep standing in the front line there is no mouth, whatever the map says; edges = where the wall ends, at most 3 m outside the map's
    R=[]
    for a0,a1,name,i in M:
        x=(a0+a1)/2; q=[d for d in D if d["side"]==side and 2<d["y"]<9]; near=[d["o"] for d in q if 1<max(a0-d["a"],d["a"]-a1)<12]
        if len(near)<6: R.append((a0,a1,name,i,"map")); continue
        s=1 if side=="left" else -1; v=np.array(near)*s; h=np.histogram(v,np.arange(v.min()-1,v.max()+2,.8)); l=(h[1][h[0].argmax()]+.4)*s; Q=lambda a:sorted(d["o"] for d in q if a<=d["a"]<a+1 and abs(d["o"]-l)<3.6); W={a:any(y-x<.35 for x,y in zip(Q(a),Q(a)[1:])) for a in range(int(a0)-8,int(a1)+9)}  # a wall: two heights agree on its depth
        wall=lambda a:W.get(a,True) and (W.get(a-1,True) or W.get(a+1,True)); c=int(x)
        if wall(c): continue
        l=r=c
        while not wall(l-1) and l-1>=a0-3: l-=1
        while not wall(r+1) and r+1<=a1+3: r+=1
        if r+1-l>=2.5: R.append((float(l),float(r+1),name,i,"photos"))
    return R
def write(o={"left":None,"right":None}):  # joint/openings.json for the other steps
    D=json.load(open("joint/fronts_depth.json")); P=[d for d in D if d.get("src")!="map"]; R=[]
    for side in("left","right"):
        v=[d["o"] for d in D if d["side"]==side and 2<d["y"]<9]; R+=[dict(side=side,a0=a,a1=b,name=n,way=i,src=q) for a,b,n,i,q in seen(side,openings(side,float(np.median(v))) if v else [],P)]
    json.dump(R,open("joint/openings.json","w"),ensure_ascii=False,indent=0); return R
if __name__=="__main__":
    [print(r) for r in write()]
