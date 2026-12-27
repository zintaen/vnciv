# tree trunks along the footpaths: views straight across, every 4 m, both sides, from up to 3 days of round photos -> joint/side.jsonl (one line a view; boxes with their sight lines)
import sys,json,math,time,collections; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
import numpy as np; from PIL import Image; from eye_views import frame,S,PITCH,FOV; from geo import view_rays,sample; from flat import pickcams,photo; from axis import CUM; from dino import find
WORDS=[("tree trunk.",.2)]  # (cabinet, bin, bollard, kiosk, parasol, plant, cart, board were asked for on 322 views of two streets: next to nothing; confirm.py asks the image model for them)
def main():
    C=pickcams(pano=True); n=collections.Counter(c.date for c in C); days=[d for d,k in n.most_common(3) if k>=.05*CUM[-1]]; t=time.time(); k=0; f=S/2/math.tan(math.radians(FOV/2))
    with open("joint/side.jsonl","w") as out:
        for day in days:
            for side in("left","right"):
                done=set()
                for a in np.arange(2,CUM[-1],4.):
                    c=min((c for c in C if c.date==day),key=lambda c:abs(c.a-a))
                    if abs(c.a-a)>4 or c.name in done: continue
                    done.add(c.name); yaw,M=frame(c,side); I=Image.fromarray(sample(photo(c.name),view_rays(yaw,PITCH,FOV,S,S))); B=[]; ray=lambda x,y:[round(float(v),5) for v in (lambda r:r/np.linalg.norm(r))((np.array([x-S/2,y-S/2,f])@M.T)@c.R)]
                    for w,lim in WORDS:
                        for l,s,x0,y0,x1,y1 in find(I,w,lim): B.append(dict(l=l,s=s,b=[x0,y0,x1,y1],mid=ray((x0+x1)/2,(y0+y1)/2),bot=ray((x0+x1)/2,y1),top=ray((x0+x1)/2,y0),lft=ray(x0,(y0+y1)/2),rgt=ray(x1,(y0+y1)/2)))
                    out.write(json.dumps(dict(id=Path(c.name).stem,day=day,side=side,a=round(c.a,2),o=round(c.o,2),C=[round(float(v),3) for v in c.C],box=B))+"\n"); k+=1
    print(days,k,"views",round(time.time()-t),"s")
if __name__=="__main__": main()
