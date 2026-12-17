const interiors=['都会風','北欧風','オーク＆ブラック','ブライトラウンジ','ロースタリーカフェ','ブルックリンレンガ','モノトーン','アートギャラリー','インダストリアル','北欧プラスター','スポーティ','グリーンオフィス','和モダン','ホテルライク','ミッドセンチュリー']
function roomImage(theme,wide){
 if(theme<2)return (wide?2:theme)+'.png?v=20261216b'
 return 'office-'+(wide?'wide':'standard')+'-'+theme+'.png?v=1'
}
function bindInterior(themeId,sizeId){
 const theme=$(themeId),size=$(sizeId)
 const preview=document.createElement('img')
 preview.className='interiorPreview'
 size.closest('label').after(preview)
 function refresh(){
  const wide=+size.value===1
  const t=+theme.value
  preview.alt=interiors[t]+'のプレビュー'
  preview.src=roomImage(t,wide)
 }
 function resize(){
  const wide=+size.value===1,prev=+theme.value
  theme.replaceChildren()
  interiors.forEach((name,i)=>{
   if(wide&&(i===1||i>3))return
   theme.add(new Option(wide&&i===0?'都会風':name,i))
  })
  theme.value=wide&&(prev===1||prev>3)?0:prev
  refresh()
 }
 theme.onchange=refresh
 size.onchange=resize
 resize()
}
