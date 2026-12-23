const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.use(express.static("public"));

const rooms = new Map();
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const questions = [
  { type:"quiz", title:"Разминка мозгов", prompt:"Какое животное умеет спать стоя?", choices:["Лошадь","Выдра","Панда","Пингвин"], answer:0, fact:"Лошади могут дремать стоя благодаря особому механизму фиксации ног." },
  { type:"emoji", title:"Угадай по эмодзи", prompt:"🐠🔎", choices:["Русалочка","В поисках Немо","Аквамен","Подводная братва"], answer:1, fact:"Это мультфильм «В поисках Немо»." },
  { type:"quiz", title:"Неожиданный факт", prompt:"Сколько сердец у осьминога?", choices:["Одно","Два","Три","Четыре"], answer:2, fact:"У осьминога три сердца!" },
  { type:"bluff", title:"Правда или выдумка", prompt:"Бананы — это ягоды с точки зрения ботаники.", choices:["Правда","Выдумка"], answer:0, fact:"Да! А клубника, наоборот, не считается настоящей ягодой." },
  { type:"quiz", title:"Кинораунд", prompt:"Как звали ковбоя в мультфильме «История игрушек»?", choices:["Базз","Вуди","Рекс","Энди"], answer:1, fact:"Конечно, это Вуди!" }
];
const melodies = [
  {name:"Космический кот", notes:[392,440,523,440,392,330,392,523]},
  {name:"Танец робота", notes:[330,330,494,392,330,494,523,494]},
  {name:"Секретный агент", notes:[440,523,659,523,440,392,440,659]}
];
function code(){let s=""; do {s=""; for(let i=0;i<6;i++) s+=CODE_CHARS[Math.floor(Math.random()*CODE_CHARS.length)];} while(rooms.has(s)); return s;}
function publicRoom(room){
  return {code:room.code, players:[...room.players.values()].map(p=>({id:p.id,name:p.name,score:p.score,avatar:p.avatar})), status:room.status, round:room.round, totalRounds:room.totalRounds, current:room.current, reveal:room.reveal, hostConnected:!!room.host};
}
function broadcast(room){io.to(room.code).emit("room:update",publicRoom(room));}
function makeRoom(socket){
  const c=code(); const room={code:c,host:socket.id,players:new Map(),status:"lobby",round:0,totalRounds:6,current:null,reveal:null,answers:new Map(),timer:null};
  rooms.set(c,room); socket.join(c); socket.emit("host:created",{code:c}); broadcast(room);
}
function startRound(room){
  clearTimeout(room.timer); room.round++;
  if(room.round>room.totalRounds){room.status="finished";room.current=null;room.reveal=null;broadcast(room);return;}
  room.status="playing"; room.reveal=null; room.answers.clear();
  if(room.round===3 || room.round===6){
    const m=melodies[(room.round===3?0:1)];
    room.current={type:"music",title:"Угадай мелодию",prompt:"Слушайте мелодию на большом экране и выберите её название на телефоне.",choices:[m.name,"Танец робота","Секретный агент","Песня чайника"], melody:m.notes, answer:room.round===3?0:1};
  } else {
    const q=questions[(room.round-1)%questions.length];
    room.current={...q};
  }
  broadcast(room);
  room.timer=setTimeout(()=>reveal(room),22000);
}
function reveal(room){
  if(!room || room.status!=="playing" || !room.current) return;
  clearTimeout(room.timer);
  room.reveal={answer:room.current.answer,fact:room.current.fact || "Отличная игра! Раунд завершён.",answers:[...room.answers.entries()].map(([id,a])=>({id,choice:a.choice}))};
  for(const [id,a] of room.answers){const p=room.players.get(id); if(p && a.choice===room.current.answer) p.score+=100+(a.at<=12000?Math.round((12000-a.at)/120):0);}
  room.status="reveal"; broadcast(room);
}
io.on("connection",socket=>{
  socket.on("host:create",()=>makeRoom(socket));
  socket.on("player:join",({code,name})=>{
    const room=rooms.get(String(code||"").toUpperCase());
    if(!room){socket.emit("join:error","Комната не найдена. Проверьте код.");return;}
    if(room.players.size>=8){socket.emit("join:error","В комнате уже 8 игроков.");return;}
    const clean=String(name||"Игрок").trim().slice(0,18)||"Игрок";
    const p={id:socket.id,name:clean,score:0,avatar:["😎","🐸","🦊","🐼","👽","🦄","🐙","🐯"][room.players.size]};
    room.players.set(socket.id,p); socket.join(room.code); socket.emit("join:ok",{code:room.code,id:socket.id}); broadcast(room);
  });
  socket.on("host:start",({code:c})=>{const r=rooms.get(c);if(r&&r.host===socket.id&&r.status==="lobby"&&r.players.size>=2)startRound(r);});
  socket.on("host:next",({code:c})=>{const r=rooms.get(c);if(r&&r.host===socket.id&&r.status==="reveal")startRound(r);});
  socket.on("player:answer",({code:c,choice})=>{
    const r=rooms.get(c); if(!r||r.status!=="playing"||!r.players.has(socket.id)||r.answers.has(socket.id))return;
    const ch=Number(choice); if(!Number.isInteger(ch)||ch<0||ch>=r.current.choices.length)return;
    r.answers.set(socket.id,{choice:ch,at:Date.now()-(r.roundStarted||Date.now())}); broadcast(r);
  });
  socket.on("disconnect",()=>{
    for(const r of rooms.values()){
      if(r.host===socket.id){r.host=null;broadcast(r);}
      if(r.players.delete(socket.id))broadcast(r);
      if(!r.host&&r.players.size===0){clearTimeout(r.timer);rooms.delete(r.code);}
    }
  });
});
const PORT=process.env.PORT||3000;
server.listen(PORT,()=>console.log(`Своя игра 358 запущена на порту ${PORT}`));