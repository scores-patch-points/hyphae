# faces_mp.py <image> -> same JSON as faces.swift, from a MediaPipe face landmarker (model handed in by SCRIM_FACE_MODEL; no default, rule 15).
import sys, os, json, math, mediapipe as mp
from mediapipe.tasks import python as mpp
from mediapipe.tasks.python import vision
M = os.environ.get("SCRIM_FACE_MODEL")
if not M or not os.path.exists(M): sys.stderr.write("scrim: SCRIM_FACE_MODEL must point to a face_landmarker.task file\n"); sys.exit(64)
d = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(base_options=mpp.BaseOptions(model_asset_path=M), num_faces=8, min_face_detection_confidence=0.3))
img = mp.Image.create_from_file(sys.argv[1]); H, W = img.height, img.width
out = []
for L in d.detect(img).face_landmarks:
    P = [(p.x * W, p.y * H) for p in L]; xs, ys = [p[0] for p in P], [p[1] for p in P]
    le, re, nose, ml, mr, ch, fh = P[33], P[263], P[1], P[61], P[291], P[152], P[10]
    ipd = math.dist(le, re)
    if ipd < 1: continue
    a = -math.atan2(re[1] - le[1], re[0] - le[0]); c, s = math.cos(a), math.sin(a); mid = ((le[0] + re[0]) / 2, (le[1] + re[1]) / 2)
    n = lambda p: (((p[0] - mid[0]) * c - (p[1] - mid[1]) * s) / ipd, ((p[0] - mid[0]) * s + (p[1] - mid[1]) * c) / ipd)
    nn, mm, cc, ff = n(nose), n(((ml[0] + mr[0]) / 2, (ml[1] + mr[1]) / 2)), n(ch), n(fh)
    sig = [nn[1], mm[1], cc[1], ff[1], math.dist(n(ml), n(mr)), math.dist(n(P[234]), n(P[454])), nn[1] / max(abs(mm[1]), 0.01)]
    yaw = (nose[0] - mid[0]) / ipd
    out.append({"box": [int(min(xs)), int(min(ys)), int(max(xs) - min(xs)), int(max(ys) - min(ys))], "sig": sig, "yaw": yaw, "roll": a, "pitch": 0})
print(json.dumps(out))
