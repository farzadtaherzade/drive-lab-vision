#!/bin/sh
# Use the Webots environment when available, or a local Python with cv2.
set -eu
cd "$(dirname "$0")"
python="${PYTHON:-$HOME/autonomous-car-lab-webots/.lane-env/bin/python}"
if [ ! -x "$python" ]; then python=python3; fi
if ! "$python" -c 'import cv2,numpy' 2>/dev/null; then
    echo 'OpenCV unavailable. Camera inspection will use browser thresholding.' >&2
fi
"${CXX:-g++}" -std=c++20 -O3 -shared -fPIC brain.cpp -o brain.so
exec "$python" server.py "$@"
