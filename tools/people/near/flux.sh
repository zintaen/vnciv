# flux.sh IN OUT SEED "prompt" [W H]
export HF_HUB_OFFLINE=1 HF_HUB_DISABLE_IMPLICIT_TOKEN=1; unset HF_TOKEN
SN=$(ls -d ~/.cache/huggingface/hub/models--black-forest-labs--FLUX.2-klein-4B/snapshots/*)
if [ ! -d klein8 ]; then mf/bin/mflux-save --help >/dev/null 2>&1 && mf/bin/mflux-save --model "$SN" --base-model flux2-klein-4b -q 8 --path klein8; fi
exec mf/bin/mflux-generate-flux2-edit --model "$(pwd)/klein8" --base-model flux2-klein-4b --image-paths $1 --prompt "$4" --seed $3 --steps 4 --width ${5:-1024} --height ${6:-1024} --output $2
