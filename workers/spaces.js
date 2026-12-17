// Coordinates are feet on a 100 x 50 grid. Keep geometry identical on both sides.
const spaces = {
 cafeteria:{
  edges:y=>[Math.max(4,44-y),96-y*.12],
  blocks:[[39,16,69,23],[32,25,64,33],[26,35,60,44],[72,17,77,21],[83,21,88,28],[81,37,89,48]],
  chairs:[...[43,48,54,59,64].map(x=>[x,23]),...[36,42,48,53,58].map(x=>[x,33]),...[31,37,43,49,54].map(x=>[x,44])],
  min:13,max:48,entry:[64,47]
 },
 rooftop:{
  edges:y=>[Math.max(4,39-y),Math.min(85,2*y+25)],
  blocks:[[19,13,30,21],[40,17,51,26],[60,22,73,32],[32,21,37,27],[7,23,16,29],[20,27,35,36],[36,32,41,36],[43,30,51,40],[52,33,59,40],[67,32,74,39],[75,35,82,41],[24,41,38,47],[57,42,62,47]],
  chairs:[[12,29],[16,26],[28,36],[35,30],[43,38],[59,38],[67,38],[82,39]],
  min:15,max:43,entry:[39,40]
 },
 server:{
  edges:y=>[Math.max(4,15-y*.28),93],
  blocks:[...[13,21,29,37].flatMap((y,j)=>[0,1,2,3].map(i=>[13-2*j+21*i,y,32-2*j+21*i,y+5])),
          [9,43,26,46],[31,43,46,46],[51,43,66,46],[70,43,86,46],[84,10,93,18],[26,42,29,47]],
  chairs:[], min:12,max:49,entry:[46,48]
 }
}
function canStand(s,x,y){
 if(!s||!Number.isInteger(x)||!Number.isInteger(y)||y<s.min||y>s.max)return false
 const [left,right]=s.edges(y)
 return x>=left&&x<=right&&!s.blocks.some(([a,b,c,d])=>x>=a&&x<=c&&y>=b&&y<=d)
}
function spawnPoint(s,id){
 for(let i=0;i<45;i++){
  const n=(id+i)%45,x=s.entry[0]+(n%9-4)*3,y=s.entry[1]-Math.floor(n/9)*3
  if(canStand(s,x,y))return {x,y}
 }
 return {x:s.entry[0],y:s.entry[1]}
}
