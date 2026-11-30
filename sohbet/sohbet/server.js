const http=require("http"),fs=require("fs"),path=require("path"),crypto=require("crypto"),os=require("os");
const PORT=process.env.PORT||3000,DD=process.env.DATA_DIR||__dirname,DB=path.join(DD,"data.json"),UP=path.join(DD,"uploads"),PUB=path.join(__dirname,"public");
fs.mkdirSync(UP,{recursive:true});
let db={users:{},sessions:{},friends:{},messages:{},groups:{},blocks:{},seen:{}};
try{db=Object.assign(db,JSON.parse(fs.readFileSync(DB,"utf8")))}catch(e){}
let tm=null;const save=()=>{clearTimeout(tm);tm=setTimeout(()=>{fs.writeFileSync(DB+".tmp",JSON.stringify(db));fs.renameSync(DB+".tmp",DB)},300)};
const socks=new Map(),ALPHA="ABCDEFGHJKLMNPQRSTUVWXYZ23456789",FILE=/^\/files\/[a-f0-9]{32}\.\w+$/;
const byCode=c=>Object.values(db.users).find(u=>u.code===c);
const genCode=()=>{for(;;){const s=[...crypto.randomBytes(8)].map(x=>ALPHA[x%32]).join(""),c=s.slice(0,4)+"-"+s.slice(4);if(!byCode(c))return c}};
const hashPw=(p,s)=>crypto.scryptSync(p,s,32).toString("hex");
const cid=(a,b)=>[a,b].sort().join("_"),isG=c=>c.startsWith("g_");
const body=req=>new Promise(r=>{let s="";req.on("data",c=>{s+=c;if(s.length>100000)req.destroy()});req.on("end",()=>{try{r(JSON.parse(s||"{}"))}catch(e){r({})}})});
const json=(res,c,o)=>{res.writeHead(c,{"Content-Type":"application/json"});res.end(JSON.stringify(o))};
function frame(str){const p=Buffer.from(str),n=p.length;let h;if(n<126)h=Buffer.from([129,n]);else if(n<65536){h=Buffer.alloc(4);h[0]=129;h[1]=126;h.writeUInt16BE(n,2)}else{h=Buffer.alloc(10);h[0]=129;h[1]=127;h.writeBigUInt64BE(BigInt(n),2)}return Buffer.concat([h,p])}
const send=(code,o)=>{const f=frame(JSON.stringify(o));(socks.get(code)||[]).forEach(s=>s.write(f))};
const notify=m0=>{const {hide=[],...m}=m0;if(isG(m.to))((db.groups[m.to]||{}).members||[]).forEach(r=>!hide.includes(r)&&send(r,{t:"msg",chat:m.to,m}));else{send(m.from,{t:"msg",chat:m.to,m});if(!hide.includes(m.to))send(m.to,{t:"msg",chat:m.from,m})}};
const inChat=(me,c)=>isG(c)?((db.groups[c]||{}).members||[]).includes(me.code):(db.friends[me.code]||[]).includes(c);
const blk=(a,b)=>(db.blocks[a]||[]).includes(b);
const prof=(c,v)=>{const u=byCode(c);if(!u)return{code:c,name:"Silinmiş kullanıcı",photo:"",bio:"",blocked:false};const hid=!!v&&v!==c&&(blk(v,c)||blk(c,v));return{code:u.code,name:u.name,photo:hid?"":(u.photo||""),bio:hid?"":(u.bio||""),blocked:!!v&&blk(v,c)}};
const meta=(me,key)=>{const ms=(db.messages[key]||[]).filter(m=>!(m.hide||[]).includes(me.code)),s=((db.seen[key]||{})[me.code])||0,l=ms[ms.length-1];return{unread:ms.filter(m=>m.from!==me.code&&m.ts>s).length,last:l?{from:l.from,kind:l.kind,text:l.kind==="text"?l.text.slice(0,60):"",ts:l.ts}:null}};
function dropMember(g,code){const own=g.owner||g.members[0];g.members=g.members.filter(c=>c!==code);if(!g.members.length){delete db.groups[g.id];delete db.messages[g.id];return}if(own===code)g.owner=g.members[Math.floor(Math.random()*g.members.length)]}
const MIME={".html":"text/html; charset=utf-8",".js":"text/javascript",".json":"application/json",".webmanifest":"application/manifest+json",".png":"image/png",".jpg":"image/jpeg",".webp":"image/webp",".webm":"audio/webm",".mp4":"audio/mp4",".ogg":"audio/ogg",".mp3":"audio/mpeg"};
const srv=http.createServer(async(req,res)=>{
 const url=new URL(req.url,"http://x"),p=url.pathname,POST=req.method==="POST";
 if(p.startsWith("/api/")){try{
  if(POST&&(p==="/api/register"||p==="/api/login")){
   const {name="",pass=""}=await body(req),n=String(name).trim(),k=n.toLowerCase();
   if(n.length<2||n.length>20||String(pass).length<4)return json(res,400,{error:"Kullanıcı adı 2-20 karakter, şifre en az 4 karakter olmalı."});
   let u=db.users[k];
   if(p==="/api/register"){if(u)return json(res,409,{error:"Bu kullanıcı adı alınmış."});const salt=crypto.randomBytes(16).toString("hex");u=db.users[k]={name:n,salt,hash:hashPw(String(pass),salt),code:genCode()}}
   else if(!u||u.hash!==hashPw(String(pass),u.salt))return json(res,401,{error:"Kullanıcı adı ya da şifre yanlış."});
   const tok=crypto.randomBytes(24).toString("hex");db.sessions[tok]=k;save();
   return json(res,200,{token:tok,name:u.name,code:u.code,photo:u.photo||"",bio:u.bio||""});
  }
  const t=(req.headers.authorization||"").replace("Bearer ","")||url.searchParams.get("token"),me=db.users[db.sessions[t]];
  if(!me)return json(res,401,{error:"Giriş gerekli."});
  const fr=db.friends[me.code]||[];
  if(p==="/api/me")return json(res,200,{name:me.name,code:me.code,photo:me.photo||"",bio:me.bio||""});
  if(p==="/api/friends")return json(res,200,fr.map(c=>({...prof(c,me.code),...meta(me,cid(me.code,c))})));
  if(p==="/api/groups")return json(res,200,Object.values(db.groups).filter(g=>g.members.includes(me.code)).map(g=>({id:g.id,name:g.name,photo:g.photo,owner:g.owner||g.members[0],members:g.members.map(c=>prof(c,me.code)),...meta(me,g.id)})));
  if(POST&&p==="/api/friend"){
   const raw=String((await body(req)).code||"").toUpperCase().replace(/[^A-Z0-9]/g,"");
   const c=raw.slice(0,4)+"-"+raw.slice(4),f=raw.length===8&&byCode(c);
   if(!f)return json(res,404,{error:"Bu kodla kayıtlı kullanıcı bulunamadı."});
   if(c===me.code)return json(res,400,{error:"Bu senin kendi kodun."});
   for(const [a,b] of [[me.code,c],[c,me.code]]){db.friends[a]=db.friends[a]||[];if(!db.friends[a].includes(b))db.friends[a].push(b)}
   save();send(me.code,{t:"refresh"});send(c,{t:"refresh"});
   return json(res,200,{code:c,name:f.name});
  }
  if(POST&&p==="/api/unfriend"){
   const c=String((await body(req)).code||"");
   for(const [a,b] of [[me.code,c],[c,me.code]])db.friends[a]=(db.friends[a]||[]).filter(x=>x!==b);
   save();send(me.code,{t:"refresh"});send(c,{t:"refresh"});return json(res,200,{});
  }
  if(POST&&p==="/api/group"){
   const b=await body(req),name=String(b.name||"").trim().slice(0,30),mem=[...new Set((b.members||[]).map(String).filter(c=>fr.includes(c)))];
   if(!name||!mem.length)return json(res,400,{error:"Grup adı ve en az bir kişi gerekli."});
   const id="g_"+crypto.randomBytes(8).toString("hex");
   db.groups[id]={id,name,photo:FILE.test(b.photo||"")?b.photo:"",owner:me.code,members:[me.code,...mem]};
   save();db.groups[id].members.forEach(r=>send(r,{t:"refresh"}));return json(res,200,{id});
  }
  if(POST&&p==="/api/leave"){
   const id=String((await body(req)).id||""),g=db.groups[id];
   if(g&&g.members.includes(me.code)){const rest=g.members.filter(c=>c!==me.code);dropMember(g,me.code);save();rest.forEach(r=>send(r,{t:"refresh"}))}
   send(me.code,{t:"refresh"});return json(res,200,{});
  }
  if(POST&&p==="/api/delete-account"){
   const code=me.code;
   for(const f of fr){db.friends[f]=(db.friends[f]||[]).filter(x=>x!==code);delete db.messages[cid(code,f)];send(f,{t:"refresh"})}
   delete db.friends[code];delete db.blocks[code];
   for(const g of Object.values(db.groups))if(g.members.includes(code)){const rest=g.members.filter(c=>c!==code);dropMember(g,code);rest.forEach(r=>send(r,{t:"refresh"}))}
   for(const [tk,k] of Object.entries(db.sessions))if(db.users[k]===me)delete db.sessions[tk];
   for(const k in db.users)if(db.users[k]===me)delete db.users[k];
   save();(socks.get(code)||[]).forEach(s=>s.destroy());return json(res,200,{});
  }
  if(POST&&p==="/api/profile"){
   const b=await body(req),n=String(b.name||"").trim();
   if(n.length<2||n.length>20)return json(res,400,{error:"İsim 2-20 karakter olmalı."});
   me.name=n;if(typeof b.bio==="string")me.bio=b.bio.trim().slice(0,150);if(typeof b.photo==="string"&&(b.photo===""||FILE.test(b.photo)))me.photo=b.photo;save();
   const to=new Set(fr);Object.values(db.groups).forEach(g=>g.members.includes(me.code)&&g.members.forEach(c=>to.add(c)));to.forEach(c=>send(c,{t:"refresh"}));
   return json(res,200,prof(me.code,me.code));
  }
  if(POST&&p==="/api/block"){
   const b=await body(req),c=String(b.code||""),u=byCode(c);
   if(!u||c===me.code)return json(res,400,{error:"Geçersiz kullanıcı."});
   let l=(db.blocks[me.code]||[]).filter(x=>x!==c);if(b.on)l.push(c);db.blocks[me.code]=l;
   save();send(me.code,{t:"refresh"});send(c,{t:"refresh"});return json(res,200,{blocked:!!b.on});
  }
  if(POST&&p==="/api/group-remove"){
   const b=await body(req),g=db.groups[String(b.id||"")],c=String(b.code||"");
   if(!g||(g.owner||g.members[0])!==me.code)return json(res,403,{error:"Sadece grup yöneticisi birini çıkarabilir."});
   if(c===me.code||!g.members.includes(c))return json(res,400,{error:"Geçersiz kişi."});
   const all=[...g.members];dropMember(g,c);save();all.forEach(r=>send(r,{t:"refresh"}));return json(res,200,{});
  }
  if(POST&&p==="/api/seen"){
   const chat=String((await body(req)).chat||"");
   if(!inChat(me,chat))return json(res,403,{error:"Erişim yok."});
   const key=isG(chat)?chat:cid(me.code,chat),ts=Date.now();(db.seen[key]=db.seen[key]||{})[me.code]=ts;save();
   const to=isG(chat)?db.groups[chat].members.filter(c=>c!==me.code):[chat];
   to.forEach(c=>{if(!blk(c,me.code)&&!blk(me.code,c))send(c,{t:"seen",chat:isG(chat)?chat:me.code,code:me.code,ts})});
   return json(res,200,{});
  }
  if(p==="/api/seenmap"){
   const chat=url.searchParams.get("code")||"";
   if(!inChat(me,chat))return json(res,403,{error:"Erişim yok."});
   const key=isG(chat)?chat:cid(me.code,chat),sm=db.seen[key]||{},out={};
   for(const c in sm)if(c!==me.code&&!blk(c,me.code)&&!blk(me.code,c))out[c]=sm[c];
   return json(res,200,out);
  }
  if(POST&&p==="/api/signal"){
   const b=await body(req),msg=b.msg;
   if(!msg||typeof msg!=="object")return json(res,400,{error:"Geçersiz."});
   const reach=c=>fr.includes(c)||Object.values(db.groups).some(g=>g.members.includes(me.code)&&g.members.includes(c));
   [...new Set((Array.isArray(b.to)?b.to:[]).map(String))].slice(0,30).forEach(c=>{
    if(c===me.code||!byCode(c)||!reach(c)||blk(c,me.code)||blk(me.code,c))return;
    send(c,{t:"sig",from:me.code,fromProf:prof(me.code,c),msg});
   });
   return json(res,200,{});
  }
  if(POST&&p==="/api/group-add"){
   const b=await body(req),g=db.groups[String(b.id||"")];
   if(!g||!g.members.includes(me.code))return json(res,403,{error:"Erişim yok."});
   const add=[...new Set((b.members||[]).map(String).filter(c=>fr.includes(c)&&!g.members.includes(c)))];
   g.members.push(...add);save();g.members.forEach(r=>send(r,{t:"refresh"}));return json(res,200,{added:add.length});
  }
  if(p==="/api/messages"){
   const c=url.searchParams.get("code")||"",after=+url.searchParams.get("after")||0;
   if(!inChat(me,c))return json(res,403,{error:"Erişim yok."});
   return json(res,200,(db.messages[isG(c)?c:cid(me.code,c)]||[]).filter(m=>m.ts>after&&!(m.hide||[]).includes(me.code)).slice(-300).map(({hide,...r})=>r));
  }
  if(POST&&p==="/api/send"){
   const b=await body(req),to=String(b.to||""),kind=["image","audio"].includes(b.kind)?b.kind:"text",tx=String(b.text||"").trim().slice(0,2000),u=String(b.url||"");
   if(!inChat(me,to)||(kind==="text"?!tx:!FILE.test(u)))return json(res,400,{error:"Gönderilemedi."});
   const m={id:/^[\w-]{8,40}$/.test(b.id||"")?b.id:crypto.randomUUID(),from:me.code,to,kind,ts:Date.now()};
   if(kind==="text")m.text=tx;else m.url=u;
   const rcp=isG(to)?db.groups[to].members.filter(c=>c!==me.code):[to],hide=rcp.filter(c=>blk(c,me.code));if(hide.length)m.hide=hide;
   const key=isG(to)?to:cid(me.code,to);(db.messages[key]=db.messages[key]||[]).push(m);save();notify(m);
   const {hide:_h,...pub}=m;return json(res,200,pub);
  }
  if(POST&&p==="/api/upload"){
   const ct=(req.headers["content-type"]||"").split(";")[0],ext={"image/jpeg":"jpg","image/png":"png","image/webp":"webp","audio/webm":"webm","audio/mp4":"mp4","audio/ogg":"ogg","audio/mpeg":"mp3"}[ct];
   if(!ext)return json(res,400,{error:"Dosya türü desteklenmiyor."});
   const ch=[];let n=0;
   for await(const c of req){n+=c.length;if(n>4e6)return json(res,413,{error:"Dosya çok büyük (en fazla 4 MB)."});ch.push(c)}
   const name=crypto.randomBytes(16).toString("hex")+"."+ext;fs.writeFileSync(path.join(UP,name),Buffer.concat(ch));
   return json(res,200,{url:"/files/"+name});
  }
  return json(res,404,{error:"Bulunamadı"});
 }catch(e){return json(res,500,{error:"Sunucu hatası"})}}
 if(p.startsWith("/files/")){
  const f=path.basename(p),fp=path.join(UP,f);
  if(!/^[a-f0-9]{32}\.\w+$/.test(f)||!fs.existsSync(fp)){res.writeHead(404);return res.end()}
  const sz=fs.statSync(fp).size,ty=MIME[path.extname(f)]||"application/octet-stream",r=/bytes=(\d*)-(\d*)/.exec(req.headers.range||"");
  if(r){const s=r[1]?+r[1]:0,e=r[2]?Math.min(+r[2],sz-1):sz-1;res.writeHead(206,{"Content-Type":ty,"Accept-Ranges":"bytes","Content-Range":`bytes ${s}-${e}/${sz}`,"Content-Length":e-s+1});return fs.createReadStream(fp,{start:s,end:e}).pipe(res)}
  res.writeHead(200,{"Content-Type":ty,"Accept-Ranges":"bytes","Content-Length":sz});return fs.createReadStream(fp).pipe(res);
 }
 const fp=path.normalize(path.join(PUB,p==="/"?"index.html":p));
 if(!fp.startsWith(PUB)||!fs.existsSync(fp)||fs.statSync(fp).isDirectory()){res.writeHead(404);return res.end("Bulunamadı")}
 res.writeHead(200,{"Content-Type":MIME[path.extname(fp)]||"application/octet-stream"});fs.createReadStream(fp).pipe(res);
});
srv.on("upgrade",(req,sock)=>{
 const url=new URL(req.url,"http://x"),me=db.users[db.sessions[url.searchParams.get("token")]],k=req.headers["sec-websocket-key"];
 if(url.pathname!=="/ws"||!me||!k)return sock.destroy();
 sock.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: "+crypto.createHash("sha1").update(k+"258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64")+"\r\n\r\n");
 if(!socks.has(me.code))socks.set(me.code,new Set());socks.get(me.code).add(sock);
 const iv=setInterval(()=>sock.write(Buffer.from([0x89,0])),25000);
 const end=()=>{clearInterval(iv);socks.get(me.code).delete(sock);sock.destroy()};
 sock.on("data",b=>{if((b[0]&15)===8)end()});sock.on("close",end);sock.on("error",end);
});
srv.listen(PORT,"0.0.0.0",()=>{
 console.log("\nSohbet çalışıyor!\n  Bu bilgisayarda:  http://localhost:"+PORT);
 for(const l of Object.values(os.networkInterfaces()))for(const i of l)if(i.family==="IPv4"&&!i.internal)console.log("  Aynı Wi-Fi'daki arkadaşlar:  http://"+i.address+":"+PORT);
 console.log("\nKapatmak için bu pencereyi kapatın (Ctrl+C).\n");
});
