import cv2, numpy as np, sys, json

src = r"D:\develops\auto-sgs\_shot\home-006.png"
img = cv2.imread(src)
h, w = img.shape[:2]
print("size", w, h)

# 中行五个图标所在带状区域 (深底圆钮)
roi = img[390:445, 330:660]
gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)
circles = cv2.HoughCircles(gray, cv2.HOUGH_GRADIENT, dp=1, minDist=45,
                           param1=80, param2=22, minRadius=16, maxRadius=30)
out = img.copy()
res = []
if circles is not None:
    circles = np.round(circles[0]).astype(int)
    for x, y, r in sorted(circles, key=lambda c: c[0]):
        gx, gy = x + 330, y + 390
        res.append({"x": int(gx), "y": int(gy), "r": int(r)})
        cv2.circle(out, (gx, gy), r, (0, 255, 0), 2)
        cv2.putText(out, f"{gx},{gy}", (gx-30, gy-r-6),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 255, 0), 1)
else:
    print("no circles")

print(json.dumps(res, ensure_ascii=False))
cv2.imwrite(r"D:\develops\auto-sgs\_shot\home-006-marked.png", out)
