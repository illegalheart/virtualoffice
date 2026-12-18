// Stable catalog IDs are stored in personal layouts. Append new items to the end.
const tabletopArt=(()=>{
 const names=['モンステラ','サボテン','チューリップ','松の盆栽','コーヒー','抹茶ラテ','クリームソーダ','プリン','白ねこ','柴犬','ロボット','アヒル','山と湖','夕暮れの海','春の桜','ハート','洋書','置き時計','ライト','ペン立て','モニター','ノートPC','キーボード','ラジオ']
 const groups=['植物','カフェ','フィギュア','写真立て','文具・雑貨','デジタル']
 names.push('ひまわり', 'ラベンダー', 'ミカンの木', 'テラリウム', 'ティーポット', 'タピオカ', 'オレンジジュース', 'スープ', 'うさぎ', 'くま', 'カエル', 'ペンギン', '夜景', '森の小道', '富士山', '虹', '卓上カレンダー', '手帳', 'ラブレター', '電卓', 'ヘッドホン', 'スマホ', 'レトロテレビ', 'スピーカー', '苺ショート', 'ドーナツ', 'パンケーキ', 'マカロン', 'アイス', 'チョコケーキ', 'カップケーキ', 'ソーダゼリー', 'だるま', '扇子', '海鮮丼', '三色団子', 'おにぎり', '門松', '提灯', 'ひな人形', '金魚鉢', 'クジラ', 'タコ', 'ヒトデ', 'クラゲ', 'ウミガメ', '灯台', 'ヨット', 'レコード', 'カセット', 'マイク', 'ギター', 'ピアノ', 'ドラム', 'ラジカセ', '音符', 'ロケット', '土星', '宇宙飛行士', 'UFO', '地球', '星のドーム', '望遠鏡', '月', '雪だるま', 'ツリー', 'カボチャ', 'ギフト', '桜の木', 'キャンドル', 'トロフィー', '鏡餅')
 groups.push('スイーツ','和の小物','海','音楽','宇宙','季節・お祝い')
 names.push('フィルムカメラ','カフェレーサー','スポーツカー','ナイト','歯車時計','飛行機模型','ウッドヘッドホン','ゲーミングPC','タイプライター','真空管アンプ','エジソン電球','万年筆スタンド','ディフューザー','香水瓶','北欧の花瓶','プリーツランプ','砂時計','多肉のテラリウム','パンパスグラス','ガラスランプ','バラのドーム','石膏像','真鍮のオブジェ','帆船模型')
 groups.push('ガレージ','ヴィンテージ','インテリア')
 const category=id=>id<24?Math.floor(id/4):id<48?Math.floor((id-24)/4):6+Math.floor((id-48)/8)
 const woods=[
  ['オーク','#ebb17a','#f4be87','#ffda9c','#db925e','#9b5240','#603744'],
  ['ウォールナット','#955a48','#a66650','#bc805a','#854b40','#65353a','#41273a'],
  ['ホワイト','#f2e6d4','#fff4df','#fffdf3','#e4cfbd','#c69f89','#83636a'],
  ['ブルーグレー','#7393ae','#83a1b9','#a7c4d3','#67819e','#465976','#2a385a']]
 // Region = atlas x/y/width/height, original layout width/height.
 // Preserve the logical footprint so existing positions and stacking do not change.
 const regions=/*DESK_REGIONS*/[]
 let cache,pending
 async function load(retry){
  const response=await fetch('/desktop-atlas?v=DESK_HASH',{cache:retry?'reload':'default'})
  if(!response.ok)throw Error('小物の読み込みに失敗しました。もう一度開いてください')
  const sheet=new Image()
  sheet.src=await response.text()
  await sheet.decode()
  if(regions.some(([x,y,w,h])=>x+w>sheet.naturalWidth||y+h>sheet.naturalHeight))throw Error('小物画像の更新が必要です')
  const icons=[]
  for(const [x,y,w,h,layoutW,layoutH] of regions){
   const c=document.createElement('canvas')
   c.width=w;c.height=h
   c.layoutW=layoutW;c.layoutH=layoutH
   c.getContext('2d').drawImage(sheet,x,y,w,h,0,0,w,h)
   icons.push(c)
  }
  cache=icons
  return icons
 }
 function images(retry=false){
  if(retry)cache=null
  if(cache)return cache
  return pending??=load(retry).finally(()=>{pending=null})
 }
 return {names,woods,groups,category,images}
})()
