const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const cors = require("cors");
const app = express();
app.use(cors({origin:"*"}));
app.get("/",(_,res)=>res.send("Mountain JDM Racing server is running."));
const server = http.createServer(app);
const io = new Server(server,{cors:{origin:"*",methods:["GET","POST"]}, transports:["websocket","polling"]});
const rooms = new Map();
const MAX_PLAYERS=10;
function code(){return Math.random().toString(36).slice(2,8).toUpperCase();}
function publicPlayers(room){const out={};for(const [id,p] of room.players)out[id]={id,name:p.name,color:p.color,host:p.host,progress:p.progress||0};return out;}
function update(roomCode){const r=rooms.get(roomCode);if(r)io.to(roomCode).emit("roomUpdate",{players:publicPlayers(r)});}
function removePlayer(socket,roomCode){const r=rooms.get(roomCode);if(!r)return;r.players.delete(socket.id);socket.leave(roomCode);if(!r.players.size){rooms.delete(roomCode);return;}if(![...r.players.values()].some(p=>p.host)){const first=r.players.values().next().value;if(first)first.host=true;}update(roomCode);}
io.on("connection",socket=>{
 socket.on("createRoom",(profile,cb)=>{let c=code();while(rooms.has(c))c=code();const r={players:new Map(),started:false};r.players.set(socket.id,{id:socket.id,name:String(profile.name||"Racer").slice(0,16),color:profile.color||"#e84b3c",host:true,progress:0});rooms.set(c,r);socket.join(c);socket.data.room=c;cb?.({ok:true,code:c});update(c);});
 socket.on("joinRoom",(data,cb)=>{const c=String(data.code||"").toUpperCase();const r=rooms.get(c);if(!r)return cb?.({ok:false,error:"Room tidak ditemukan."});if(r.started)return cb?.({ok:false,error:"Balapan sudah dimulai."});if(r.players.size>=MAX_PLAYERS)return cb?.({ok:false,error:"Room sudah penuh."});r.players.set(socket.id,{id:socket.id,name:String(data.name||"Racer").slice(0,16),color:data.color||"#2586e8",host:false,progress:0});socket.join(c);socket.data.room=c;cb?.({ok:true});update(c);});
 socket.on("startRace",c=>{const r=rooms.get(c);if(!r)return;const p=r.players.get(socket.id);if(!p?.host||r.started)return;r.started=true;io.to(c).emit("raceStart");});
 socket.on("move",d=>{const c=socket.data.room,r=rooms.get(c);if(!r||!r.started||!d||d.room!==c)return;const p=r.players.get(socket.id);if(!p)return;p.x=Number(d.x)||0;p.y=Number(d.y)||0;p.z=Number(d.z)||0;p.rot=Number(d.rot)||0;p.progress=Math.max(p.progress||0,Math.min(Number(d.progress)||0,3));io.to(c).emit("state",{players:{[socket.id]:{id:socket.id,x:p.x,y:p.y,z:p.z,rot:p.rot,progress:p.progress}}});});
 socket.on("leaveRoom",c=>{removePlayer(socket,c);socket.data.room=null;});
 socket.on("disconnect",()=>{if(socket.data.room)removePlayer(socket,socket.data.room);});
});
const port = process.env.PORT || 3000;

server.listen(port, "0.0.0.0", () => {
  console.log("Racing server listening on " + port);
});
