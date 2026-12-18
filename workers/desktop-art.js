// Stable catalog IDs are stored in personal layouts. Append new items to the end.
const tabletopArt=(()=>{
 const names=['モンステラ','サボテン','チューリップ','松の盆栽','コーヒー','抹茶ラテ','クリームソーダ','プリン','白ねこ','柴犬','ロボット','アヒル','山と湖','夕暮れの海','春の桜','ハート','洋書','置き時計','ライト','ペン立て','モニター','ノートPC','キーボード','ラジオ']
 const groups=['植物','カフェ','フィギュア','写真立て','文具・雑貨','デジタル']
 names.push('ひまわり', 'ラベンダー', 'ミカンの木', 'テラリウム', 'ティーポット', 'タピオカ', 'オレンジジュース', 'スープ', 'うさぎ', 'くま', 'カエル', 'ペンギン', '夜景', '森の小道', '富士山', '虹', '卓上カレンダー', '手帳', 'ラブレター', '電卓', 'ヘッドホン', 'スマホ', 'レトロテレビ', 'スピーカー', '苺ショート', 'ドーナツ', 'パンケーキ', 'マカロン', 'アイス', 'チョコケーキ', 'カップケーキ', 'ソーダゼリー', 'だるま', '扇子', '海鮮丼', '三色団子', 'おにぎり', '門松', '提灯', 'ひな人形', '金魚鉢', 'クジラ', 'タコ', 'ヒトデ', 'クラゲ', 'ウミガメ', '灯台', 'ヨット', 'レコード', 'カセット', 'マイク', 'ギター', 'ピアノ', 'ドラム', 'ラジカセ', '音符', 'ロケット', '土星', '宇宙飛行士', 'UFO', '地球', '星のドーム', '望遠鏡', '月', '雪だるま', 'ツリー', 'カボチャ', 'ギフト', '桜の木', 'キャンドル', 'トロフィー', '鏡餅')
 groups.push('スイーツ','和の小物','海','音楽','宇宙','季節・お祝い')
 const category=id=>id<24?Math.floor(id/4):id<48?Math.floor((id-24)/4):6+Math.floor((id-48)/8)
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
  function extra(){
   const mint='#69e4ca',violet='#9769cc',plum='#5c3a83',rose='#ffc2ca',sea='#247ea3',ice='#afedff'
   function oval(x,y,w,h,c,s=c,border=ink){
    for(let j=-h;j<=h;j++){
     const half=Math.round(w*Math.sqrt(1-(j/(h+.25))**2))
     r(x-half,y+j,half*2+1,1,border)
     if(Math.abs(j)<h)r(x-half+1,y+j,half*2-1,1,j>=h*.4?s:c)
    }
   }
   function line(x,y,u,v,col,n=1){
    const d=Math.max(Math.abs(x-u),Math.abs(y-v),1)
    for(let j=0;j<=d;j++)r(Math.round(x+(u-x)*j/d),Math.round(y+(v-y)*j/d),n,n,col)
   }
   function face(x,y,w=5){
    for(const a of [x-w,x+w]){r(a-1,y,2,3);r(a-1,y,1,1,white);r(a-2,y+3,3,1,pink)}
    r(x-1,y+2,2,1);r(x,y+3,1,1)
   }
   function star(x,y,c=white){r(x-2,y,5,1,c);r(x,y-2,1,5,c)}
   function plate(){oval(17,27,16,5,white,fog);oval(17,26,12,3,cream,cream,fog)}
   function pot(c,s){box(10,21,16,10,c,s);box(8,19,20,5,c,s);r(12,24,2,4,white)}
   function berry(x,y){dot(x,y,pink,red);r(x-2,y-4,5,2,green);r(x,y-5,2,2,lime)}
   function stripes(x,y,w,col,n){for(let i=0;i<n;i++)r(x,y+3*i,w,1,col)}
   function speaker(x,y){oval(x,y,6,6,navy,black);oval(x,y,3,3,fog,blue)}
   function feet(c,s){for(const x of [7,19])oval(x,28,5,3,c,s)}
   if(k===24){
    r(17,6,2,17,pine);leaf(17,17,-1);leaf(19,15,1)
    for(let i=0;i<8;i++)oval(18+Math.round(6*Math.cos(i*.785)),8+Math.round(6*Math.sin(i*.785)),3,3,gold,orange,brown)
    oval(18,8,4,4,brown,ink);pot(blue,sea)
   }else if(k===25){
    for(let i=0;i<5;i++){const x=6+i*6,y=[10,4,8,3,11][i];line(x,y,17,20,pine,2);for(let j=0;j<3;j++)oval(x,y+3*j,j+1,2,violet,plum)}
    pot(white,fog);r(11,25,14,2,violet)
   }else if(k===26){
    line(18,23,14,7,brown,3);line(16,16,26,11,brown,2)
    for(const [x,y] of [[10,11],[22,7],[16,5],[26,13],[15,13]])oval(x,y,6,5,lime,green,pine)
    for(const [x,y] of [[8,11],[16,6],[23,10],[17,15],[28,14]])oval(x,y,2,2,gold,orange,brown)
    pot(orange,brown)
   }else if(k===27){
    oval(17,16,14,14,ice,blue);oval(17,23,11,5,green,pine)
    for(const x of [10,17,23]){leaf(x,20,x===10?-1:1);r(x,16,2,6,green)}
    bloom(16,15,pink);r(7,10,2,5,white);star(24,8);box(7,27,21,5,gold,brown)
   }else if(k===28){
    box(23,11,10,12,ice,sea);r(24,14,6,6);line(2,9,10,20,navy,4);oval(16,19,12,11,blue,sea)
    box(7,7,19,6,blue,navy);dot(16,6,gold,orange);bloom(16,20,white)
   }else if(k===29){
    box(9,10,16,21,cream,brown);r(13,12,2,15,white)
    for(const x of [12,17,21])for(const y of [23,27])oval(x,y,2,2,brown,ink)
    box(7,8,20,5,pink,red);line(19,10,24,1,red,3)
   }else if(k===30){
    box(10,10,14,21,'#f6ab57',orange);box(12,4,10,8,cream,orange);box(11,3,12,5,green,pine)
    r(11,16,12,9,white);dot(17,20,gold,orange);leaf(19,15,1);r(12,11,2,4,white)
   }else if(k===31){
    oval(16,23,13,7,white,fog);oval(16,18,13,5,cream,brown);oval(16,18,10,3,brown,ink)
    box(8,26,18,5,red,brown);line(18,18,25,4,cream,2);dot(26,5,white,fog)
   }else if(k<36){
    const i=k-32,c=[white,brown,green,navy][i],s=[rose,ink,pine,black][i]
    if(i===0)for(const x of [11,23]){oval(x,8,4,9,white,fog);oval(x,7,2,6,rose,pink,rose)}
    if(i===1)for(const x of [8,26])dot(x,9,brown,ink)
    oval(17,23,10,8,c,s);oval(17,24,6,5,white,cream);feet(i===3?gold:c,s)
    oval(17,15,12,9,c,s)
    if(i===2)for(const x of [10,24]){dot(x,8,lime,green);r(x-1,7,2,3)}
    if(i===3)for(const x of [13,21])oval(x,16,5,5,white,white,white)
    if(i===1)oval(17,18,5,3,cream,cream,brown)
    if(i!==2)face(17,13)
    else {r(12,17,11,1);r(11,16,1,1);r(23,16,1,1)}
    if(i===3)r(14,16,6,2,gold)
    if(i===0)bloom(24,11,pink)
   }else if(k<40){
    box(1,5,33,25,[navy,green,red,violet][k-36],ink)
    r(4,8,27,19,white);r(5,9,25,17,[black,blue,cream,plum][k-36])
    if(k===36){
     dot(12,14,cream,gold)
     for(let i=0;i<6;i++){const y=16+(i*7%6);r(6+i*4,y,4,26-y,navy);stripes(7+i*4,y+1,2,gold,2)}
     star(22,12)
    }else if(k===37){
     r(5,22,25,4,green);for(let i=0;i<4;i++)for(let j=0;j<8;j++){const x=[9,14,21,26][i],w=j>>1;r(x-w,12+i%2*2+j,w*2+1,1,pine)}
     r(5,25,25,2,lime);r(3,9,2,18,green);r(30,9,2,18,green)
    }else if(k===38){
     oval(21,15,5,5,pink,red,red)
     for(let j=0;j<12;j++)r(15-j,14+j,5+2*j,1,j<4?white:navy)
     r(5,24,25,2,blue);r(3,23,2,3,red);r(30,23,2,3,red)
    }else{
     for(let i=0;i<5;i++)for(let y=0;y<12-i*2;y++){
      const half=Math.round(Math.sqrt((11-i*2)**2-y*y))
      r(17-half,22-y,half*2+1,1,[red,gold,green,blue,plum][i])
     }
     r(5,22,25,4,plum);for(const x of [10,24])oval(x,22,5,3,white,fog)
    }
   }else if(k===40){
    box(6,7,24,24,white,fog);r(7,8,22,7,red)
    for(const x of [10,23])box(x,4,4,8,fog,navy)
    for(let i=0;i<12;i++)r(10+i%4*5,17+Math.floor(i/4)*4,3,2,i%4?navy:pink)
   }else if(k===41){
    box(5,5,24,26,green,pine);r(9,6,2,23,lime);box(14,10,12,7,cream,brown);r(20,26,3,7,red)
    for(let i=0;i<5;i++)r(4,8+i*4,5,2,fog)
   }else if(k===42){
    box(3,13,29,17,cream,orange);line(4,14,17,22,brown);line(17,22,30,14,brown);bloom(17,21,red);box(23,15,6,5,blue,sea)
   }else if(k===43){
    box(6,4,23,27,navy,black);box(9,7,17,7,mint,green)
    for(let i=0;i<12;i++)r(9+i%4*5,16+Math.floor(i/4)*4,3,3,i%4===3?orange:white)
   }else if(k===44){
    oval(17,15,14,13,navy,ink);oval(17,17,11,12,white,fog);ctx.clearRect(12,18,23,17)
    for(const x of [3,23]){box(x,15,9,14,violet,plum);r(x+3,17,3,10,rose)}
   }else if(k===45){
    box(7,1,19,31,navy,black);sky(9,4,15,23,1);r(14,29,6,1,white);box(5,29,23,4,fog,navy)
   }else if(k===46){
    box(6,12,22,19,navy,black);box(9,13,16,11,ice,sea);r(13,17,2,4);r(20,17,2,4);r(16,20,3,1,pink)
    box(8,26,18,4,white,fog);r(17,27,7,2,ink);line(13,12,8,5,navy,2);line(19,12,24,3,navy,2)
   }else if(k===47){
    for(const x of [0,20]){box(x,7,16,24,brown,ink);speaker(x+8,22);oval(x+8,12,3,3,gold,orange)}
   }else if(k<56){
    plate()
    if(k===48){
     for(let i=0;i<3;i++){box(7,11+i*5,21,6,cream,orange);r(8,12+i*5,18,2,white)}
     berry(16,8);r(21,14,3,5,red)
    }else if(k===49){
     oval(17,19,12,9,gold,orange);oval(17,17,11,7,rose,pink,red);oval(17,17,4,3,cream,brown)
     for(const [x,y] of [[10,15],[13,21],[19,12],[23,19],[15,13],[21,22]])r(x,y,2,1,x%2?white:blue)
    }else if(k===50){
     for(let i=0;i<3;i++)oval(17,23-i*5,11,5,cream,orange,brown)
     r(12,13,7,2,brown);r(12,14,2,7,brown);box(14,9,8,5,gold,orange)
    }else if(k===51){
     for(const [x,y,c,s] of [[10,22,pink,red],[24,22,lime,green],[17,13,violet,plum]]){
      oval(x,y,7,5,c,s);r(x-6,y,13,2,white);r(x-3,y-3,4,1,white)
     }
    }else if(k===52){
     for(let i=0;i<14;i++)r(10+(i>>1),13+i,15-2*(i>>1),1,i%3?gold:orange)
     for(const [x,y,c] of [[12,12,mint],[22,12,rose],[17,6,cream]])oval(x,y,6,6,c,pink)
    }else if(k===53){
     box(7,13,20,14,brown,ink);stripes(8,16,18,cream,3)
     for(let i=0;i<5;i++)dot(9+i*4,12,brown,ink)
     berry(18,7)
    }else if(k===54){
     box(9,15,17,12,pink,red);for(let i=0;i<4;i++)r(11+i*4,18,2,7,rose)
     for(let i=0;i<3;i++)oval(17,15-i*4,10-i*2,4,white,cream);berry(17,4)
    }else{
     oval(17,19,11,9,mint,green);oval(17,13,8,4,ice,mint,sea);r(10,15,2,6,white);star(22,19);leaf(16,9,1)
    }
   }else if(k===56){
    oval(17,19,13,12,red,brown);oval(17,14,10,7,cream,white);line(10,10,14,12,ink,2);line(19,12,23,10,ink,2)
    r(12,14,2,3);r(21,14,2,3);r(15,17,5,1);r(14,23,7,2,gold);r(16,21,2,7,gold)
   }else if(k===57){
    box(4,27,27,5,brown,ink);r(15,16,4,13,brown)
    for(let i=0;i<11;i++)line(17,24,2+i*3,13-Math.round(7*Math.sin(i*.314)),i%2?red:pink,3)
    dot(17,14,cream,gold)
   }else if(k===58){
    oval(17,21,12,9,red,ink);oval(17,17,13,5,white,fog)
    for(const x of [10,18,23]){box(x-3,12,8,7,orange,red);r(x,14,1,4,cream)}
    leaf(18,13,1)
   }else if(k===59){
    plate();line(6,9,30,26,brown,2)
    for(let i=0;i<3;i++)oval(9+i*8,10+i*6,6,6,[rose,white,lime][i],[pink,cream,green][i])
   }else if(k===60){
    plate();for(let i=0;i<16;i++){const w=Math.min(12,4+(i>>1));r(17-w,10+i,w*2,2);r(18-w,10+i,w*2-2,1,white)}
    r(13,9,8,1);r(13,18,9,9,black);r(14,19,2,7,pine);r(12,15,2,1,fog)
   }else if(k===61){
    box(13,2,9,28,lime,green);box(6,11,8,18,green,pine);box(21,8,8,20,lime,green)
    for(const [x,y] of [[17,3],[10,12],[25,9]])oval(x,y,4,2,cream,orange)
    box(5,20,25,11,cream,brown);r(6,24,23,2,red);bloom(17,25,pink)
   }else if(k===62){
    box(9,3,17,6,navy,ink);oval(17,16,12,12,pink,red);stripes(7,9,21,red,6);box(10,26,15,5,navy,ink)
    r(12,12,10,2,white);r(12,18,10,2,white);r(16,10,2,13,white)
   }else if(k===63){
    box(2,26,32,6,red,brown);box(4,18,28,6,red,brown);r(6,23,3,4,ink);r(27,23,3,4,ink)
    for(const x of [10,23]){r(x,9,2,10,green);leaf(x,14,1);oval(x,7,6,5,pink,red);star(x,7)}
   }else if(k===64){
    oval(17,18,14,13,ice,sea);oval(17,20,12,9,blue,sea,blue);box(7,4,20,4,white,sea);leaf(12,24,-1)
    oval(16,18,6,4,gold,orange);r(13,17,2,2);line(21,18,26,15,orange,2);line(21,18,26,21,orange,2);star(10,11)
   }else if(k===65){
    oval(14,20,13,10,blue,sea);oval(14,25,10,4,white,fog,white);r(8,17,2,3)
    line(25,22,33,14,sea,3);leaf(14,8,-1);r(14,4,2,5,blue);r(9,3,4,2,blue);r(17,3,4,2,blue)
   }else if(k===66){
    for(const x of [6,13,20,27])oval(x,26,4,3,pink,red)
    oval(17,16,12,11,pink,red);face(17,15);oval(17,21,3,2,rose,red)
   }else if(k===67){
    for(const [x,y] of [[17,4],[30,13],[25,28],[9,28],[4,13]])line(17,17,x,y,orange,3)
    for(let i=0;i<5;i++)for(let j=0;j<13;j++){
     const a=1.257*i-1.57,t=6-(j>>1)
     const x=17+Math.round(j*Math.cos(a)),y=17+Math.round(j*Math.sin(a))
     r(x-t,y-t,2*t+1,2*t+1,gold)
    }
    face(17,16,3);star(17,10)
   }else if(k===68){
    for(let i=0;i<5;i++)line(6+i*5,20,6+i*5,28-i%2*4,blue,2)
    oval(17,14,13,9,violet,plum);face(17,14);star(12,10);r(19,8,6,2,rose)
   }else if(k===69){
    for(const x of [6,26]){line(x,17,x,26,green,5);line(x,10,x,13,green,5)}
    oval(29,17,5,5,lime,green);r(30,15,2,2);oval(16,18,12,9,green,pine);oval(16,17,6,5,lime,green,pine)
   }else if(k===70){
    box(2,25,32,7,brown,ink);box(10,10,15,18,white,fog);r(11,16,13,5,red);box(8,6,19,7,red,brown);r(13,7,9,4,gold);r(14,22,6,6,navy);star(17,4,gold)
   }else if(k===71){
    box(1,22,32,6,brown,ink);box(5,27,24,4,red,brown);r(16,3,2,20,brown)
    for(let i=0;i<15;i++){r(15-i,5+i,i+1,1,white);r(18,5+i,i+1,1,blue)}
    r(17,3,7,3,red)
   }else if(k===72){
    box(0,23,36,8,brown,ink);oval(16,20,14,5,black,navy);oval(16,20,5,2,pink,red)
    line(31,19,28,8,fog,3);line(28,8,20,17,cream,2);r(3,25,3,2,lime)
   }else if(k===73){
    box(5,8,25,21,navy,black);box(7,10,21,11,rose,pink)
    for(const x of [12,22])oval(x,16,3,3,white,navy);stripes(12,23,11,blue,2)
   }else if(k===74){
    box(10,26,15,5,navy,black);r(15,16,4,11,navy);box(8,8,18,13,fog,navy);box(10,2,14,16,blue,navy);stripes(12,6,10,black,3)
   }else if(k===75){
    oval(14,24,9,7,orange,brown);oval(14,17,7,6,gold,orange);oval(14,21,3,3,brown,ink)
    r(12,3,5,16,brown);box(10,1,9,7,orange,brown);r(14,5,1,21,cream);r(10,26,8,2,ink)
   }else if(k===76){
    box(-1,11,38,18,black,navy);r(1,16,34,10,white)
    for(let i=0;i<8;i++){r(4+i*4,16,1,10,black);if(i%3!==2)r(3+i*4,16,3,6,black)}
    r(3,13,8,1,pink);r(30,13,3,1,lime)
   }else if(k===77){
    for(const x of [8,24])line(x,18,x-2,30,navy,2)
    box(4,14,26,13,red,brown);oval(17,14,13,4,white,fog)
    for(const x of [7,15,23]){line(x,18,x+3,25,gold);line(x+3,25,x+6,18,gold)}
    line(4,2,20,14,brown,2);line(29,2,13,14,brown,2)
   }else if(k===78){
    box(0,10,36,20,navy,black);box(6,3,24,10,black,ink);r(9,6,18,4,white)
    speaker(8,21);speaker(28,21);r(13,12,10,3,blue);stripes(15,18,6,cream,3)
   }else if(k===79){
    box(10,26,17,5,gold,brown);line(12,23,12,8,violet,4);line(12,8,26,5,violet,4);r(26,5,3,15,violet)
    oval(9,23,6,4,pink,red);oval(23,20,6,4,blue,sea)
   }else if(k===80){
    line(10,16,6,29,red,5);line(21,15,25,29,red,5);box(11,9,13,18,white,fog)
    for(let i=0;i<8;i++)r(17-(i>>1),2+i,1+(i>>1)*2,1,red)
    dot(17,15,blue,sea);box(12,24,11,5,red,brown);r(15,29,5,4,orange);r(16,29,3,2,gold)
   }else if(k===81){
    oval(17,17,11,11,gold,orange);for(let i=0;i<35;i++)r(i,22-Math.floor(i/3),1,3,violet)
    line(1,22,34,11,cream);star(4,7,gold);star(30,24,gold)
   }else if(k===82){
    feet(white,navy);box(7,15,21,12,white,fog);oval(17,11,12,10,white,fog);oval(17,11,9,6,navy,black)
    r(11,8,5,2,ice);r(10,10,2,3,blue);r(12,23,3,2,red);r(17,23,5,2,sea)
   }else if(k===83){
    oval(17,14,10,10,mint,green);face(17,10)
    oval(17,20,17,6,violet,plum);for(const x of [6,13,20,27])oval(x,20,2,2,gold,orange);r(13,26,8,4,ice)
   }else if(k===84){
    oval(17,16,14,14,blue,sea);for(const [x,y,w] of [[10,9,5],[15,14,6],[14,20,3],[24,18,5],[21,23,2]])oval(x,y,w,3,lime,green,green)
    r(10,4,11,1,white);r(12,27,9,2,white)
   }else if(k===85){
    box(8,27,20,5,navy,ink);oval(17,15,13,13,plum,navy)
    for(const [x,y] of [[10,12],[20,20],[26,13],[14,22]])star(x,y,ice)
    dot(18,10,cream,gold);r(9,28,16,1,gold)
   }else if(k===86){
    line(17,14,8,30,brown,3);line(17,14,26,30,brown,3);line(5,18,27,6,navy,7);line(6,19,27,7,blue,3)
    box(25,3,7,10,gold,orange);dot(16,17,gold,orange);r(3,20,6,3,black)
   }else if(k===87){
    box(6,25,22,6,navy,ink);oval(17,14,12,12,fog,navy)
    for(const [x,y] of [[12,10],[19,18],[23,9],[12,19]])oval(x,y,2,2,navy,navy,fog)
    star(4,5,gold)
   }else if(k===88){
    oval(17,23,11,8,white,fog);oval(17,12,8,7,white,fog);face(17,11,3);box(7,16,20,5,red,brown);box(9,1,16,7,navy,ink);r(6,6,22,2,navy);r(16,23,2,3)
   }else if(k===89){
    r(14,23,7,9,brown);for(let i=0;i<23;i++){const w=1+Math.floor(i/7)*3+i%7;r(17-w,5+i,w*2+1,1,i%7<5?green:pine)}
    for(const [x,y] of [[15,13],[20,18],[11,22],[24,25]])bloom(x,y,pink)
    dot(17,5,gold,orange)
   }else if(k===90){
    r(16,5,4,8,pine);for(const x of [10,24,17])oval(x,19,8,11,orange,brown)
    for(const x of [9,20]){r(x,16,6,3);r(x+2,14,2,2)}
    r(10,22,15,3);r(13,22,2,2,orange);r(19,24,3,2,orange)
   }else if(k===91){
    box(5,12,25,19,red,brown);box(3,9,29,7,pink,red);r(15,10,5,20,gold)
    for(const x of [11,23]){oval(x,6,6,4,gold,orange);oval(x,6,2,2,red,brown)}
   }else if(k===92){
    box(4,26,26,5,brown,ink);r(16,10,3,17,brown)
    for(const [x,y] of [[8,12],[12,7],[21,7],[26,13],[17,14]]){oval(x,y,6,5,rose,pink,red);bloom(x,y,white)}
    oval(17,25,10,3,lime,green)
   }else if(k===93){
    box(10,13,14,18,white,rose);r(12,16,2,11,cream);oval(17,8,4,6,orange,red);oval(17,10,2,3,gold,gold,orange);star(8,9,gold);star(24,6,gold)
   }else if(k===94){
    for(const x of [8,24])oval(x,12,6,8,white,fog)
    box(8,6,18,13,gold,orange);oval(17,17,7,5,gold,orange,orange);r(15,19,5,9,gold);box(7,25,21,6,brown,ink);r(12,27,10,2,cream);star(17,12)
   }else{
    box(6,22,24,9,red,brown);oval(18,20,10,5,white,fog);oval(18,13,8,5,white,cream);dot(18,6,gold,orange);leaf(19,4,1);r(13,25,10,3,gold)
   }
  }
  if(k>=24)extra()
  else if(k<4){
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
 return {names,woods,groups,category,images:()=>cache??=names.map((_,i)=>sprite(i))}
})()
