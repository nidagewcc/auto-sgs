import cv2, numpy as np, json
# 用户给的卷轴参考图
ref = cv2.imread(r"C:\Users\admin\AppData\Local\Doubao\User Data\ClipboardTemp\fc92a048-8110-4a30-9301-e8657ceee635.png")
src = cv2.imread(r"D:\develops\auto-sgs\_shot\shanhe-009.png")
print("ref", ref.shape, "src", src.shape)
# 多尺度匹配
best = None
for scale in [0.5,0.6,0.7,0.8,0.9,1.0]:
    r = cv2.resize(ref, None, fx=scale, fy=scale)
    if r.shape[0]>src.shape[0] or r.shape[1]>src.shape[1]: continue
    res = cv2.matchTemplate(src, r, cv2.TM_CCOEFF_NORMED)
    _,mx,_,loc = cv2.minMaxLoc(res)
    if best is None or mx>best[0]:
        best=(mx, scale, loc, r.shape)
print("best", best[0], "scale", best[1], "loc", best[2], "tmpl", best[3])
out=src.copy()
mx,scale,loc,shape=best
cv2.rectangle(out,loc,(loc[0]+shape[1],loc[1]+shape[0]),(0,255,0),2)
cv2.imwrite(r"D:\develops\auto-sgs\_shot\roll-match.png", out)
