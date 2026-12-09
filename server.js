"use strict";
const http=require("http"),fs=require("fs"),path=require("path");
const {WebSocketServer}=require("ws");
const PORT=Number(process.env.PORT||3000),ROOT=path.join(__dirname,"public");
const WORLD={width:2400,height:1600},players=new Map(),clients=new Map();
const MAX_HUMAN_PLAYERS=30;
const COLORS=["#63e6be","#74c0fc","#ffd43b","#da77f2","#ff8787","#ffa94d"];
const WEAPONS={
 pistol:{damage:24,range:260,cooldown:420,spread:.12,pellets:1},
 rifle:{damage:15,range:390,cooldown:150,spread:.07,pellets:1},
 shotgun:{damage:11,range:125,cooldown:720,spread:.42,pellets:7},
 rocket:{damage:58,range:330,cooldown:1100,spread:.04,pellets:1,radius:85}
};
const ZONES=["Boshlang‘ich ko‘cha","Eski mahalla","Sanoat hududi","Savdo markazi","Temiryo‘l bekati","Port hududi","Tungi shahar","Harbiy baza","Cho‘l qal’asi","Oxirgi qal’a"];
let nextId=1;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
function cleanName(v){return String(v||"Player").replace(/[<>]/g,"").slice(0,16)||"Player"}
function snapshot(){return [...players.values()].map(p=>({id:p.id,name:p.name,x:p.x,y:p.y,hp:p.hp,maxHp:p.maxHp||100,color:p.color,score:p.score,facing:p.facing,action:p.action,isBot:!!p.isBot,level:p.level||1,kills:p.kills||0,playerKills:p.playerKills||0,deaths:p.deaths||0,weapon:p.weapon||"pistol",selectedOpponentId:p.selectedOpponentId||null,ownerId:p.ownerId||null,botStyle:p.botStyle||null,gameStarted:!!p.gameStarted,gameWon:!!p.gameWon,notice:p.notice||""}));}
function send(ws,obj){if(ws&&ws.readyState===1)ws.send(JSON.stringify(obj))}
function broadcast(){const data=JSON.stringify({type:"state",players:snapshot(),world:WORLD,serverTime:Date.now(),onlinePlayers:[...players.values()].filter(p=>!p.isBot).length,playingPlayers:[...players.values()].filter(p=>!p.isBot&&p.gameStarted).length,maxPlayers:MAX_HUMAN_PLAYERS});for(const ws of clients.keys())if(ws.readyState===1)ws.send(data)}
function spawnWave(owner){
 const level=owner.level;
 for(let i=0;i<5;i++){
  const angle=(Math.PI*2*i/5)+(Math.random()*.3),dist=210+Math.random()*90;
  const id="B"+owner.id+"_"+level+"_"+i;
  const style=["chaser","gunner","shotgunner","sniper","flanker"][(i+level-1)%5];
  players.set(id,{id,name:["Quvuvchi","Miltiqchi","Og‘ir jangchi","Mergan","Aylanma hujumchi"][["chaser","gunner","shotgunner","sniper","flanker"].indexOf(style)],ownerId:owner.id,x:clamp(owner.x+Math.cos(angle)*dist,40,WORLD.width-40),y:clamp(owner.y+Math.sin(angle)*dist,40,WORLD.height-40),hp:70+level*18,maxHp:70+level*18,color:"#c94d45",score:0,facing:0,action:"idle",isBot:true,botStyle:style,level,lastAttack:0,weapon:style==="shotgunner"?"shotgun":style==="sniper"?"rifle":"pistol"});
 }
 owner.waveKills=0;owner.waveBots=5;owner.action="ready";
}
function startPlayer(p,name){p.name=cleanName(name);p.level=1;p.kills=0;p.playerKills=0;p.deaths=0;p.score=0;p.hp=100;p.maxHp=100;p.weapon="pistol";p.weaponPower=1;p.lastAttack=0;p.waveKills=0;p.gameStarted=true;spawnWave(p)}
function removeOwnedBots(ownerId){for(const [id,p] of players)if(p.isBot&&p.ownerId===ownerId)players.delete(id)}
function downPlayer(victim,killer,now){if(!victim||victim.hp<=0)return;victim.hp=0;victim.action="down";victim.deaths=(victim.deaths||0)+1;victim.respawnAt=now+3500;if(killer&&!killer.isBot){killer.playerKills=(killer.playerKills||0)+1;killer.score=(killer.score||0)+250;killer.notice="Raqib o‘yinchi mag‘lub etildi! +250 ball";}removeOwnedBots(victim.id);}
function completeBotKill(attacker,bot){
 if(!bot||!bot.isBot||bot.deadHandled)return;
 bot.deadHandled=true;bot.hp=0;players.delete(bot.id);
 const owner=players.get(bot.ownerId);
 if(!owner)return;
 owner.kills++;owner.score+=100*owner.level;owner.waveKills++;
 if(owner.waveKills>=5){
  if(owner.level<10){owner.level++;owner.weaponPower=1+(owner.level-1)*.12;owner.maxHp=Math.min(180,100+(owner.level-1)*6);owner.hp=Math.min(owner.maxHp,owner.hp+35);spawnWave(owner);owner.notice="Yangi zona ochildi! Qurol va kuch yangilandi."}
  else{owner.gameWon=true;owner.notice="G‘ALABA! 10 ta zonaning barchasi tozalandi."}
 }
}
function fire(shooter,weaponName,now){
 const w=WEAPONS[weaponName]||WEAPONS.pistol,level=shooter.level||1;
 if(now-(shooter.lastAttack||0)<w.cooldown/Math.min(1.8,1+(level-1)*.035))return;
 shooter.lastAttack=now;shooter.action="attack";
 const candidates=[...players.values()].filter(t=>t.id!==shooter.id&&t.hp>0&&(shooter.isBot?(t.id===shooter.ownerId):((t.isBot&&t.ownerId===shooter.id)||(!t.isBot&&t.gameStarted&&(!shooter.selectedOpponentId||t.id===shooter.selectedOpponentId)))));
 const baseAngle=shooter.facing||0;let hit=false;
 for(let pellet=0;pellet<w.pellets;pellet++){
  const angle=baseAngle+(Math.random()-.5)*w.spread;
  let target=null,best=w.range;
  for(const t of candidates){const dx=t.x-shooter.x,dy=t.y-shooter.y,d=Math.hypot(dx,dy);if(d>best)continue;const a=Math.atan2(dy,dx),diff=Math.atan2(Math.sin(a-angle),Math.cos(a-angle));if(Math.abs(diff)>(weaponName==="shotgun"?.65:.22))continue;best=d;target=t}
  if(target){const dmg=w.damage*(shooter.isBot?1+(level-1)*.17:(shooter.weaponPower||1));target.hp-=dmg;hit=true;if(target.hp<=0){if(target.isBot){if(!shooter.isBot)completeBotKill(shooter,target)}else downPlayer(target,shooter,now)}}
  if(w.radius&&target){for(const t of candidates){if(t!==target&&Math.hypot(t.x-target.x,t.y-target.y)<w.radius){t.hp-=w.damage*.45;if(t.hp<=0){if(t.isBot){if(!shooter.isBot)completeBotKill(shooter,t)}else downPlayer(t,shooter,now)}}}}
 }
 shooter.action=hit?"hit":"attack";
}
const server=http.createServer((req,res)=>{
 const pathname=decodeURIComponent(new URL(req.url,"http://localhost").pathname);
 if(pathname==="/health"){res.writeHead(200,{"content-type":"application/json","cache-control":"no-store"});return res.end(JSON.stringify({ok:true,game:"STRONG GAME 10 ZONE MULTIPLAYER",players:[...players.values()].filter(p=>!p.isBot&&p.gameStarted).length,bots:[...players.values()].filter(p=>p.isBot).length,zones:10,botsPerZone:5,modes:["Tanlangan raqib PvP","PvE waves"],maxPlayers:MAX_HUMAN_PLAYERS,connectedPlayers:[...players.values()].filter(p=>!p.isBot).length,weapons:WEAPONS,world:WORLD}))}
 const file=pathname==="/"?"index.html":pathname.replace(/^\/+/, ""),full=path.resolve(ROOT,file);
 if(!full.startsWith(ROOT+path.sep)){res.writeHead(403);return res.end("Forbidden")}
 fs.readFile(full,(err,data)=>{if(err){res.writeHead(404);return res.end("Not found")}const ext=path.extname(full),types={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".json":"application/json",".png":"image/png",".svg":"image/svg+xml"};res.writeHead(200,{"content-type":types[ext]||"application/octet-stream","cache-control":"no-cache"});res.end(data)})
});
const wss=new WebSocketServer({server,path:"/ws",maxPayload:2048});
wss.on("connection",ws=>{
 const humanCount=[...players.values()].filter(p=>!p.isBot).length;
 if(humanCount>=MAX_HUMAN_PLAYERS){send(ws,{type:"full",message:"Server to‘la: hozircha 30 o‘yinchi sig‘adi."});ws.close(1013,"Server full");return;}
 const id=String(nextId++),p={id,name:"Player "+id,x:300+Math.random()*1800,y:250+Math.random()*1100,hp:100,maxHp:100,color:COLORS[(Number(id)-1)%COLORS.length],score:0,facing:0,action:"idle",isBot:false,level:1,kills:0,weapon:"pistol",weaponPower:1,lastAttack:0,lastInput:0,gameStarted:false};
 players.set(id,p);clients.set(ws,id);send(ws,{type:"welcome",id,world:WORLD,players:snapshot(),zones:ZONES,weapons:Object.keys(WEAPONS)});
 ws.on("message",raw=>{
  let msg;try{msg=JSON.parse(raw.toString())}catch{return}
  const player=players.get(id);if(!player||!msg||typeof msg.type!=="string")return;
  if(msg.type==="join"){const target=players.get(String(msg.targetId||""));player.selectedOpponentId=target&&!target.isBot&&target.id!==player.id?target.id:null;if(!player.gameStarted)startPlayer(player,msg.name);else player.name=cleanName(msg.name)}
  if(msg.type==="input"&&player.gameStarted&&!player.gameWon){
   const now=Date.now();if(now-player.lastInput<28)return;player.lastInput=now;
   const dx=clamp(Number(msg.dx)||0,-1,1),dy=clamp(Number(msg.dy)||0,-1,1),len=Math.hypot(dx,dy)||1,speed=4.5+(player.level-1)*.12;
   if(player.hp>0){player.x=clamp(player.x+dx/len*speed,25,WORLD.width-25);player.y=clamp(player.y+dy/len*speed,25,WORLD.height-25);if(dx||dy)player.facing=Math.atan2(dy,dx);player.weapon=WEAPONS[msg.weapon]?msg.weapon:player.weapon;if(msg.attack)fire(player,player.weapon,now);else player.action=dx||dy?"move":"idle"}
  }
 });
 ws.on("close",()=>{clients.delete(ws);removeOwnedBots(id);players.delete(id)});
 ws.on("error",()=>{clients.delete(ws);removeOwnedBots(id);players.delete(id)});
});
setInterval(()=>{
 const now=Date.now();
 for(const p of [...players.values()]){
  if(!p.isBot){
   if(p.hp<=0&&p.respawnAt&&now>=p.respawnAt){p.hp=p.maxHp;p.x=300+Math.random()*1800;p.y=250+Math.random()*1100;p.respawnAt=0;p.action="respawn";if(p.gameStarted&&!p.gameWon)spawnWave(p)}
   continue;
  }
  const target=players.get(p.ownerId);if(!target||!target.gameStarted||target.gameWon||target.hp<=0)continue;
  const dx=target.x-p.x,dy=target.y-p.y,d=Math.hypot(dx,dy)||1;p.facing=Math.atan2(dy,dx);
  const level=p.level,speed=(p.botStyle==="chaser"?2.0:p.botStyle==="flanker"?1.65:1.1)+level*.18;
  if(p.botStyle==="flanker"){const side=(Math.sin(now/650)>0?1:-1);p.x=clamp(p.x+dx/d*speed-dy/d*side*.65,25,WORLD.width-25);p.y=clamp(p.y+dy/d*speed+dx/d*side*.65,25,WORLD.height-25)}
  else if(d>(p.botStyle==="sniper"?260:95)){p.x=clamp(p.x+dx/d*speed,25,WORLD.width-25);p.y=clamp(p.y+dy/d*speed,25,WORLD.height-25);p.action="move"}
  else if(now-p.lastAttack>Math.max(360,1150-level*65)){p.lastAttack=now;p.action="attack";const dmg=(p.botStyle==="sniper"?12:p.botStyle==="shotgunner"?10:7)+level*2;target.hp-=dmg;if(target.hp<=0)downPlayer(target,p,now)}
 }
},100);
setInterval(broadcast,70);
server.listen(PORT,"0.0.0.0",()=>console.log("STRONG GAME 10 ZONE listening on "+PORT));
