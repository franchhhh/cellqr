'use strict';

const asset = name => new URL('./scan-'+name,self.location.href).href;
let reader;
async function setup() {
  importScripts(asset('opencv.js'));
  const [cvModule,ort,entry] = await Promise.all([
    cv,
    import(asset('ort.wasm.min.mjs')),
    import('./scan-label-reader.mjs?v=2')
  ]);
  ort.env.wasm.numThreads=1;
  ort.env.wasm.wasmPaths={
    mjs:asset('ort-wasm-simd-threaded.mjs'),
    wasm:asset('ort-wasm-simd-threaded.wasm')
  };
  const load=name=>ort.InferenceSession.create(asset(name+'.onnx'),{executionProviders:['wasm']});
  const dictionaries=async name=>{
    const response=await fetch(asset(name+'.json'));
    if(!response.ok) throw new Error('Словарь не загрузился');
    return response.json();
  };
  const [detector,cyrillic,english,digits,cyrillicChars,englishChars]=await Promise.all([
    load('detector'),load('cyrillic'),load('english'),load('digits'),
    dictionaries('cyrillic'),dictionaries('english')
  ]);
  return entry.prepareReader({
    cv:cvModule,ort,makeCanvas:(w,h)=>new OffscreenCanvas(w,h),
    models:{detector,digits,cyrillic:{session:cyrillic,chars:cyrillicChars},
      english:{session:english,chars:englishChars}}
  });
}

self.onmessage=async({data:{id,frame,qr}})=>{
  try {
    reader ||= setup().catch(error=>{reader=null;throw error;});
    const engine=await reader;
    self.postMessage({id,result:frame ? await engine.readBox(frame,qr) : true});
  } catch(error) {
    self.postMessage({id,error:String(error.message||error)});
  }
};
