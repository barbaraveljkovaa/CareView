#!/bin/bash
# Records the examiner's lines (voice.json) with espeak-ng. Needs espeak-ng and ffmpeg.
cd "$(dirname "$0")" && mkdir -p voice
python3 -c "
import json
for k,v in json.load(open('voice.json')).items(): print(k+'|'+v)" | while IFS='|' read -r k v; do
  espeak-ng -v mk -s 142 -p 32 -g 3 --stdout "$v" | ffmpeg -nostdin -loglevel error -y -i - -af "highpass=f=110,lowpass=f=5200,equalizer=f=250:t=q:w=1:g=3,aecho=0.8:0.5:14:0.18,loudnorm" -ar 24000 -ac 1 -b:a 40k "voice/$k.mp3"
done
