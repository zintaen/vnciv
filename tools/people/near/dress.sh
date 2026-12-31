A=../../../web/assets/game/people
blender -b -P wear.py -- g/wear.npz jeans=g/jeans0.npz tee=g/tee0.npz 2>&1 | grep "pass 4\|Err\|line\|cover"
for n in jeans tee; do mpv/bin/python clothpic.py g/wear.npz $n $A/near-$n.jpg $A/near-$n-h.jpg; done
