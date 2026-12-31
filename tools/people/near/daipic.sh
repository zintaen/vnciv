# daipic.sh [DAI.npz]: the pictures anew from a fall, packed; nothing is fitted again
cd $(dirname $0); A=../../../web/assets/game/people; Q="nice -n 19 uv run -q --offline --no-project --with numpy"
$Q --with opencv-python-headless python daibake.py ${1:-../box/dai/w/out/dai.npz} $A && $Q python g/uvfix.py && nice -n 19 sh pack1.sh | grep -v "^middle"
