blender -b -P head.py -- g/id24b.npy g/head.npz 2>&1 | grep "^ok\|rror"; python3 -c "
import numpy as np
d=np.load('g/head.npz',allow_pickle=True); print(d['land'][27])"; blender -b -P cond.py 2>&1 | grep -i error
rm -f g/p_f1.png; sh views2.sh; mv g/p_f4.png g/p_f1.png
mpv/bin/python skin.py ../../../web/assets/game/people/near-w24-skin.jpg
