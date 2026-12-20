import cv2, numpy as np, json
src = r"D:\develops\auto-sgs\_shot\home-sh-001.png"
img = cv2.imread(src)
out = img.copy()
# 右上第一排功能图标条 (拍卖/首充/任务/山河绘卷/商店/福利/充值)
roi = img[55:125, 520:960]
gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)
circles = cv2.HoughCircles(gray, cv2.HOUGH_GRADIENT, 1, 40, param1=80, param2=20, minRadius=18, maxRadius=32)
res = []
if circles is not None:
    for x,y,r in sorted(np.round(circles[0]).astype(int), key=lambda c:c[0]):
        gx,gy = x+520, y+55
        res.append({"x":int(gx),"y":int(gy),"r":int(r)})
        cv2.circle(out,(gx,gy),r,(0,255,0),2)
        cv2.putText(out,f"{gx},{gy}",(gx-28,gy-r-6),cv2.FONT_HERSHEY_SIMPLEX,0.5,(0,255,0),1)
print(json.dumps(res, ensure_ascii=False))
cv2.imwrite(r"D:\develops\auto-sgs\_shot\home-sh-001-marked.png", out)
cv2.imwrite(r"D:\develops\auto-sgs\_shot\crop-top-shanhe.png", cv2.resize(roi,None,fx=2.5,fy=2.5,interpolation=cv2.INTER_NEAREST))
