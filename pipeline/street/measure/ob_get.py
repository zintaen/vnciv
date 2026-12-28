# house heights 2023 from Google's Open Buildings 2.5D (open data, CC BY 4.0) for the box of one street -> joint/ob.npz {a: bands x rows x columns, t: transform}
import sys; from pathlib import Path; H=Path(__file__).resolve().parent; sys.path.append(str(H)); import cfg
import numpy as np,rasterio; from rasterio.windows import from_bounds; from pyproj import Transformer
# ponytail: the tiles under the areas of clusters.json in Ho Chi Minh City; other cities need theirs out of v1/manifests/
U="https://storage.googleapis.com/open-buildings-temporal-data/v1/geotiffs/31754_2023_06_30/"; TILES=("tile_TJmqX_9eRXo.tif","tile_wtnjRhNHJ0U.tif","tile_13Y7PHyJTTY.tif")
w,s,e,n=cfg.S["box"]; T=Transformer.from_crs(4326,32648,always_xy=True); x0,y0=T.transform(w,s); x1,y1=T.transform(e,n)
with rasterio.Env(GDAL_HTTP_USERAGENT="generic-client/1.0",GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR"):
    for t in TILES:
        with rasterio.open(U+t) as r:
            b=r.bounds
            if not(b.left<=x0 and x1<=b.right and b.bottom<=y0 and y1<=b.top): continue
            W=from_bounds(x0,y0,x1,y1,r.transform); np.savez_compressed("joint/ob.npz",a=r.read(window=W),t=np.array(r.window_transform(W))[:6]); print("heights",round(W.width),"x",round(W.height)); break
    else: print("no heights here: the photos alone")
