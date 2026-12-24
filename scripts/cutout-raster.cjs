/**
 * Cut a painted prop out of its grey paper background (used for the tomato assets).
 * Edge flood fill through low-chroma pixels, large trapped background pockets removed, small speck islands and
 * border-touching noise dropped, soft 4px anti-aliased edge, fringe colours taken from the solid interior
 * (no grey/white halo), square crop around the subject, transparent WebP.
 *
 *   node scripts/cutout-raster.cjs raw/tomato-prop-raw.png  public/assets/raster/tomato-prop.webp  256 40 4000 0.04
 *   node scripts/cutout-raster.cjs raw/tomato-splat-raw.png public/assets/raster/tomato-splat.webp 512 40 200 0.03 1500 red
 *
 * Args: in out size chromaThreshold minIsland pad [maxHole] ['red' = tomato red / leaf green / seed yellow mask]
 */
const sharp = require('sharp');

void (async()=>{
 const [inp,out,sizeS,thrS,minS,padS]=process.argv.slice(2);
 const size=+sizeS, thr=+thrS, minIsland=+minS, pad=+padS;
 const {data,info}=await sharp(inp).removeAlpha().raw().toBuffer({resolveWithObject:true});
 const W=info.width,H=info.height,N=W*H;
 const chroma=new Uint8Array(N);
 for(let p=0;p<N;p++){const r=data[p*3],g=data[p*3+1],b=data[p*3+2];chroma[p]=Math.max(r,g,b)-Math.min(r,g,b);
   if(process.argv[9]==='red'){ // sauce/tomato red, leaf green or seed yellow count as subject; dusty beige counts as background
     const red=r-g>=62, leaf=g-r>-6&&g-b>22&&r<150, seed=g-b>55&&r>150; chroma[p]=(red||leaf||seed)?255:0; }}
 // flood from borders through low-chroma pixels => background
 const bg=new Uint8Array(N); const q=new Int32Array(N); let h=0,t=0;
 const push=p=>{if(!bg[p]&&chroma[p]<thr){bg[p]=1;q[t++]=p;}};
 for(let x=0;x<W;x++){push(x);push((H-1)*W+x);} for(let y=0;y<H;y++){push(y*W);push(y*W+W-1);}
 while(h<t){const p=q[h++],x=p%W,y=(p/W)|0; if(x>0)push(p-1); if(x<W-1)push(p+1); if(y>0)push(p-W); if(y<H-1)push(p+W);}
 // low-chroma pockets trapped between splash spikes: large ones are background, small ones (highlights, glints) stay
 const maxHole=+(process.argv[8]||0);
 if(maxHole>0){ const seen=new Uint8Array(N);
  for(let s=0;s<N;s++){ if(bg[s]||seen[s]||chroma[s]>=thr)continue; h=0;t=0;q[t++]=s;seen[s]=1;
   while(h<t){const p=q[h++],x=p%W,y=(p/W)|0; const nb=[x>0?p-1:-1,x<W-1?p+1:-1,y>0?p-W:-1,y<H-1?p+W:-1]; for(const n of nb){ if(n>=0&&!bg[n]&&!seen[n]&&chroma[n]<thr){seen[n]=1;q[t++]=n;}}}
   if(t>maxHole){for(let i=0;i<t;i++)bg[q[i]]=1;} } }
 // remove small foreground islands (noise specks); 8-connectivity
 const lab=new Int32Array(N); let L=0;
 for(let s=0;s<N;s++){ if(bg[s]||lab[s])continue; L++; h=0;t=0; q[t++]=s; lab[s]=L;
   let edge=false;
   while(h<t){const p=q[h++],x=p%W,y=(p/W)|0; if(x===0||y===0||x===W-1||y===H-1)edge=true; for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const nx=x+dx,ny=y+dy; if(nx<0||ny<0||nx>=W||ny>=H)continue; const n=ny*W+nx; if(!bg[n]&&!lab[n]){lab[n]=L;q[t++]=n;}}}
   if(t<minIsland||edge){for(let i=0;i<t;i++)bg[q[i]]=1;}
 }
 // distance from background (4-neighbour BFS) for a soft anti-aliased edge
 const dist=new Uint16Array(N).fill(65535); h=0;t=0;
 for(let p=0;p<N;p++) if(bg[p]){dist[p]=0;q[t++]=p;}
 while(h<t){const p=q[h++],x=p%W,y=(p/W)|0,d=dist[p]+1; if(d>8)continue;
   const tryN=n=>{if(dist[n]>d){dist[n]=d;q[t++]=n;}}; if(x>0)tryN(p-1); if(x<W-1)tryN(p+1); if(y>0)tryN(p-W); if(y<H-1)tryN(p+W);}
 // edge colour decontamination: fringe pixels take the colour of nearby solid interior pixels (no grey/white halo)
 const R=7, CORE=6; const iw=W+1; const S=[0,1,2,3].map(()=>new Float64Array((W+1)*(H+1)));
 for(let y=0;y<H;y++){ for(let x=0;x<W;x++){ const p=y*W+x; const w=dist[p]>=CORE&&dist[p]!==65535||dist[p]===65535?1:0; const vals=[data[p*3]*w,data[p*3+1]*w,data[p*3+2]*w,w];
   for(let c=0;c<4;c++){const A=S[c]; A[(y+1)*iw+x+1]=vals[c]+A[y*iw+x+1]+A[(y+1)*iw+x]-A[y*iw+x];} } }
 const box=(A,x0,y0,x1,y1)=>A[y1*iw+x1]-A[y0*iw+x1]-A[y1*iw+x0]+A[y0*iw+x0];
 for(let p=0;p<N;p++){ const d=dist[p]; if(d===0||d>=CORE||d===65535)continue; const x=p%W,y=(p/W)|0;
   const xa=Math.max(0,x-R),ya=Math.max(0,y-R),xb=Math.min(W,x+R+1),yb=Math.min(H,y+R+1); const wsum=box(S[3],xa,ya,xb,yb);
   if(wsum>0){ for(let c=0;c<3;c++) data[p*3+c]=Math.round(box(S[c],xa,ya,xb,yb)/wsum); } }
 const out4=Buffer.alloc(N*4); let x0=W,y0=H,x1=0,y1=0;
 for(let p=0;p<N;p++){ const d=dist[p]; let a = d>=5?1: d<=1?0: (d-1)/4; a=a*a*(3-2*a);
   // gently fade low-chroma fringe (white halo) near the edge
   if(d<8 && chroma[p]<thr+25) a*=Math.max(0,(chroma[p]-thr+10)/35);
   const A=Math.round(Math.min(1,Math.max(0,a))*255);
   out4[p*4]=data[p*3];out4[p*4+1]=data[p*3+1];out4[p*4+2]=data[p*3+2];out4[p*4+3]=A;
   if(A>8){const x=p%W,y=(p/W)|0; if(x<x0)x0=x; if(x>x1)x1=x; if(y<y0)y0=y; if(y>y1)y1=y;} }
 const cx=(x0+x1)/2, cy=(y0+y1)/2, side=Math.ceil(Math.max(x1-x0,y1-y0)*(1+pad));
 const left=Math.round(cx-side/2), top=Math.round(cy-side/2);
 const ext={top:Math.max(0,-top),left:Math.max(0,-left),bottom:Math.max(0,top+side-H),right:Math.max(0,left+side-W),background:{r:0,g:0,b:0,alpha:0}};
 let img=sharp(out4,{raw:{width:W,height:H,channels:4}}).extend(ext);
 const buf=await img.png().toBuffer();
 await sharp(buf).extract({left:left+ext.left,top:top+ext.top,width:side,height:side}).blur(0.6)
   .resize(size,size,{kernel:'lanczos3'}).webp({quality:90,alphaQuality:100,effort:6}).toFile(out);
 console.log(out,'bbox',x0,y0,x1,y1,'side',side);
})();
