// Stable catalog IDs are stored in personal layouts. Append new items to the end.
const tabletopArt=(()=>{
 const names=['モンステラ','サボテン','チューリップ','松の盆栽','コーヒー','抹茶ラテ','クリームソーダ','プリン','白ねこ','柴犬','ロボット','アヒル','山と湖','夕暮れの海','春の桜','ハート','洋書','置き時計','ライト','ペン立て','モニター','ノートPC','キーボード','ラジオ']
 const groups=['植物','カフェ','フィギュア','写真立て','文具・雑貨','デジタル']
 const woods=[
  ['オーク','#ebb17a','#f4be87','#ffda9c','#db925e','#9b5240','#603744'],
  ['ウォールナット','#955a48','#a66650','#bc805a','#854b40','#65353a','#41273a'],
  ['ホワイト','#f2e6d4','#fff4df','#fffdf3','#e4cfbd','#c69f89','#83636a'],
  ['ブルーグレー','#7393ae','#83a1b9','#a7c4d3','#67819e','#465976','#2a385a']]
 const ink='#30233b',white='#fff9e0',blue='#57b1dd',navy='#3a5579',pink='#ff7b86',red='#be415e',green='#419865',lime='#abd75a',pine='#235546',gold='#ffbd42',orange='#e3732b',brown='#91513d',cream='#ffdea0',fog='#bccad8',black='#171d34'
 function sprite(k){
  const c=document.createElement('canvas');c.width=48;c.height=40
  const ctx=c.getContext('2d')
  function r(x,y,w,h,color=ink){ctx.fillStyle=color;ctx.fillRect(x+6,y+3,w,h)}
  function box(x,y,w,h,col,shade,hi=white){
   r(x+1,y,w-2,h);r(x,y+1,w,h-2);r(x+1,y+1,w-2,h-2,col)
   r(x+1,y+1,w-3,1,hi);r(x+w-3,y+2,2,h-3,shade);r(x+2,y+h-3,w-4,2,shade)
  }
  function dot(x,y,col,shadow){
   r(x-2,y-4,5,9);r(x-3,y-3,7,7);r(x-4,y-2,9,5)
   r(x-2,y-3,5,7,shadow);r(x-3,y-2,7,5,shadow);r(x-2,y-2,5,4,col);r(x-1,y-3,3,2,col);r(x-2,y-2,2,2,white)
  }
  function leaf(x,y,dir){
   for(let i=0;i<6;i++){
    const a=x+i*dir,b=y-Math.min(i,4),h=[3,5,6,6,5,3][i]
    r(a,b,1,h,pine);r(a,b+1,1,h-2,i<3?green:lime)
   }
  }
  function bloom(x,y,col){
   r(x-2,y-3,5,7,red);r(x-3,y-2,7,5,red);r(x-2,y-2,5,4,col);r(x-1,y-1,3,2,gold)
  }
  function sky(x,y,w,h,scene){
   r(x,y,w,h,scene===1?'#fa9180':'#80cdf9')
   r(x,y+h-7,w,3,scene===1?cream:'#c9f5ff')
   r(x+w-7,y+2,4,4,white);r(x+2,y+3,5,1,white);r(x+3,y+2,2,1,white)
   for(let i=0;i<w;i++){
    const a=Math.max(0,8-Math.abs(i-7),5-Math.abs(i-w+5))
    r(x+i,y+h-4-a,1,a,scene===1?'#8a577a':navy)
    if(a>5)r(x+i,y+h-4-a,1,a-5,white)
   }
   r(x,y+h-4,w,4,scene===1?red:'#307ea8')
   r(x+3,y+h-3,5,1,blue);r(x+w-7,y+h-2,4,1,cream)
   if(scene===2){r(x+5,y+5,2,h-6,brown);for(const [a,b] of [[4,5],[10,5],[7,3],[7,7]])bloom(x+a,y+b,'#ffb4bf')}
  }
  if(k<4){
   r(16,8,2,16,pine)
   if(k===0){
    for(const [x,y,d] of [[17,8,1],[16,10,-1],[18,14,1],[15,15,-1],[16,20,1],[16,20,-1],[17,5,-1]]){r(x-1,y+1,4,1,pine);leaf(x,y,d);leaf(x+d*4,y+1,d)}
   }else if(k===1){
    box(12,5,10,20,green,pine,lime);box(6,11,6,8,green,pine,lime);box(22,9,6,7,green,pine,lime)
    r(10,15,5,3,green);r(20,13,5,2,green);r(14,8,2,12,lime)
    for(let i=0;i<4;i++)r(17+i%2,8+i*3,1,1,cream)
    bloom(18,4,pink)
   }else if(k===2){
    for(const [x,y,color] of [[10,10,pink],[23,9,gold],[16,5,'#ffabbc']]){
     r(x,y,2,22-y,green);r(x-3,y-3,7,5,red);r(x-2,y+2,5,2,red);r(x-2,y-2,5,4,color);r(x-3,y-4,2,3,color);r(x+2,y-4,2,3,color);r(x-2,y,1,2,white)
    }
    leaf(14,20,-1);leaf(19,19,1)
   }else{
    for(let i=0;i<16;i++){const x=14+Math.round(Math.sin(i/3)*4);r(x,8+i,6,2);r(x+1,8+i,3,2,brown)}
    r(6,14,22,3,brown)
    for(const [x,y] of [[6,13],[11,12],[25,12],[29,13],[15,6],[21,6],[18,4]]){r(x-5,y-1,11,5,pine);r(x-4,y-3,8,5,green);r(x-2,y-3,5,1,lime)}
   }
   const w=k===3?26:14,x=17-w/2
   box(x,22,w,9,k===2?blue:k===1?orange:white,k===2?navy:k===1?brown:fog)
   box(x-1,21,w+2,5,k===2?blue:k===1?gold:cream,k===2?navy:k===1?orange:brown)
   r(x+2,26,2,3,white)
  }else if(k<6){
   box(20,13,10,11,cream,brown);r(22,16,5,5)
   box(5,26,25,5,white,fog);box(8,11,16,17,k===4?pink:white,k===4?red:fog)
   r(10,12,12,4,white);r(11,13,10,2,k===4?brown:green);r(10,17,2,6,white)
   r(15,20,4,2,gold);r(16,22,2,1,gold)
   for(let i=0;i<2;i++)for(let j=0;j<6;j++)r(12+i*6+Math.round(Math.sin(j)),3+j,2,1,white)
  }else if(k===6){
   box(9,27,16,4,white,blue);box(15,20,5,9,white,blue);box(9,9,16,14,'#63e1bc','#169e91')
   r(11,11,2,8,white);r(17,15,2,2,white);r(20,18,1,2,white);r(21,4,2,9,pink);r(22,3,5,2,pink)
   dot(15,9,white,cream);bloom(17,5,red)
  }else if(k===7){
   box(3,24,28,6,white,blue);box(8,14,18,12,gold,orange);box(10,12,14,6,brown,orange);r(11,15,2,5,brown);r(16,14,4,1,cream);dot(16,10,white,cream);bloom(18,6,red)
  }else if(k<10){
   const fur=k===8?white:'#f7a045',shade=k===8?fog:brown
   box(9,15,16,16,fur,shade);box(23,21,7,8,fur,shade)
   for(let i=0;i<6;i++)for(const x of [7,21]){r(x+3-i/2|0,3+i,i+2,2);if(i>1)r(x+4-i/2|0,4+i,i,1,pink)}
   box(6,8,22,14,fur,shade);r(13,9,3,4,shade);r(17,9,2,3,shade)
   r(10,13,2,4);r(21,13,2,4);r(13,16,8,4,white);r(15,16,3,2);r(16,18,1,1)
   r(9,17,3,1,pink);r(22,17,3,1,pink);r(11,22,12,2,red);r(16,23,3,3,gold)
   for(const x of [10,18])box(x,26,7,5,white,cream)
  }else if(k===10){
   r(16,3,2,6);r(15,2,4,3,red);box(6,8,22,13,blue,navy);box(9,11,16,7,black,black,navy)
   for(const x of [12,20]){r(x,13,2,3,lime);box(x-2,25,7,6,blue,navy)}
   box(10,20,15,8,white,blue);r(14,22,6,2,red)
   for(const x of [5,25])box(x,20,5,6,gold,orange)
  }else if(k===11){
   box(7,17,21,13,gold,orange);dot(12,14,gold,orange);r(10,12,2,2);box(3,15,9,5,orange,brown)
   box(14,20,11,7,cream,orange);r(26,17,4,4,gold)
  }else if(k<16){
   box(2,5,30,25,k===14?pink:gold,brown);r(5,8,24,19,white);r(6,9,22,17)
   if(k===15){
    r(7,10,20,15,'#ffe1dc')
    for(let i=0;i<6;i++){r(10+i,16+i,14-i*2,1,red);r(11+i,15+i,12-i*2,1,pink)}
    r(10,13,6,4,pink);r(18,13,6,4,pink);r(12,14,2,2,white)
   }else sky(7,10,20,15,k-12)
  }else if(k===16){
   for(let i=0;i<3;i++){const x=5+(i%2)*3,y=24-i*6;box(x,y,23,7,[blue,red,green][i],navy);r(x+4,y+2,18,3,cream);r(x+16,y+2,2,5,pink)}
  }else if(k===17){
   box(5,8,24,22,red,brown);box(8,10,18,17,white,cream)
   for(const [x,y] of [[16,12],[22,18],[16,23],[10,18]])r(x,y,2,2,brown)
   r(16,14,2,6);r(17,18,5,2);r(16,18,2,2,pink);r(9,29,3,2);r(22,29,3,2)
  }else if(k===18){
   for(let i=0;i<14;i++){r(23-i,12+i,4,3);r(22-i,11+i,2,2,navy);r(14+i,4+(i>>1),2,3)}
   dot(24,11,blue,navy);box(3,26,18,5,blue,navy);dot(11,6,blue,navy)
   for(let i=0;i<8;i++){r(8-i,7+i,7+2*i,2);r(9-i,7+i,5+2*i,1,gold)}
   r(6,16,11,2,white)
  }else if(k===19){
   for(let i=0;i<4;i++){const x=8+i*5,y=4+i%3*3;r(x,y,4,16);r(x+1,y+1,2,15,[pink,lime,blue,gold][i]);r(x+1,y,2,3,cream)}
   box(7,15,20,16,blue,navy);r(10,18,2,9,white);r(15,20,6,4,gold)
  }else if(k<22){
   if(k===20){box(15,21,6,9,fog,navy);box(8,28,20,4,white,navy)}
   box(0,4,36,21,fog,navy);r(2,6,32,17);sky(3,7,30,15,k-20)
   if(k===21){box(-2,25,40,6,fog,navy);r(3,26,30,2,navy);r(14,28,8,1,white)}
  }else if(k===22){
   box(-4,16,44,14,fog,navy)
   for(let i=0;i<3;i++)for(let j=0;j<10;j++)r(-2+j*4,18+i*3,3,2,j===0?pink:j===9?blue:white)
   r(10,24,15,2,white)
  }else{
   box(10,6,14,8,cream,brown);r(13,9,8,4);box(2,12,30,18,pink,red);box(5,16,12,11,navy,black)
   for(let i=0;i<4;i++)r(7,18+i*2,8,1,fog)
   r(19,16,10,3);r(24,16,1,3,gold);dot(23,23,white,cream)
  }
  const a=ctx.getImageData(0,0,48,40).data
  let l=48,t=40,h=0,w=0
  for(let y=0;y<40;y++)for(let x=0;x<48;x++)if(a[(y*48+x)*4+3]){l=Math.min(x,l);t=Math.min(y,t);w=Math.max(w,x);h=Math.max(h,y)}
  const out=document.createElement('canvas');out.width=w-l+1;out.height=h-t+1
  out.getContext('2d').drawImage(c,-l,-t)
  return out
 }
 let cache
 return {names,woods,groups,images:()=>cache??=names.map((_,i)=>sprite(i))}
})()
