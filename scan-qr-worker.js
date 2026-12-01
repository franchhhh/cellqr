'use strict';

importScripts('./scan-zxing.js');
ZXingWASM.prepareZXingModule({
  overrides:{locateFile:name=>new URL('./scan-'+name,self.location.href).href}
});

self.onmessage=async({data:{id,frame}})=>{
  try {
    const hits=await ZXingWASM.readBarcodes(frame,{
      formats:['QRCode'],tryHarder:true,tryInvert:true,tryRotate:true,tryDownscale:false,maxNumberOfSymbols:10
    });
    const suggestions=[];
    for(const result of hits) {
      const an=result.text.trim().toUpperCase();
      if(!/^AN\d{10}$/.test(an)) continue;
      const points=Object.values(result.position);
      const xs=points.map(p=>p.x/frame.width),ys=points.map(p=>p.y/frame.height);
      const x=xs.reduce((a,b)=>a+b)/4,y=ys.reduce((a,b)=>a+b)/4;
      suggestions.push({an,x,y,w:Math.max(...xs)-Math.min(...xs),h:Math.max(...ys)-Math.min(...ys)});
    }
    const selected=suggestions.sort((a,b)=>Math.hypot(a.x-.5,a.y-.5)-Math.hypot(b.x-.5,b.y-.5))[0];
    self.postMessage({id,result:selected||null});
  } catch(error) {
    self.postMessage({id,error:String(error.message||error)});
  }
};
