const $=id=>document.getElementById(id), room=$('room'),side=$('side'),box=$('box'),key='dot-office-v4', esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
const groups=[]
const statuses=['連絡可能','仕事中','会議中','休憩','退勤','取り込み中','通話中','離席','オフライン','状態不明'],colors=['#12b455','#2787ff','#9151ea','#ff8900','#8995a5','#ed475c','#9864e4','#e4a200','#929bb1','#667'],modes=[-1,1,3,4],hairs=['#202238','#683c2b','#aa5930','#d6ae77','#615c7c','#737984'],shirts=['#4fa5fc','#f6faff','#e98693','#42bfa0','#eab74e','#5455a1']
let data,uid=null,g=-2,pick=-1,filter=-1,old={},timer
const person=i=>data.people.find(x=>x.id===i),me=()=>person(uid),members=()=>data.people.filter(x=>x.g===g).sort((a,b)=>a.seat-b.seat),st=x=>x.mode<0?x.auto:x.mode,visible=x=>![4,8,9].includes(st(x)),status=x=>timerActive(x)?'<i class=dot style="background:#8b55d3"></i>集中中'+([0,1].includes(st(x))?'':'・'+statuses[st(x)]):'<i class=dot style="background:'+colors[st(x)]+'"></i>'+statuses[st(x)]
function toast(t){$('toast').textContent=t;$('toast').hidden=false;clearTimeout(timer);timer=setTimeout(()=>$('toast').hidden=true,3400)}
function modal(t,html){box.innerHTML='<div class=row><h2>'+t+'</h2><button class=x onclick="box.close()">×</button></div>'+html;if(!box.open)box.showModal();box.scrollTop=0;paint()}
function opts(arr,v){return arr.map((a,i)=>'<option value="'+i+'" '+(i==v?'selected':'')+'>'+esc(a)+'</option>').join('')}
const label=(name,id,v,max=60)=>'<label>'+name+'<input id="'+id+'" maxlength="'+max+'" value="'+esc(v)+'"></label>'
function sprite(x,cls=''){return '<canvas width=24 height=32 data-id="'+x.id+'" class="'+cls+'"></canvas>'}
const palette=s=>s.split(' ').map(v=>'#'+v)
hairs.push(...palette('0c111a 432218 855531 c18852 efce79 ffe6b2 e1dad4 a5b7cf 804454 b85057 e58396 eaa991 45816f 295c61 22426e 527ec3 7bb9da 644399 9c6ec4 bcafdf'))
shirts.push(...palette('204680 172537 684b45 96383c f6ad59 223b34 888e99 285ba2 8064a6 bca38a 5b8593 8e436b 317675 b8c7dc e7663c a5c067 334277 963869 72513c 333641'))
const skins=palette('ffdbad ffe6d7 fff1db ffdfc7 fcd4b8 f1c7a8 efbd90 e9b494 dfa977 dba185 d39372 bf8860 b87b5f b6794d ad6b4f 995a43 854c38 78432e 653a31 503128 402522')
const options={
 hair:['髪型','ショート ボブ ポニー ロング ぱっつん ウェーブ ツイン お団子 ツイン団子 スポーツ 七三 センター マッシュ 外ハネ モヒカン くせ毛 刈り上げ サイド結び 三つ編み ベリー短髪 アシメ スキンヘッド パーマ ハーフアップ'.split(' ')],
 tint:['髪色',hairs],skin:['肌色',skins],shirt:['服装',shirts],
 glasses:['眼鏡','なし 黒縁 丸眼鏡 細フレーム サングラス ハーフリム ゴールド 赤縁 青縁 べっ甲 緑縁 ピンク縁 銀縁 紫縁 白縁 茶丸 青丸 赤丸 金丸 黒レンズ ブルー遮光 スポーツ 片眼鏡'.split(' ')],
 head:['髪飾り','なし リボン 花 星 ピン ハート 王冠 猫耳 うさ耳 ヘッドホン カチューシャ キャップ ベレー 麦わら ニット 葉っぱ 角 ティアラ 羽根 たんぽぽ 月 宝石'.split(' ')],
 face:['顔小物','なし そばかす チーク ハート 星 絆創膏 ほくろ 涙 金ピアス 銀リング 真珠 マスク 黒マスク ヘッドセット 鼻ピアス そばかす濃 左眼帯 右眼帯 赤ライン 青ライン 小花 稲妻'.split(' ')],
 beard:['ひげ','なし 口ひげ 八の字 細口ひげ カール 英国風 ワイルド 顎ひげ 山羊ひげ 三角 スクエア うっすら 無精ひげ もみあげ 頬ひげ 囲み フルビアード ダンディ 船長 長ひげ 二股 白ひげ'.split(' ')]
}
// Compact pixel motifs. X outline, o white, + gold, # fabric.
const pins=[
 ['いちご','#eb365d','--ggg--/-ggggg-/-#####-/##o##o#/######o/-#o###-/--###--'],
 ['さくらんぼ','#e72b58','---ggg-/--g--g-/-g---g-/###-###/#o#-#o#/###-###'],
 ['すいか','#ed4260','---#---/--###--/-#X#X#-/#######/ooooooo/ggggggg'],
 ['レモン','#ffc433','----gg-/-####g-/##oo###/#######/-#####-'],
 ['桃','#f88daf','-gg--g-/--ggg--/-##-##-/#######/#o#####/-#####-/--###--'],
 ['にんじん','#ff8032','-g-g-g-/--ggg--/-#####-/-#o###-/--###--/--###--/---#---'],
 ['目玉焼き','#ffe14e','--ooo--/-ooooo-/oo###oo/oo###oo/-oooooo/--ooo--'],
 ['プリン','#db692e','--###--/-#####-/-+++++-/-+++++-/+++++++/ooooooo'],
 ['ドーナツ','#ff91bb','--###--/-#o###-/##---o#/o#---##/##---##/-##o##-/--+++--'],
 ['きのこ','#e3474f','--###--/-##oo#-/o#####o/#######/--ooo--/--oXo--'],
 ['桜','#ff8cb7','--#-#--/-#####-/##o#o##/-##+##-/##o#o##/--###--/--#-#--'],
 ['ひまわり','#894226','--+--+-/-+++++-/++###++/-+###+-/++###++/-+++++-/--+-+--'],
 ['四つ葉','#35c483','-##-##-/###-###/-#####-/---+---/-#####-/###-###/-##-##-'],
 ['雪の結晶','#80dfff','-#-#-#-/--###--/#--#--#/#######/#--#--#/--###--/-#-#-#-'],
 ['虹','#f16386','--###--/-#+++#-/#++g++#/#gg-gg#/ooo-ooo'],
 ['惑星','#9678f8','--###--/-#o###+/-####++/--+++--/++####-/+#####-/--###--'],
 ['音符','#3db8f1','--#####/--#####/--#---#/--#---#/###-###/###-###'],
 ['雷雲','#99b5e8','--###--/-##oo#-/#######/--+++--/-+++---/---+---/--+----'],
 ['ひよこ','#ffcf37','---#---/-#####-/#X###X#/###r###/-#####-/--###--'],
 ['かえる','#69d75e','-##-##-/#o###o#/#X###X#/#######/-#XXX#-/--###--'],
 ['パンダ','#fbfaf2','XX---XX/XXXXXXX/-#####-/#XX#XX#/#oX#Xo#/-##X##-/--###--'],
 ['おばけ','#faf8ff','--###--/-#####-/##X#X##/#######/#######/#-###-#'],
 ['ロボット','#63d9ee','---+---/---X---/XXXXXXX/X#####X/XoX#XoX/X#####X/XXXXXXX'],
 ['ゲーム機','#ae85fb','-XXXXX-/X#####X/X#X##rX/XXXXX#X/X#X#X+X/XX---XX']
]
const props=[
 ['手帳','#8e5bd9','XXXXXXX/X#o###X/X#o#+#X/X#o###X/X#o###X/XoooooX/XXXXXXX'],
 ['資料','#3f91ea','-XXXXX-/XoooooX/Xo###oX/XoooooX/Xo###oX/XoooooX/XXXXXXX'],
 ['封筒','#f47891','XXXXXXX/X#ooo#X/Xo#o#oX/Xoo#ooX/XoooooX/XXXXXXX'],
 ['電卓','#51b6be','XXXXXX/XooooX/XXXXXX/X#o#oX/Xo#o#X/X#o#+X/XXXXXX'],
 ['スマホ','#6ccaf3','-XXXX-/X####X/Xo###X/X####X/X####X/X####X/XXooXX/-XXXX-'],
 ['カメラ','#8090a6','--XXX--/XXXXXXX/X#ooo#X/XoXXXoX/XoX#XoX/X#ooo#X/XXXXXXX'],
 ['マイク','#aab1d5','-XXX-/X#o#X/X###X/-XXX-/--X--/--X--/--X--'],
 ['ペンライト','#54e6f1','-###-/#ooo#/#ooo#/#ooo#/-###-/-XXX-/--X--/--X--'],
 ['花束','#ed548b','-#--#--/###-###/-#-+#--/gg+++gg/-ogggo-/--o+o--/---g---'],
 ['サボテン','#50c88c','--ggg--/g-gog-g/ggggggg/--ggg--/#######/-#####-/--###--'],
 ['ソフトクリーム','#ff9dbe','---o---/--ooo--/-ooooo-/--ooo--/-#####-/--+++--/---+---'],
 ['おにぎり','#2d344b','--ooo--/-ooooo-/ooooooo/oo###oo/oo###oo/-o###o-'],
 ['タピオカ','#c18c5a','----X--/----X--/ooooooo/-#####-/-#X#X#-/-X#X#X-/-ooooo-'],
 ['ラムネ','#4ddded','--oo--/--##--/-####-/#o####/#oooo#/#o###o/-####-'],
 ['すし','#ff7e68','-#####-/##o##o#/ooooooo/ooooooo/-ooooo-'],
 ['たい焼き','#db8d38','--##---/-####-#/#X#####/######o/-####-#/--##---'],
 ['プレゼント','#ec4965','-++-++-/--+++--/###+###/+++++++/###+###/###+###/###+###'],
 ['風車','#49c9e4','##--+++/###-++-/--#-+--/---o---/--+-#--/-++X###/+++X-##/---X---'],
 ['星の杖','#be8e49','---+---/+++++++/-+++++-/--+++--/-+-+-+-/---#---/---#---/---#---'],
 ['ハート棒','#f64172','-##-##-/#######/-#####-/--###--/---#---/---X---/---X---'],
 ['虫眼鏡','#81d9fc','-XXX---/Xo##X--/X###X--/X###X--/-XXX---/----X--/-----X-/------X'],
 ['鍵','#ffd252','-###---/#---#--/#---#--/-###---/---#---/---###-/---#---/---###-'],
 ['小旗','#f44858','X######/X#ooo##/X######/X------/X------/X------/X------'],
 ['招き猫','#fff8eb','#---#--/#####-#/#X#X#-#/##r####/-###-#-/##+###-/##+###-']
]
const trims=['ルビー','青空','若葉','藤','蜂蜜','墨','桜','雪']
const dyes=palette('e63256 3294ed 26c585 a073ef ffbe35 393950 ff8bad fdfdff')
const variants=names=>['なし',...names.flatMap(n=>trims.map(t=>n+'・'+t))]
options.head[1].push(...pins.map(p=>p[0]))
options.hand=['手持ち',['なし',...props.map(p=>p[0])]]
options.neck=['首元',variants(['マフラー','蝶ネクタイ','ペンダント'])]
options.shoes=['足元',variants(['スニーカー','ブーツ','ローファー'])]
function gear(x,r,frame){
 function stamp(item,left,top){
  const [,color,rows]=item
  const colors={X:'#211d32',o:'#fff',g:'#36bb65',r:'#ff6252','+':'#ffc63b','#':color}
  rows.split('/').forEach((row,y)=>[...row].forEach((c,i)=>{if(colors[c])r(left+i,top+y,1,1,colors[c])}))
 }
 if(x.head>=22)stamp(pins[x.head-22],15,1)
 if(x.neck){
  const color=dyes[(x.neck-1)%8]
  stamp(['',color,['XXXXXXXXXXXX/############/##o######o##/XXXXXXXXXXXX/--------###-/--------ooo-/--------###-','X##----##X/X###XX###X/X###oo###X/X##----##X','o------o/-o----o-/--o--o--/---++---/--+##+--/--+oo+--/---++---'][Math.floor((x.neck-1)/8)]],x.neck<=8?6:x.neck<=16?7:8,20)
 }
 if(x.shoes){
  const color=dyes[(x.shoes-1)%8]
  for(let i=0;i<2;i++){
   const px=7+i*6,y=31-Number(frame===i+1)
   r(px,y-2,5,2,color)
   if(x.shoes<=8){r(px,y,5,1,'#fff');r(px+2,y-2,2,1,'#fff')}
   else if(x.shoes<=16){r(px+1,y-4,3,3,color);r(px,y-4,5,1,'#211d32')}
   else{r(px,y-2,5,1,'#211d32');r(px+1,y-2,3,1,'#ffca48')}
  }
 }
 if(x.hand)stamp(props[x.hand-1],17,21-Number(frame===2))
}

function draw(c,x,frame=0){
 const ctx=c.getContext('2d'),ink='#211d32',skin=skins[x.skin||0],h=hairs[x.tint],s=shirts[x.shirt],a=x.hair,f=x.face||0,b=x.beard||0,j=x.head||0,e=+x.glasses
 ctx.clearRect(0,0,24,32)
 const r=(x,y,w,h,k)=>{ctx.fillStyle=k;ctx.fillRect(x,y,w,h)},box=(x,y,w,h,k)=>{r(x,y,w,h,ink);r(x+1,y+1,w-2,h-2,k)}
 const duo=fn=>{for(let side of [0,1])fn((x,y,w,h,k)=>r(side?24-x-w:x,y,w,h,k))}
 const icon=(x,y,pattern,color)=>pattern.split('/').forEach((row,i)=>[...row].forEach((v,k)=>{if(v!=='-')r(x+k,y+i,1,1,v==='X'?ink:v==='o'?'#fff':v==='+'?'#ffcf59':color)}))
 // Back hair is painted before shoes, jacket, neck and arms.
 if([1,2,3,4,5,6,13,17,18,23].includes(a))box(3,8,18,[1,13].includes(a)?11:16,h)
 if([2,6,17,23].includes(a)){box(18,a===17?10:4,6,15,h);r(19,7,4,2,'#f37477')}
 if(a===6)box(0,4,6,15,h)
 if([5,13,18].includes(a))duo(p=>{for(let i=0;i<(a===13?2:5);i++){p(1+i%2,12+i*3,4,4,ink);p(2+i%2,13+i*3,2,3,h)}})
 for(let k=0;k<2;k++){let t=frame===k+1?1:0;box(7+k*6,25-t,5,7,'#394462');r(7+k*6,30-t,5,2,ink)}
 box(6,18,12,10,s)
 let cut=x.shirt%6
 if(cut===0||cut===1){r(8,20,8,2,'white');r(11,21,2,6,cut?'#ad3444':'#30477b')}
 if(cut===2){r(7,22,10,1,'#ffffffad');r(7,25,10,1,'#ffffffad')}
 if(cut===3){r(9,20,6,2,skin);r(10,21,4,2,skin)}
 if(cut===4){r(8,20,8,2,'#352739');r(9,21,1,3,'white');r(14,21,1,3,'white')}
 if(cut===5)icon(8,20,'#oooooo#/-#oooo#-/--#oo#--/---##---',ink)
 for(let k=0;k<2;k++){let p=4+k*13;box(p,20,3,6,s);box(p,24-(frame===k+1?2:0),4,4,skin)}
 box(4,5,16,14,skin);r(6,18,12,2,ink);r(7,18,10,1,skin);box(2,12,3,5,skin);box(19,12,3,5,skin)
 if(a===21){box(6,3,12,5,skin);r(5,6,14,4,skin)}
 else {
 let y=a===19?4:2
 box(3,5,18,7,h);box(6,y,12,6,h);r(5,6,14,4,h);r(6,8,12,4,skin)
 let bangs=['443211221100','222222222222','432210011123','421100001123','333333333333','332102310223','223222223222','321100001123','221121112122','101010101010','432100000012','432100001234','233333333332','423211212324','000012210000','312032103012','100011111110','001112223344','321232232123','000000000000','443321000000','000000000000','332233223322','333210011223'][a]
 ;[...bangs].forEach((v,i)=>r(6+i,8,1,+v,h))
 if([1,3,4,11,23].includes(a))duo(p=>p(4,8,2,a===1?7:10,h))
 if([7,8].includes(a))box(a===7?9:3,0,7,5,h)
 if(a===8)box(14,0,7,5,h)
 if([9,14,15,22].includes(a))for(let k=0;k<5;k++)box(a===14?9+k%2:3+k*3,a===22?1+k%2:k%2,5,5,h)
 if(a===16)duo(p=>p(4,7,2,4,'#ffffff66'))
 r(6,y+2,5,1,'#ffffff49');r(15,5,3,1,'#ffffff40')
 }
 duo(p=>{p(8,12,2,4,ink);p(8,12,1,1,'white');p(6,16,2,1,'#ee877699')})
 r(11,17,2,1,'#a04c45')
 if(b){
 const k=b===21?'#faf3dd':h
 if(b<=6||b>=15)icon(6,16,['','---######---','--###--###--/-##------##-','--########--','#--######--#/####----####','--########--/-##------##-','-##########-/-##########-'][b]||'--########--/-##------##-',k)
 if(b>=7&&b!==13)icon(6,18,({7:'----####----/----####----',8:'-----##-----/----####----/-----##-----',9:'---######---/----####----/-----##-----',10:'---######---/---######---/---######---',11:'---#-#-#-#--',12:'-#-#-#-#-#-#/-#--#--#--#-',14:'##--------##',15:'-##########-',16:'############/-##########-/--########--',17:'---######---/----####----',18:'############/--########--/---######---',19:'-##########-/--########--/---######---/----####----/-----##-----',20:'--########--/---##--##---/---##--##---',21:'-##########-/--########--/---######---'})[b],k)
 if([13,14,15,16,18,21].includes(b))duo(p=>p(5,14,2,b===13?3:5,k))
 }
 if(e){
 let color=palette('202135 211e29 4b3840 68523d 171725 364365 b48328 db3452 274aad 924827 17684c e8718e 959eb2 773bb5 ffffff 77443b 315cb5 b52032 ebad37 121220 173d73 1a5e55 c39335')[e]
 for(let p of e===22?[13]:[5,13]){
 let q=+[2,15,16,17,18,22].includes(e)
 if([4,19,20,21].includes(e))r(p,12,6,4,e===20?'#437ead':ink)
 r(p+q,11,6-2*q,e===21?2:1,color);if(e!==5)r(p+q,15,6-2*q,1,color)
 r(p,12,1,3,color);r(p+5,12,1,3,color);if([4,20,21].includes(e))r(p+1,12,2,1,'#ffffff88')
 }
 if(e!==22)r(11,12,2,1,color);else r(18,15,1,6,color)
 }
 if(f){
 if([1,2,8,9,10,15,18,19].includes(f))duo(p=>{if(f<=2||f===15){p(6,16,f===2?4:1,1,f===2?'#f87c88':'#8b5033');p(8,17,1,1,'#894635');if(f===15)p(10,16,1,1,'#76412f')}else if(f<11){p(2,16,2,f===9?4:2,['#d4922b','#9fb5d2','white'][f-8]);if(f===9)p(2,17,1,2,ink)}else{p(5,15,3,1,f===18?'#c1354d':'#306fc7');p(6,16,3,1,f===18?'#c1354d':'#306fc7')}})
 if(f===11||f===12){r(5,15,14,3,f===11?'white':'#34333d');r(7,18,10,1,'#8595b1')}
 if(f===13){box(1,11,4,7,'#677998');r(3,17,6,1,ink);r(8,16,2,2,ink)}
 if(f===14)icon(11,15,'++/-+','')
 if([16,17].includes(f)){r(f===16?6:13,11,5,5,ink);r(5,12,14,1,ink)}
 if([3,4,5,6,7,20,21].includes(f))icon(5,15,({3:'#-#/###/-#-',4:'-+-/+++/-+-',5:'oo#oo',6:'X',7:'--#/--#/--#',20:'-#-/-+-/###',21:'-++/++-/-+-'})[f],f===7?'#239cfe':'#f15182')
 }
 if(j&&j<22){
 if(j<=5||j>=18)icon(15,3,({1:'##---##/###+###/##---##',2:'--##--/-####-/##++##/-####-/--##--',3:'--+--/+++++/-+++-/++-++',4:'ooooo/-----/+++++',5:'-#-#-/#####/-###-/--#--',18:'---oo/--oo-/-oo--/o----',19:'-+++-/++o++/-+++-/--#--',20:'-++--/++---/++---/-+++-',21:'--#--/-#o#-/##oo#/-###-/--#--'})[j],j===21?'#33b9ed':'#ed5377')
 if(j===6)icon(6,0,'+----++----+/+++--++--+++/++++++++++++/++##++++##++','#dd4f4f')
 if([7,8,16].includes(j)){for(let k of [3,16])icon(k,0,j===7?'--X--/-X#X-/X###X':j===8?'XooX/X##X/X##X/XooX':'X---/XX--/XXX-/XXXX','#f991ab')}
 if(j===9||j===10){r(5,3,14,2,j===9?ink:'#dd4f78');duo(p=>{p(3,5,3,7,j===9?ink:'#dd4f78');if(j===9)p(1,11,4,6,'#46527f')})}
 if(j>=11&&j<=14){let k=['#285ad1','#b63251','#dc9a42','#078a85'][j-11];box(j===12?2:4,1,16,6,k);r(j===11?1:3,6,j===13?20:17,2,k);r(8,2,5,1,'#ffffff66');if(j===14)r(10,0,4,2,'white')}
 if(j===15)icon(8,0,'##----##/-##--##-/--####--/----#---','#49be50')
 if(j===17)icon(5,2,'------o------/-----o+o-----/o---o+++o---o/-ooooooooooo-','')
 }
 gear(x,r,frame)
}

function desk(c){
 const z=c.getContext('2d');function r(x,y,w,h,k){z.fillStyle=k;z.fillRect(x,y,w,h)}
 let b='#332336'
 r(1,11,45,15,'#59322644');r(3,8,42,16,b);r(5,10,38,12,'#ac623c');r(6,14,36,1,'#cb8154');r(6,19,36,1,'#cb8154')
 for(let i=0;i<6;i++)r(6-i,3+i,42,1,b)
 r(1,9,43,4,b);r(2,9,41,2,'#de9354');for(let i=0;i<5;i++)r(7-i,4+i,39,1,'#ffcf85')
 r(6,0,16,9,b);r(7,1,14,7,'#707e96');r(8,1,13,1,'#b6c0d1');r(12,6,3,4,b);r(10,9,7,1,b);r(32,2,6,6,b);r(33,2,4,5,'#fff');r(32,1,6,2,'#55a460')
}
function paint(){document.querySelectorAll('[data-id]').forEach(c=>draw(c,person(+c.dataset.id)));document.querySelectorAll('.desk').forEach(desk)}
const portrait=(x,big=false)=>sprite(x,'portrait '+(big?'big':''))
function rows(arr){return arr.map(x=>'<button class=list onclick="go('+x.id+')">'+portrait(x)+'<span>'+esc(x.name)+(x.nick?'（'+esc(x.nick)+'）':'')+'<br><small>'+groups[x.g]+' ・ '+esc(x.place)+'</small></span><small>'+status(x)+'</small></button>').join('')}
function fav(){return '<h3>お気に入り</h3>'+ (rows(me().fav.map(person).filter(Boolean))||'☆ で登録できます')}
const teamMode=typeof api==='function'
const clockText=t=>new Date(t).toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit'})
const timerActive=x=>x.focusEnd>Date.now()
const focused=x=>timerActive(x)||x.pref==='集中中'
const available=x=>[0,1].includes(st(x))&&!focused(x)&&x.place!=='休暇'
const watchKey=()=>key+'-watch-'+uid
const getWatch=()=>JSON.parse(sessionStorage.getItem(watchKey())||'{}')
function watchButton(x){
 if(!x.allowWatch||x.id===uid)return ''
 const active=!!getWatch()[x.id]
 if(!active&&available(x))return ''
 return '<button id=watch class=wide onclick="toggleWatch()">'+(active?'復帰通知を解除':'連絡できるようになったら通知')+'</button>'
}
function toggleWatch(){
 let w=getWatch(),x=person(pick)
 if(w[pick])delete w[pick]
 else if(x.allowWatch&&!available(x)){let t=new Date();t.setHours(24,0,0,0);w[pick]=+t}
 sessionStorage.setItem(watchKey(),JSON.stringify(w));render();toast(w[pick]?'本日中、このタブで一度だけ通知します':'通知を解除しました')
}
function checkWatch(){
 let w=getWatch(),names=[]
 for(let id in w){
 let x=person(+id)
 if(!x||!x.allowWatch||w[id]<=Date.now()){delete w[id];continue}
 if(available(x)&&!focused(me())){names.push(x.name);delete w[id]}
 }
 sessionStorage.setItem(watchKey(),JSON.stringify(w))
 if(names.length)notice(names.join('、')+' さんに連絡できます')
}
function notice(text){$('notice').textContent=text+'　×';$('notice').hidden=false}
function focusDialog(){
 let x=me()
 modal('集中タイマー','<p>集中中は肩ポンと手を振る通知を止めます。チャットは後から読めます。</p>'+(timerActive(x)?'<div class=quote>'+clockText(x.focusEnd)+' まで集中中</div><button class=wide onclick="setFocus(0)">今すぐ終了</button>':'')+'<h3>集中する時間</h3><div class=row>'+[15,25,50].map(n=>'<button onclick="setFocus('+n+')">'+n+'分</button>').join('')+'</div><label>分数を指定（1〜180分）<input type=number id=minutes min=1 max=180 value=25></label><button class="primary wide" onclick="setFocus(Number($(\'minutes\').value),true)">指定時間で開始</button><small>終了後は元の声かけ設定に戻ります。</small>')
}
async function setFocus(n,custom){
 if(!Number.isInteger(n)||n<(custom?1:0)||n>180)return alert('1〜180の整数で指定してください')
 if(teamMode){await action('focus',{minutes:n})}
 else {me().focusEnd=n?Date.now()+60000*n:0;save()}
}
let prevFocus='',shownFocus='',lastGroup='',lastCount=-1
function refreshTimer(){
 if(!data||uid===null||!me())return
 const x=me(),end=x.focusEnd||0,secs=Math.max(0,Math.ceil((end-Date.now())/1000))
 $('focusBtn').textContent=secs?'集中中　'+Math.floor(secs/60)+':'+String(secs%60).padStart(2,'0'):'◷　集中タイマー'
 $('focusBtn').classList.toggle('running',secs>0)
 if(prevFocus&&prevFocus.id===uid&&prevFocus.end&&prevFocus.end<=Date.now()&&!secs){notice('集中時間が終了しました');prevFocus=''}
 if(secs)prevFocus={id:uid,end};else prevFocus=''
}
function focusSignature(){return data.people.filter(timerActive).map(x=>x.id).join(',')}
setInterval(()=>{
 if(!data||uid===null||!me())return
 refreshTimer()
 if(shownFocus!==focusSignature())render()
},1000)
function chatKey(){return key+'-group-'+me().g}
function groupItems(){return teamMode?data.groupMessages||[]:JSON.parse(localStorage.getItem(chatKey())||'[]')}
function updateBar(){
 shownFocus=focusSignature();refreshTimer();checkWatch()
 const group=me().g,items=groupItems(),k=chatKey()+'-read-'+uid
 const last=items.at(-1)?.id||0
 const opened=box.open&&$('groupFeed')
 if(opened&&+$('groupFeed').dataset.group!==group){box.close();toast('所属が変更されました');return}
 if(opened){
 const feed=$('groupFeed'),atEnd=feed.scrollHeight-feed.scrollTop-feed.clientHeight<50
 if(feed.dataset.last!==String(last)){
 feed.innerHTML=items.map(m=>'<div class="quote '+(m.src===uid?'mine':'')+'"><small>'+esc(person(m.src)?.name||'メンバー')+'　'+new Date(m.t).toLocaleString('ja-JP')+'</small><br>'+esc(m.body)+'</div>').join('')||'<p>まだ投稿はありません。</p>'
 feed.dataset.last=last
 if(atEnd||items.at(-1)?.src===uid)feed.scrollTop=feed.scrollHeight
 }
 if(feed.scrollHeight-feed.scrollTop-feed.clientHeight<55)localStorage.setItem(k,last)
 }
 const unread=items.filter(m=>m.src!==uid&&m.id>Number(localStorage.getItem(k)||0)).length
 $('roomChat').textContent='グループチャット'+(unread?' ('+unread+')':'')
 $('roomChat').title=groups[group]
 if(lastGroup===uid+':'+group&&unread&&last>lastCount&&!focused(me())&&!box.open)toast(groups[group]+' に新着メッセージ')
 lastGroup=uid+':'+group;lastCount=last
}
function openRoomChat(){
 let i=me().g
 modal('グループチャット','<div class=quote>送信先　'+esc(groups[i])+' （'+data.people.filter(x=>x.g===i).length+'人）</div><div id=groupFeed data-group="'+i+'"></div><form id=groupForm><textarea id=roomText rows=3 maxlength=500 placeholder="メッセージを入力" required></textarea><small>所属メンバーに直近100件を表示します。</small><button id=submitGroup class="wide primary">送信</button></form>')
 updateBar();$('roomText').focus()
 $('groupFeed').onscroll=()=>{if($('groupFeed')&&$('groupFeed').scrollHeight-$('groupFeed').scrollTop-$('groupFeed').clientHeight<10)updateBar()}
 $('groupForm').onsubmit=async e=>{
 e.preventDefault()
 const field=$('roomText'),btn=$('submitGroup'),text=field.value.trim()
 if(!text||btn.disabled)return
 btn.disabled=true
 try{
 if(teamMode){if(!await action('group',{group:i,text},false))return}
 else{
 let send=()=>{let msgs=groupItems();msgs.push({src:uid,t:Date.now(),body:text,id:(msgs.at(-1)?.id||0)+1});localStorage.setItem(chatKey(),JSON.stringify(msgs.slice(-100)));updateBar()}
 if(navigator.locks)await navigator.locks.request(chatKey(),send);else send()
 }
 if(field.value.trim()===text)field.value='';field.focus()
 }finally{btn.disabled=false}
 }
}
addEventListener('storage',e=>{if(data&&uid!==null&&e.key?.startsWith(chatKey()))updateBar()})


function go(i){box.close();g=person(i).g;pick=i;render()}
function mapView(){g=-1;filter=-1;render()}
function render(){
 updateBar()
 $('account').innerHTML=portrait(me())+' ▾';$('group').textContent=(groups[g]||'全体マップ')+' ▾'
 $('states').innerHTML=modes.map(i=>'<button class="'+(me().mode===i?'on':'')+'" onclick="setMode('+i+')">'+(statuses[i]||'自動')+'</button>').join('')
 if(g<0){
 room.innerHTML='<div class=map><div class=row><h2>全体マップ</h2><select onchange="filter=+this.value;render()"><option value=-1>全部署</option>'+opts(groups,filter)+'</select></div><div class=grid>'+groups.map((n,i)=>{let a=data.people.filter(x=>x.g===i);return filter>=0&&filter!==i?'':'<button class=card onclick="g='+i+';pick=-1;render()"><img src="'+data.themes[i]+'.png">'+n+'　<small>オンライン '+a.filter(visible).length+' / '+a.length+' 人</small></button>'}).join('')+'</div></div>'
 side.innerHTML=fav()+'<h3>お知らせ</h3>'+data.posts.filter(p=>p.g<0||p.g===me().g).map(p=>'<div class=quote>'+esc(p.title)+'<br><small>'+esc(p.body)+'</small></div>').join('');paint();old={};return
 }
 let a=members(),sel=person(pick),theme=data.themes[g],pos={},meet=0,rest=0,html=''
 const seat=i=>i<3?[20+i*14,55]:i<6?[14+(i-3)*14,75]:[8+(i-6)*13,95]
 for(let n=0;n<10;n++)if(!a.some(y=>y.seat===n)){
 let [u,v]=seat(n)
 html+='<canvas class=desk width=48 height=26 style="left:'+u+'%;top:'+(v+2)+'%;z-index:'+(v+1)+'"></canvas>'
 if(g===me().g)html+='<button class=vacant style="left:'+u+'%;top:'+(v-3)+'%;z-index:'+(v+2)+'" onclick="moveSeat('+n+')">＋ 空席 '+(n+1)+'</button>'
 }
 for(let x of a){
 let [u,v]=seat(x.seat)
 html+='<canvas class=desk width=48 height=26 style="left:'+u+'%;top:'+(v+2)+'%;z-index:'+(v+1)+'"></canvas>'
 if(!visible(x))continue
 v-=3.6
 let s=st(x),m=[2,6].includes(s),l=[3,7].includes(s),i=m?meet++:l?rest++:0
 if(m||l){if(i>=4&&pick!==x.id)continue
 ;[u,v]=m?[64+theme*4+(i%2)*18,38+Math.floor(i%4/2)*14]:[64+theme*4+i%2*15,80+Math.floor(i%4/2)*14]}
 pos[x.id]=[u,v]
 let name=display(x);if(a.filter(y=>norm(display(y))===norm(name)).length>1)name=(x.nick||x.name)+' · '+(x.seat+1)
 html+='<button title="'+esc(x.name)+'" class="person '+(x.id===pick?'active':'')+'" id="p'+x.id+'" onclick="go('+x.id+')" style="left:'+u+'%;top:'+v+'%;z-index:'+Math.round(v)+'">'+sprite(x)+'<span class=bubble><b>'+esc(name)+'</b>'+status(x)+(['出張中','外出中'].includes(x.place)?'<small class=away>'+esc(x.place)+'</small>':'')+(x.note&&i<2?'<small>'+esc(x.note)+'</small>':'')+'</span></button>'
 }
 room.innerHTML='<div id=stage style="background-image:url('+theme+'.png)">'+html+'</div>'
 if(!sel||sel.g!==g){side.innerHTML='<h2>メンバー　'+a.length+'人</h2>'+rows(a)+fav()}
 else{
 let own=uid===pick
 side.innerHTML='<div class=row><h2>メンバー詳細</h2><button class=x onclick="pick=-1;render()">×</button></div><div class=row>'+portrait(sel,true)+'<div><strong style="font-size:21px">'+esc(sel.name)+(sel.nick?'<br><small>'+esc(sel.nick)+'</small>':'')+'</strong><button class=x style="color:#eea200" onclick="star()">'+(me().fav.includes(pick)?'★':'☆')+'</button><br>'+groups[g]+' '+roleBadge(sel)+'<p>'+status(sel)+'</p><span class=chip>'+esc(sel.place)+'</span><span class=chip>'+esc(timerActive(sel)?'集中中・'+clockText(sel.focusEnd):sel.pref)+'</span></div></div><div class=quote>💬　'+esc(sel.note||'ひとこと未設定')+(sel.until?'　'+'戻り予定 '+new Date(sel.until).toLocaleString('ja-JP',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'')+'</div>'+(own?'<button class="wide primary" onclick="settings()">自分の設定</button>'+(canManage()?'<button class=wide onclick="admin()">社員を招待・座席管理</button>':''):externalButton(sel)+'<button class="wide" onclick="chat(pick)">個別チャット・伝言</button><div class=row><button onclick="ping(0)">肩ポン</button><button onclick="ping(1)">手を振る</button></div>')+watchButton(sel)+fav()+'<button class=wide onclick="pick=-1;render()">全員を見る（'+a.length+'）</button>'
 }
 paint()
 for(let id in pos){let el=$('p'+id),p=old[id],q=pos[id];if(p&&String(p)!==String(q)&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
 let dx=(p[0]-q[0])*room.clientWidth/100,dy=(p[1]-q[1])*$('stage').clientHeight/100
 el.style.zIndex=300;let anim=el.animate([{transform:'translate(-50%,-100%) translate('+dx+'px,'+dy+'px)'},{transform:'translate(-50%,-100%)'}],1050)
 let n=0,c=el.querySelector('canvas'),walk=setInterval(()=>draw(c,person(+id),1+n++%2),110);anim.onfinish=()=>{clearInterval(walk);draw(c,person(+id));el.style.zIndex=Math.round(q[1])}
 }}
 old=pos
}
function setMode(i){me().mode=i;me().day=new Date().toDateString();g=me().g;pick=uid;save()}
function star(){let a=me().fav;if(a.includes(pick))a.splice(a.indexOf(pick),1);else a.push(pick);save()}
function searchPeople(){modal('名前で検索','<input id=query class=wide placeholder="名前を入力" oninput="findPeople()"><div id=results></div>');findPeople();$('query').focus()}

const places=['出社','在宅勤務','移動','出張中','外出中','客先','休暇','未設定'],prefs=['通常','相談歓迎','集中中']
function select(title,id,arr,val){return '<label>'+title+'<select id='+id+'>'+opts(arr,val)+'</select></label>'}
function settings(){let x=me();modal('自分の設定',roleBadge(x)+'<button class=wide onclick="openConnections()">連携とチャット・ログアウト</button><button class=wide onclick="editAvatar()">'+portrait(x)+'　'+esc(x.name)+'　アバター編集 ›</button>'+label('吹き出しの表示名（任意）','nick',x.nick||'',32)+select('在席状態（手動設定は当日限り）','manual',['自動',...statuses.slice(0,8)],x.mode+1)+select('勤務場所','place',places,places.indexOf(x.place))+select('声かけ','pref',prefs,prefs.indexOf(x.pref))+'<label class=consent><input type=checkbox id=allowWatch '+(x.allowWatch?'checked':'')+'> 連絡可能になったときの通知を相手に許可する</label>'+label('ひとこと（60文字まで）','note',x.note)+'<label>戻り予定（任意）<input type=datetime-local id=until value="'+(x.until?new Date(x.until-new Date(x.until).getTimezoneOffset()*60000).toISOString().slice(0,16):'')+'"></label><small>予定時刻にひとことと出張・外出表示を解除します。</small><button class="primary wide" onclick="storeSettings()">保存する</button>')}
function storeSettings(){let t=$('until').value,d=new Date(t);if(t&&(!(d>new Date())||+d>Date.now()+365*86400000))return alert('1年以内の未来の日時を指定してください')
 Object.assign(me(),{mode:+$('manual').value-1,allowWatch:$('allowWatch').checked,nick:$('nick').value.trim(),place:places[$('place').value],pref:prefs[$('pref').value],note:$('note').value.trim(),until:t?+d:0});g=me().g;pick=uid;save()}
let draft,tab
function editAvatar(){
 draft={hand:0,neck:0,shoes:0,skin:0,head:0,face:0,beard:0,...me(),glasses:+me().glasses}
 modal('アバター編集','<div class=studio><div><canvas id=preview width=24 height=32></canvas><button class=wide onclick="editAvatar()">元に戻す</button></div><div><div id=parts></div><div id=choices></div><button class="primary wide" onclick="commitLook()">保存する</button></div></div>')
 showPart('hair')
}
function showPart(k){
 tab=k;draw($('preview'),draft)
 $('parts').innerHTML=Object.keys(options).map(t=>'<button class="'+(tab===t?'on':'')+'" onclick="showPart(\''+t+'\')">'+options[t][0]+'</button>').join('')
 $('choices').innerHTML=options[k][1].map((n,i)=>'<button aria-pressed="'+(draft[k]===i)+'" onclick="choose('+i+')"><canvas width=24 height=32></canvas>'+(n.startsWith('#')?'<span style="background:'+n+'"></span> '+(i+1):n)+'</button>').join('')
 $('choices').querySelectorAll('canvas').forEach((c,i)=>draw(c,{...draft,[k]:i}))
 $('choices').scrollTop=0
}
function choose(i){draft[tab]=i;draw($('preview'),draft);Array.from($('choices').children).forEach((b,l)=>b.setAttribute('aria-pressed',l===i))}
async function commitLook(){for(let k of Object.keys(options))me()[k]=draft[k];if(await save()!==false)settings()}
const norm=v=>(v||'').normalize('NFKC').toLowerCase().replace(/\s/g,'')
function display(x){return x.nick||x.name.split(/[ 　]/)[0]}
function findPeople(){$('results').innerHTML=rows(data.people.filter(x=>[x.name,x.nick].some(s=>norm(s).includes(norm($('query').value)))))||'該当するメンバーがいません';paint()}
function seats(){
 const a=data.people.filter(y=>y.g===me().g)
 modal('自分の席を選ぶ','<p>'+esc(groups[me().g])+'　空席 '+(10-a.length)+' 席</p><p>会議・外出・退勤中の方の席も予約済みです。</p>'+[0,3,6].map((start,j)=>'<div class=row>'+Array.from({length:j===2?4:3},(_,i)=>{let n=i+start,x=a.find(y=>y.seat===n);return '<button class=seat '+(x?'disabled':'onclick="moveSeat('+n+')"')+'>席 '+(n+1)+'<br>'+(x?x.id===uid?'自分':esc(display(x)):'空席')+'</button>'}).join('')+'</div>').join(''))
}
async function moveSeat(n){
 if(!confirm('席 '+(n+1)+' に移動しますか？'))return
 g=me().g;pick=uid
 if(typeof api==='function'){if(await action('seat',{seat:n,group:g}))toast('席を変更しました');return}
 const apply=()=>{data=JSON.parse(localStorage.getItem(key))||data;if(me().g!==g||members().some(y=>y.seat===n)){box.close();render();return toast('この席は使用中です')}me().seat=n;save();toast('席を変更しました')}
 if(navigator.locks)await navigator.locks.request('office-seat',apply);else apply()
}


const roleLabels={master:'マスター',admin:'管理者',member:'一般社員'}
function canManage(){return ['master','admin'].includes(me()?.role)}
function roleBadge(x){return '<span class="chip role '+x.role+'">'+(x.role==='master'?'♛ ':'')+roleLabels[x.role]+'</span>'}
function syncRoleUI(){
 $('manage').hidden=!canManage()
 $('manage').textContent=me().role==='master'?'♛ マスター管理':'管理者メニュー'
 $('account').title=me().name+' ・ '+roleLabels[me().role]
}
let roleDirectory,roleFilter='',onlyAdmins=false
async function permissions(reset=true,msg=''){
 if(me().role!=='master')return
 if(reset){roleFilter='';onlyAdmins=false}
 modal('管理者の設定','<div id=roleBody>一覧を読み込んでいます…</div>')
 const root=$('roleBody')
 try{
  roleDirectory=await api('roleDirectory')
  if(!root.isConnected)return
  const admins=roleDirectory.users.filter(x=>x.role==='admin').length
  root.innerHTML='<button onclick="admin()">‹ オフィス管理</button><div class=quote>マスター 1人　管理者 '+admins+'人<br><small>複数の社員を管理者にできます。権限の変更はマスターのみ行えます。</small></div>'+(msg?'<p role=status>'+esc(msg)+'</p>':'')+'<div class=row><input id=roleQuery placeholder="氏名・メール・グループ" value="'+esc(roleFilter)+'" oninput="roleFilter=this.value;listRoles()"><button id=filterAdmins onclick="onlyAdmins=!onlyAdmins;listRoles()"></button></div><div id=roleList></div><details class=audit><summary>変更履歴（直近50件）</summary>'+roleDirectory.history.map(v=>'<p>'+new Date(v.at).toLocaleString('ja-JP')+'<br>'+esc(person(v.actor)?.name)+' → '+esc(person(v.target)?.name)+'　'+(v.role==='admin'?'付与':'解除')+'</p>').join('')+(roleDirectory.history.length?'':'まだ変更はありません')+'</details>'
  listRoles()
 }catch(e){root.textContent=e.message}
}
function listRoles(){
 $('filterAdmins').textContent=onlyAdmins?'全員を表示':'管理者のみ'
 const list=roleDirectory.users.filter(x=>(!onlyAdmins||x.role!=='member')&&[x.name,x.email,groups[x.g]].some(n=>norm(n).includes(norm(roleFilter))))
 $('roleList').innerHTML=list.map(x=>'<div class=roleRow><div><b>'+esc(x.name)+'</b> '+roleBadge(x)+'<br><small>'+esc(groups[x.g])+' ・ '+esc(x.email)+'</small></div>'+(x.role==='master'?'<small>本人</small>':'<button onclick="reviewRole('+x.id+')">'+(x.role==='admin'?'解除':'管理者にする')+'</button>')+'</div>').join('')||'<p>該当する社員はいません。</p>'
}
function reviewRole(id){
 const u=roleDirectory.users.find(x=>x.id===id),grant=u.role==='member'
 modal(grant?'管理者にしますか？':'管理者権限を解除しますか？','<div class=quote>'+esc(u.name)+'<br>'+esc(u.email)+'<br>'+esc(groups[u.g])+'</div><p>'+(grant?'全グループの編集、社員の招待・座席変更、お知らせの管理が可能になります。他の人の権限は変更できません。':'一般社員に戻ります。この人が発行した未使用の招待コードも無効になります。')+'</p><p id=roleErr role=alert></p><div class=row><button onclick="permissions(false)">キャンセル</button><button class=primary id=acceptRole>'+(grant?'権限を付与':'権限を解除')+'</button></div>')
 const btn=$('acceptRole'),err=$('roleErr')
 btn.onclick=async()=>{
  btn.disabled=true
  try{
   await api('roleChange',{target:id,previous:u.role,role:grant?'admin':'member'})
   await update()
   if(btn.isConnected&&box.open)await permissions(false,u.name+' さんの管理者権限を'+(grant?'付与':'解除')+'しました。')
  }catch(e){err.textContent=e.message;btn.disabled=false}
 }
}

function admin(){if(!canManage())return;let i=g<0?me().g:g;modal('オフィス管理',(me().role==='master'?'<button id=permissionsBtn class="primary wide" onclick="permissions()">管理者の設定</button>':'')+select('対象グループ','ag',groups,i)+'<button class=wide onclick="newGroup()">＋ グループ作成</button><form id=createGroup hidden></form><div id=adminbody></div>');$('ag').onchange=adminBody;adminBody()}
function adminBody(){let i=+$('ag').value,a=data.people.filter(x=>x.g===i).sort((x,y)=>x.seat-y.seat)
 $('adminbody').innerHTML=label('グループ名','gn',groups[i],20)+select('内装テーマ','theme',['都会風','北欧風'],data.themes[i])+'<button class=wide onclick="applyGroup()">グループ設定を保存</button><div class=row><button onclick="invite()">社員を招待</button><button onclick="post()">お知らせ作成</button></div><h3>社員・座席設定</h3>'+a.map(x=>'<button class=list onclick="employee('+x.id+')">'+portrait(x)+'<span>'+esc(x.name)+'</span> 席 '+(x.seat+1)+'　›</button>').join('');paint()}
function applyGroup(){let i=+$('ag').value;if(!$('gn').value.trim())return alert('名前を入力してください');groups[i]=esc($('gn').value.trim().replace(/[&<>"']/g,''))||groups[i];data.names=groups.slice();data.themes[i]=+$('theme').value;g=i;pick=-1;save(true)}
function employee(i){let x=person(i)||{name:'',g:+$('ag').value,seat:0};modal('社員・座席設定',label('氏名','nm',x.name,120)+select('所属','dep',groups,x.g)+select('座席（使用中なら交換）','seat',Array.from({length:10},(_,i)=>'席 '+(i+1)),x.seat)+'<button class="primary wide" onclick="assignSeat('+i+')">保存</button>')}
function assignSeat(i){let x=person(i),name=$('nm').value.trim(),dep=+$('dep').value,seat=+$('seat').value,y=data.people.find(t=>t.g===dep&&t.seat===seat)
 if(!name)return alert('氏名を入力してください')
 if(!x&&y)return alert('空席を選んでください。各部屋は最大10人です。')
 if(y&&y!==x){if(!confirm(y.name+' さんと所属・座席を交換しますか？'))return;y.g=x.g;y.seat=x.seat}
 if(!x)return
 Object.assign(x,{name,g:dep,seat});g=dep;pick=x.id;save(true)}
function post(){let dep=+$('ag').value;modal('お知らせ作成',select('公開範囲','scope',['全社',groups[dep]],0)+label('件名','titleInput','')+'<textarea id=bodyInput maxlength=350 placeholder="本文"></textarea><button class="primary wide" onclick="publish('+dep+')">掲載する</button>'+data.posts.map((p,i)=>'<button class=wide onclick="data.posts.splice('+i+',1);save(true)">掲載終了　'+esc(p.title)+'</button>').join(''))}
function publish(i){let title=$('titleInput').value.trim(),body=$('bodyInput').value.trim();if(!title||!body)return alert('件名と本文を入力してください');data.posts.unshift({title,body,g:+$('scope').value?i:-1});save(true);mapView()}
function newGroup(){
 const form=$('createGroup')
 if(!form.hidden){$('newName').focus();return}
 form.hidden=false
 form.innerHTML=label('新しいグループ名（20文字以内）','newName','',20)+select('内装テーマ','newTheme',['都会風','北欧風'],0)+'<p id=groupError role=alert style="color:#ac2438"></p><div class=row><button type=button id=backGroup>キャンセル</button><button class=primary id=doCreate>作成する</button></div>'
 $('adminbody').hidden=true;$('ag').disabled=true
 $('newName').focus()
 $('backGroup').onclick=()=>{form.hidden=true;$('adminbody').hidden=false;$('ag').disabled=false}
 form.onsubmit=async e=>{
 e.preventDefault()
 const n=$('newName').value.trim(),theme=+$('newTheme').value,err=$('groupError'),btn=$('doCreate')
 if(!n||/[<>&"']/.test(n)){err.textContent='グループ名を入力してください。記号 < > & " とシングルクォートは使えません。';return}
 if(groups.some(v=>norm(v)===norm(n))){err.textContent='同じ名前のグループがあります。別の名前を入力してください。';return}
 if(groups.length>=100){err.textContent='グループ数が上限の100件に達しています。';return}
 if(btn.disabled)return
 btn.disabled=true;btn.textContent='保存中…'
 try{
 const names=[...groups,n],themes=[...data.themes,theme]
 if(teamMode){
  const people=data.people.map(({name,g,seat})=>({name,g,seat}))
  await update('manage',{rev:data.rev,value:{names,themes,posts:data.posts,people}})
 }else{
  const next={...data,names,themes}
  localStorage.setItem(key,JSON.stringify(next));data=next;syncNames()
 }
 if(!box.open||!form.isConnected)return
 g=groups.indexOf(n);pick=-1;render();admin()
 $('createGroup').insertAdjacentHTML('afterend','<p role=status class=quote>「'+esc(n)+'」を作成しました。</p>')
 }catch(ex){err.textContent=ex.message||'保存できませんでした';btn.disabled=false;btn.textContent='作成する'}
 }
}

let tick=0
setInterval(()=>{
 if(!data||g<0||matchMedia('(prefers-reduced-motion: reduce)').matches)return
 tick++
 for(let x of members()){
 let c=$('p'+x.id)?.querySelector('canvas')
 if(!c||c.parentNode.getAnimations().length)continue
 let n=tick+x.id
 draw(c,x,[0,1,5].includes(st(x))?1+n%2:0)
 let ctx=c.getContext('2d')
 if([3,7].includes(st(x))){
 // Keep the steam to the left of the chin and clear of right-hand props.
 ctx.fillStyle='#422937';ctx.fillRect(1,23,9,6)
 ctx.fillStyle='#fff7eb';ctx.fillRect(2,24,7,4);ctx.fillRect(0,24,2,3)
 ctx.fillStyle='#995033';ctx.fillRect(3,24,5,1)
 ctx.fillStyle='#9bd5dd';ctx.fillRect(2,27,7,1)
 for(let i=0;i<3;i++){
  const left=2+i*3,top=20-(n+i)%2
  ctx.fillStyle='#fff'
  ctx.fillRect(left,top+1,1,2)
  ctx.fillRect(left-1,top,1,1)
 }
 }else if([2,6].includes(st(x))&&n%8<3){ctx.fillStyle='#af5145';ctx.fillRect(11,16,2,2)}
 }
},380)

let config,raw='',inFlight=0,lastId=-1,chatId=null
async function api(op,params={}){
 const r=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op,...params}),signal:AbortSignal.timeout(10000)})
 if(r.status===401)location.reload()
 const v=await r.json();if(v.error)throw Error(v.error);return v
}
const platforms={microsoft:'Teams 法人',personal:'Teams 個人',gmail:'Google 個人',google:'Google Workspace',works:'LINE WORKS',line:'LINE 個人'}
const endpoints={microsoft:['teams.microsoft.com','teams.cloud.microsoft'],personal:['teams.live.com','teams.microsoft.com','teams.microsoft.us'],google:['chat.google.com','mail.google.com'],gmail:['chat.google.com','mail.google.com'],works:['works.do','talk.worksmobile.com','line-works.com','talk.line-works.com'],line:['line.me','lin.ee']}
function contactType(p,val){
 if(!Object.hasOwn(platforms,p)||typeof val!=='string'||val.length>512)return ''
 if(!['works','line'].includes(p)&&/^[^\s@:/?#]+@[^\s@/:?#]+\.[^\s@/:?#]+$/.test(val))return 'email'
 try{let u=new URL(val);if(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&endpoints[p].includes(u.hostname)&&u.pathname.length>1)return 'link'}catch{}
 return ''
}

function providerButtons(){return Object.entries(platforms).filter(([p])=>config.enabled.includes(p)).map(([p,n])=>'<button type=button class=wide onclick="external(\''+p+'\',false)">'+n+' でログイン</button>').join('')}
function openConnections(){
 const x=me(),active=x.channel||''
 modal('連携とチャット','<p>自分への連絡に使ってほしいサービスを選択します。連絡先を登録するだけでも使えます。</p><label>優先チャット<select id=preferred><option value="">オフィス内のみ</option>'+Object.entries(platforms).map(([p,n])=>'<option value="'+p+'" '+(active===p?'selected':'')+'>'+n+'</option>').join('')+'</select></label><small>選択した宛先はオフィスのメンバーが利用できます。個人用のリンクは公開範囲に注意してください。</small><button class="wide primary" id=commitContacts onclick="storeContacts()">連絡先と優先チャットを保存</button><div id=connectCards></div><h3>在席設定</h3><p>同期元　'+esc(platforms[data.source]||'オフィス接続状態')+'</p><p>画面上部の「仕事中・休憩・退勤」で上書きし、「自動」で解除できます。</p>'+(data.source?'<button class=wide onclick="action(\'stop\')">在席同期を停止</button>':'')+'<button class=wide onclick="logout()">ログアウト</button>')
 function card(p){
 let linked=data.links.includes(p),ready=config.enabled.includes(p),canSync=!['line','personal'].includes(p),hint=data.suggest?.[p]||'',isGoogle=['google','gmail'].includes(p)
 const btn=(title,method)=>'<button class=wide onclick="connectService(\''+p+'\',\''+method+'\')">'+title+'</button>'
 return '<details '+(active===p?'open':'')+' id="card-'+p+'"><summary>'+platforms[p]+'　<small>'+(data.source===p?'在席同期中':linked?'連携済み':ready?'接続可':'手動登録')+'</small></summary><small>'+({microsoft:'組織のサインイン用メールアドレスまたはTeamsチャットURL',personal:'Teams 個人のメールアドレスまたは共有リンク。参加リンクはグループに移動します。',google:'Google Chat のメールアドレスまたは共有可能なチャットURL',gmail:'Google Chat のメールアドレスまたは共有可能なチャットURL',works:'外部トーク招待URL（works.do など）。在席はプロフィールの有効なステータスのみ。',line:'LINEの友だち追加リンク（line.me、lin.ee）。開いた後に友だち追加やトーク操作が必要です。'})[p]+'</small><input class=wide id="address-'+p+'" maxlength=512 placeholder="連絡先を入力" value="'+esc(x.contacts?.[p])+'">'+(hint?'<button class=wide onclick="useHint(\''+p+'\')">取得した宛先を入力</button>':'')+(ready?btn(linked?'アカウント再連携':'本人アカウントと連携','link')+(canSync?btn('在席の自動取得を開始','sync'):'')+(isGoogle?btn('Google Chat の個別会話作成を許可','dm'):''):'<p>自動連携には管理者のアプリ設定が必要です。</p>')+(!canSync?'<p>在席は手動設定です。</p>':'')+(linked?btn('アカウント連携を解除','remove'):'')+'</details>'
 }
 $('connectCards').innerHTML=Object.keys(platforms).map(card).join('')
 $('preferred').onchange=()=>{if($('preferred').value)$('card-'+$('preferred').value).open=true}
}
function useHint(p){$('address-'+p).value=data.suggest[p];$('address-'+p).focus()}
async function storeContacts(){
 let channel=$('preferred').value,values={}
 for(let p in platforms){let v=$('address-'+p).value.trim();if((v&&!contactType(p,v))||(!v&&channel===p)){$('card-'+p).open=true;$('address-'+p).focus();alert(platforms[p]+' の連絡先を確認してください');return}values[p]=v}
 if(await action('contacts',{channel,values},false)){box.close();toast('連絡方法を保存しました')}
}
async function connectService(provider,method){
 if(!confirm((method==='sync'?'在席を自動に戻します。':'')+'未保存の入力は破棄されます。'+(method==='remove'?'この連携を解除しますか？ 手動の連絡先は別途削除してください。':'本人アカウントで認証しますか？')))return
 if(method==='remove')return action('unlink',{provider})
 try{location.href=(await api('oauth',{provider,sync:method==='sync',dm:method==='dm'})).url}catch(e){alert(e.message)}
}
function externalButton(x){
 let p=x.channel
 return platforms[p]?'<button class="wide primary" onclick="openExternal('+x.id+')">'+platforms[p]+(p==='line'?' で友だち追加・トーク':p==='works'?' でトーク連携':' でチャット')+'</button>':''
}
async function openExternal(id,create=false){
 const p=person(id).channel,n=platforms[p]
 modal(n,'接続先を確認中…')
 try{
 let r=await api('route',{to:id,channel:p,create})
 if(!box.open||!box.textContent.includes('接続先を確認中'))return
 let isG=['gmail','google'].includes(p)
 modal(n,'<p>'+esc(person(id).name)+' さんの指定先</p>'+(r.email?'<input id=copyAddress class=wide readonly value="'+esc(r.email)+'"><button class=wide onclick="copyTarget()">アドレスをコピー</button>'+(isG&&data.dmReady&&!create?'<button class=wide onclick="openExternal('+id+',true)">Google Chat の1対1の会話を作成・取得</button>':'')+'<small>'+(create?'会話を直接開けませんでした。':'')+'アドレスをコピーし、サービス内で検索してください。</small>':'<small>招待や参加の確認が出る場合があります。送信前に宛先を確認してください。</small>')+'<a class=launch href="'+esc(r.url)+'" target="_blank" rel="noopener noreferrer">'+n+' を開く ↗</a><button class=wide onclick="chat('+id+')">オフィス内で連絡</button>')
 }catch(e){modal('接続エラー',esc(e.message))}
}
async function copyTarget(){let f=$('copyAddress');f.select();try{await navigator.clipboard.writeText(f.value);f.insertAdjacentHTML('afterend','<small>コピーしました</small>')}catch{alert('選択されたアドレスをコピーしてください')}}


const adminPage=new URLSearchParams(location.search).get('admin')==='1'
function gate(reg){
 document.body.classList.add('locked')
 $('gate').innerHTML='<section class=signin><div class=cover></div><article><strong>🏙️　ドットオフィス</strong><h2>'+(config.first?'最初のオフィスを作る':reg?'招待で参加':'おかえりなさい')+'</h2><p>'+(config.first?'最初のアカウントがマスターになります。':reg?'管理者から受け取ったコードを入力してください。':'登録したアカウントでログインしてください。')+'</p><form id=auth>'+(reg?label('氏名（フルネーム）','nameInput','',120)+(config.first?'':label('招待コード','code','')):'')+'<label>メールアドレス<input type=email id=email required autocomplete=username></label><label>パスワード<input type=password id=pwd minlength=10 placeholder="10文字以上" required autocomplete='+(reg?'new-password':'current-password')+'></label><p id=err></p><button class="wide primary">'+(reg?'登録して入室':'ログイン')+'</button></form>'+(!config.first?'<button class=wide onclick="gate('+!reg+')">'+(reg?'ログインに戻る':'招待コードで新規登録')+'</button>':'')+(!reg?providerButtons():'')+'<a href="http://127.0.0.1:5196/" target="_blank" rel="noopener">'+(config.local?'従来のサンプルデモを開く':'')+'</a></article></section>'
 const article=$('gate').querySelector('article')
 if(adminPage&&!config.first){
   document.title='管理者ログイン | ドットオフィス'
   article.querySelector('h2').textContent='管理者ログイン'
   article.querySelector('p').textContent='マスターまたは管理者のアカウントでログインしてください。'
   article.querySelectorAll(':scope > button,:scope > a').forEach(el=>el.remove())
   $('auth').querySelector('button').textContent='管理画面へ'
   article.insertAdjacentHTML('beforeend','<a href="/">社員ログインへ戻る</a>')
 }else if(!reg)article.insertAdjacentHTML('beforeend','<a href="/?admin=1">管理者ログイン</a>')
 $('auth').onsubmit=async e=>{e.preventDefault();try{await api(reg?'register':'login',{email:$('email').value,password:$('pwd').value,name:$('nameInput')?.value,code:$('code')?.value});location.reload()}catch(e){$('err').textContent=e.message}}
}
async function start(){
 config=await api('init');uid=config.uid
 if(uid===null)return gate(config.first)
 if(adminPage&&!['master','admin'].includes(config.role)){
  $('gate').innerHTML='<section class=signin><div class=cover></div><article><h2>管理者権限が必要です</h2><p>現在のアカウントは一般社員です。</p><a href="/">オフィスへ戻る</a><button class=wide onclick="logout()">ログアウトして管理者で入り直す</button></article></section>';return
 }
 await update();document.body.classList.remove('locked');if(canManage()&&adminPage){document.title='オフィス管理 | ドットオフィス';admin()}
 setInterval(()=>{if(!inFlight)update().catch(()=>$('live').textContent='接続を再試行中')},2000)
}
async function update(op='state',params={}){
 const seq=++inFlight
 try{
 let result=await api(op,params);if(op==='state'&&inFlight>1)return
 if(result.uid!==uid)return location.reload()
 $('live').textContent='● 接続中　'+(platforms[result.source]||'オフィス在席')
 let next=JSON.stringify(result)
 if(next===raw&&op==='state')return
 const prevRole=data&&me()?.role;raw=next;data=result;syncRoleUI();if(prevRole&&me().role!==prevRole){if(!canManage())box.close();notice('権限が「'+roleLabels[me().role]+'」に変更されました。')};groups.splice(0,groups.length,...data.names)
 if(g===-2){g=me().g;pick=uid}
 render()
 let messages=data.messages.filter(m=>m.dst===uid)
 if(lastId!==-1)for(let m of messages.filter(m=>m.id>lastId)){
 if(focused(me()))continue; if(m.kind==='poke'&&!box.open&&Date.now()-m.t<60000)modal('肩ポン','<h3>'+esc(person(m.src).name)+' さん</h3>少しお話できますか？<div class=row>'+['はい','5分後','後で'].map((v,i)=>'<button onclick="answer('+m.src+','+i+')">'+v+'</button>').join('')+'</div>')
 else if(!box.open)toast(person(m.src).name+' さんから新着')
 }
 lastId=messages.at(-1)?.id||0
 $('inbox').textContent='受信箱'+(lastId>Number(localStorage.getItem('dotRead'+uid)||0)?' ●':'')
 if(box.open&&$('thread'))historyView()
 }finally{inFlight--}
}
async function action(op,params={},close=true){
 try{if(close)box.close();await update(op,params);return true}
 catch(e){alert(e.message);raw='';await update();return false}
}
function save(manage=false){
 let params=manage?{rev:data.rev,value:{names:groups,themes:data.themes,posts:data.posts,people:data.people.map(({name,g,seat})=>({name,g,seat}))}}:{value:me()}
 return action(manage?'manage':'profile',params)
}
async function invite(){
 try{let {code}=await api('invite',{g:+$('ag').value});modal('招待コード','<p>1人用・24時間有効（サーバー再起動で失効）</p><input class=wide readonly onclick="this.select()" value="'+code+'"><p>参加する人にこのコードとオフィスのURLをお知らせください。別ブラウザでも試せます。</p>')}
 catch(e){alert(e.message)}
}
async function logout(){await api('logout');location.reload()}
function message(m){return '<div class="quote '+(m.src===uid?'mine':'')+'"><small>'+esc(person(m.src).name)+' ・ '+new Date(m.t).toLocaleString('ja-JP')+'</small><br>'+(m.kind==='note'?'📌 ':'')+esc(m.body)+'</div>'}
function inbox(){localStorage.setItem('dotRead'+uid,lastId);$('inbox').textContent='受信箱';modal('受信箱',data.messages.filter(m=>m.dst===uid).reverse().map(m=>'<button class="wide mail" onclick="chat('+m.src+')">'+message(m)+'</button>').join('')||'まだ届いたメッセージはありません')}
function chat(i){chatId=i;modal('個別チャット','<b>'+esc(person(i).name)+'</b><div id=thread></div><textarea id=msg rows=3 maxlength=500 placeholder="メッセージを入力"></textarea><div class=row><button onclick="sendText(1)">📌 伝言を残す</button><button class=primary onclick="sendText(0)">送信</button></div>');historyView();$('msg').focus()}
function historyView(){let t=$('thread');t.innerHTML=data.messages.filter(m=>m.src===chatId||m.dst===chatId).map(message).join('');t.scrollTop=t.scrollHeight}
async function sendText(note){let text=$('msg').value.trim();if(text&&await action('send',{to:chatId,kind:note?'note':'chat',text},false)&&$('msg'))$('msg').value=''}
function answer(to,i){action('send',{to,kind:'reply',text:['はい','5分後','後で'][i]})}
async function ping(w){if(await action('send',{to:pick,kind:w?'wave':'poke',text:w?'👋 手を振りました':'少しお話できますか？'}))toast(w?'手を振りました':'肩ポンを送りました')}
start().catch(e=>{$('gate').textContent='接続エラー　'+e.message})



