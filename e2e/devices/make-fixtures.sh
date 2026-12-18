#!/usr/bin/env bash
# Builds the files the upload checks pick: every song and picture type the
# site takes, plus files it should turn away. Needs ffmpeg (heif-enc optional).
set -euo pipefail
D="$(dirname "$0")/.fixtures"
mkdir -p "$D"
cd "$D"
ff() { ffmpeg -hide_banner -loglevel error -y "$@"; }
tone=(-f lavfi -i "sine=frequency=440:duration=4")

# Songs the site takes
ff "${tone[@]}" -c:a libmp3lame song.mp3
ff "${tone[@]}" -c:a pcm_s16le song.wav
ff "${tone[@]}" -c:a flac song.flac
ff "${tone[@]}" -c:a aac -f adts song.aac
ff "${tone[@]}" -c:a aac song.m4a
ff "${tone[@]}" -c:a libvorbis song.ogg
ff "${tone[@]}" -c:a libopus song.webm
ff "${tone[@]}" -c:a libopus song.opus
cp song.mp3 SONG-WINDOWS.MP3

# A song with its title, artist, album and cover saved in the file's tags
ff -f lavfi -i "testsrc=size=300x300" -frames:v 1 cover.png
ff "${tone[@]}" -i cover.png -map 0:a -map 1:v -c:a libmp3lame -c:v png -disposition:v attached_pic \
  -id3v2_version 3 -metadata title="Tagged Title" -metadata artist="Neon Harbor" -metadata album="Night Drive" \
  -metadata TBPM=128 tagged.mp3

# Files the site should turn away or flag
printf 'not a song, just text with an mp3 name\n' > fake-song.mp3
printf 'some notes\n' > notes.txt
ff -f lavfi -i "testsrc=duration=2:size=320x240:rate=15" -f lavfi -i "sine=duration=2" \
  -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest video.mp4
cp song.mp3 too-big.mp3 && truncate -s 76M too-big.mp3

# Pictures the site takes as they are
ff -f lavfi -i "testsrc=size=480x480" -frames:v 1 pic.png
ff -f lavfi -i "testsrc=size=480x480" -frames:v 1 pic.jpg
ff -f lavfi -i "testsrc=size=480x480" -frames:v 1 -c:v libwebp pic.webp
ff -f lavfi -i "testsrc=size=240x240:rate=10" -t 1 pic.gif
# Pictures the site converts first
ff -f lavfi -i "testsrc=size=480x480" -frames:v 1 pic.bmp
ff -f lavfi -i "testsrc=size=480x480" -frames:v 1 -c:v libaom-av1 -still-picture 1 pic.avif || echo "no AVIF encoder"
ff -f lavfi -i "nullsrc=s=3000x3000,geq=r='random(1)*255':g='random(2)*255':b='random(3)*255'" -frames:v 1 big-photo.png
heif-enc -q 80 pic.jpg -o pic.heic > /dev/null || echo "no HEIC encoder"
# Pictures the site should turn away
cp pic.gif too-big.gif && truncate -s 16M too-big.gif
printf '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="red"/></svg>\n' > logo.svg
printf 'hello, not a picture\n' > fake-picture.png
printf '%%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%%%EOF\n' > document.pdf

ls -la
