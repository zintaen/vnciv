# classes of things, hours of the day, names of colours (used by rules.py)
import sys,os,json,math,collections; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
import numpy as np
SEMI={"shutter","awning","parasol","menu","poster","papers","redpaper","banner","bunting","flag","goods","plants","pots","planter","laundry","chairs","counter","foodcase","cloth","junk","bucket","tub","barrel","lightcurtain","lightstring","aboard","bin","jar","cart","board","bush","notice","paper","blind","tassel","statue","hoarding"}
MOVE={"motorbikes","cars","crates"}
BINS=[(0,3),(3,7),(7,10),(10,14),(14,17),(17,20),(20,24)]
r2=lambda v:round(float(v),2); fresh=lambda d:2026 if str(d)>="2026" else 2025 if str(d)>="2025" else 0
NAMES=dict(black="#1d1e20",white="#e9e9e6",grey="#8b8d90",silver="#c2c4c6",red="#b0282c",blue="#2b4f8e",green="#3f7a4f",yellow="#d9b03a",brown="#6b4a36",dark="#3b3d42")
rgb=lambda h:np.array([int(h[i:i+2],16) for i in(1,3,5)],float)
def cols(L):
    if len(L)<8: return None
    c=collections.Counter(min(NAMES,key=lambda n:np.abs(rgb(NAMES[n])-rgb(h)).sum()) for h in L); t=sum(c.values()); return [[NAMES[n],r2(k/t)] for n,k in c.most_common(6) if k/t>=.04]
