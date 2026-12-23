import cv2, numpy as np, json

src = r"D:\develops\auto-sgs\_shot\junqing-002.png"
img = cv2.imread(src)
h, w = img.shape[:2]
print("size", w, h)
out = img.copy()

# 底部黄色挑战钮: 高饱和金黄
hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
mask = cv2.inRange(hsv, (18, 120, 120), (40, 255, 255))
mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
cnts, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
boxes = []
for c in cnts:
    x, y, bw, bh = cv2.boundingRect(c)
    if bw >= 35 and bh >= 18:
        boxes.append((x, y, bw, bh))
boxes.sort(key=lambda b: (b[1], b[0]))
for x, y, bw, bh in boxes:
    cx, cy = x + bw // 2, y + bh // 2
    cv2.rectangle(out, (x, y), (x+bw, y+bh), (0, 255, 0), 2)
    cv2.putText(out, f"{cx},{cy}", (x, y-6), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0,255,0), 1)
    print("box", x, y, bw, bh, "center", cx, cy)

# 右下一键挑战大钮 圆形检测
roi = img[440:540, 850:960]
gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)
circles = cv2.HoughCircles(gray, cv2.HOUGH_GRADIENT, 1, 40, param1=80, param2=20, minRadius=20, maxRadius=45)
if circles is not None:
    for x, y, r in np.round(circles[0]).astype(int):
        gx, gy = x+850, y+440
        cv2.circle(out, (gx, gy), r, (255, 0, 0), 2)
        print("circle", gx, gy, r)

cv2.imwrite(r"D:\develops\auto-sgs\_shot\junqing-002-marked.png", out)
