# wearall.sh: in a sandbox: all seven garments laid over one another and over her, and their pictures; then here only the packing
cd $(dirname $0); S=../box/wear; A=../../../web/assets/game/people; L=""; N="jeans slacks silk tee shirt tunic jacket"; rm -rf $S
for n in $N; do f=$n; [ $n = tunic ] && f=aodai; L="$L $n=g/${f}0.npz"; done
sh cloud.sh $(pwd)/$S "blender -b -P wear.py -- g/wear.npz $L; for n in $N; do uv run -q --no-project --with numpy --with 'opencv-python-headless<5' python clothpic.py g/wear.npz \$n out/near-\$n.jpg out/near-\$n-h.jpg; cp g/\$n-uv.npy out/; done" > g/cloudw.log 2>&1
[ -f $S/w/out/wear.npz ] || { tail -5 g/cloudw.log; exit 1; }
cp $S/w/out/wear.npz $S/w/out/*-uv.npy g/; cp $S/w/out/near-*.jpg $A/; grep "drawn\|taken\|deep\|pass 8\|hidden\|Err" $S/w/out/log-0.txt | cut -c1-200
