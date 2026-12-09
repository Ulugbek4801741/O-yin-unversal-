"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");
const { WebSocketServer } = require("ws");

const PORT = Number(process.env.PORT || 3000);
const ROOT = path.join(__dirname, "public");
const players = new Map();
const WORLD = { width: 2400, height: 1600 };
const COLORS = ["#63e6be","#74c0fc","#ffd43b","#da77f2","#ff8787","#ffa94d"];
let nextId = 1;

const server = http.createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  if (pathname === "/health") {
    res.writeHead(200, {"content-type":"application/json","cache-control":"no-store"});
    return res.end(JSON.stringify({ok:true, game:"STRONG GAME", players:players.size, world:WORLD}));
  }
  let file = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const full = path.resolve(ROOT, file);
  if (!full.startsWith(ROOT + path.sep)) { res.writeHead(403); return res.end("Forbidden"); }
  fs.readFile(full, (err, data) => {
    if (err) { res.writeHead(404); return res.end("Not found"); }
    const ext = path.extname(full);
    const types = {".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".json":"application/json",".png":"image/png",".svg":"image/svg+xml"};
    res.writeHead(200, {"content-type":types[ext] || "application/octet-stream","cache-control":"no-cache"});
    res.end(data);
  });
});

const wss = new WebSocketServer({server, path:"/ws", maxPayload:2048});
function send(ws, obj) { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); }
function snapshot() {
  return [...players.values()].map(p => ({
    id:p.id, name:p.name, x:p.x, y:p.y, hp:p.hp, color:p.color,
    score:p.score, facing:p.facing, action:p.action
  }));
}
function broadcast() {
  const msg = JSON.stringify({type:"state", players:snapshot(), world:WORLD, serverTime:Date.now()});
  for (const ws of wss.clients) if (ws.readyState === 1) ws.send(msg);
}
wss.on("connection", ws => {
  const id = String(nextId++);
  const p = {id, name:"Player "+id, x:300+Math.random()*1800, y:250+Math.random()*1100,
    hp:100, color:COLORS[(Number(id)-1)%COLORS.length], score:0, facing:0, action:"idle",
    lastAttack:0, lastInput:0};
  players.set(id,p);
  ws.playerId = id;
  send(ws,{type:"welcome", id, world:WORLD, players:snapshot()});
  ws.on("message", raw => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    const player = players.get(id);
    if (!player || !msg || typeof msg.type !== "string") return;
    if (msg.type === "join") {
      player.name = String(msg.name || player.name).replace(/[<>]/g,"").slice(0,16) || player.name;
    }
    if (msg.type === "input") {
      const now = Date.now();
      if (now-player.lastInput < 25) return;
      player.lastInput = now;
      const dx = Math.max(-1,Math.min(1,Number(msg.dx)||0));
      const dy = Math.max(-1,Math.min(1,Number(msg.dy)||0));
      const len = Math.hypot(dx,dy) || 1;
      const speed = 5.2;
      player.x = Math.max(28,Math.min(WORLD.width-28,player.x + dx/len*speed));
      player.y = Math.max(28,Math.min(WORLD.height-28,player.y + dy/len*speed));
      if (dx || dy) player.facing = Math.atan2(dy,dx);
      player.action = msg.attack ? "attack" : (dx||dy ? "move" : "idle");
      if (msg.attack && now-player.lastAttack > 550) {
        player.lastAttack = now;
        for (const target of players.values()) {
          if (target.id === id || target.hp <= 0) continue;
          const d = Math.hypot(target.x-player.x,target.y-player.y);
          const angle = Math.atan2(target.y-player.y,target.x-player.x);
          const diff = Math.atan2(Math.sin(angle-player.facing),Math.cos(angle-player.facing));
          if (d < 105 && Math.abs(diff) < 0.9) {
            target.hp -= 25;
            if (target.hp <= 0) {
              player.score += 1;
              target.hp = 100;
              target.x = 150+Math.random()*(WORLD.width-300);
              target.y = 150+Math.random()*(WORLD.height-300);
            }
          }
        }
      }
    }
  });
  ws.on("close", () => players.delete(id));
  ws.on("error", () => players.delete(id));
});
setInterval(broadcast, 50);
server.listen(PORT, "0.0.0.0", () => console.log("STRONG GAME listening on "+PORT));
