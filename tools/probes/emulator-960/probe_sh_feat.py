import cv2, numpy as np, json
src = r"D:\develops\auto-sgs\_shot\probe-col1.png"
img = cv2.imread(src)
out = img.copy()
# 右上两个按钮区
roi = img[70:170, 760:940]
gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)
circles = cv2.HoughCircles(gray, cv2.HOUGH_GRADIENT, 1, 40, param1=70, param2=18, minRadius=18, maxRadius=34)
res=[]
if circles is not None:
    for x,y,r in sorted(np.round(circles[0]).astype(int), key=lambda c:c[0]):
        gx,gy=x+760,y+70
        res.append({"x":int(gx),"y":int(gy),"r":int(r)})
        cv2.circle(out,(gx,gy),r,(0,255,0),2)
        cv2.putText(out,f"{gx},{gy}",(gx-30,gy-r-6),cv2.FONT_HERSHEY_SIMPLEX,0.5,(0,255,0),1)
print(json.dumps(res, ensure_ascii=False))
cv2.imwrite(r"D:\develops\auto-sgs\_shot\probe-col1-marked.png", out)
