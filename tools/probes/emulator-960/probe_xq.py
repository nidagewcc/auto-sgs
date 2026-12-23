import cv2, numpy as np, json
src = r"D:\develops\auto-sgs\_shot\xq-001.png"
img = cv2.imread(src)
out = img.copy()
hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
# 右侧竖排按钮: 蓝底/橙底
# 橙底按钮(日常功能/开启)
mask_o = cv2.inRange(hsv, (12, 120, 150), (35, 255, 255))
mask_o = cv2.morphologyEx(mask_o, cv2.MORPH_CLOSE, np.ones((5,5),np.uint8))
cnts,_ = cv2.findContours(mask_o, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
res=[]
for c in cnts:
    x,y,bw,bh = cv2.boundingRect(c)
    if bw>=40 and bh>=30 and x>650:
        res.append({"x":int(x+bw//2),"y":int(y+bh//2),"box":[int(x),int(y),int(bw),int(bh)]})
        cv2.rectangle(out,(x,y),(x+bw,y+bh),(0,255,0),2)
        cv2.putText(out,f"{x+bw//2},{y+bh//2}",(x,y-6),cv2.FONT_HERSHEY_SIMPLEX,0.45,(0,255,0),1)
print(json.dumps(res, ensure_ascii=False))
cv2.imwrite(r"D:\develops\auto-sgs\_shot\xq-marked.png", out)
