# the hood: a grid from the seam at the neck out and down her back, one more piece of the cut; it falls with the rest (its first row held). Read by aodai.py: M is a layout, st its step
def hood(M,st):
    n=M["w"].max()+1; f=np.zeros(n,int); f[M["w"][::-1]]=np.arange(len(M["w"]))[::-1]; P=M["P"][f]; un=np.where(np.abs(P[:,1]-neck(P))<6e-4)[0]; c=P[un].mean(0); an=np.arctan2(P[un,0]-c[0],P[un,2]-c[2]); ba=lambda t:np.stack([np.ones_like(t)]+[q(k*t) for k in range(1,4) for q in (np.cos,np.sin)],1); cP,cA_=(np.linalg.lstsq(ba(an),Q[un],rcond=None)[0] for Q in (P,M["A"][f]))
    k=HOODK if st==LO else HOODK*HOODF; r=int(12) if st==LO else 12*HOODF; ph=np.linspace(1.0,2*np.pi-1.0,k+1); L_=ba(ph)@cP; b=ss((np.minimum(ph,2*np.pi-ph)-1.0)/1.5); d=np.c_[np.sin(ph),0*ph,np.cos(ph)]
    # out from the neck and up behind, over a soft roll, down on her back, and the edge turned in: cm outwards, cm up; at its ends in front it is a narrow fold
    pr=np.array([(.35,.25),(.6,2.2),(1.3,3.9),(2.8,4.6),(4.4,3.9),(5.6,2.0),(6.2,-.8),(6.4,-4),(6.2,-7.5),(5.6,-10.5),(4.3,-12.2),(3.2,-11.2),(2.9,-9)])*.01; s=np.r_[0,np.cumsum(np.linalg.norm(np.diff(pr,axis=0),axis=1))]; t=np.linspace(0,s[-1],r+1); pr=np.stack([np.interp(t,s,pr[:,i]) for i in (0,1)],1); sm=pr.copy(); [sm.__setitem__(slice(1,-1),sm[1:-1]*.5+(sm[:-2]+sm[2:])*.25) for _ in range(2 if st==LO else 2*HOODF**2)]
    q=.10+.90*b[None,:,None]; o=(sm[:,0,None,None]*q*d[None]); X=L_[None]+o; X[:,:,1]+=sm[:,1,None]*(.30+.70*b)*(sm[:,1,None]>0)+sm[:,1,None]*(.04+.96*b)*(sm[:,1,None]<0)
    X=X.reshape(-1,3); TV=tree(V,F)
    for i,x in enumerate(X): # outside of the jacket as it is cut
        h=TV.find_nearest(Vector(x),.05)
        if h[0] is not None: nn=np.array(h[1]); X[i]=x+nn*max(0,.006-(x-np.array(h[0]))@nn)
    i,j=np.meshgrid(np.arange(r),np.arange(k),indexing="ij"); a_=(i*(k+1)+j).ravel(); T=np.r_[np.c_[a_,a_+1,a_+k+1],np.c_[a_+1,a_+k+2,a_+k+1]]; N0=common.vnormals(X,T); T=T if (N0*(X-(X.mean(0)-[0,.02,0]))).sum()>0 else T[:,::-1]
    m0=len(M["R"]); w0=M["w"].max()+1; wd=np.linspace(0,.46,k+1); R=np.stack(np.meshgrid(wd,t,indexing="xy"),-1).reshape(-1,2)
    if len(a_) and (lambda q:(q[1]-q[0])[0]*(q[2]-q[0])[1]-(q[1]-q[0])[1]*(q[2]-q[0])[0])(R[T[0]])<0: R[:,0]=.46-R[:,0]
    return dict(R=np.r_[M["R"],R],P=np.r_[M["P"],X],A=np.r_[M["A"],np.tile(ba(ph)@cA_,(r+1,1))],pc=np.r_[M["pc"],np.full(len(X),6)],F=np.r_[M["F"],T+m0],w=np.r_[M["w"],w0+np.arange(len(X))]),w0+np.concatenate([np.arange(k+1)+i*(k+1) for i in range(3)])
HOODK,HOODF=34,3
