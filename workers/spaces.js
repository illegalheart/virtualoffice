// A rectangular playfield. Only the avatar footprint limits movement at the edges.
const spaces={
 cafeteria:{chairs:[[16,37],[24,37],[31,37],[69,37],[76,37],[84,37],[17,29],[23,29],[30,29],[70,29],[76,29],[83,29]],entry:[50,45]},
 rooftop:{chairs:[[15,22],[20,22],[27,22],[32,22],[45,22],[55,22],[68,22],[73,22],[80,22],[85,22]],entry:[50,45]},
 server:{chairs:[],entry:[50,45]}
}
function canStand(s,x,y){
 return !!s&&Number.isInteger(x)&&Number.isInteger(y)&&x>=3&&x<=97&&y>=7&&y<=49
}
function spawnPoint(s,id){
 const n=id%45
 return {x:s.entry[0]+(n%9-4)*9,y:s.entry[1]-Math.floor(n/9)*8}
}

// Endpoints alone define a straight walk. Use a common clock, including on turns.
function makeRoute(s,from,to,at,fast){
 const length=Math.hypot(to.x-from.x,to.y-from.y)
 if(!length)return null
 return {at,duration:length*1000/(fast?30:15),x:from.x,y:from.y}
}
function routePoint(dest,route,now){
 if(!route?.duration || now>=route.at+route.duration)return dest
 const progress=Math.max(0,(now-route.at)/route.duration)
 const dx=dest.x-route.x
 return {x:route.x+dx*progress,y:route.y+(dest.y-route.y)*progress,walking:true,dx}
}
function deskPoint(i,large){return large?[4.5+(i%8)*6.1,60+Math.floor(i/8)*9]:(i<3?[20+i*14,55]:i<6?[14+(i-3)*14,75]:[8+(i-6)*13,95])}
