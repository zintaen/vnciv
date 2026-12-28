# covers and gratings in road and footpath: the ground from above in tiles of 9 m, each day by itself -> joint/top.json [{t,a,o,l,w,s,day}]
import sys,json,time,collections; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
import numpy as np; from PIL import Image; from flat import ground,pickcams,shot; from surface import ground_z,kl,kr; from axis import CUM; from dino import find
PX=.015; TL=9.
def main():
    C=pickcams(pano=True); n=collections.Counter(c.date for c in C); days=[d for d,k in n.most_common(3) if k>=.05*CUM[-1]]; t=time.time(); R=[]; k=0; Path("joint/top").mkdir(exist_ok=True)
    for day in days:
        use=[c for c in C if c.date==day]
        for a0 in np.arange(-1,CUM[-1]+1,TL-2):
            L,Rr=float(kl(a0+4)),float(kr(a0+4)); y0=Rr-5
            while y0<L+5:
                p,w,aa,oo=ground(a0,a0+TL,y0,y0+TL,PX,k=1,use=use,z=ground_z)
                if (w>=0).mean()>.25:
                    I=Image.fromarray(p); I.save(f"joint/top/{day}_{a0:.0f}_{y0:.0f}.jpg",quality=88); k+=1
                    for l,s,x0,q0,x1,q1 in find(I,"manhole cover. drain grate.",.2):
                        if min(x0,q0)<3 or x1>I.width-3 or q1>I.height-3: continue
                        R.append(dict(t=l,s=s,day=day,a=round(float(aa[0]+(x0+x1)/2*PX),2),o=round(float(oo[0]-(q0+q1)/2*PX),2),l=round((x1-x0)*PX,2),w=round((q1-q0)*PX,2),photo=shot(w[int(q0):int(q1)+1,int(x0):int(x1)+1],ground.use)))
                y0+=TL-2
    json.dump(R,open("joint/top.json","w"),indent=0); print(days,k,"tiles",len(R),"boxes",round(time.time()-t),"s")
if __name__=="__main__": main()
