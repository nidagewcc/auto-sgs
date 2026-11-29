/* 设备原生坐标和画布显示之间的换算；不改变图像宽高比。 */
(function(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WorkbenchGeometry = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  'use strict';
  function size(w,h) {
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) throw new Error('图片尺寸无效');
  }
  function contain(sourceW,sourceH,targetW,targetH) {
    size(sourceW,sourceH); size(targetW,targetH);
    var scale=Math.min(targetW/sourceW,targetH/sourceH),width=sourceW*scale,height=sourceH*scale;
    return {x:(targetW-width)/2,y:(targetH-height)/2,width:width,height:height,scale:scale};
  }
  function inverse(x,y,box) { return {x:(x-box.x)/box.scale,y:(y-box.y)/box.scale}; }
  function validateImage(w,h,profileW,profileH) {
    size(w,h); size(profileW,profileH);
    if ((w>h)!==(profileW>profileH) || (w===h)!==(profileW===profileH)) return {ok:false,reason:'orientation'};
    if (w*profileH!==h*profileW) return {ok:false,reason:'ratio'};
    return {ok:true,warning:w!==profileW||h!==profileH?'size':null};
  }
  return {contain:contain,inverse:inverse,validateImage:validateImage};
}));
