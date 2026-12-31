"""outline of the head from the front and the back's groove, mm: outl.py HAIR.npz..."""
import sys,numpy as np
def tops(P,I,ax,x):
    out=[]; T=P[I]; 
    for v in x: # triangles' edges cut by the plane
        e=np.concatenate([T[:,[0,1]],T[:,[1,2]],T[:,[2,0]]]); a,b=e[:,0],e[:,1]; k=(a[:,0]-v)*(b[:,0]-v)<0; t=((v-a[k,0])/(b[k,0]-a[k,0]))[:,None]; q=a[k]*(1-t)+b[k]*t; out.append(ax(q))
    return np.array(out)
x=np.arange(-.06,.0601,.01); d=np.load("g/head.npz",allow_pickle=True); skull=tops(d["X"],d["F"],lambda q:q[:,1].max(),x)
def valley(y): 
    n=len(y); h=np.array([max(y[i]+(y[j]-y[i])*(k-i)/(j-i) if j>i else y[k] for i in range(k+1) for j in range(k,n)) for k in range(n)]); return ((h-y)*1000).round(1)
print("skull",((skull-skull.max())*1000).round(1),valley(skull).max())
for f in sys.argv[1:]:
    z=np.load(f); P,I=z["P"],z["I"]; y=tops(P,I,lambda q:q[q[:,2]>-.06][:,1].max(),x); print(f,((y-skull.max())*1000).round(1),"over skull",((y-skull)*1000).round(1),"valley",valley(y).max())
    for yy in (1.60,1.55,1.50,1.45,1.40): b=tops(P,I,lambda q:-q[np.abs(q[:,1]-yy)<.012][:,2].min() if (np.abs(q[:,1]-yy)<.012).any() else np.nan,x); print("  back at",yy,(b*1000).round(1))
    for yy in (1.58,1.55,1.52,1.49,1.46,1.42): k=np.abs(P[:,1]-yy)<.01; h=d["X"]; kh=np.abs(h[:,1]-yy)<.006; print("  width at",yy,"hair",(P[k][:,0].min()*1000).round(),(P[k][:,0].max()*1000).round(),"head",(h[kh][:,0].min()*1000).round() if kh.any() else "",(h[kh][:,0].max()*1000).round() if kh.any() else "")
