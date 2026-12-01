const AN = /^AN\d{10}$/;
const PRINTED = /^[ПPНH][УYΥ][ОO0][:.]?0*([1-9]\d{6})$/iu;
const PRINTED_STRIP = /^[ПPНHNΠF1I][УYΥ][ОO0][:.]?0+([1-9]\d{6})$/iu;
const PARENT = /^(?:[РPR][.:]?(\d{7})|(\d{7})[РPR][.:]?)$/iu;
const BAD = /^[БB6δ][РP][АA][КK]$/iu;
const BAD_CURSIVE = /^(?:[SБ6δ][РP][АA][КKU]|[S6δ]PAKE)$/iu;
const PARENT_HEAD = /^[PР][.:]?[1-9\dMМ][\d.:]{4,8}$/iu;
const PARENT_TAIL = /^[\d.]{6,9}[PР][.:]?$/iu;
const JOINED_ONES = /^[PР][.:]?[MМ](\d{5})$/iu;
const digitRows = /^[РPRMМ\d.: ]{5,12}$/iu;
const digitsOnly = /^\d{7}$/;

function normalized(text) {
  return text.toUpperCase().replace(/\s/g, '').replace(/^А[NН]/, 'AN');
}

function range(value, lo, hi) {
  return Math.min(hi, Math.max(lo, value));
}

function perspectiveQuad(cv, rect) {
  const x = [...cv.RotatedRect.points(rect)].sort((a,b) => a.x - b.x);
  const a = x.slice(0,2).sort((a,b) => a.y-b.y);
  const b = x.slice(2).sort((a,b) => a.y-b.y);
  return [a[0], b[0], b[1], a[1]];
}

function pixelCanvas(pixels, makeCanvas) {
  const canvas = makeCanvas(pixels.width, pixels.height);
  canvas.getContext('2d').putImageData(pixels, 0, 0);
  return canvas;
}

function scaledImage(image, width, height, makeCanvas) {
  const canvas = makeCanvas(width,height);
  const context = canvas.getContext('2d');
  context.drawImage(image,0,0,width,height);
  return context.getImageData(0,0,width,height);
}

function matFromRGBA(cv, image) {
  return cv.matFromArray(image.height,image.width,cv.CV_8UC4,image.data);
}

function warpLabel(cv, source, quad, makeCanvas) {
  const w = Math.max(2,Math.round(Math.hypot(quad[0].x-quad[1].x,quad[0].y-quad[1].y)));
  const h = Math.max(2,Math.round(Math.hypot(quad[0].x-quad[3].x,quad[0].y-quad[3].y)));
  const scale = Math.min(1,768/Math.max(w,h));
  const dw = Math.max(2,Math.round(w*scale));
  const dh = Math.max(2,Math.round(h*scale));
  const a = cv.matFromArray(4,1,cv.CV_32FC2,quad.flatMap(p=>[p.x,p.y]));
  const b = cv.matFromArray(4,1,cv.CV_32FC2,[0,0,dw-1,0,dw-1,dh-1,0,dh-1]);
  const m = cv.getPerspectiveTransform(a,b);
  const dst = new cv.Mat();
  try {
    cv.warpPerspective(source,dst,m,new cv.Size(dw,dh),cv.INTER_LINEAR,cv.BORDER_REPLICATE);
    const canvas=makeCanvas(dw,dh);
    const ctx=canvas.getContext('2d');
    const data=ctx.createImageData(dw,dh);
    data.data.set(dst.data);
    ctx.putImageData(data,0,0);
    return canvas;
  } finally { a.delete(); b.delete(); m.delete(); dst.delete(); }
}

function tensorFrom(canvas, size, ort, normalize) {
  const im=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height);
  const [w,h]=size;
  const volume=w*h;
  const tensor=new Float32Array(volume*3);
  for(let y=0;y<canvas.height;y++) for(let x=0;x<canvas.width;x++) {
    const i=y*canvas.width+x;
    const j=y*w+x;
    for(let c=0;c<3;c++) tensor[c*volume+j]=normalize(im.data[4*i+2-c],c);
  }
  return new ort.Tensor('float32',tensor,[1,3,h,w]);
}

function decodeCTC(result, chars) {
  const {data,dims}=result;
  const [,,width]=dims;
  let previous=0;
  let text='';
  let confidence=0;
  const symbols=[];
  for(let offset=0;offset<data.length;offset+=width) {
    let best=0;
    for(let k=1;k<width;k++) if(data[offset+k]>data[offset+best]) best=k;
    if(best && best!==previous) {
      text+=chars[best]||'';
      confidence+=data[offset+best];
      symbols.push({letter:chars[best],at:offset/ data.length});
    }
    previous=best;
  }
  return {text,confidence:confidence/Math.max(1,symbols.length),symbols};
}

function parentNumber(text) {
  const match=normalized(text).match(PARENT);
  return match?.[1]||match?.[2]||'';
}

function exactBad(text) {
  return BAD.test(normalized(text));
}

export function prepareReader({cv,ort,makeCanvas,models}) {
  const run = async (session,input) => (await session.run({[session.inputNames[0]]:input}))[session.outputNames[0]];
  async function recognize(image,{primary=models.cyrillic, height=48, stretch=1, cut=0, suffix=false, angle=0, threshold=0, markerOnly=false}={}) {
    let w=image.width;
    let x=0;
    if(cut) {
      w=Math.round(w*(1-cut));
      x=suffix?0:image.width-w;
    }
    if(markerOnly) { w=Math.round(image.width*.19); x=image.width-w; }
    const width=range(Math.round(w/image.height*height*stretch),4,448);
    const canvas=makeCanvas(width,48);
    const context=canvas.getContext('2d');
    context.fillStyle='rgb(128,128,128)';
    context.fillRect(0,0,width,48);
    if(angle) {
      context.translate(width/2,24);
      context.rotate(angle*Math.PI/180);
      context.translate(-width/2,-24);
    }
    context.drawImage(image,x,0,w,image.height,0,(48-height)/2,width,height);
    const input=tensorFrom(canvas,[Math.max(320,width),48],ort,p=>threshold?(p>threshold?1:-1):p/127.5-1);
    return decodeCTC(await run(primary.session,input),primary.chars);
  }

  async function detect(pixels,longSide) {
    const scale=longSide/Math.max(pixels.width,pixels.height);
    const w=Math.max(32,Math.round(scale*pixels.width/32)*32);
    const h=Math.max(32,Math.round(scale*pixels.height/32)*32);
    const source=matFromRGBA(cv,pixels);
    const original=pixelCanvas(pixels,makeCanvas);
    const scaled=makeCanvas(w,h);
    scaled.getContext('2d').drawImage(original,0,0,w,h);
    const mean=[.485,.456,.406], std=[.229,.224,.225];
    const input=tensorFrom(scaled,[w,h],ort,(p,c)=>(p/255-mean[c])/std[c]);
    const contours=new cv.MatVector();
    const hierarchy=new cv.Mat();
    let binary;
    try {
      const result=await run(models.detector,input);
      const probability=result.data;
      binary=cv.matFromArray(h,w,cv.CV_8U,probability.map(v=>v>.3 ? 255 : 0));
      cv.findContours(binary,contours,hierarchy,cv.RETR_LIST,cv.CHAIN_APPROX_SIMPLE);
      const lines=[];
      for(let i=0;i<contours.size();i++) {
        const contour=contours.get(i);
        try {
          const rect=cv.minAreaRect(contour);
          const {width:rw,height:rh}=rect.size;
          if(Math.min(rw,rh)<3||Math.max(rw,rh)<10) continue;
          const bound=cv.boundingRect(contour);
          let total=0,count=0;
          for(let y=bound.y;y<bound.y+bound.height;y++) for(let x=bound.x;x<bound.x+bound.width;x++) {
            const index=y*w+x;
            if(binValue(probability[index])) { total+=probability[index]; count++; }
          }
          if(!count || total/count<.57) continue;
          const pad=1.5*rw*rh/(2*(rw+rh));
          rect.size.width+=2*pad;
          rect.size.height+=2*pad;
          const quad=perspectiveQuad(cv,rect).map(p=>({x:p.x*pixels.width/w,y:p.y*pixels.height/h}));
          const crop=warpLabel(cv,source,quad,makeCanvas);
          if(crop.width/crop.height<1) continue;
          const rec=await recognize(crop);
          if(rec.text.length>1) lines.push({
            text:rec.text,confidence:rec.confidence,
            x:rect.center.x/w,y:rect.center.y/h,
            w:Math.max(...quad.map(p=>p.x))/pixels.width-Math.min(...quad.map(p=>p.x))/pixels.width,
            h:Math.max(...quad.map(p=>p.y))/pixels.height-Math.min(...quad.map(p=>p.y))/pixels.height,
            crop,quad
          });
        } finally { contour.delete(); }
      }
      return lines;
    } finally { binary?.delete();hierarchy.delete();contours.delete();source.delete(); }
  }

  function binValue(p) {return p>.3;}

  function selectAnchor(lines, qr) {
    const matches=lines.filter(line=>AN.test(normalized(line.text)));
    if(qr) {
      const printed=matches.find(line=>normalized(line.text)===qr.an);
      if(printed) return {...printed,an:qr.an};
      return { x:qr.x-qr.w*.6,y:qr.y-qr.h*.95,w:qr.w*2.35,h:qr.h*.24,an:qr.an };
    }
    const ordered=matches.sort((a,b)=>Math.hypot(a.x-.5,a.y-.5)-Math.hypot(b.x-.5,b.y-.5));
    const first=ordered[0];
    return first ? {...first, an:normalized(first.text)} : null;
  }

  function relevantLines(lines, anchor) {
    const others=lines.filter(line=>AN.test(normalized(line.text)) && normalized(line.text)!==anchor.an);
    const distance=(a,b)=>Math.hypot((a.x-b.x)*.85,a.y-b.y);
    return lines.filter(line=>
      Math.abs(line.x-anchor.x)<anchor.w*1.35 && Math.abs(line.y-anchor.y)<Math.max(.35,anchor.h*14) &&
      !others.some(other=>distance(other,line)<distance(anchor,line)*.52)
    );
  }

  function supply(lines, anchor) {
    const formatted=lines.map(line=>({line,number:normalized(line.text).match(PRINTED)?.[1]}))
      .filter(({line,number})=>number&&line.y>=anchor.y-anchor.h*.2&&line.y<anchor.y+anchor.h*3.25)
      .sort((a,b)=>Math.hypot(anchor.x-a.line.x,anchor.y+anchor.h-a.line.y)-
                   Math.hypot(anchor.x-b.line.x,anchor.y+anchor.h-b.line.y));
    return formatted[0]?.number||'';
  }

  async function supplyBelowAnchor(pixels, anchor) {
    if (!anchor?.quad) return '';
    const source = matFromRGBA(cv,pixels);
    try {
      const [origin, topRight, , bottomLeft] = anchor.quad;
      const point = (x,y) => ({
        x: origin.x + (topRight.x-origin.x)*x + (bottomLeft.x-origin.x)*y,
        y: origin.y + (topRight.y-origin.y)*x + (bottomLeft.y-origin.y)*y
      });
      const votes = new Map();
      for (const top of [.85,1,.7,1.15]) {
        const quad = [point(-.19,top),point(1.19,top),point(1.19,top+1),point(-.19,top+1)];
        const strip = warpLabel(cv,source,quad,makeCanvas);
        const result = await recognize(strip);
        const text = normalized(result.text);
        const number = (text.match(PRINTED) || text.match(PRINTED_STRIP))?.[1];
        if (!number || result.confidence < .83) continue;
        const count = (votes.get(number) || 0) + 1;
        if (count === 2) return number;
        votes.set(number,count);
      }
      return '';
    } finally {source.delete();}
  }

  async function checkParent(line, noteHasSecondLine=false) {
    const base=normalized(line.text);
    const initial=await recognize(line.crop,{primary:models.english});
    const alt=normalized(initial.text);
    let suffix=[base,alt].some(t=>PARENT_TAIL.test(t));
    const prefix=[base,alt].some(t=>PARENT_HEAD.test(t));
    if(!prefix&&!suffix&&noteHasSecondLine&&/^[\d.]{6,9}$/.test(base)) {
      const marker=await recognize(line.crop,{markerOnly:true});
      const number=base.replaceAll('.','');
      if(digitsOnly.test(number)&&marker.text.length<=3) suffix=true;
    }
    if(!prefix&&!suffix) return null;
    const readings=[];
    const variants=[
      {cut:0,height:48,stretch:1},
      {cut:.11,height:40,stretch:.82},
      {cut:.15,height:40,stretch:.82},
      {cut:.18,height:48,stretch:1.3},
      {cut:.21,height:40,stretch:1},
      {cut:.24,height:48,stretch:1.3},
      {cut:0,height:48,stretch:1,threshold:90},
      {cut:.12,height:48,stretch:1.3,threshold:95},
      {cut:.17,height:48,stretch:1.3,threshold:105},
      {cut:.13,height:40,stretch:1.3,threshold:70},
      {cut:.17,height:48,stretch:1.3},
      {cut:.18,height:48,stretch:1,threshold:65},
      {cut:.22,height:48,stretch:1,threshold:80},
    ];
    for(const v of variants) {
      const result=await recognize(line.crop,{...v,primary:models.english,suffix:suffix&&!prefix});
      const str=normalized(result.text);
      const n=parentNumber(str)||((v.cut||suffix)&&digitsOnly.test(str)?str:'');
      if(n&&result.confidence>=.78) readings.push({n,weight:result.confidence});
    }
    const backup=parentNumber(base);
    if(backup&&line.confidence>=.82) readings.push({n:backup,weight:.7});
    if(suffix&&digitsOnly.test(base)&&line.confidence>=.82) readings.push({n:base,weight:.85});
    if(readings.length) {
      const counts=new Map();
      for(const {n,weight} of readings) counts.set(n,(counts.get(n)||0)+weight);
      const ordered=[...counts].sort((a,b)=>b[1]-a[1]);
      return {number:ordered[0][0],weight:ordered[0][1],conflict:(ordered[1]?.[1]||0)>Math.max(.92,ordered[0][1]*.6)};
    }
    const joined=base.match(JOINED_ONES)||alt.match(JOINED_ONES);
    if(joined&&models.digits&&await checkTouchingOnes(line.crop)) {
      return {number:'11'+joined[1],weight:1.5,conflict:false};
    }
    return {number:'',weight:0,conflict:true};
  }

  async function checkTouchingOnes(crop) {
    const width=Math.min(crop.width,440);
    const height=Math.round(crop.height*width/crop.width);
    const image=scaledImage(crop,width,height,makeCanvas);
    const source=matFromRGBA(cv,image);
    const gray=new cv.Mat(),mask=new cv.Mat(),labels=new cv.Mat(),stats=new cv.Mat(),centroids=new cv.Mat();
    try {
      cv.cvtColor(source,gray,cv.COLOR_RGBA2GRAY);
      cv.threshold(gray,mask,0,255,cv.THRESH_BINARY_INV|cv.THRESH_OTSU);
      const n=cv.connectedComponentsWithStats(mask,labels,stats,centroids);
      for(let j=1;j<n;j++) {
        const [x,y,w,h,area]=stats.data32S.subarray(j*5,j*5+5);
        if(x<width*.12||x>width*.32||w<width*.115||w>width*.25||
           h<height*.42||h>height*.83||area<width*height*.008) continue;
        for(const slant of [.2,.25,.35,.4,.5,.55]) {
          const columns=new Uint16Array(w+Math.ceil(h*slant)+1);
          const ink=[];
          for(let yy=0;yy<h;yy++) for(let xx=0;xx<w;xx++) {
            if(labels.data32S[(y+yy)*width+x+xx]!==j) continue;
            const col=Math.round(xx+yy*slant);
            columns[col]++;
            ink.push([col,yy]);
          }
          const lo=columns.findIndex(v=>v>0);
          const hi=columns.findLastIndex(v=>v>0);
          let split=-1;
          let count=Infinity;
          for(let k=Math.round(lo+(hi-lo)*.36);k<=Math.round(lo+(hi-lo)*.64);k++) {
            if(columns[k]<count) {count=columns[k];split=k;}
          }
          if(split>0&&await digitOne(ink.filter(p=>p[0]<split))&&
              await digitOne(ink.filter(p=>p[0]>=split))) return true;
        }
      }
      return false;
    } finally {source.delete();gray.delete();mask.delete();labels.delete();stats.delete();centroids.delete();}
  }

  async function digitOne(points) {
    if(points.length<15) return false;
    let minX=Infinity,minY=Infinity,maxX=0,maxY=0;
    for(const [x,y] of points) {
      minX=Math.min(minX,x); minY=Math.min(minY,y); maxX=Math.max(maxX,x); maxY=Math.max(maxY,y);
    }
    const w=maxX-minX+1,h=maxY-minY+1;
    if(w>h*.75||h<5) return false;
    const sourceCanvas=makeCanvas(w,h);
    const c=sourceCanvas.getContext('2d');
    c.fillStyle='black';c.fillRect(0,0,w,h);
    c.fillStyle='white';
    for(const [x,y] of points) c.fillRect(x-minX,y-minY,1,1);
    const dest=makeCanvas(28,28);
    const ctx=dest.getContext('2d');
    ctx.fillStyle='black';ctx.fillRect(0,0,28,28);
    const scale=20/Math.max(w,h);
    ctx.drawImage(sourceCanvas,(28-w*scale)/2,(28-h*scale)/2,w*scale,h*scale);
    const rgba=ctx.getImageData(0,0,28,28).data;
    const input=Float32Array.from({length:784},(_,i)=>rgba[i*4]/255);
    const {data}=await run(models.digits,new ort.Tensor('float32',input,[1,1,28,28]));
    return data[1]===Math.max(...data);
  }

  async function classify(lines,anchor,number) {
    let bad=false;
    const parents=[];
    const nearby=relevantLines(lines,anchor);
    for(const line of nearby) {
      const text=normalized(line.text);
      if(exactBad(text) || (BAD_CURSIVE.test(text)&&line.h>anchor.h*.82)) {
        bad=true;
        continue;
      }
      if(AN.test(text)||PRINTED.test(text)||line.h<anchor.h*.8||line.text.length>13) continue;
      if(digitRows.test(text) || /^\d{5,9}[\p{L}.]$/u.test(text)) {
        const related=nearby.some(other=>other!==line && other.y<line.y &&
          line.y-other.y<line.h*2.7 && Math.abs(other.x-line.x)<line.w*.32 &&
          other.h>line.h*.55 &&
          (/^[\d.]{6,9}[9GДD]?[.]?$/iu.test(normalized(other.text))) &&
          normalized(other.text).startsWith(number.slice(0,5)));
        const read=await checkParent(line,related);
        if(read) parents.push(read);
      } else if(!bad&&text.length<=6&&line.h>anchor.h*.82) {
        const retry=await recognize(line.crop,{angle:-9});
        if(exactBad(retry.text)||BAD_CURSIVE.test(normalized(retry.text))) bad=true;
        if(!bad) {
          const alt=await recognize(line.crop,{primary:models.english});
          if(BAD_CURSIVE.test(normalized(alt.text))) bad=true;
        }
      }
    }
    const candidates=parents.filter(p=>p.number).sort((a,b)=>b.weight-a.weight);
    const best=candidates[0];
    return {bad,parent:best?.number||'',uncertain:parents.length>0&&(!best||best.conflict||best.weight<1.5)};
  }

  async function readBox(pixels,qr) {
    const first=await detect(pixels,960);
    let anchor=selectAnchor(first,qr);
    let found=anchor?supply(relevantLines(first,anchor),anchor):'';
    const a=anchor?await classify(first,anchor,found):{bad:false,parent:'',uncertain:true};
    if(anchor&&found&&!a.uncertain&&(a.bad||a.parent)) return {an:anchor.an,supply:found,...a};

    const second=await detect(pixels,1280);
    anchor=selectAnchor(second,qr)||anchor;
    if(!anchor) return null;
    found ||= supply(relevantLines(second,anchor),anchor);
    if (!found && qr) {
      // The confirmed printed AN anchors the ПУО line of this same label.
      const firstAnchor = selectAnchor(first,qr);
      found = await supplyBelowAnchor(pixels,firstAnchor);
      if (!found) found = await supplyBelowAnchor(pixels,anchor);
    }
    const b=await classify(second,anchor,found);
    const parent=a.parent===b.parent?a.parent:b.parent&&!b.uncertain?b.parent:a.parent&&!a.uncertain?a.parent:'';
    const conflict=a.parent&&b.parent&&a.parent!==b.parent&&!a.uncertain&&!b.uncertain;
    const uncertain=conflict||(!parent&&(a.uncertain||b.uncertain)&&Boolean(a.parent||b.parent));
    return {an:anchor.an,supply:found,bad:a.bad||b.bad,parent,uncertain:Boolean(uncertain)};
  }

  return {recognize,detect,readBox};
}
