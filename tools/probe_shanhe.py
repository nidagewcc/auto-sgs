import cv2, numpy as np, json
src = r"D:\develops\auto-sgs\_shot\home-sh-001.png"
img = cv2.imread(src)
out = img.copy()
# 山河绘卷卷轴图标区域 (标签 726 附近)
roi = img[95:150, 690:780]
gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)
circles = cv2.HoughCircles(gray, cv2.HOUGH_GRADIENT, 1, 30, param1=70, param2=18, minRadius=16, maxRadius=30)
res=[]
if circles is not None:
    for x,y,r in np.round(circles[0]).astype(int):
        gx,gy=x+690,y+95
        res.append({"x":int(gx),"y":int(gy),"r":int(r)})
        cv2.circle(out,(gx,gy),r,(0,255,0),2)
        cv2.putText(out,f"{gx},{gy}",(gx-28,gy-r-6),cv2.FONT_HERSHEY_SIMPLEX,0.5,(0,255,0),1)
print(json.dumps(res, ensure_ascii=False))
cv2.imwrite(r"D:\develops\auto-sgs\_shot\home-sh-001-marked2.png", out)
