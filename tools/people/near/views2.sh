rm -f g/p_l.png g/p_r.png g/p_pl.png g/p_pr.png
q="head turned three quarters to one side"; for v in l r; do sh flux.sh g/c_$v.png g/p_$v.png 1 "$(sed "s/DIRECTION/$q/" prompt.txt)"; done
q="exact side view, profile"; for v in pl pr; do sh flux.sh g/c_$v.png g/p_$v.png 1 "$(sed "s/DIRECTION/$q/" prompt.txt)"; done
sh flux.sh g/c_f.png g/p_f4.png 5 "$(sed "s/DIRECTION/seen exactly from the front/" prompt.txt)"
