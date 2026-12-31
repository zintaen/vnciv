"""GNM Head (Apache 2.0): faces out of its space. gnm.py N → g/cand.npz (vertices of N faces) and their measures."""
import sys, numpy as np
G="../../../data/raw/big/gnm/"
M=np.load(G+"gnm_head.npz"); DEC=np.load(G+"identity_decoder_model.npz")
def decode(z,sex):
    x=np.concatenate([z,np.eye(2)[[sex]*len(z)],np.eye(4)[[1]*len(z)]],1).astype("f4") if DEC["condition_dim"]==6 else None
    for i,a in enumerate(DEC["activations"]):
        x=x@DEC[f"kernel_{i}"]+DEC[f"bias_{i}"]
        if a=="relu": x=np.maximum(x,0)
    return x
def verts(idc): return M["template_vertex_positions"]+np.tensordot(idc,M["vertex_identity_basis"],1)
LM=np.array([[float(q) for q in l.split()] if l.strip() and not l.startswith("#") else [] for l in open(G+"head_sparse_68.txt")],dtype=object)
if __name__=="__main__":
    print(M["vertex_group_names"].size, DEC["condition_dim"], DEC["latent_dim"], open(G+"head_sparse_68.txt").read()[:200])
