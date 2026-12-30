"""Optional camera inspector. No scene objects or pose are passed here."""
from base64 import b64encode
from functools import lru_cache
import os
from pathlib import Path
from time import perf_counter

import cv2 as cv
import numpy as np

cv.setNumThreads(1)
DEFAULT = Path.home() / "autonomous-car-lab-webots/controllers/line_follower/models/line_yolov8n_seg.onnx"
NAMES = ("line", "road", "obstacle")


def png(image):
    return "data:image/png;base64," + b64encode(cv.imencode(".png", image)[1]).decode()


def signs(rgb):
    # Work in red and blue colour masks. Check the interior of each blue card
    # after normalizing its size. These are geometric tests, not probabilities.
    r, g, b = cv.split(rgb)
    red = (r > 155) & (g < 70) & (b < 80)
    blue = (b > 112) & (r < 58) & (g < 120) & (b > g)
    results = []
    for mask, label in [(red, "STOP"), (blue, "blue")]:
        edges, _ = cv.findContours(mask.astype('uint8'), cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE)
        for contour in edges:
            x, y, w, h = cv.boundingRect(contour)
            if min(w, h) < 9 or not .72 < w/h < 1.28 or y > 181:
                continue
            fill = cv.contourArea(contour) / (w*h)
            if label == "STOP":
                if not .58 < fill < .94 or len(cv.approxPolyDP(contour, .035*cv.arcLength(contour, True), True)) < 6:
                    continue
                name = label
            else:
                icon = cv.resize(rgb[y:y+h, x:x+w], (32, 32)).min(2) > 168
                if fill < .7 or icon[3:-3,3:-3].mean() < .12:
                    continue
                # P has a white stem on the lower left. Tunnel has two pillars.
                if icon[6:10, 5:27].mean() < .46:
                    name = "crosswalk"
                elif icon[19:26, 22:28].mean() > .31 and icon[19:26, 13:19].mean() < .24:
                    name = "tunnel"
                elif icon[20:26, 7:14].mean() > .35 and icon[20:26, 19:27].mean() < .2:
                    name = "parking"
                else:
                    name = "crosswalk"
            results.append([name, x, y, w, h])
    return results


@lru_cache(maxsize=1)
def network():
    return cv.dnn.readNetFromONNX(str(os.getenv("LANE_ONNX", DEFAULT)))


def segment(rgb):
    # Same stride-32 letterbox as the Webots controller. 640x360 -> 320x180 + 6 px per side.
    image = cv.copyMakeBorder(cv.resize(rgb, (320, 180)), 6, 6, 0, 0, cv.BORDER_CONSTANT, value=(114,)*3)
    net = network()
    net.setInput(cv.dnn.blobFromImage(image, 1/255.))
    out, proto = net.forward(net.getUnconnectedOutLayersNames())
    if out.shape != (1, 39, 1260) or proto.shape != (1, 32, 48, 80):
        raise ValueError("Expected Webots YOLO segmentation outputs")
    pred = out[0].T
    scores = pred[:, 4:7]
    classes = scores.argmax(1)
    xywh = pred[:, :4].copy()
    xywh[:, :2] -= xywh[:, 2:]/2
    canvas = (rgb*.38).astype(np.uint8)
    boxes = []
    for k in (1, 0, 2):
        ids = np.where((classes == k) & (scores[:, k] >= .25))[0]
        if not len(ids):
            continue
        keep = cv.dnn.NMSBoxes(xywh[ids].tolist(), scores[ids, k].tolist(), .25, .5)
        for i in ids[np.asarray(keep, dtype=int).ravel()[:12]]:
            x, y, w, h = xywh[i]
            x0, x1 = np.clip(np.rint([2*x, 2*(x+w)]), 0, 640).astype(int)
            y0, y1 = np.clip(np.rint([2*y-12, 2*(y+h)-12]), 0, 360).astype(int)
            if x1 <= x0 or y1 <= y0:
                continue
            logits = (pred[i, 7:] @ proto[0].reshape(32, -1)).reshape(48, 80)
            mask = cv.resize(logits, (640, 384))[12:372] > 0
            area = canvas[y0:y1, x0:x1]
            area[mask[y0:y1, x0:x1]] = [(44, 251, 236), (28, 61, 110), (255, 125, 43)][k]
            boxes.append([NAMES[k], int(x0), int(y0), int(x1-x0), int(y1-y0), round(float(scores[i, k]), 3)])
    return png(cv.cvtColor(canvas, cv.COLOR_RGB2BGR)), boxes


def inspect(rgba, compare=True):
    start = perf_counter()
    rgb = cv.cvtColor(np.frombuffer(rgba, np.uint8).reshape(360, 640, 4), cv.COLOR_RGBA2RGB)
    gray = cv.cvtColor(rgb, cv.COLOR_RGB2GRAY)
    white = cv.threshold(gray, 160, 255, cv.THRESH_BINARY)[1]
    white[:180] = 0
    results = signs(rgb)
    preview = cv.cvtColor(white, cv.COLOR_GRAY2BGR)
    for _, x, y, w, h in results:
        preview[y:y+h, x:x+w] = rgb[y:y+h, x:x+w, ::-1]
    result = dict(cv=png(preview), signs=results)
    if compare:
        try:
            result["yolo"], result["boxes"] = segment(rgb)
        except (cv.error, ValueError, OSError) as exc:
            result["error"] = "YOLO unavailable. Check LANE_ONNX."
            print(str(exc)[:180])
    result["ms"] = round((perf_counter()-start)*1000, 1)
    return result
