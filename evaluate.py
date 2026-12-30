"""Read test.js --evaluate output, with projected labels kept outside inference."""
import base64
import json
import sys
import time
from collections import Counter

import numpy as np
from perception import inspect


def iou(a, b):
    x, y, w, h = a[1:5]
    u, v, p, q = b[1:5]
    common = max(0, min(x+w, u+p)-max(x, u))*max(0, min(y+h, v+q)-max(y, v))
    return common/(w*h+p*q-common)


times = []
counts = Counter()
for line in sys.stdin:
    row = json.loads(line)
    rgba = base64.b64decode(row["rgba"])
    start = time.perf_counter()
    result = inspect(rgba)
    times.append(1000*(time.perf_counter()-start))
    if "error" in result:
        raise RuntimeError(result["error"])
    for kind in ("sign", "obstacle"):
        valid = ("stop", "parking", "crosswalk", "tunnel") if kind == "sign" else ("parked", "traffic", "person", "gate")
        truth = [b for b in row["labels"] if b[0] in valid and min(b[3:5]) >= 10]
        predictions = result["signs"] if kind == "sign" else sorted(
            (b for b in result["boxes"] if b[0] == "obstacle"), key=lambda b: -b[-1])
        for pred in predictions:
            candidates = [b for b in truth if kind == "obstacle" or b[0] == pred[0].lower()]
            best = max(candidates, key=lambda b: iou(b, pred), default=None)
            if best and iou(best, pred) >= .5:
                truth.remove(best)
                counts[kind+" TP"] += 1
            else:
                counts[kind+" FP"] += 1
        counts[kind+" FN"] += len(truth)
if len(times) < 2:
    raise SystemExit("Pipe node test.js --evaluate 713 921 into this program")
print(len(times), "frames", dict(counts))
print("Inspector ms after warmup, median and p95", np.percentile(times[1:], [50, 95]))
