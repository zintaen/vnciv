import json, numpy as np
T=dict(Float32Array="<f4",Uint16Array="<u2",Uint8Array="u1",Int8Array="i1",Int16Array="<i2",Float64Array="<f8")
def body(p="g/body"):
    m=json.load(open(p+".json")); b=open(p+".bin","rb").read(); o={k:np.frombuffer(b,T[t],n,at).copy() for k,(t,at,n) in m["a"].items()}
    o["V"]=o["V"].reshape(-1,3); o["tri"]=o["src"][o["idx"]].reshape(-1,3).astype(int); o["ji"]=o["ji"].reshape(-1,4); o["jw"]=o["jw"].reshape(-1,4); o["uv"]=o["uv"].reshape(-1,2); return m,o
def vnormals(V,F):
    n=np.cross(V[F[:,1]]-V[F[:,0]],V[F[:,2]]-V[F[:,0]]); N=np.zeros_like(V); 
    for i in range(3): np.add.at(N,F[:,i],n)
    return N/np.maximum(np.linalg.norm(N,axis=1,keepdims=True),1e-12)

NBR=None
def even(b,X,n=45):
    """under clothes she wears underwear: the chest is one even form, as full as before at its widest"""
    global NBR; BF=b["tri"]
    if NBR is None:
        V=b["V"]; w=np.clip((V[:,1]-1.00)/.06,0,1)*np.clip((1.25-V[:,1])/.06,0,1)*np.clip((V[:,2]-.00)/.04,0,1)*np.clip((.155-np.abs(V[:,0]))/.03,0,1); s_=np.r_[BF[:,0],BF[:,1],BF[:,2]]; d_=np.r_[BF[:,1],BF[:,2],BF[:,0]]; NBR=(np.r_[s_,d_],np.r_[d_,s_],w[:,None])
    a_,b_,w=NBR; dg=np.bincount(a_,minlength=len(X)).clip(1)[:,None]; Y=X
    for _ in range(n): Z=np.zeros_like(X); np.add.at(Z,a_,X[b_]); X=X+(Z/dg-X)*w*.6
    lost=np.linalg.norm(Y-X,axis=1); return X+vnormals(X,BF)*w*np.percentile(lost[w[:,0]>.5],80)
