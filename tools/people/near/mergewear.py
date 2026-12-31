"""mergewear.py NEW.npz: silk and ao dai of a new run into g/wear.npz, every other garment as it was (g/wear-7.npz)"""
import sys, numpy as np
a, b = (dict(np.load(f, allow_pickle=True)) for f in ("g/wear-7.npz", sys.argv[1])); new = {k.split("_")[0] for k in b} - {"covered", "shoe"}
o = {k: v for k, v in a.items() if k.split("_")[0] not in new}; o.update({k: v for k, v in b.items() if k.split("_")[0] in new})
A, B = a["covered"], b["covered"]; assert np.allclose(A[:, :3], B[:, :3]); M = 4 | 64; o["covered"] = np.c_[A[:, :3], (A[:, 3].astype(int) & (255 - M)) | (B[:, 3].astype(int) & M) | np.where(B[:, 3] == 255, 255, 0)]
o["shoe_under"] = (a["shoe_under"].astype(int) & (255 - M)) | (b["shoe_under"].astype(int) & M); np.savez("g/wear.npz", **o); print(sorted({k.split("_")[0] for k in o}))
