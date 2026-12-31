# daigo.sh ['VAR=x VAR=y']: in a sandbox: the ao dai cut, let fall, its pictures, then all garments fitted over one another; results in ../box/dai and g/
cd $(dirname $0); S=../box/dai; A=../../../web/assets/game/people; rm -rf $S; v="${1:-FR=48}"; L=""; for n in ${N:-jeans slacks silk tee shirt tunic jacket}; do f=$n; [ $n = tunic ] && f=aodai; L="$L $n=g/${f}0.npz"; done
sh cloud.sh $(pwd)/$S "export $v; blender -b -P aodai.py -- g/dai.npz; uv run -q --no-project --with numpy --with 'opencv-python-headless<5' python daibake.py g/dai.npz out; blender -b -P wear.py -- g/wear.npz $L; cp g/dai.npz out/" > g/clouddai.log 2>&1
grep "frame\|OK\|Err\|worn\|chest\|collar\|wall\|turned\|panel\|ready\|pass 8" $S/w/out/log-*.txt | cut -c1-200
[ -f $S/w/out/wear.npz ] || exit 1
grep -q 'AssertionError\|Traceback' $S/w/out/log-*.txt && { echo FAILED; exit 1; }; cp $S/w/out/wear.npz $S/w/out/aodai0.npz g/; cp $S/w/out/near-tunic*.jpg $A/; rm -f $S/w/out/wear.npz; echo DONE
