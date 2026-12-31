# house heights 2023 from Google's Open Buildings 2.5D (open data, CC BY 4.0) for the box of one street -> joint/ob.npz {a: bands x rows x columns, t: transform}
import sys; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
import numpy as np,rasterio; from rasterio.windows import from_bounds; from pyproj import Transformer
sys.path[:0]=[str(H.parents[2])]; from pipeline.build.game_heights import BUCKET,YEAR,s2_token  # (the same tiles the whole game takes its heights from)
import json,urllib.request
U="https://storage.googleapis.com/open-buildings-temporal-data/"; UA={"User-Agent":"generic-client/1.0"}
w,s,e,n=cfg.S["box"]; ZONE=32648 if (w+e)/2<108 else 32649; T=Transformer.from_crs(4326,ZONE,always_xy=True); x0,y0=T.transform(w,s); x1,y1=T.transform(e,n)
tiles=lambda tok:[i["name"] for i in json.load(urllib.request.urlopen(urllib.request.Request(f"{BUCKET}prefix=v1/geotiffs/{tok}_{YEAR}/",headers=UA),timeout=60)).get("items",[]) if i["name"].endswith(".tif")]
with rasterio.Env(GDAL_HTTP_USERAGENT="generic-client/1.0",GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR"):
    for t in [t for tok in sorted({s2_token(x,y) for x in(w,e) for y in(s,n)}) for t in tiles(tok)]:
        with rasterio.open(U+t) as r:
            b=r.bounds
            if r.crs.to_epsg()!=ZONE or not(b.left<=x0 and x1<=b.right and b.bottom<=y0 and y1<=b.top): continue
            W=from_bounds(x0,y0,x1,y1,r.transform); np.savez_compressed("joint/ob.npz",a=r.read(window=W),t=np.array(r.window_transform(W))[:6],zone=ZONE); print("heights",round(W.width),"x",round(W.height)); break
    else: print("no heights here: the photos alone")
