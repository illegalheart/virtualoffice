#!/usr/bin/env python3
"""Cloudflare と Node.js 向けに共通アプリをビルドする。Node.js 版は build.py --node。

- source/team/{index.html,app.js,style.css} を worker/main.js に埋め込む
- app.js へ最小パッチ3点 (セットアップコード欄 / 文言) を当て、各1回だけ
  置換できたことを検証する (元ファイルは変更しない)
- セットアップコードは setup-code.txt に生成・保持し、SHA-256 ハッシュだけ埋め込む
- dist/metadata.json は KV namespace id を引数で受け取る
使い方: python3 build.py <kv_namespace_id>
"""
import base64
import hashlib
import json
import os
import re
import secrets
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
# ローカル作業場では source/team、リポジトリでは ../team に元ソースがある
TEAM = next(d for d in (os.path.join(ROOT, "source", "team"),
                        os.path.join(ROOT, "..", "team")) if os.path.isdir(d))

PATCHES = [
    ("function searchPeople(){modal('名前で検索',",
     "function searchPeople(focusSearch=true){modal(focusSearch?'名前で検索':'メンバー',"),
    ("findPeople();$('query').focus()", "findPeople();if(focusSearch)$('query').focus()"),
    # 最初のマスター登録でもコード欄を出す (招待コード欄を流用)
    ("(config.first?'':label('招待コード','code',''))",
     "label(config.first?'セットアップコード':'招待コード','code','')"),
    ("'最初のアカウントがマスターになります。'",
     "'最初のアカウントがマスターになります。セットアップコードを入力してください。'"),
    # 招待コードは DO の SQLite 保存になり再起動で失効しない
    ("1人用・24時間有効（サーバー再起動で失効）", "1人用・24時間有効"),
    # --- WebSocket化: 2秒ポーリングを廃止し、サーバーからのプッシュで更新 ---
    (" setInterval(()=>{if(!inFlight)update().catch(()=>$('live').textContent='接続を再試行中')},2000)",
     " connectLive()"),
    # update() の描画部分を applyResult() に切り出し、プッシュ受信でも共用する
    ("""async function update(op='state',params={}){
 const seq=++inFlight
 try{
 let result=await api(op,params);if(op==='state'&&inFlight>1)return
""",
     """async function update(op='state',params={}){
 const seq=++inFlight
 try{
 let result=await api(op,params);if(op==='state'&&inFlight>1)return
 applyResult(result,op)
 }finally{inFlight--}
}
function applyResult(result,op='state'){
"""),
    (""" if(box.open&&$('thread'))historyView()
 }finally{inFlight--}
}
""",
     """ if(box.open&&$('thread'))historyView()
}
"""),
    # connectLive 本体を start() の前に注入 (切断時は指数バックオフで再接続、
    # 保険として60秒に1回だけポーリング同期)
    ("async function start(){",
     """let liveSocket,liveRetry=1000
function connectLive(){
 try{liveSocket=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/ws?compact=1')}catch{setTimeout(connectLive,liveRetry);return}
 liveSocket.onopen=()=>{liveRetry=1000}
 liveSocket.onmessage=e=>{try{let m=JSON.parse(e.data);if(m.type==='state')applyResult(m.state);else if(m.type==='presence')applyPresence(m)}catch{}}
 liveSocket.onclose=()=>{$('live').textContent='接続を再試行中';setTimeout(connectLive,liveRetry);liveRetry=Math.min(liveRetry*2,30000)}
 liveSocket.onerror=()=>{try{liveSocket.close()}catch{}}
}
setInterval(()=>{if(liveSocket&&liveSocket.readyState===1)liveSocket.send('ping')},60000)
setInterval(()=>{if(!liveSocket||liveSocket.readyState!==1)update().catch(()=>{})},60000)
async function start(){"""),
    # --- メッセージ編集・削除 (編集済み/削除済みが分かる表示) ---
    ("function message(m){return '<div class=\"quote '+(m.src===uid?'mine':'')+'\"><small>'+esc(person(m.src).name)+' ・ '+new Date(m.t).toLocaleString('ja-JP')+'</small><br>'+(m.kind==='note'?'📌 ':'')+esc(m.body)+'</div>'}",
     """function msgMeta(m){return !m.deleted&&m.edited?' <span title="'+new Date(m.edited).toLocaleString('ja-JP')+'に編集">（編集済み）</span>':''}
function msgBody(m){if(!m.deleted&&stickerItems.has(m.body))return stickerMarkup(m.body);if(!m.deleted&&m.kind?.startsWith('image:'))return '<button onclick="opRun(()=>showBoardImage('+m.id+'))">📋 ボード画像を開く</button>';return m.deleted?'<span style="color:#8a94a6;font-style:italic">このメッセージは削除されました</span>':'<span class=chatBody>'+esc(m.body)+'</span>'}
function msgActions(kind,m){if(!m.deleted&&m.src===uid&&stickerItems.has(m.body))return '<div style="text-align:right"><button type=button onclick="deleteMsg(&quot;'+kind+'&quot;,'+m.id+')">削除</button></div>';if(!m.deleted&&m.src===uid&&(m.kind==='forward'||m.kind?.startsWith('image:')))return '<button onclick="deleteMsg(&quot;dm&quot;,'+m.id+')">削除</button>';return m.src===uid&&!m.deleted?'<div style="text-align:right"><button type=button style="padding:5px 12px;font-size:13px" onclick="editMsg(\\''+kind+'\\','+m.id+')">編集</button> <button style="padding:2px 10px;font-size:12px" onclick="deleteMsg(\\''+kind+'\\','+m.id+')">削除</button></div>':''}
async function deleteMsg(kind,id){if(!confirm('このメッセージを削除しますか？\\n削除したことは相手にも表示されます。'))return;await action(kind==='group'?'deleteGroup':'deleteMessage',{id},false)}
function message(m,actions){return '<div class="quote '+(m.src===uid?'mine':'')+'"><small>'+esc(person(m.src).name)+' ・ '+new Date(m.t).toLocaleString('ja-JP')+msgMeta(m)+'</small><br>'+(m.kind==='note'&&!m.deleted?'📌 ':'')+msgBody(m)+(actions?msgActions('dm',m):'')+'</div>'}"""),
    ("t.innerHTML=data.messages.filter(m=>m.src===chatId||m.dst===chatId).map(message).join('')",
     "t.innerHTML=data.messages.filter(m=>m.src===chatId||m.dst===chatId).map(m=>message(m,true)).join('')"),
    # グループチャット表示にも編集/削除とマーカーを反映
    ("feed.innerHTML=items.map(m=>'<div class=\"quote '+(m.src===uid?'mine':'')+'\"><small>'+esc(person(m.src)?.name||'メンバー')+'　'+new Date(m.t).toLocaleString('ja-JP')+'</small><br>'+esc(m.body)+'</div>').join('')||'<p>まだ投稿はありません。</p>'",
     "feed.innerHTML=items.map(m=>'<div class=\"quote '+(m.src===uid?'mine':'')+'\"><small>'+esc(person(m.src)?.name||'メンバー')+'　'+new Date(m.t).toLocaleString('ja-JP')+msgMeta(m)+'</small><br>'+msgBody(m)+msgActions('group',m)+'</div>').join('')||'<p>まだ投稿はありません。</p>'"),
    # 編集・削除でもフィードを再描画する (最終IDだけでなく編集/削除状態も署名に含める)
    (" if(feed.dataset.last!==String(last)){",
     " const sig=items.map(m=>m.id+':'+(m.edited||0)+':'+(m.deleted||0)).join(',');if(feed.dataset.last!==sig){"),
    (" feed.dataset.last=last", " feed.dataset.last=sig"),
    # --- 大型オフィス(40席・会議10・休憩4) + 場所の全員表示 ---
    ('\'<button class=card onclick="g=\'+i+\';pick=-1;render()"><img src="\'+data.themes[i]+\'.png">\'',
     '\'<button class=card onclick="g=\'+i+\';pick=-1;render()"><img src="\'+(data.sizes&&data.sizes[i]===4?\'2\':data.themes[i])+\'.png">\''),
    (' let a=members(),sel=person(pick),theme=data.themes[g],pos={},meet=0,rest=0,html=\'\'\n const seat=i=>i<3?[20+i*14,55]:i<6?[14+(i-3)*14,75]:[8+(i-6)*13,95]\n for(let n=0;n<10;n++)if(!a.some(y=>y.seat===n)){\n let [u,v]=seat(n)\n html+=\'<canvas class=desk width=48 height=26 style="left:\'+u+\'%;top:\'+(v+2)+\'%;z-index:\'+(v+1)+\'"></canvas>\'\n if(g===me().g)html+=\'<button class=vacant style="left:\'+u+\'%;top:\'+(v-3)+\'%;z-index:\'+(v+2)+\'" onclick="moveSeat(\'+n+\')">＋ 空席 \'+(n+1)+\'</button>\'\n }\n for(let x of a){\n let [u,v]=seat(x.seat)\n html+=\'<canvas class=desk width=48 height=26 style="left:\'+u+\'%;top:\'+(v+2)+\'%;z-index:\'+(v+1)+\'"></canvas>\'\n if(!visible(x))continue\n v-=3.6\n let s=st(x),m=[2,6].includes(s),l=[3,7].includes(s),i=m?meet++:l?rest++:0\n if(m||l){if(i>=4&&pick!==x.id)continue\n ;[u,v]=m?[64+theme*4+(i%2)*18,38+Math.floor(i%4/2)*14]:[64+theme*4+i%2*15,80+Math.floor(i%4/2)*14]}\n pos[x.id]=[u,v]\n let name=display(x);if(a.filter(y=>norm(display(y))===norm(name)).length>1)name=(x.nick||x.name)+\' · \'+(x.seat+1)\n html+=\'<button title="\'+esc(x.name)+\'" class="person \'+(x.id===pick?\'active\':\'\')+\'" id="p\'+x.id+\'" onclick="go(\'+x.id+\')" style="left:\'+u+\'%;top:\'+v+\'%;z-index:\'+Math.round(v)+\'">\'+sprite(x)+\'<span class=bubble><b>\'+esc(name)+\'</b>\'+status(x)+([\'出張中\',\'外出中\'].includes(x.place)?\'<small class=away>\'+esc(x.place)+\'</small>\':\'\')+(x.note&&i<2?\'<small>\'+esc(x.note)+\'</small>\':\'\')+\'</span></button>\'\n }\n room.innerHTML=\'<div id=stage style="background-image:url(\'+theme+\'.png)">\'+html+\'</div>\'',
     ' let a=members(),sel=person(pick),theme=data.themes[g],pos={},html=\'\'\n const large=data.sizes&&data.sizes[g]===4,cap=large?40:10\n const seatPos=i=>large?[5+(i%8)*6.8,60+Math.floor(i/8)*9]:(i<3?[20+i*14,55]:i<6?[14+(i-3)*14,75]:[8+(i-6)*13,95])\n const zones=large?Array.from({length:10},(_,i)=>({id:\'m\'+i,label:\'ミーティング\'+(i+1),u:3+(i%5)*19.4,v:30+Math.floor(i/5)*13.5,w:18,h:12.5,kind:\'m\'})).concat(Array.from({length:4},(_,i)=>({id:\'r\'+i,label:\'休憩\'+(i+1),u:63+(i%2)*18.5,v:58+Math.floor(i/2)*21,w:17,h:20,kind:\'r\'}))):[{id:\'m0\',label:\'会議エリア\',u:58,v:27,w:40,h:30,kind:\'m\'},{id:\'r0\',label:\'休憩エリア\',u:58,v:70,w:40,h:28,kind:\'r\'}]\n const inSpot={}\n for(let x of a){if(!visible(x))continue;let sp=spotOf(x);if(sp)(inSpot[sp]=inSpot[sp]||[]).push(x)}\n for(let z of zones){\n  let list=inSpot[z.id]||[]\n  html+=\'<button onclick="openSpot(\\\'\'+z.id+\'\\\')" title="\'+z.label+\'（\'+list.length+\'人）" style="position:absolute;left:\'+z.u+\'%;top:\'+z.v+\'%;width:\'+z.w+\'%;height:\'+z.h+\'%;z-index:1;background:rgba(255,255,255,.16);border:2px dashed \'+(z.kind===\'m\'?\'rgba(145,81,234,.55)\':\'rgba(255,143,0,.65)\')+\';border-radius:12px;padding:2px 6px;text-align:left;font-size:12px;font-weight:700;color:#173665">\'+z.label+(list.length?\'\u3000\'+list.length+\'人\':\'\')+\'</button>\'\n  if(list.length>4)html+=\'<button onclick="openSpot(\\\'\'+z.id+\'\\\')" title="全員を見る" style="position:absolute;left:\'+(z.u+z.w-4.5)+\'%;top:\'+(z.v+0.8)+\'%;z-index:400;background:#173665;color:white;border-radius:999px;padding:2px 9px;font-size:12px">+\'+(list.length-4)+\'</button>\'\n }\n for(let n=0;n<cap;n++)if(!a.some(y=>y.seat===n)){\n  let [u,v]=seatPos(n)\n  html+=\'<canvas class=desk width=48 height=26 style="left:\'+u+\'%;top:\'+(v+2)+\'%;z-index:\'+(v+1)+\'"></canvas>\'\n  if(g===me().g)html+=\'<button class=vacant style="left:\'+u+\'%;top:\'+(v-3)+\'%;z-index:\'+(v+2)+(large?\';font-size:10px;padding:1px 4px\':\'\')+\'" onclick="moveSeat(\'+n+\')">\'+(large?\'＋\':\'＋ 空席 \'+(n+1))+\'</button>\'\n }\n for(let x of a){\n  let [u,v]=seatPos(x.seat)\n  html+=\'<canvas class=desk width=48 height=26 style="left:\'+u+\'%;top:\'+(v+2)+\'%;z-index:\'+(v+1)+\'"></canvas>\'\n  if(!visible(x))continue\n  v-=3.6\n  let sp=spotOf(x),idx=0\n  if(sp){\n   let list=inSpot[sp]||[];idx=list.indexOf(x)\n   if(idx>=4&&pick!==x.id)continue\n   let z=zones.find(z=>z.id===sp)\n   if(z){if(large){u=z.u+z.w*(0.27+(idx%2)*0.46);v=z.v+z.h*(0.66+Math.floor(idx/2)*0.32)}else{[u,v]=z.kind===\'m\'?[64+theme*4+(idx%2)*18,38+Math.floor(idx%4/2)*14]:[64+theme*4+idx%2*15,80+Math.floor(idx%4/2)*14]}}\n  }\n  pos[x.id]=[u,v]\n  let name=display(x);if(a.filter(y=>norm(display(y))===norm(name)).length>1)name=(x.nick||x.name)+\' · \'+(x.seat+1)\n  html+=\'<button title="\'+esc(x.name)+\'" class="person \'+(x.id===pick?\'active\':\'\')+\'" id="p\'+x.id+\'" onclick="go(\'+x.id+\')" style="left:\'+u+\'%;top:\'+v+\'%;z-index:\'+Math.round(v)+(large?\';width:4.6%\':\'\')+\'">\'+sprite(x)+\'<span class=bubble><b>\'+esc(name)+\'</b>\'+status(x)+([\'出張中\',\'外出中\'].includes(x.place)?\'<small class=away>\'+esc(x.place)+\'</small>\':\'\')+(x.note&&idx<2?\'<small>\'+esc(x.note)+\'</small>\':\'\')+\'</span></button>\'\n }\n room.innerHTML=large?\'<div style="overflow:auto"><div id=stage style="width:150%;min-width:900px;aspect-ratio:2/1;background-image:url(2.png)">\'+html+\'</div></div>\':\'<div id=stage style="background-image:url(\'+theme+\'.png)">\'+html+\'</div>\' '),
    ('function setMode(i){me().mode=i;',
     'function spotOf(x){return x.spot||([2,6].includes(st(x))?\'m0\':[3,7].includes(st(x))?\'r0\':\'\')}\nfunction spotLabel(sp){let large=data.sizes&&data.sizes[g]===4;return sp[0]===\'m\'?(large?\'ミーティング\'+(+sp.slice(1)+1):\'会議エリア\'):(large?\'休憩\'+(+sp.slice(1)+1):\'休憩エリア\')}\nfunction openSpot(sp){\n let list=data.people.filter(x=>x.g===g&&visible(x)&&spotOf(x)===sp)\n let mine=g===me().g,joined=mine&&spotOf(me())===sp\n modal(spotLabel(sp)+\'（\'+list.length+\'人）\',(list.length?\'<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:10px">\'+list.map(x=>\'<button class=card onclick="box.close();go(\'+x.id+\')">\'+sprite(x)+\'<br><b>\'+esc(display(x))+\'</b><br><small>\'+status(x)+\'</small></button>\').join(\'\')+\'</div>\':\'<p>まだ誰もいません。</p>\')+(mine?(joined?\'<button class="wide primary" onclick="leaveSpot()">この場所を出る</button>\':\'<button class="wide primary" onclick="joinSpot(\\\'\'+sp+\'\\\')">この場所に入る</button>\'):\'\'))\n}\nfunction joinSpot(sp){me().spot=sp;me().mode=sp[0]===\'m\'?2:3;me().day=new Date().toDateString();box.close();save()}\nfunction leaveSpot(){me().spot=\'\';me().mode=-1;me().day=new Date().toDateString();box.close();save()}\nfunction setMode(i){me().spot=\'\';me().mode=i;'),
    ('+select(\'内装テーマ\',\'theme\',[\'都会風\',\'北欧風\'],data.themes[i])+\'<button class=wide onclick="applyGroup()">',
     '+select(\'内装テーマ\',\'theme\',[\'都会風\',\'北欧風\'],data.themes[i])+select(\'オフィスサイズ\',\'gsize\',[\'通常（10席）\',\'大型（40席・会議10か所・休憩4か所）\'],data.sizes&&data.sizes[i]===4?1:0)+\'<button class=wide onclick="applyGroup()">'),
    ("data.themes[i]=+$('theme').value;g=i;",
     "data.themes[i]=+$('theme').value;data.sizes=data.sizes||groups.map(()=>1);data.sizes[i]=+$('gsize').value?4:1;g=i;"),
    ('{names:groups,themes:data.themes,posts:data.posts,people:data.people.map(({name,g,seat})=>({name,g,seat}))}',
     '{names:groups,themes:data.themes,sizes:data.sizes||groups.map(()=>1),posts:data.posts,people:data.people.map(({name,g,seat})=>({name,g,seat}))}'),
    ("form.innerHTML=label('新しいグループ名（20文字以内）','newName','',20)+select('内装テーマ','newTheme',['都会風','北欧風'],0)",
     "form.innerHTML=label('新しいグループ名（20文字以内）','newName','',20)+select('内装テーマ','newTheme',['都会風','北欧風'],0)+select('オフィスサイズ','newSize',['通常（10席）','大型（40席・会議10か所・休憩4か所）'],0)"),
    ('const names=[...groups,n],themes=[...data.themes,theme]',
     "const names=[...groups,n],themes=[...data.themes,theme],sizes=[...(data.sizes||groups.map(()=>1)),+$('newSize').value?4:1]"),
    ("await update('manage',{rev:data.rev,value:{names,themes,posts:data.posts,people}})",
     "await update('manage',{rev:data.rev,value:{names,themes,sizes,posts:data.posts,people}})"),
    ("select('座席（使用中なら交換）','seat',Array.from({length:10},(_,i)=>'席 '+(i+1)),x.seat)",
     "select('座席（使用中なら交換）','seat',Array.from({length:data.sizes&&data.sizes[x.g]===4?40:10},(_,i)=>'席 '+(i+1)),x.seat)"),
    ("alert('空席を選んでください。各部屋は最大10人です。')",
     "alert('空席を選んでください。')"),
    # --- 大型オフィス拡大縮小・配置調整 ---
    ('function spotOf(x){',
     "let officeZoom=+localStorage.getItem('dotZoom')||200\nfunction setZoom(z){officeZoom=Math.max(100,Math.min(320,z));localStorage.setItem('dotZoom',officeZoom);render()}\ndocument.head.insertAdjacentHTML('beforeend','<style>#stage.large .desk{width:6%!important}#stage.large .person{width:3.8%!important}#stage.large .bubble{font-size:11px}</style>')\nfunction spotOf(x){"),
    ('const seatPos=i=>large?[5+(i%8)*6.8,60+Math.floor(i/8)*9]',
     'const seatPos=i=>large?[4.5+(i%8)*6.9,58+Math.floor(i/8)*9.5]'),
    ("Array.from({length:10},(_,i)=>({id:'m'+i,label:'ミーティング'+(i+1),u:3+(i%5)*19.4,v:30+Math.floor(i/5)*13.5,w:18,h:12.5,kind:'m'})).concat(Array.from({length:4},(_,i)=>({id:'r'+i,label:'休憩'+(i+1),u:63+(i%2)*18.5,v:58+Math.floor(i/2)*21,w:17,h:20,kind:'r'})))",
     "Array.from({length:10},(_,i)=>({id:'m'+i,label:'ミーティング'+(i+1),u:2.5+(i%5)*19.6,v:26+Math.floor(i/5)*14.5,w:18.4,h:13,kind:'m'})).concat(Array.from({length:4},(_,i)=>({id:'r'+i,label:'休憩'+(i+1),u:64+(i%2)*18,v:57+Math.floor(i/2)*21.5,w:17,h:20,kind:'r'})))"),
    ('room.innerHTML=large?\'<div style="overflow:auto"><div id=stage style="width:150%;min-width:900px;aspect-ratio:2/1;background-image:url(2.png)">\'+html+\'</div></div>\'',
     'room.innerHTML=large?\'<div class=row style="justify-content:flex-end;margin:4px 0"><button onclick="setZoom(officeZoom-40)">－ 縮小</button><button onclick="setZoom(100)">全体表示</button><button onclick="setZoom(officeZoom+40)">＋ 拡大</button></div><div style="overflow:auto;max-height:78vh"><div id=stage class=large style="width:\'+officeZoom+\'%;min-width:\'+(officeZoom>100?900:0)+\'px;aspect-ratio:2/1;background-image:url(2.png)">\'+html+\'</div></div>\''),
    # --- エリア枠・ラベルのデザイン調整 ---
    ('html+=\'<button onclick="openSpot(\\\'\'+z.id+\'\\\')" title="\'+z.label+\'（\'+list.length+\'人）" style="position:absolute;left:\'+z.u+\'%;top:\'+z.v+\'%;width:\'+z.w+\'%;height:\'+z.h+\'%;z-index:1;background:rgba(255,255,255,.16);border:2px dashed \'+(z.kind===\'m\'?\'rgba(145,81,234,.55)\':\'rgba(255,143,0,.65)\')+\';border-radius:12px;padding:2px 6px;text-align:left;font-size:12px;font-weight:700;color:#173665">\'+z.label+(list.length?\'\u3000\'+list.length+\'人\':\'\')+\'</button>\'',
     'let zc=z.kind===\'m\'?\'#9151ea\':\'#ff8f00\'\n  html+=\'<button onclick="openSpot(\\\'\'+z.id+\'\\\')" title="\'+z.label+\'（\'+list.length+\'人）" style="position:absolute;left:\'+z.u+\'%;top:\'+z.v+\'%;width:\'+z.w+\'%;height:\'+z.h+\'%;z-index:1;background:\'+zc+\'14;border:1.5px solid \'+zc+\'59;border-radius:16px;padding:0;overflow:visible"><span style="position:absolute;top:-11px;left:10px;display:inline-flex;align-items:center;gap:5px;background:rgba(255,255,255,.94);border:1px solid \'+zc+\'66;color:#173665;border-radius:999px;padding:2px 10px;font-size:clamp(10px,1.5cqw,13px);font-weight:700;box-shadow:0 2px 6px rgba(23,54,101,.16);white-space:nowrap"><span style="width:7px;height:7px;border-radius:50%;background:\'+zc+\'"></span>\'+z.label+(list.length?\'<span style="background:\'+zc+\';color:white;border-radius:999px;padding:0 7px;font-size:.92em;line-height:1.5">\'+list.length+\'</span>\':\'\')+\'</span></button>\''),    ('style="position:absolute;left:\'+(z.u+z.w-4.5)+\'%;top:\'+(z.v+0.8)+\'%;z-index:400;background:#173665;color:white;border-radius:999px;padding:2px 9px;font-size:12px">+\'+(list.length-4)+\'</button>\'',
     'style="position:absolute;left:\'+(z.u+z.w-4.5)+\'%;top:\'+(z.v+0.8)+\'%;z-index:400;background:#173665;color:white;border-radius:999px;padding:2px 9px;font-size:clamp(10px,1.5cqw,13px);box-shadow:0 2px 6px rgba(23,54,101,.25)">+\'+(list.length-4)+\'</button>\''),    ('#stage.large .bubble{font-size:11px}</style>',
     '#stage.large .bubble{font-size:11px}.vacant{background:rgba(255,255,255,.92)!important;color:#0b725e!important;border:1.5px solid rgba(22,153,124,.55)!important;border-radius:999px;box-shadow:0 2px 6px rgba(11,114,94,.15);font-weight:700}</style>'),
    # --- ステータスのドロップダウン追加 ---
    ('$(\'states\').innerHTML=modes.map(i=>\'<button class="\'+(me().mode===i?\'on\':\'\')+\'" onclick="setMode(\'+i+\')">\'+(statuses[i]||\'自動\')+\'</button>\').join(\'\')',
     '$(\'states\').innerHTML=modes.map(i=>\'<button class="\'+(me().mode===i?\'on\':\'\')+\'" onclick="setMode(\'+i+\')">\'+(statuses[i]||\'自動\')+\'</button>\').join(\'\')+\'<select aria-label="その他のステータス" onchange="if(this.value.length)setMode(+this.value)" style="border:0;background:\'+([0,2,5,6,7].includes(me().mode)?\'#173665\':\'transparent\')+\';color:\'+([0,2,5,6,7].includes(me().mode)?\'white\':\'inherit\')+\';border-radius:999px;padding:8px 6px;font-weight:700;cursor:pointer"><option value="">その他▾</option>\'+[0,2,5,6,7].map(i=>\'<option value="\'+i+\'" \'+(me().mode===i?\'selected\':\'\')+\'>\'+statuses[i]+\'</option>\').join(\'\')+\'</select>\''),
    # --- ユーザー削除 ---
    ('members=()=>data.people.filter(x=>x.g===g)',
     'members=()=>data.people.filter(x=>x.g===g&&!x.deleted)'),    ('rows(me().fav.map(person).filter(Boolean))',
     'rows(me().fav.map(person).filter(x=>x&&!x.deleted))'),    ('rows(data.people.filter(x=>[x.name,x.nick]',
     'rows(data.people.filter(x=>!x.deleted&&[x.name,x.nick]'),    ('let a=data.people.filter(x=>x.g===i);return filter>=0',
     'let a=data.people.filter(x=>x.g===i&&!x.deleted);return filter>=0'),    ("let i=+$('ag').value,a=data.people.filter(x=>x.g===i)",
     "let i=+$('ag').value,a=data.people.filter(x=>x.g===i&&!x.deleted)"),    ('function employee(i){',
     "async function deleteUser(i){let x=person(i);if(!confirm(x.name+' さんを削除しますか？\\nログインできなくなり、元に戻せません。'))return;if(await action('deleteUser',{target:i},false)){toast('ユーザーを削除しました');admin()}}\nfunction employee(i){"),    ('onclick="assignSeat(\'+i+\')">保存</button>\')}',
     'onclick="assignSeat(\'+i+\')">保存</button>\'+(person(i)&&i!==uid?\'<button class="wide" style="color:#bd2535;border-color:#f0c4cb" onclick="deleteUser(\'+i+\')">このユーザーを削除</button><small>ログインできなくなり、席が空きます。過去のメッセージは「（削除済み）」として残ります。</small>\':\'\')+\'\')}'),
    # --- 文字縮小・離席/通話中の挙動 ---
    ('font-size:clamp(10px,1.5cqw,13px);font-weight:700;box-shadow:0 2px 6px rgba(23,54,101,.16)',
     'font-size:clamp(7px,1.5cqw,13px);font-weight:700;box-shadow:0 2px 6px rgba(23,54,101,.16)'),    ('font-size:clamp(10px,1.5cqw,13px);box-shadow:0 2px 6px rgba(23,54,101,.25)',
     'font-size:clamp(7px,1.5cqw,13px);box-shadow:0 2px 6px rgba(23,54,101,.25)'),    ("function spotOf(x){return x.spot||([2,6].includes(st(x))?'m0':[3,7].includes(st(x))?'r0':'')}",
     "function spotOf(x){return x.spot||(st(x)===2?'m0':st(x)===3?'r0':'')}"),    ('visible=x=>![4,8,9].includes(st(x))',
     'visible=x=>![4,7,8,9].includes(st(x))'),
    # --- 新背景に枠・席の位置を合わせる ---
    ('const seatPos=i=>large?[4.5+(i%8)*6.9,58+Math.floor(i/8)*9.5]',
     'const seatPos=i=>large?[4.5+(i%8)*6.1,60+Math.floor(i/8)*9]'),    ("Array.from({length:10},(_,i)=>({id:'m'+i,label:'ミーティング'+(i+1),u:2.5+(i%5)*19.6,v:26+Math.floor(i/5)*14.5,w:18.4,h:13,kind:'m'})).concat(Array.from({length:4},(_,i)=>({id:'r'+i,label:'休憩'+(i+1),u:64+(i%2)*18,v:57+Math.floor(i/2)*21.5,w:17,h:20,kind:'r'})))",
     "Array.from({length:10},(_,i)=>({id:'m'+i,label:'ミーティング'+(i+1),u:6+(i%5)*18,v:20+Math.floor(i/5)*16.5,w:17,h:15,kind:'m'})).concat(Array.from({length:4},(_,i)=>({id:'r'+i,label:'休憩'+(i+1),u:52+(i%2)*22,v:54.5+Math.floor(i/2)*22,w:20,h:20.5,kind:'r'})))"),
    # --- ラベル表示/非表示トグル ---
    ("let officeZoom=+localStorage.getItem('dotZoom')||200",
     "let officeZoom=+localStorage.getItem('dotZoom')||200\nlet labelsOff=localStorage.getItem('dotLabels')==='off'\nfunction toggleLabels(){labelsOff=!labelsOff;localStorage.setItem('dotLabels',labelsOff?'off':'on');render()}"),    ('#stage.large .bubble{font-size:11px}',
     '#stage.large .bubble{font-size:11px}#stage.labels-off .zoneLabel{display:none!important}#stage.labels-off .vacant{font-size:0!important;padding:0!important;width:11px;height:11px;min-width:0;line-height:0;border-radius:50%}'),    ('<span style="position:absolute;top:-11px;left:10px;',
     '<span class=zoneLabel style="position:absolute;top:-11px;left:10px;'),    ('\'<div class=row style="justify-content:flex-end;margin:4px 0"><button onclick="setZoom(officeZoom-40)">－ 縮小</button>',
     '\'<div class=row style="justify-content:flex-end;margin:4px 0"><button onclick="toggleLabels()">\'+(labelsOff?\'ラベル表示\':\'ラベル非表示\')+\'</button><button onclick="setZoom(officeZoom-40)">－ 縮小</button>'),    ('<div id=stage class=large style=',
     '<div id=stage class="large\'+(labelsOff?\' labels-off\':\'\')+\'" style='),    ('\':\'<div id=stage style="background-image:url(\'+theme+\'.png)">\'+html+\'</div>\'',
     '\':\'<div class=row style="justify-content:flex-end;margin:4px 0"><button onclick="toggleLabels()">\'+(labelsOff?\'ラベル表示\':\'ラベル非表示\')+\'</button></div><div id=stage class="\'+(labelsOff?\'labels-off\':\'\')+\'" style="background-image:url(\'+theme+\'.png)">\'+html+\'</div>\''),
    # --- 背景画像のキャッシュ回避 ---
    ('background-image:url(2.png)',
     'background-image:url(2.png?v=20261216b)'),    ("background-image:url('+theme+'.png)",
     "background-image:url('+theme+'.png?v=20261216b)"),
    # --- 全体マップカード背景のキャッシュ回避 ---
    ('<img src="\'+(data.sizes&&data.sizes[i]===4?\'2\':data.themes[i])+\'.png">',
     '<img src="\'+(data.sizes&&data.sizes[i]===4?\'2\':data.themes[i])+\'.png?v=20261216b">'),
    # --- 他チームのエリア・共有エリア ---
    ("$('group').textContent=(groups[g]||'全体マップ')+' ▾'",
     "$('group').textContent=(groups[g]||(g>=100?SHARED[g-100].label:'全体マップ'))+' ▾'"),    ("'</div></div>'\n side.innerHTML=fav()",
     'SHARED.map((sh,i)=>{let n=data.people.filter(x=>!x.deleted&&visible(x)&&spotKey(x)===\'s:\'+sh.id).length;return \'<button class=card onclick="g=\'+(100+i)+\';pick=-1;render()"><img src="shared-\'+sh.id+\'.png?v=front1">\'+sh.label+\'\u3000<small>共有エリア・\'+n+\' 人</small></button>\'}).join(\'\')+\'</div></div>\'\n side.innerHTML=fav()'),    (" let a=members(),sel=person(pick),theme=data.themes[g],pos={},html=''",
     ' if(g>=100){\n  let sh=SHARED[g-100],occ=data.people.filter(x=>!x.deleted&&visible(x)&&spotKey(x)===\'s:\'+sh.id),joined=spotKey(me())===\'s:\'+sh.id,html2=\'\'\n  occ.forEach((x,idx)=>{let u=14+(idx%6)*14.5,v=48+Math.floor(idx/6)*20;html2+=\'<button title="\'+esc(x.name)+\'" class="person \'+(x.id===pick?\'active\':\'\')+\'" onclick="go(\'+x.id+\')" style="left:\'+u+\'%;top:\'+v+\'%;z-index:\'+Math.round(v)+\';width:5%">\'+sprite(x)+\'<span class=bubble><b>\'+esc(display(x))+\'</b>\'+status(x)+\'<small>\'+esc(groups[x.g]||\'\')+\'</small></span></button>\'})\n  room.innerHTML=\'<div class=row style="justify-content:flex-end;margin:4px 0">\'+(joined?\'<button onclick="leaveSpot()">\'+sh.label+\'を出る</button>\':\'<button class=primary onclick="joinShared(\\\'\'+sh.id+\'\\\')">\'+sh.label+\'に入る</button>\')+\'</div><div id=stage style="aspect-ratio:2/1;background-image:url(shared-\'+sh.id+\'.png?v=front1)">\'+html2+\'</div>\'\n  let sel2=person(pick)\n  side.innerHTML=(sel2&&spotKey(sel2)===\'s:\'+sh.id?\'<div class=row><h2>メンバー詳細</h2><button class=x onclick="pick=-1;render()">×</button></div><div class=row>\'+portrait(sel2,true)+\'<div><strong style="font-size:21px">\'+esc(sel2.name)+\'</strong><br>\'+esc(groups[sel2.g]||\'\')+\' \'+roleBadge(sel2)+\'<p>\'+status(sel2)+\'</p></div></div>\'+(uid===pick?\'<button class="wide primary" onclick="settings()">自分の設定</button>\':\'<button class=wide onclick="chat(pick)">個別チャット・伝言</button>\'):\'<h2>\'+sh.label+\'\u3000\'+occ.length+\'人</h2>\'+(rows(occ)||\'<p>まだ誰もいません。</p>\'))+fav()\n  paint();old={};return\n }\n let a=members(),sel=person(pick),theme=data.themes[g],pos={},html=\'\''),    (' for(let x of a){if(!visible(x))continue;let sp=spotOf(x);if(sp)(inSpot[sp]=inSpot[sp]||[]).push(x)}',
     " for(let x of data.people){if(x.deleted||!visible(x))continue;let k=spotKey(x);if(k.startsWith('g'+g+':')){let sp=k.slice(k.indexOf(':')+1);(inSpot[sp]=inSpot[sp]||[]).push(x)}}"),    ('  let sp=spotOf(x),idx=0\n  if(sp){',
     '  let sp=spotOf(x),idx=0\n  if(sp&&!zones.some(z=>z.id===sp))continue\n  if(sp){'),    (' room.innerHTML=large?',
     ' for(let z of zones){let list=inSpot[z.id]||[];list.forEach((x,idx)=>{if(x.g===g||(idx>=4&&pick!==x.id))return;let u,v;if(large){u=z.u+z.w*(0.27+(idx%2)*0.46);v=z.v+z.h*(0.66+Math.floor(idx/2)*0.32)}else{[u,v]=z.kind===\'m\'?[64+theme*4+(idx%2)*18,38+Math.floor(idx%4/2)*14]:[64+theme*4+idx%2*15,80+Math.floor(idx%4/2)*14]}pos[x.id]=[u,v];html+=\'<button title="\'+esc(x.name)+\'" class="person \'+(x.id===pick?\'active\':\'\')+\'" id="p\'+x.id+\'" onclick="go(\'+x.id+\')" style="left:\'+u+\'%;top:\'+v+\'%;z-index:\'+Math.round(v)+(large?\';width:4.6%\':\'\')+\'">\'+sprite(x)+\'<span class=bubble><b>\'+esc(display(x))+\'</b>\'+status(x)+\'<small>\'+esc(groups[x.g]||\'\')+\'</small></span></button>\'})}\n room.innerHTML=large?'),    (" if(!sel||sel.g!==g){side.innerHTML='<h2>メンバー\u3000'+a.length+'人</h2>'+rows(a)+fav()}",
     " if(!sel){side.innerHTML='<h2>メンバー\u3000'+a.length+'人</h2>'+rows(a)+fav()}"),    ('+\'</strong><button class=x style="color:#eea200" onclick="star()">\'+(me().fav.includes(pick)?\'★\':\'☆\')+\'</button><br>\'+groups[g]+\' \'+roleBadge(sel)+',
     '+\'</strong><button class=x style="color:#eea200" onclick="star()">\'+(me().fav.includes(pick)?\'★\':\'☆\')+\'</button><br>\'+groups[sel.g]+\' \'+roleBadge(sel)+'),    ('function go(i){box.close();g=person(i).g;pick=i;render()}',
     "function go(i){box.close();let x=person(i),k=spotKey(x);if(!((g>=0&&g<100&&k.startsWith('g'+g+':'))||(g>=100&&k==='s:'+SHARED[g-100].id)))g=x.g;pick=i;render()}"),    ("function spotOf(x){return x.spot||(st(x)===2?'m0':st(x)===3?'r0':'')}",
     "const SHARED=[{id:'cafeteria',label:'食堂'},{id:'rooftop',label:'屋上'},{id:'server',label:'サーバールーム'}]\nfunction spotKey(x){if(x.spot)return /^[mr][0-9]$/.test(x.spot)?'g'+x.g+':'+x.spot:x.spot;return st(x)===2?'g'+x.g+':m0':st(x)===3?'g'+x.g+':r0':''}\nfunction joinShared(id){me().spot='s:'+id;me().mode=3;me().day=new Date().toDateString();box.close();save()}\nfunction spotOf(x){return x.spot||(st(x)===2?'m0':st(x)===3?'r0':'')}"),    ('function openSpot(sp){\n let list=data.people.filter(x=>x.g===g&&visible(x)&&spotOf(x)===sp)\n let mine=g===me().g,joined=mine&&spotOf(me())===sp\n modal(spotLabel(sp)+\'（\'+list.length+\'人）\',(list.length?\'<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:10px">\'+list.map(x=>\'<button class=card onclick="box.close();go(\'+x.id+\')">\'+sprite(x)+\'<br><b>\'+esc(display(x))+\'</b><br><small>\'+status(x)+\'</small></button>\').join(\'\')+\'</div>\':\'<p>まだ誰もいません。</p>\')+(mine?(joined?\'<button class="wide primary" onclick="leaveSpot()">この場所を出る</button>\':\'<button class="wide primary" onclick="joinSpot(\\\'\'+sp+\'\\\')">この場所に入る</button>\'):\'\'))',
     'function openSpot(sp){\n let list=data.people.filter(x=>!x.deleted&&visible(x)&&spotKey(x)===\'g\'+g+\':\'+sp)\n let joined=spotKey(me())===\'g\'+g+\':\'+sp\n modal((g===me().g?\'\':groups[g]+\' \')+spotLabel(sp)+\'（\'+list.length+\'人）\',(list.length?\'<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:10px">\'+list.map(x=>\'<button class=card onclick="box.close();go(\'+x.id+\')">\'+sprite(x)+\'<br><b>\'+esc(display(x))+\'</b><br><small>\'+status(x)+(x.g===g?\'\':\'・\'+esc(groups[x.g]||\'\'))+\'</small></button>\').join(\'\')+\'</div>\':\'<p>まだ誰もいません。</p>\')+(joined?\'<button class="wide primary" onclick="leaveSpot()">この場所を出る</button>\':\'<button class="wide primary" onclick="joinSpot(\\\'\'+sp+\'\\\')">この場所に入る</button>\'))'),    ("function joinSpot(sp){me().spot=sp;me().mode=sp[0]==='m'?2:3;me().day=new Date().toDateString();box.close();save()}",
     "function joinSpot(sp){me().spot=g===me().g?sp:'g'+g+':'+sp;me().mode=sp[0]==='m'?2:3;me().day=new Date().toDateString();box.close();save()}"),
]


def secret_code(filename: str) -> str:
    path = os.path.join(ROOT, filename)
    if os.path.exists(path):
        return open(path).read().strip()
    alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"  # 紛らわしい文字を除外
    code = "-".join("".join(secrets.choice(alphabet) for _ in range(4)) for _ in range(3))
    with open(path, "w") as f:
        f.write(code + "\n")
    os.chmod(path, 0o600)
    return code


def build_assets():
    app = open(os.path.join(TEAM, "app.js"), encoding="utf-8").read()
    for old, new in PATCHES:
        n = app.count(old)
        assert n == 1, f"patch target found {n} times (expected 1): {old[:60]}"
        app = app.replace(old, new)

    def resource(name):
        with open(os.path.join(ROOT, name), encoding="utf-8") as f:
            return f.read()

    start = app.index("function go(i){")
    end = app.index("function mapView()", start)
    app = app[:start] + resource("navigation.js") + "\n" + app[end:]
    for old, new in [
        ("function render(){", "function render(){\n const previous=mapViewpoint()"),
        (" if(!sel){side.innerHTML=", " if(large)mountFloor(previous)\n if(!sel){side.innerHTML="),
        ("idx>=4&&pick!==x.id", "idx>=4"),
        ("let sp=spotOf(x),idx=0", "let sp=spotOf(x),idx=0;if(sp.startsWith('g'+g+':'))sp=sp.split(':')[1]"),
        ("let officeZoom=+localStorage.getItem('dotZoom')||200", "let officeZoom=Math.min(320,Math.max(100,+localStorage.getItem('dotZoom')||200))"),
        ('class=vacant style=', """class=vacant aria-label="空席 '+(n+1)+'" title="空席 '+(n+1)+'" style="""),
    ]:
        assert app.count(old) == (2 if old.startswith("idx>=") else 1), old
        app = app.replace(old, new)
    for old, new in [
        ("const seatPos=i=>large?[4.5+(i%8)*6.1,60+Math.floor(i/8)*9]:(i<3?[20+i*14,55]:i<6?[14+(i-3)*14,75]:[8+(i-6)*13,95])", "const seatPos=i=>deskPoint(i,large)"),
        (" if(large)mountFloor(previous)", " officeChat(large)\n if(large)mountFloor(previous)"),
        ("  paint();old={};return", "  paint();mountSpace(sh,joined,occ);old={};return"),
        ("function render(){", "function render(){\n unmountSpace()"),
        ("else if(m.type==='presence')applyPresence(m)", "else if(m.type==='presence')applyPresence(m);else spacePacket(m)"),
        ("liveSocket.onopen=()=>{liveRetry=1000}", "liveSocket.onopen=()=>{liveRetry=1000;syncSpace()}"),
        ("liveSocket.onclose=()=>{", "liveSocket.onclose=e=>{if(e.code===4001){location.reload();return}"),
        ("let i=g<0?me().g:g;modal('オフィス管理',", """let i=g<0||g>=100?me().g:g;modal('オフィス管理','<button class=wide onclick="accessPanel()">アカウント管理・PW再設定</button>'+transferButton()+"""),
        (" $('auth').onsubmit=", """ if(!reg&&!config.first)article.insertAdjacentHTML('beforeend','<button class=wide onclick="forgot()">パスワードを忘れた方</button>')
 $('auth').onsubmit="""),
    ]:
        assert app.count(old)==1, old
        app=app.replace(old,new)
    app = resource("spaces.js")+"\n"+resource("walk.js")+"\n"+resource("access.js")+"\n"+app
    # Bind destinations after the Workers chat and editing patches.
    for signature in ["function toast(", "async function ping(", "function notice("]:
        start = app.index(signature)
        app = app[:start] + app[app.index("\n",start):]
    for old,new in [
        ("let w=getWatch(),names=[]","let w=getWatch(),names=[],availableIds=[]"),
        ("names.push(x.name);delete w[id]","names.push(x.name);availableIds.push(x.id);delete w[id]"),
        ("+' さんに連絡できます')","+' さんに連絡できます',()=>showAvailable(availableIds))"),
        ("notice('集中時間が終了しました')","notice('集中時間が終了しました',focusDialog)"),
        ("toast(person(m.src).name+' さんから新着')","toast(person(m.src).name+' さんから新着',()=>openDirect(m.src,m.id),'該当メッセージを開く','d'+m.src,m.id)"),
        ("toast(groups[group]+' に新着メッセージ')","toast(groups[group]+' に新着メッセージ',()=>openGroupPost(group,last),'グループの投稿を開く','g'+group,last)"),
        ("""<div class="quote '+(m.src===uid?""","""<div data-post="'+m.id+'" class="quote '+(m.src===uid?"""),
        ("$('inbox').textContent='受信箱'+(lastId>Number(localStorage.getItem('dotRead'+uid)||0)?' ●':'')","refreshUnread()"),
        ("$('roomChat').title=groups[group]", "$('roomChat').title=groups[group];refreshUnread()"),
        ("if(feed.scrollHeight-feed.scrollTop-feed.clientHeight<55)", "if(!document.hidden&&feed.scrollHeight-feed.scrollTop-feed.clientHeight<55)"),
        ("if(focused(me()))continue; if(m.kind", "if(focused(me())||m.id<=readPosition('d'+m.src))continue; if(m.kind"),
        ("localStorage.setItem(k,last)", "markGroup(group)"),
        ("const group=me().g,items=groupItems(),k=chatKey()+'-read-'+uid","syncReads();const group=me().g,items=groupItems()"),
        ("m.id>Number(localStorage.getItem(k)||0)", "m.id>readPosition('g'+group)"),
        ("function historyView(){let t=", "function historyView(){markConversation(chatId);let t="),
        ("少しお話できますか？<div class=row>","""少しお話できますか？<button class=wide onclick="openDirect('+m.src+','+m.id+')">会話を開く</button><div class=row>"""),
    ]:
        assert app.count(old)==(2 if "class=\"quote" in old else 1),old
        app=app.replace(old,new)
    for old,new in [
        ("+(isGoogle?btn(", """+(p==='google'?btn(data.googleWrite?'休憩の反映中（再認証）':'在席取得と休憩の反映を許可','write')+'<small>Google Chat に休憩中を最大30分表示します。連携は認証期限まで有効です。</small>'+(data.googleNotice?'<p>'+esc(data.googleNotice)+'</p>':''):'')+(isGoogle?btn("""),
        ("provider,sync:method==='sync'", "provider,write:method==='write',sync:method==='sync'||method==='write'"),
        ("method==='sync'?'在席を自動", "method==='write'?'在席を自動に戻し、休憩時に Google Chat に「☕ 休憩中」を最大30分表示します。':method==='sync'?'在席を自動"),
    ]:
        assert app.count(old)==1,old
        app=app.replace(old,new)
    start=app.index("function inbox(){")
    end=app.index("function chat(i){",start)
    assert app[start:end].strip().count("function ")==1
    app=app[:start]+app[end:]
    app=app.replace("function render(){", """function render(){
 if(box.open&&$('areaFeed')&&($('areaFeed').dataset.key!==areaKey()||!areaKey().startsWith('g'+g+':')))box.close()""")
    assert app.count("['都会風','北欧風']")==2
    app=app.replace("['都会風','北欧風']","interiors")
    for old,new in [
        ("theme=data.themes[g],pos", "theme=data.themes[g]===1?1:0,pos"),
        ("""<img src="'+(data.sizes&&data.sizes[i]===4?'2':data.themes[i])+'.png?v=20261216b">""","""<img loading="lazy" src="'+roomImage(data.themes[i],data.sizes?.[i]===4)+'">"""),
        ("background-image:url(2.png?v=20261216b)","background-image:url('+roomImage(data.themes[g],true)+')"),
        ("background-image:url('+theme+'.png?v=20261216b)","background-image:url('+roomImage(data.themes[g],false)+')"),
        ("function adminBody(){","function adminBody(){renderAdminBody();bindInterior('theme','gsize')}\nfunction renderAdminBody(){"),
        ("function newGroup(){","function newGroup(){startGroupForm();if($('newTheme'))bindInterior('newTheme','newSize')}\nfunction startGroupForm(){"),
    ]:
        assert app.count(old)==1,old
        app=app.replace(old,new)
    assert app.count("<small>予定時刻にひとこと")==1
    app=app.replace("<small>予定時刻にひとこと", """<button type=button class=removeReturn onclick="document.getElementById(&quot;until&quot;).value=&quot;&quot;">戻り予定を削除</button><small>変更は保存後に反映されます。</small><small>予定時刻にひとこと""")
    app=resource("interiors.js")+"\n"+app
    app=app.replace(":'管理者メニュー'\n $('account').title",":data.transferPending?'管理者メニュー ● 譲渡申請':'管理者メニュー'\n $('account').title")
    app=app.replace(" unmountSpace()\n const previous=mapViewpoint()", " unmountSpace()\n refreshCollab()\n const previous=mapViewpoint()")
    app=app.replace("個別チャット・伝言</button>", "個別チャット・伝言</button>'+collabButtons(pick)+'")
    start=app.index("+(joined?",app.index("function openSpot(sp){"))
    end=app.index("\n}",start)
    app=app[:start]+"+areaControls(sp,joined))"+app[end:]
    app=app.replace("  let zc=z.kind","  if(data.locks?.['g'+g+':'+z.id])z.label='🔒 '+z.label\n  let zc=z.kind")
    desk=app.index("  html+=",app.index("let [u,v]=seatPos(x.seat)"))
    end=app.index("  if(!visible(x))continue",desk)
    app=app[:desk]+app[desk:end].replace("class=desk", "id=desk'+x.id+' class=desk")+"""
  if(x.id===uid&&data.pins?.length)html+='<button class=deskPin aria-label="デスクの付箋" onclick="openPins()" style="left:'+(u+3)+'%;top:'+v+'%">📌'+data.pins.length+'</button>'
"""+app[end:]
    app=app.replace("groups[x.g]+' ・ '+esc(x.place)", "esc(whereabouts(x))+' ・ '+esc(x.place)")
    app=app.replace("[x.name,x.nick].some", "[x.name,x.nick,whereabouts(x)].some").replace("名前を入力", "名前・部署・場所を入力")
    app=app.replace("function spotKey(x){","function spotKey(x){if(x.lockedOut)return '';").replace("function spotOf(x){","function spotOf(x){if(x.lockedOut)return '';")
    app=app.replace("modal('オフィス管理',", """modal('オフィス管理','<button class="wide primary" onclick="operations()">運用管理・セキュリティ</button>'+""")
    app=app.replace("else spacePacket(m)", "else if(['boardUpdate','visitorUpdate','drawing','meetingChat'].includes(m.type))roomUpdate(m);else spacePacket(m)")
    app=app.replace(" <small>同じエリアの人だけ", """ ${meeting?roomTools():''}
 <small>同じエリアの人だけ""")
    app=app.replace("modal('自分の設定',roleBadge(x)+", """modal('自分の設定',roleBadge(x)+'<button class=wide onclick="opRun(deviceUI)">ログイン端末</button>'+""")
    # Server-backed availability subscriptions and personal chat snippets.
    app=app[:app.index("const watchKey=")]+app[app.index("function focusDialog()"):]
    app=app.replace("個別チャット・伝言</button>'+collabButtons(pick)+''", "個別チャット・伝言</button>'+collabButtons(pick)+watchButton(sel2)")
    app=app.replace("modal('自分の設定',roleBadge(x)+", "modal('自分の設定',roleBadge(x)+opBtn('💬 定型文の管理','phraseEditor()')+")
    app=app.replace("  const input=$('speech')", "  const input=$('speech')\n  phraseMenu(input,bar.querySelector('.quick'))")
    app=app.replace(" updateBar();$('roomText').focus()", " phraseMenu($('roomText'));updateBar();$('roomText').focus()")
    app=app.replace("historyView();$('msg').focus()", "historyView();phraseMenu($('msg'));$('msg').focus()")
    app=app.replace(" $('areaSend').elements[0].focus()", " phraseMenu($('areaSend').elements[0],$('areaSend'));$('areaSend').elements[0].focus()")
    app=app.replace("class=deskPin aria-label", "class=\"deskPin paper'+data.pins[0].shade+'\" aria-label")
    desk_button="""<button class="wide deskLaunch" onclick="opRun(openDesktop)">🪴 マイデスクを飾る</button>"""
    app=app.replace("modal('自分の設定',roleBadge(x)+", "modal('自分の設定',roleBadge(x)+'"+desk_button+"'+")
    app=app.replace('onclick="settings()">自分の設定</button>', 'onclick="settings()">自分の設定</button>'+desk_button)
    with open(os.path.join(ROOT, "art", "desktop-hd.webp"), "rb") as f:
        atlas = f.read()
    regions = json.loads(resource("desktop-regions.json"))
    assert len(regions) == 120 and all(len(r)==6 for r in regions)
    art = resource("desktop-art.js").replace("/*DESK_REGIONS*/[]", json.dumps(regions))
    art = art.replace("DESK_HASH", hashlib.sha256(atlas).hexdigest()[:16])
    app=art+"\n"+resource("desktop.js")+"\n"+app
    app=resource("operations.js")+"\n"+resource("extras.js")+"\n"+app
    app=app.replace("liveRetry=1000;syncSpace()", "liveRetry=1000;syncSpace();syncDrawing()")
    app=resource("collaboration.js")+"\n"+app
    app=resource("notifications.js")+"\n"+app
    # External login is separate from presence and chat.
    app=app[:app.index("function providerButtons()")]+app[app.index("function openConnections()"):]
    for old,new in [
        ("+(!reg?providerButtons():'')+","+",),
        (" $('auth').onsubmit=", " mountSignins(reg)\n $('auth').onsubmit="),
        ("code:$('code')?.value});location.reload()", "code:$('code')?.value,join:!!(reg&&config.join)});location.replace(adminPage?'/?admin=1':'/')"),
        ("if(uid===null)return gate(config.first)","if(uid===null)return gate(config.first||(!adminPage&&!!config.join&&location.search==='?signin=join'))"),
        ("modal('自分の設定',roleBadge(x)+","modal('自分の設定',roleBadge(x)+opBtn('ログイン方法','signinPanel()')+"),
        ("modal('オフィス管理',","modal('オフィス管理',opBtn('外部ログイン管理','signinPanel(true)')+"),
        ("await update();document.body.classList.remove('locked');","await update();document.body.classList.remove('locked');if(location.search==='?signin=linked'){history.replaceState(null,'','/');toast('ログイン方法を追加しました')}"),
    ]:
        assert app.count(old)==1, old
        app=app.replace(old,new)
    app=app.replace("modal('自分の設定',roleBadge(x)+", "modal('自分の設定',roleBadge(x)+opBtn('🔔 通知音','soundPanel()')+opBtn('メール通知','mailPanel()')+")
    # Personal labels are for communication views only. Preserve legal names in admin forms.
    for old,new in [
        ("function display(x){return x.nick||","function display(x){return myLabel(x)||x.nick||"),
        ("[x.name,x.nick,whereabouts(x)]","[myLabel(x),x.name,x.nick,whereabouts(x)]"),
        ("esc(x.name)+(x.nick?", "esc(memberLabel(x))+(!myLabel(x)&&x.nick?"),
        ("esc(sel.name)+(sel.nick?", "esc(memberLabel(sel))+(!myLabel(sel)&&sel.nick?"),
        ("esc(sel2.name)", "esc(memberLabel(sel2))"),
        ("(x.nick||x.name)+' · '","(myLabel(x)||x.nick||x.name)+' · '"),
        ("""title="'+esc(x.name)+'""","""title="'+esc(memberLabel(x))+'"""),
        ("person(m.src).name","memberLabel(person(m.src))"),
        ("person(m.src)?.name","memberLabel(person(m.src))"),
        ("esc(person(i).name)","esc(memberLabel(person(i)))"),
        ("esc(person(id).name)+' さんの指定先","esc(memberLabel(person(id)))+' さんの指定先"),
    ]:
        assert old in app,old
        app=app.replace(old,new)
    app=resource("mail.js")+chr(10)+app
    app=resource("signin.js")+"\n"+app
    app=app.replace("AbortSignal.timeout(10000)", "AbortSignal.timeout(op==='aiAsk'?55000:10000)")
    app=app.replace("else spacePacket(m)","else if(m.type==='aiBudget')aiBudgetUpdate(m);else spacePacket(m)")
    app=app.replace("box.scrollTop=0;paint()}", "box.scrollTop=0;paint();chatWindow()}")
    assert app.count("paint();chatWindow()")==1
    app=app.replace("field.value='';field.focus()", "field.value='';field.dispatchEvent(new Event('input'));field.focus()")
    app=app.replace("&&$('msg'))$('msg').value=''", "&&$('msg')){$('msg').value='';$('msg').dispatchEvent(new Event('input'))}")
    stickers=json.loads(resource("stickers.json"))
    sheets={}
    for pack in stickers["packs"]:
        key=pack["id"]
        assert re.fullmatch("[a-z0-9-]+",key) and key not in sheets
        labels=pack.get("labels",stickers["labels"])
        assert len(labels)==16 and all(isinstance(t,str) and t for t in labels)
        with open(os.path.join(ROOT,"art","sticker-"+key+".webp"),"rb") as f:
            sheet=f.read()
        assert sheet[:4]==b"RIFF" and sheet[8:12]==b"WEBP"
        sheets[key]=base64.b64encode(sheet).decode("ascii")
        pack["version"]=hashlib.sha256(sheet).hexdigest()[:16]
    app=resource("stickers.js").replace("/*STICKERS*/{}",json.dumps(stickers,ensure_ascii=False))+"\n"+app
    app=resource("chat-window.js")+"\n"+app
    app=resource("markdown-it-15.2.0.min.js")+"\n"+resource("ai-history.js")+"\n"+resource("ai.js")+"\n"+app
    app=resource("layout.js")+"\n"+app
    for old,new in [
        ("refreshCollab()\n const previous", "refreshCollab()\n layoutRender()\n const previous"),
        ("pick=i\n render()\n const stage", "pick=i\n render()\n layoutDetail()\n const stage"),
        ("modal('自分の設定',roleBadge(x)+", "modal('自分の設定',roleBadge(x)+opBtn('画面デザイン','layoutSettings()')+"),
        ("await update();document.body.classList.remove('locked');","await update();document.body.classList.remove('locked');setupLayout();"),
    ]:
        assert app.count(old)==1,old
        app=app.replace(old,new)
    app=app.replace(";$('ag').onchange=adminBody;adminBody()", ";organizePanel('ag');$('ag').onchange=adminBody;adminBody()")
    app=app.replace("storeSettings()\">保存する</button>')}", "storeSettings()\">保存する</button>');organizePanel('nick')}")
    icons = {}
    for name in ("favicon.ico", "apple-touch-icon.png"):
        with open(os.path.join(ROOT, "art", name), "rb") as f:
            icons[name] = base64.b64encode(f.read()).decode("ascii")
    # A new catalog needs a new script URL even behind a caching proxy.
    page = open(os.path.join(TEAM, "index.html"), encoding="utf-8").read()
    version = hashlib.sha256(app.encode()).hexdigest()[:16]
    styles = open(os.path.join(TEAM, "style.css"), encoding="utf-8").read() + resource("navigation.css") + resource("walk.css") + resource("notifications.css") + resource("collaboration.css") + resource("operations.css") + resource("desktop.css") + resource("extras.css") + resource("layout.css") + resource("ai.css") + resource("chat-window.css") + resource("stickers.css")
    css_version = hashlib.sha256(styles.encode()).hexdigest()[:16]
    page = page.replace("href=style.css>", f'href="style.css?v={css_version}">')
    assert page.count("src=app.js>") == 1
    page = page.replace("src=app.js>", f'src="app.js?v={version}">')
    return {
        **icons,
        "stickers":sheets,
        "tarotTemplate":resource("fortune/spread.html"),
        "tarotArt":{k:["data:image/png;base64,"+base64.b64encode(open(os.path.join(ROOT,"fortune",k,str(i)+".png"),"rb").read()).decode("ascii") for i in range(23)] for k in ("tarot","business","classic")},
        "index.html": page,
        "app.js": app,
        "desktop-atlas": "data:image/webp;base64," + base64.b64encode(atlas).decode("ascii"),
        "visitor.html": resource("visitor.html"),
        "style.css": styles,
    }


def main() -> None:
    if len(sys.argv) not in (2, 3):
        sys.exit("usage: build.py <kv_namespace_id> [nomig]")
    kv_id = sys.argv[1]

    assets = build_assets()

    main_js = open(os.path.join(ROOT, "worker", "main.js"), encoding="utf-8").read()
    main_js = main_js.replace("/*SPACE_RULES*/", open(os.path.join(ROOT, "spaces.js"), encoding="utf-8").read())
    assert main_js.count("/*__ASSETS__*/{}") == 1
    assert main_js.count("__SETUP_HASH__") == 1
    assert main_js.count("__GATE_HASH__") == 1
    main_js = main_js.replace(
        "/*__ASSETS__*/{}",
        json.dumps(assets, ensure_ascii=False).replace("\u2028", "\\u2028").replace("\u2029", "\\u2029"),
    )
    os.makedirs(os.path.join(ROOT, "dist"), exist_ok=True)
    if kv_id == "--node":
        # No deployment credentials or secrets in the portable bundle.
        for key in ("SETUP_HASH", "GATE_HASH"):
            main_js = main_js.replace('"__'+key+'__"', "process.env.OFFICE_"+key)
        with open(os.path.join(ROOT, "dist", "office.mjs"), "w", encoding="utf-8") as f:
            f.write(main_js)
        print("Node.js bundle built: dist/office.mjs")
        return
    code = secret_code("setup-code.txt")
    gate = secret_code("gate-password.txt")
    code_hash = hashlib.sha256(code.encode()).hexdigest()
    gate_hash = hashlib.sha256(gate.encode()).hexdigest()
    main_js = main_js.replace("__SETUP_HASH__", code_hash).replace("__GATE_HASH__", gate_hash)
    assert code not in main_js, "setup code leaked into bundle"
    assert gate not in main_js, "gate password leaked into bundle"

    with open(os.path.join(ROOT, "dist", "main.js"), "w", encoding="utf-8") as f:
        f.write(main_js)

    metadata = {
        "main_module": "main.js",
        "compatibility_date": "2025-04-01",
        "bindings": [
            {"type": "durable_object_namespace", "name": "OFFICE", "class_name": "Office"},
            {"type": "kv_namespace", "name": "IMAGES", "namespace_id": kv_id},
            {"type": "ai", "name": "AI"},
        ],
    }
    # スクリプトアップロードAPI形式 (wrangler.toml の配列形式ではない)。
    # 初回デプロイで適用済みのため、2回目以降は "nomig" 指定で省略する。
    if "nomig" not in sys.argv:
        metadata["migrations"] = {"new_tag": "v1", "steps": [{"new_sqlite_classes": ["Office"]}]}
    with open(os.path.join(ROOT, "dist", "metadata.json"), "w") as f:
        json.dump(metadata, f, ensure_ascii=False, indent=1)

    print(f"dist/main.js {len(main_js.encode())} bytes")
    print("setup code / gate password: stored in setup-code.txt / gate-password.txt (hashes embedded only)")


if __name__ == "__main__":
    main()
