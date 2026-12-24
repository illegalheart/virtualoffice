// dist/main.js をローカルで検証するハーネス。
// Durable Object の ctx.storage.sql を node:sqlite で模擬し、
// セットアップ→マスター登録→招待→2人目→チャット→権限→ログアウトを通す。
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import worker, { Office } from "./dist/main.js";

const setupCode = readFileSync(new URL("./setup-code.txt", import.meta.url), "utf8").trim();
const gatePassword = readFileSync(new URL("./gate-password.txt", import.meta.url), "utf8").trim();

class FakeWS {
  constructor() { this.sent = []; this.closed = false; this.att = null; }
  send(m) { if (this.closed) throw new Error("closed"); this.sent.push(m); }
  close() { this.closed = true; }
  serializeAttachment(v) { this.att = v; }
  deserializeAttachment() { return this.att; }
  lastState() {
    for (let i = this.sent.length - 1; i >= 0; i--) {
      const m = JSON.parse(this.sent[i]);
      if (m.type === "state") return m.state;
    }
    return null;
  }
}
globalThis.WebSocketPair = class { constructor() { this[0] = new FakeWS(); this[1] = new FakeWS(); } };
const RealResponse = globalThis.Response;
globalThis.Response = class extends RealResponse {
  constructor(body, init = {}) {
    if (init.status === 101) { super(null, { status: 200 }); this._status = 101; this.webSocket = init.webSocket; }
    else super(body, init);
  }
  get status() { return this._status ?? super.status; }
};

function makeOffice(env = {}) {
  const db = new DatabaseSync(":memory:");
  const sql = {
    exec(q, ...params) {
      // DO SQLite は複数文を一度に実行できる。node:sqlite は prepare が単文のみ。
      if (params.length === 0 && q.includes(";")) {
        db.exec(q);
        return { toArray: () => [] };
      }
      const stmt = db.prepare(q);
      if (/^\s*(select|pragma)/i.test(q)) return { toArray: () => stmt.all(...params) };
      stmt.run(...params);
      return { toArray: () => [] };
    },
  };
  const waits = [], sockets = [];
  let alarmAt = null;
  const ctx = {
    storage: {
      sql,
      transactionSync(fn) { db.exec("BEGIN"); try { fn(); db.exec("COMMIT"); } catch (e) { db.exec("ROLLBACK"); throw e; } },
      async setAlarm(t) { alarmAt = t; },
      async getAlarm() { return alarmAt; },
    },
    blockConcurrencyWhile(fn) { return fn(); },
    waitUntil(p) { waits.push(p); },
    acceptWebSocket(ws) { sockets.push(ws); },
    getWebSockets() { return sockets.filter((ws) => !ws.closed); },
  };
  const office = new Office(ctx, env);
  return { office, waits, sockets };
}

const { office, sockets } = makeOffice();
const ORIGIN = "https://virtualoffice.example.workers.dev";
let cookie = "";
async function api(op, params = {}, useCookie = true) {
  const res = await office.fetch(new Request(ORIGIN + "/api", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: ORIGIN,
      "cf-connecting-ip": "203.0.113.1",
      ...(useCookie && cookie ? { Cookie: cookie } : {}),
    },
    body: JSON.stringify({ op, ...params }),
  }));
  const set = res.headers.get("set-cookie");
  if (set && useCookie) {
    const m = set.match(/dotSession=([^;]*)/);
    if (m) cookie = m[1] ? "dotSession=" + m[1] : "";
  }
  return { status: res.status, body: await res.json() };
}
let pass = 0, fail = 0;
function eq(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log((ok ? "PASS" : "FAIL") + " " + name + (ok ? "" : ` got=${JSON.stringify(got)} want=${JSON.stringify(want)}`));
  ok ? pass++ : fail++;
}

// init: 空オフィス
let r = await api("init");
eq("init first", r.body.first, true);
eq("init uid null", r.body.uid, null);
eq("init enabled empty", r.body.enabled, []);

// セットアップコードなし/違いではマスター登録できない
r = await api("register", { name: "攻撃者", email: "evil@example.com", password: "password1234", code: "WRONG-CODE-XXXX" });
eq("register wrong setup code rejected", r.status, 400);
r = await api("init");
eq("still first after attack", r.body.first, true);

// 正しいコードでマスター登録
r = await api("register", { name: "かんた", email: "master@example.com", password: "password1234", code: setupCode });
eq("master register ok", r.body.ok, true);
r = await api("init");
eq("master uid 0", r.body.uid, 0);
eq("master role", r.body.role, "master");
eq("not first anymore", r.body.first, false);

// Google Workspace: production-like redirects, mocked token and Chat API
{
  const prev = globalThis.fetch;
  const scope = "https://www.googleapis.com/auth/chat.users.availability";
  const url = "https://chat.googleapis.com/v1/users/me/availability";
  office.cfg.google = {id:"client", secret:"secret"};
  office.enabled.push("google");
  const oauth = async args => api("oauth", {provider:"google", ...args});
  eq("write requires login", (await api("oauth",{provider:"google",write:true,sync:true},false)).status,400);
  const scopes = async args => new URL((await oauth(args)).body.url).searchParams.get("scope");
  eq("login does not request Chat", (await scopes({})).includes("chat."),false);
  eq("read only", (await scopes({sync:true})).endsWith(scope+".readonly"),true);
  const query = new URL((await oauth({sync:true,write:true})).body.url).searchParams;
  eq("write without DM",query.get("scope"),"openid profile email "+scope);
  const state=query.get("state"), writes=[];
  let status={state:"ACTIVE"};
  globalThis.fetch=async (u,opts)=>{
    if(u==="https://oauth2.googleapis.com/token") return Response.json({access_token:"mock",scope});
    if(u==="https://openidconnect.googleapis.com/v1/userinfo") return Response.json({sub:"user"});
    if(u===url) return Response.json(status);
    if(u===url+"?updateMask=customStatus" && opts.method==="PATCH"){
      const v=JSON.parse(opts.body);
      writes.push(v);
      status={state:"ACTIVE",...v};
      return Response.json(status);
    }
    throw Error("unexpected endpoint");
  };
  const result=await office.fetch(new Request(query.get("redirect_uri")+"?code=test&state="+state,{headers:{Cookie:cookie+"; dotFlow="+state}}));
  eq("Google callback",result.status,303);
  cookie=result.headers.get("set-cookie").match(/dotSession=[^;]+/)[0];
  const source=office.sources.get(0);
  eq("write consent",source.write,true);
  async function change(mode){
    await api("profile",{value:{...office.data.people[0],mode}});
    await source.pending;
  }
  await change(3);
  eq("break with expiry",writes[0]?.customStatus?.text==="休憩中" && Date.parse(writes[0]?.customStatus?.expireTime)>Date.now(),true);
  await change(3);
  await change(1);
  eq("clear once",writes.map(v=>!!v.customStatus),[true,false]);
  status.customStatus={text:"private"};
  await change(3);
  await change(-1);
  eq("preserve existing status",writes.length,2);
  await api("unlink",{provider:"google"});
  office.enabled.pop();
  delete office.cfg.google;
  globalThis.fetch=prev;
}

// 状態取得 (ポーリング相当)
r = await api("state");
eq("state people 1", r.body.people.length, 1);
eq("state names", r.body.names, ["営業チーム", "開発チーム"]);
eq("master online auto=0", r.body.people[0].auto, 0);

// 招待コード発行 → 2人目登録 (別セッション)
r = await api("invite", { g: 1 });
const inviteCode = r.body.code;
eq("invite code issued", typeof inviteCode, "string");
const masterCookie = cookie; cookie = "";
r = await api("register", { name: "社員A", email: "a@example.com", password: "password5678", code: inviteCode });
eq("member register ok", r.body.ok, true);
r = await api("init");
eq("member uid 1", r.body.uid, 1);
eq("member role", r.body.role, "member");

// 招待コード再利用不可
let memberCookie = cookie; cookie = "";
r = await api("register", { name: "社員B", email: "b@example.com", password: "password9999", code: inviteCode });
eq("invite reuse rejected", r.status, 400);

// グループチャット + 個別メッセージ (社員A → マスター)
cookie = memberCookie;
r = await api("group", { group: 1, text: "おはようございます" });
eq("group chat stored", r.body.groupMessages.map((m) => m.body), ["おはようございます"]);
r = await api("send", { to: 0, kind: "chat", text: "個別です" });
eq("dm sent, in own messages", r.body.messages.map((m) => m.body), ["個別です"]);

// プロフィール更新
r = await api("profile", { value: { mode: 1, fav: [0], hair: 1, tint: 2, shirt: 3, glasses: 0, place: "自宅", pref: "通常", note: "集中してます" } });
eq("profile note", r.body.people[1].note, "集中してます");
{
 const until=Date.now()+3600000;
 const quick=async patch=>(await api("quickProfile",patch)).body.people[1];
 const saved=await quick({note:"外出中",until,mode:4});
 eq("quick fields only",[saved.note,saved.until,saved.mode],["外出中",until,1]);
 eq("quick reject past",(await api("quickProfile",{note:"fail",until:1})).status,400);
 eq("quick reject long",(await api("quickProfile",{note:"x".repeat(61)})).status,400);
 const cleared=await quick({until:0});
 eq("clear only return time",[cleared.until,cleared.note],[0,"外出中"]);
 await quick({note:r.body.people[1].note});
}
eq("profile mode", r.body.people[1].mode, 1);
{
  const value={...r.body.people[1],head:45,hand:24,neck:24,shoes:24};
  const updated=await api("profile",{value});
  const {head,hand,neck,shoes}=updated.body.people[1];
  eq("avatar inventory persisted",[head,hand,neck,shoes],[45,24,24,24]);
  eq("reject invalid accessory",(await api("profile",{value:{...value,hand:25}})).status,400);
}

// 一般社員は管理操作・招待不可
r = await api("invite", { g: 0 });
eq("member cannot invite", r.status, 400);
r = await api("roleDirectory");
eq("member cannot roleDirectory", r.status, 400);

// マスター: 権限付与 → 社員Aが管理者になる
cookie = masterCookie;
r = await api("roleDirectory");
eq("roleDirectory users", r.body.users.map((u) => u.role), ["master", "member"]);
r = await api("roleChange", { target: 1, role: "admin", previous: "member" });
eq("roleChange ok", r.body.ok, true);
{
 const transfer=(action,fields={})=>api("transferMaster",{action,...fields});
 const info=async()=> (await api("transferInfo")).body;
 const request=()=>transfer("request",{target:1,confirm:"password1234"});
 eq("transfer password required",(await transfer("request",{target:1,confirm:"wrong"})).status,400);
 eq("transfer request",(await request()).status,200);
 const id=(await info()).pending.id;
 eq("single pending",(await request()).status,400);
 eq("no self approval",(await transfer("accept",{id,confirm:"password1234"})).status,400);
 eq("cancel",(await transfer("cancel",{id})).status,200);
 await request();
 cookie=memberCookie;
 eq("obsolete request",(await transfer("accept",{id,confirm:"password5678"})).status,400);
 const next=(await info()).pending.id;
 eq("recipient alert",(await api("state")).body.transferPending,true);
 eq("recipient password required",(await transfer("accept",{id:next,confirm:"wrong"})).status,400);
 eq("accept",(await transfer("accept",{id:next,confirm:"password5678"})).status,200);
 eq("transfer replay rejected",(await transfer("accept",{id:next,confirm:"password5678"})).status,400);
 eq("master switched",[office.roleOf(0),office.roleOf(1)],["admin","master"]);
 eq("history",(await info()).history.map(v=>v.status),["accepted","cancelled"]);
 await transfer("request",{target:0,confirm:"password5678"});
 const back=(await info()).pending.id;
 cookie=masterCookie;
 eq("former master cannot grant",(await api("roleDirectory")).status,400);
 eq("restore in test",(await transfer("accept",{id:back,confirm:"password1234"})).status,200);
 await request();
 office.run("UPDATE master_transfers SET expires=0 WHERE status='pending'");
 eq("expired not actionable",(await info()).pending,null);
 await request();
}
cookie = memberCookie;
r = await api("init");
eq("member now admin", r.body.role, "admin");
r = await api("invite", { g: 0 });
eq("admin can invite", typeof r.body.code, "string");

// マスターが管理者を解除すると、その人の未使用招待も無効化
const adminInvite = r.body.code;
cookie = masterCookie;
r = await api("roleChange", { target: 1, role: "member", previous: "admin" });
eq("demote ok", r.body.ok, true);
eq("demotion voids pending transfer",(await api("transferInfo")).body.history[0].status,"invalid");
cookie = "";
r = await api("register", { name: "社員C", email: "c@example.com", password: "password0000", code: adminInvite });
eq("demoted admin invite invalidated", r.status, 400);

// manage (グループ名変更+お知らせ)
cookie = masterCookie;
r = await api("state");
const rev = r.body.rev;
r = await api("manage", { rev, value: {
  names: ["その他", "開発チーム"], themes: [0, 1],
  posts: [{ title: "お知らせ", body: "テスト", g: -1 }],
  people: r.body.people.map((p) => ({ name: p.name, g: p.g, seat: p.seat })),
} });
eq("manage names", r.body.names, ["その他", "開発チーム"]);
eq("manage posts", r.body.posts.length, 1);

// ログアウト → セッション無効、再ログイン可、パスワード違い拒否
r = await api("logout");
eq("logout ok", r.status, 200);
r = await api("state");
eq("after logout 401", r.status, 401);
r = await api("login", { email: "master@example.com", password: "wrong-password" });
eq("wrong password rejected", r.status, 400);
r = await api("login", { email: "master@example.com", password: "password1234" });
eq("login ok", r.body.ok, true);
r = await api("init");
eq("login uid 0", r.body.uid, 0);

{
  const {office:demo,sockets:peers}=makeOffice();
  demo.data.people=[0,1,2,3,4].map(id=>({id,g:id===3?1:0,seat:id,spot:id===4?"s:rooftop":""}));
  for(const p of demo.data.people){
    const ws=new FakeWS();
    ws.serializeAttachment({uid:p.id,exp:Date.now()+60000});
    peers.push(ws);
  }
  const speak=(room,near=false)=>demo.webSocketMessage(peers[0],JSON.stringify({type:"say",room,near,text:"hello"}));
  const counts=()=>peers.map(w=>w.sent.length);
  speak("g0:desk",true);
  eq("adjacent seats only",counts(),[1,1,0,0,0]);
  speak("g0:desk");
  eq("desk chat stays on floor",counts(),[2,2,1,0,0]);
  speak("g1:desk");
  eq("cannot spoof floor",counts(),[2,2,1,0,0]);
  demo.data.people[0].spot="m0";
  demo.data.people[3].spot="g0:m0";
  speak("g0:m0");
  eq("meeting chat includes visitor only",counts(),[3,2,1,1,0]);
  eq("quick messages not stored in chat",demo.one("SELECT count(*) AS n FROM messages").n+demo.one("SELECT count(*) AS n FROM group_chat").n,0);
  const meet=(room,text)=>demo.webSocketMessage(peers[0],JSON.stringify({type:"meeting",room,text}));
  meet("g0:r0","https://meet.google.com/test");
  meet("g0:m0","javascript:alert(1)");
  eq("reject forged or unsafe link",demo.meetings.size,0);
  meet("g0:m0","https://meet.google.com/test");
  eq("meeting link only goes to participants",counts(),[4,2,1,2,0]);
  demo.webSocketMessage(peers[0],JSON.stringify({type:"eraseSpeech",id:3,room:"g0:m0"}));
  eq("only erase own speech",JSON.parse(peers[3].sent.at(-1)).id,0);
  eq("erase confined to meeting",counts(),[5,2,1,3,0]);
  demo.clearSpace(0);
  eq("link removed on exit",demo.meetings.size,0);
  const now=Date.now();
  demo.activity.set(0,now-43200000);
  demo.activity.set(1,now-43199999);
  demo.webSocketMessage(peers[0],"ping");
  demo.expireIdle(now);
  eq("12h idle, ping ignored",demo.data.people[0].mode,4);
  eq("idle clears room",demo.data.people[0].spot,"");
  eq("before 12h still active",!!demo.data.people[1].idleOut,false);
  eq("no speech in persisted state",JSON.stringify(demo.data).includes("hello"),false);
}

// WebSocket接続とプッシュ
async function connectWS(cookieValue) {
  const before = sockets.length;
  const res = await office.fetch(new Request(ORIGIN + "/ws", {
    headers: { Upgrade: "websocket", Cookie: cookieValue },
  }));
  return { res, ws: sockets[before] };
}
let wsRes = await office.fetch(new Request(ORIGIN + "/ws", { headers: { Upgrade: "websocket" } }));
eq("WS without login 401", wsRes.status, 401);
const masterCookie2 = cookie; // ログアウト後の再ログインでセッションが変わっている
const masterWS = await connectWS(masterCookie2);
eq("WS master connected 101", masterWS.res.status, 101);
eq("WS initial state pushed", masterWS.ws.lastState()?.uid, 0);
const memberWS = await connectWS(memberCookie);
eq("WS member connected 101", memberWS.res.status, 101);
eq("WS master sees member online", masterWS.ws.lastState().people[1].auto !== 8, true);

// グループチャット送信がプッシュされる
cookie = memberCookie;
const beforeGroup = masterWS.ws.sent.length;
r = await api("group", { group: 1, text: "プッシュ確認" });
eq("other group receives no packet", masterWS.ws.sent.length, beforeGroup);
const pushedGroup = memberWS.ws.lastState().groupMessages.at(-1);
eq("group msg pushed to sender", pushedGroup.body, "プッシュ確認");
// 編集: 編集済みフラグ付きでプッシュ
r = await api("editGroup", { id: pushedGroup.id, text: "プッシュ確認（修正）" });
let editedGroup = memberWS.ws.lastState().groupMessages.find((m) => m.id === pushedGroup.id);
eq("group edit applied+marked", [editedGroup.body, editedGroup.edited > 0], ["プッシュ確認（修正）", true]);
// 他人のメッセージは編集・削除できない
cookie = masterCookie2;
r = await api("editGroup", { id: pushedGroup.id, text: "乗っ取り" });
eq("cannot edit other's group msg", r.status, 400);
r = await api("deleteGroup", { id: pushedGroup.id });
eq("cannot delete other's group msg", r.status, 400);
// 削除: 本文が消え、削除跡が残る
cookie = memberCookie;
r = await api("deleteGroup", { id: pushedGroup.id });
let deletedGroup = memberWS.ws.lastState().groupMessages.find((m) => m.id === pushedGroup.id);
eq("group delete tombstone", [deletedGroup.body, deletedGroup.deleted], ["", 1]);
r = await api("editGroup", { id: pushedGroup.id, text: "復活" });
eq("cannot edit deleted msg", r.status, 400);

// DM編集・削除と相手へのプッシュ
r = await api("send", { to: 0, kind: "chat", text: "DMテスト" });
const dm = r.body.messages.at(-1);
eq("DM pushed to recipient", masterWS.ws.lastState().messages.at(-1).body, "DMテスト");
r = await api("editMessage", { id: dm.id, text: "DMテスト修正" });
let editedDm = masterWS.ws.lastState().messages.find((m) => m.id === dm.id);
eq("DM edit pushed+marked", [editedDm.body, editedDm.edited > 0], ["DMテスト修正", true]);
r = await api("deleteMessage", { id: dm.id });
let deletedDm = masterWS.ws.lastState().messages.find((m) => m.id === dm.id);
eq("DM delete tombstone pushed", [deletedDm.body, deletedDm.deleted], ["", 1]);

// Compare a cold periodic update with a full state push for a 40-seat group.
{
  const { office: floor, sockets: clients } = makeOffice();
  floor.data.people = Array.from({length:40}, (_,id) => ({id, g:0, seat:id, name:"test"+id}));
  for (let uid=0;uid<40;uid++) {
    const ws = new FakeWS();
    ws.serializeAttachment({uid,compact:true,exp:Date.now()+60000});
    clients.push(ws);
  }
  const query=floor.all.bind(floor);
  let historyReads=0;
  floor.all=(sql,...args)=>{
    if (/FROM (group_chat|messages) /.test(sql)) historyReads++;
    return query(sql,...args);
  };
  await floor.alarm();
  eq("cold tick: no chat history queries",historyReads,0);
  eq("40 clients receive only presence",clients.every(ws=>{
    const msg=JSON.parse(ws.sent[0]);
    return msg.type==="presence" && msg.presence.length===40 && !msg.state &&
      msg.presence.every(p=>p.auto===0 && !("contacts" in p));
  }),true);
  floor.broadcast();
  eq("40 inboxes, one shared group query",historyReads,41);
  floor.broadcast();
  eq("unchanged histories reused",historyReads,41);
  floor.history.clear();
  await floor.alarm();
  eq("no history reload after cache loss",historyReads,41);
  clients[0].att.exp=Date.now()-1;
  await floor.alarm();
  eq("compact socket subject to session expiry",clients[0].closed,true);
  eq("legacy clients still receive full state",masterWS.ws.lastState().uid,0);
}

// ping/pong と切断
office.webSocketMessage(memberWS.ws, "ping");
eq("ping gets pong", JSON.parse(memberWS.ws.sent.at(-1)).type, "pong");
memberWS.ws.close();
office.webSocketClose(memberWS.ws);
eq("socket removed after close", sockets.filter((w) => !w.closed).length, 1);
cookie = masterCookie2;

{
  const run=(action,params={})=>api("collaborate",{action,...params});
  const profile=async (id,spot="",mode=1)=>api("profile",{value:{...(await api("state")).body.people[id],spot,mode}});
  const room="g0:m0";
  await profile(0);
  cookie=memberCookie;
  await profile(1);
  cookie=masterCookie2;
  eq("sender cannot read recipient notes",(await run("pin",{to:1,text:"secret"})).body.pins,[]);
  cookie=memberCookie;
  const pin=(await api("state")).body.pins[0];
  eq("note delivered",pin.body,"secret");
  cookie=masterCookie2;
  await run("removePin",{id:pin.id});
  cookie=memberCookie;
  eq("sender cannot erase",(await api("state")).body.pins.length,1);
  eq("recipient can erase",(await run("removePin",{id:pin.id})).body.pins,[]);
  cookie=masterCookie2;
  const offer=(await run("invite",{to:1,room})).body.offers[0];
  eq("cannot accept for peer",(await run("accept",{id:offer.id})).status,400);
  eq("lock revokes earlier invites",(await run("lock",{room})).body.offers,[]);
  cookie=memberCookie;
  eq("no forced move",(await api("state")).body.people[1].spot,"");
  eq("blocked direct profile entry",(await profile(1,room,2)).status,400);
  eq("blocked stale invite",(await run("accept",{id:offer.id})).status,400);
  const req=(await run("knock",{room})).body.offers[0];
  eq("cannot self approve",(await run("approve",{id:req.id})).status,400);
  cookie=masterCookie2;
  const approved=(await run("approve",{id:req.id})).body.offers[0];
  cookie=memberCookie;
  eq("accept enters room",(await run("accept",{id:approved.id})).body.locks[room].inside,true);
  await profile(1);
  eq("exit expires access",(await profile(1,room,2)).status,400);
  cookie=masterCookie2;
  eq("unlock on owner exit",(await profile(0)).body.locks,{});
  const id=(await run("invite",{to:1,room:"s:cafeteria"})).body.offers[0].id;
  office.data.offers[0].exp=Date.now()-1;
  cookie=memberCookie;
  eq("expired invitation fails",(await run("accept",{id})).status,400);
  cookie=masterCookie2;
  await profile(0);
}
// 大型オフィスと場所 (spot)
cookie = masterCookie2;
r = await api("state");
eq("sizes default", r.body.sizes, [1, 1]);
r = await api("manage", { rev: r.body.rev, value: {
  names: r.body.names, themes: r.body.themes, sizes: [4, 1], posts: r.body.posts,
  people: r.body.people.map(({ name, g, seat }) => ({ name, g, seat })),
} });
eq("manage set large office", r.body.sizes, [4, 1]);
r = await api("seat", { seat: 39, group: 0 });
eq("seat 39 ok in large office", r.body.people[0].seat, 39);
r = await api("seat", { seat: 40, group: 0 });
eq("seat 40 rejected in large office", r.status, 400);
cookie = memberCookie;
r = await api("seat", { seat: 15, group: 1 });
eq("seat 15 rejected in normal office", r.status, 400);
r = await api("state");
const meNow = r.body.people[1];
r = await api("profile", { value: { ...meNow, spot: "m7", mode: 2 } });
eq("spot saved", r.body.people[1].spot, "m7");
r = await api("profile", { value: { ...r.body.people[1], spot: "evil", mode: 2 } });
eq("invalid spot cleared", r.body.people[1].spot, "");
cookie = masterCookie2;

// 他チームのエリア・共有エリアの spot
cookie = masterCookie2;
r = await api("state");
let meNow2 = r.body.people[0];
r = await api("profile", { value: { ...meNow2, spot: "g1:m3", mode: 2 } });
eq("cross-group spot accepted", r.body.people[0].spot, "g1:m3");
r = await api("profile", { value: { ...r.body.people[0], spot: "s:cafeteria", mode: 3 } });
eq("shared spot accepted", r.body.people[0].spot, "s:cafeteria");
{
  const peer=(await connectWS(memberCookie)).ws;
  const owner=masterWS.ws;
  const post=(ws,type,params={})=>office.webSocketMessage(ws,JSON.stringify({room:"cafeteria",type,...params}));
  const last=ws=>JSON.parse(ws.sent.at(-1));
  const before=peer.sent.length;
  post(owner,"say",{text:"hello"});
  eq("other rooms do not hear speech",peer.sent.length,before);
  post(peer,"say",{text:"outsider"});
  eq("outsider cannot speak",last(owner).text,"hello");
  cookie=memberCookie;
  await api("profile",{value:{...r.body.people[1],mode:3,spot:"s:cafeteria"}});
  cookie=masterCookie2;
  post(owner,"arrive");
  eq("room roster",last(owner).items.length,2);
  post(owner,"walk",{x:62,y:47});
  eq("peer sees walk",last(peer).pos,{x:62,y:47});
  post(owner,"walk",{x:52,y:18});
  eq("can stand on table",owner.att.pos,{x:52,y:18});
  post(owner,"walk",{x:-1,y:5});
  eq("outside screen rejected",owner.att.pos,{x:52,y:18});
  post(owner,"walk",{x:62,y:47});
  post(peer,"walk",{x:10,y:46});
  eq("same authoritative route",last(owner).route,last(peer).route);
  eq("route ends on target",last(peer).pos,{x:10,y:46});
  post(owner,"arrive",{probe:123});
  eq("mid-walk snapshot retains route",last(owner).routes[1],peer.att.route);
  eq("round trip probe echoed",last(owner).probe,123);
  post(owner,"say",{text:"still walking",near:true});
  eq("nearby uses current feet, not destination",last(peer).text,"still walking");
  peer.att.route.at-=10000;
  owner.att.route.at-=10000;
  const deliveries=peer.sent.length;
  post(owner,"say",{text:"quiet",near:true});
  eq("far peer excluded",peer.sent.length,deliveries);
  post(peer,"walk",{x:61,y:47});
  eq("new path starts from actual feet",[peer.att.route.x,peer.att.route.y],[10,46]);
  peer.att.route.at-=10000;
  post(owner,"say",{text:"quiet",near:true});
  eq("near peer hears speech",last(peer).text,"quiet");
  post(peer,"walk",{seat:0});
  post(owner,"walk",{seat:0});
  eq("occupied chair refused",last(owner).type,"busy");
  post(owner,"say",{text:"a".repeat(101)});
  eq("overlength comment rejected",last(owner).type,"slow");
  post(owner,"say",{text:"👍"});
  eq("reaction received",last(peer).text,"👍");
  const action=(action,target=1,confirm="password1234")=>api("manageAccess",{action,target,confirm});
  cookie=memberCookie;
  eq("member cannot issue codes",(await action("issue",0,"password5678")).status,400);
  cookie=masterCookie2;
  eq("wrong admin password rejected",(await action("issue",1,"bad")).status,400);
  eq("self cannot be suspended",(await action("suspend",0)).status,400);
  const rescue=await action("rescue",0);
  eq("master backup is issued",rescue.body.code?.length,24);
  const reset=code=>api("resetPassword",{email:"a@example.com",code,password:"New-Password-99"},false);
  const expired=(await action("issue")).body.code;
  office.run("UPDATE recovery SET exp=1 WHERE uid=1");
  eq("expired reset denied",(await reset(expired)).status,400);
  const old=(await action("issue")).body.code, valid=(await action("issue")).body.code;
  eq("old reset denied",(await reset(old)).status,400);
  eq("no plaintext in DB",office.one("SELECT hash FROM recovery WHERE uid=1").hash===valid,false);
  eq("reset succeeds",(await reset(valid)).status,200);
  eq("code is one-time",(await reset(valid)).status,400);
  eq("socket revoked",peer.closed,true);
  cookie=memberCookie;
  eq("session revoked",(await api("state")).status,401);
  const login=password=>api("login",{email:"a@example.com",password});
  eq("old password denied",(await login("password5678")).status,400);
  eq("new password works",(await login("New-Password-99")).status,200);
  cookie=masterCookie2;
  eq("suspend",(await action("suspend")).status,200);
  eq("suspended cannot log in",(await login("New-Password-99")).status,400);
  eq("resume",(await action("resume")).status,200);
  cookie="";
  eq("resumed can log in",(await login("New-Password-99")).status,200);
  cookie=masterCookie2;
  eq("account action logged",(await api("accessLog")).body.some(e=>e.action==="reset"),true);

  eq("forced logout",(await action("end")).status,200);
  cookie="";
  eq("fresh login after forced logout",(await login("New-Password-99")).status,200);
  memberCookie=cookie;
  cookie=masterCookie2;
}

r = await api("profile", { value: { ...r.body.people[0], spot: "s:evil", mode: 3 } });
eq("invalid shared spot rejected", r.body.people[0].spot, "");
r = await api("profile", { value: { ...r.body.people[0], spot: "", mode: 1 } });


// ユーザー削除
cookie = memberCookie;
r = await api("deleteUser", { target: 0 });
eq("member cannot delete master", r.status, 400);
cookie = masterCookie2;
r = await api("deleteUser", { target: 0 });
eq("cannot delete self/master", r.status, 400);
r = await api("deleteUser", { target: 1 });
eq("master deletes member", r.status, 200);
r = await api("state");
eq("tombstone profile", [r.body.people[1].deleted, r.body.people[1].name, r.body.people[1].seat < 0],
   [true, "（削除済み）", true]);
cookie = memberCookie;
r = await api("state");
eq("deleted user session invalid", r.status, 401);
r = await api("login", { email: "a@example.com", password: "password5678" });
eq("deleted user cannot login", r.status, 400);
cookie = masterCookie2;
r = await api("state");
r = await api("manage", { rev: r.body.rev, value: {
  names: r.body.names, themes: r.body.themes, sizes: r.body.sizes, posts: r.body.posts,
  people: r.body.people.map(({ name, g, seat }) => ({ name, g, seat })),
} });
eq("manage works after deletion", r.status, 200);

// 静的配信 (外側Worker)
const env = {
  IMAGES: { get: async (k) => (k === "virtualoffice-0.png" ? new Uint8Array([137, 80, 78, 71]).buffer : null) },
  OFFICE: { idFromName: () => "x", get: () => ({ fetch: (req) => office.fetch(req) }) },
};
// 共有パスワードゲート
let res = await worker.fetch(new Request(ORIGIN + "/"), env);
eq("GET / without gate -> gate page", [res.status, (await res.text()).includes("共有パスワード")], [401, true]);
res = await worker.fetch(new Request(ORIGIN + "/api", { method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN }, body: JSON.stringify({ op: "init" }) }), env);
eq("POST /api without gate 401", res.status, 401);
res = await worker.fetch(new Request(ORIGIN + "/gate", { method: "POST", body: new URLSearchParams({ password: "WRONG-XXXX-XXXX" }) }), env);
eq("gate wrong password 401", [res.status, (await res.text()).includes("パスワードが違います")], [401, true]);
res = await worker.fetch(new Request(ORIGIN + "/gate", { method: "POST", body: new URLSearchParams({ password: gatePassword }) }), env);
const gateCookie = (res.headers.get("set-cookie") || "").split(";")[0];
eq("gate correct password 303+cookie", [res.status, gateCookie.startsWith("dotGate=")], [303, true]);
for (const [name,mime] of [["favicon.ico","image/x-icon"],["apple-touch-icon.png","image/png"]]){
  const icon=await worker.fetch(new Request(ORIGIN+"/"+name+"?v=1"),env);
  eq(name+" public",[icon.status,icon.headers.get("content-type")],[200,mime]);
  eq(name+" exact",Buffer.from(await icon.arrayBuffer()).equals(readFileSync(new URL("./art/"+name,import.meta.url))),true);
}
for (const [path,headers] of [["/",{}],["/",{Cookie:gateCookie}],["/visit",{}]]){
  const html=await (await worker.fetch(new Request(ORIGIN+path,{headers}),env)).text();
  eq("icons on "+path,html.includes("/favicon.ico?v=1")&&html.includes("/apple-touch-icon.png?v=1"),true);
}
const gated = (path) => worker.fetch(new Request(ORIGIN + path, { headers: { Cookie: gateCookie } }), env);
const packs=JSON.parse(readFileSync(new URL("./stickers.json",import.meta.url),"utf8")).packs;
for(const {id} of packs){
  const path="/stickers/"+id+".webp";
  eq(id+" sticker gated",(await worker.fetch(new Request(ORIGIN+path),env)).status,401);
  const sheet=await gated(path+"?v=test");
  eq(id+" sticker image",[sheet.status,sheet.headers.get("content-type")],[200,"image/webp"]);
  eq(id+" sticker exact",Buffer.from(await sheet.arrayBuffer()).equals(readFileSync(new URL("./art/sticker-"+id+".webp",import.meta.url))),true);
}
res = await gated("/");
eq("GET / with gate 200 html", [res.status, (await res.text()).includes("ドットオフィス")], [200, true]);
const entry=await (await gated("/")).text();
const scriptPath=entry.match(/src="(app[.]js[?]v=[a-f0-9]{16})"/)?.[1];
eq("versioned app entry",!!scriptPath,true);
res = await gated("/"+scriptPath);
eq("GET /app.js has setup label", (await res.text()).includes("セットアップコード"), true);
res = await gated("/0.png");
eq("GET /0.png from KV", [res.status, res.headers.get("content-type")], [200, "image/png"]);
res = await worker.fetch(new Request(ORIGIN + "/0.png"), env);
eq("GET /0.png without gate 401", res.status, 401);
res = await gated("/nope");
eq("GET unknown 404", res.status, 404);
// 改ざんクッキーは通らない
res = await worker.fetch(new Request(ORIGIN + "/", { headers: { Cookie: "dotGate=9999999999999.forged" } }), env);
eq("forged gate cookie 401", res.status, 401);

// Exercise new administration APIs with an isolated database.
{
 const {office:lab,sockets:labSockets}=makeOffice();
 let session="";
 async function call(op,b={},route="/api"){
   const res=await lab.fetch(new Request(ORIGIN+route,{method:"POST",headers:{"Content-Type":"application/json",Origin:ORIGIN,Cookie:session},body:JSON.stringify({op,...b})}));
   if(res.headers.has("set-cookie"))session=res.headers.get("set-cookie").split(";")[0];
   const value=await res.json();
   return res.ok?value:res.status;
 }
 const password="password1234",room="g0:m0";
 await call("register",{email:"a@example.com",name:"Master",password,code:setupCode});
 const root=session;
 const {code}=await call("invite",{g:0,hours:2,quota:2});
 session="";
 await call("register",{email:"b@example.com",name:"Member",password,code});
 const member=session;
 {
  const savedFetch=globalThis.fetch,secret="test-provider-key-12345678";
  const policy={rev:0,enabled:true,images:true,models:["gpt-5.4-mini","o3-mini","gemini-3.1-flash-lite"],daily:10000,personal:8000};
  const ask={rev:1,model:policy.models[0],turns:["private question"]};
  let calls=0;
  try{
   globalThis.fetch=async (url,opts)=>{
    calls++;
    const body=JSON.parse(opts.body);
    if(url.includes("googleapis.com")){
     eq("Gemini redirects disabled",opts.redirect,"manual");
     eq("AI Gemini provider authentication",opts.headers["x-goog-api-key"],secret);
     eq("AI Gemini image content",body.contents[0].parts[0].inlineData.mimeType,"image/jpeg");
     return Response.json({candidates:[{content:{parts:[{text:"gemini reply"}]}}],usageMetadata:{totalTokenCount:201}});
    }
    eq("AI direct provider",url,"https://api.openai.com/v1/chat/completions");
    eq("AI OpenAI provider auth",opts.headers.Authorization,"Bearer "+secret);
    eq("AI store disabled",body.store,false);
    return Response.json({choices:[{message:{content:"private reply"}}],usage:{total_tokens:120}});
   };
   eq("AI default hidden",(await call("state")).aiEnabled,false);
   eq("AI off blocks requests",await call("aiAsk",ask),400);
   eq("AI admin only",await call("aiInfo",{admin:true}),400);
   eq("AI member cannot configure",await call("aiSave",policy),400);
   session=root;
   const initial=(await call("aiInfo",{admin:true})).budget.pools.Google;
   eq("Gemini free defaults",[initial.daily,initial.personal,initial.requests.plan,initial.requests.cap,initial.requests.perUser],[1000000,100000,"free",20,20]);
   eq("Gemini 3.5 vision",lab.aiCatalog().find(m=>m.id==="gemini-3.5-flash-lite").vision,true);
   eq("Gemini project cap",lab.geminiQuota({plan:"free",rpd:500}),450);
   eq("Gemini free margin",lab.geminiQuota({plan:"free",rpd:101}),90);
   eq("Gemini custom cap",lab.geminiQuota({plan:"custom",rpd:101}),101);
   eq("AI requires keys",await call("aiSave",policy),400);
   eq("AI rejects unapproved default",await call("aiSave",{...policy,defaultModel:"gemini-3.5-flash-lite",keys:{OpenAI:secret,Google:secret}}),400);
   eq("AI setup",(await call("aiSave",{...policy,defaultModel:policy.models[2],keys:{OpenAI:secret,Google:secret}})).ok,true);
   eq("AI key not returned",JSON.stringify(await call("aiInfo",{admin:true})).includes(secret),false);
   eq("AI key sealed",lab.one("SELECT cipher FROM ai_keys WHERE provider='Google'").cipher.includes(secret),false);
   session=member;
   eq("AI first choice follows organization",(await call("aiInfo")).choice,policy.models[2]);
   eq("AI restricted models",await call("aiAsk",{...ask,model:"unknown"}),400);
   eq("AI text only rejects image",await call("aiAsk",{...ask,model:"o3-mini",image:"/9j/AAAA"}),400);
   eq("AI no external calls on errors",calls,0);
   const first=await call("aiAsk",{...ask,save:true});
   eq("AI answer",first.answer,"private reply");
   eq("AI counted",first.budget.pools.OpenAI.mine,120);
   const id=first.saved.id;
   eq("saved history search",(await call("aiHistory",{action:"list",q:"REPLY"})).items.length,1);
   eq("saved history open",(await call("aiHistory",{action:"open",id})).turns,["private question","private reply"]);
   await call("aiHistory",{action:"rename",id,title:"議事録"});
   await call("aiHistory",{action:"pin",id,pinned:true});
   eq("pin and rename",(await call("aiHistory",{action:"list",q:"議事録"})).items[0].pinned,1);
   eq("reject stale conversation",await call("aiAsk",{...ask,save:true,threadId:id,version:0}),400);
   eq("AI choice persists",(await call("aiInfo")).choice,ask.model);
   session=root;
   const next=await call("aiAsk",{...ask,model:policy.models[2],image:"/9j/AAAA"});
   eq("personal tokens hidden by default",next.budget.display.myTokens,false);
   eq("Gemini counts one request",next.budget.pools.Google.requests.mine,1);
   eq("no default history",(await call("aiHistory",{action:"list"})).items.length,0);
   for(const action of ["open","rename","delete","pin"])eq("history owner only "+action,await call("aiHistory",{action,id,title:"other",version:1}),400);
   eq("AI pool and personal usage",[next.budget.pools.Google.org,next.budget.pools.Google.mine,next.budget.pools.OpenAI.org,next.budget.pools.OpenAI.mine],[201,201,120,0]);
   const realMock=globalThis.fetch;
   globalThis.fetch=async()=>{throw new TypeError("transport")};
   eq("Gemini connection error",await call("aiAsk",{...ask,model:policy.models[2]}),400);
   eq("Gemini releases failed token hold",(await call("aiInfo")).budget.pools.Google.org,201);
   globalThis.fetch=realMock;
   eq("AI no public conversation",JSON.stringify(await call("state")).includes("private question"),false);
   eq("AI stale settings rejected",await call("aiSave",policy),400);
   eq("AI update",(await call("aiSave",{...policy,images:false,rev:1,display:{myTokens:true,orgRequests:false},gemini:{plan:"free",rpd:2,perUser:20},limits:{OpenAI:{daily:3000,personal:3000},Google:{daily:12345,personal:6000}}})).ok,true);
   eq("AI images revoked",await call("aiAsk",{...ask,rev:2,image:"/9j/AAAA"}),400);
   const priorCalls=calls;
   eq("Gemini org stop",await call("aiAsk",{...ask,rev:2,model:policy.models[2]}),400);
   eq("Gemini stop before external call",calls,priorCalls);
   let release,started;
   const gate=new Promise(r=>started=r);
   globalThis.fetch=async()=>{started();return new Promise(r=>release=r)};
   const pending=call("aiAsk",{...ask,rev:2});
   await gate;
   session=member;
   const live=(await call("aiInfo")).budget;
   eq("display controls",[live.display.myTokens,live.display.orgRequests,live.display.orgTokens],[true,false,true]);
   const waiting=live.pools.OpenAI;
   eq("exclude pending holds from displayed usage",[waiting.org-waiting.held.org,waiting.held.mine],[120,0]);
   eq("AI reserved pool blocks overlap",await call("aiAsk",{...ask,rev:2,turns:["x".repeat(500)]}),400);
   const other=(await call("aiInfo")).budget.pools.Google;
   eq("Google unaffected by OpenAI reservation",[other.daily,other.personal,other.org],[12345,6000,201]);
   release(Response.json({},{status:429}));
   eq("AI rate limited",await pending,400);
   eq("pending display removed",(await call("aiInfo")).budget.pools.OpenAI.held,undefined);
   eq("AI failed reservation refunded",(await call("aiInfo")).budget.pools.OpenAI.org,120);
   globalThis.fetch=async()=>Response.json({choices:[{message:{content:"no usage"}}]});
   const unknown=await call("aiAsk",{...ask,rev:2});
   eq("AI estimate visible",unknown.estimated,true);
   eq("delete history",(await call("aiHistory",{action:"delete",id,version:1})).ok,true);
   eq("deleted history unavailable",await call("aiHistory",{action:"open",id}),400);
   session=root;
   await call("aiSave",{...policy,rev:2,enabled:false,remove:["Google","OpenAI"]});
   eq("AI disabled and keys removed",(await call("aiInfo",{admin:true})).keys,[]);
   eq("AI disabled after use",await call("aiAsk",{...ask,rev:3}),400);
   const cloud="@cf/google/gemma-4-26b-a4b-it",flux="@cf/black-forest-labs/flux-1-schnell";
   let generated=0;
   lab.env.AI={run:async(id,payload)=>{
    if(id===flux){generated++;return {image:"/9j/AAAA"}}
    eq("Workers AI inline image",payload.messages[0].content[1].image_url.url,"data:image/jpeg;base64,/9j/AAAA");
    return {response:"Image description",usage:{prompt_tokens:10,completion_tokens:3}};
   }};
   const setup={...policy,models:[cloud,flux],picPersonal:1,picDaily:1,rev:3};
   eq("CF binding needs no key",(await call("aiSave",setup)).ok,true);
   const vision=await call("aiAsk",{...ask,model:cloud,rev:4,image:"/9j/AAAA"});
   eq("Workers AI token usage",vision.used,13);
   const pic={model:flux,rev:4,turns:["sky"]};
   eq("reject image as generator input",await call("aiAsk",{...pic,image:"fake"}),400);
   eq("one image reserved",(await call("aiAsk",pic)).budget.pics.mine,1);
   session=member;
   eq("organization image quota enforced",await call("aiAsk",pic),400);
   eq("no call past image limit",generated,1);
   session=root;
   delete lab.env.AI;
   lab.env.OFFICE_OLLAMA_MODEL="example";
   lab.env.OFFICE_GEMINI_API_KEY=secret;
   eq("local and env models",(await call("aiSave",{...policy,rev:4,models:["local:example",policy.models[2]]})).ok,true);
   globalThis.fetch=async(url,opts)=>{
    eq("local endpoint",String(url),"http://127.0.0.1:11434/api/chat");
    eq("no provider key sent locally",!!opts.headers.Authorization,false);
    return Response.json({message:{content:"local"},prompt_eval_count:12,eval_count:9});
   };
   eq("local counts",(await call("aiAsk",{...ask,rev:5,model:"local:example"})).used,21);
   const models=["claude-sonnet-5-6","deepseek-flash","mistral-small-2603"];
   const keys={Anthropic:secret,DeepSeek:secret,Mistral:secret};
   eq("additional providers enabled",(await call("aiSave",{...policy,rev:5,models,keys})).ok,true);
   globalThis.fetch=async(url,opts)=>{
    const body=JSON.parse(opts.body),parts=body.messages[0].content;
    if(body.model===models[0]){
     eq("Claude auth",[url,opts.headers["x-api-key"],parts[0].source.data],["https://api.anthropic.com/v1/messages",secret,"/9j/AAAA"]);
     return Response.json({content:[{type:"text",text:"ok"}],usage:{input_tokens:10,output_tokens:20}});
    }
    const deep=body.model===models[1];
    eq("compatible provider auth",opts.headers.Authorization,"Bearer "+secret);
    eq("provider URL",url,deep?"https://api.deepseek.com/chat/completions":"https://api.mistral.ai/v1/chat/completions");
    eq("compatible image",deep?parts[1].image_url.url:parts[1].image_url,"data:image/jpeg;base64,/9j/AAAA");
    return Response.json({choices:[{message:{content:"ok"}}],usage:{total_tokens:30}});
   };
   for(const model of models)eq(model+" usage",(await call("aiAsk",{...ask,rev:6,model,image:"/9j/AAAA"})).used,30);
   const {pools,date}=(await call("aiInfo")).budget;
   eq("new providers independent",Object.keys(keys).map(k=>pools[k].org),[30,30,30]);
   lab.run("INSERT INTO ai_usage VALUES(?,?,?,?)",date,1234,31,0);
   eq("legacy usage protected",lab.aiBudget(1234).pools.DeepSeek.org,61);
   await call("aiSave",{...policy,enabled:false,rev:6,models:[]});
   delete lab.env.OFFICE_OLLAMA_MODEL;delete lab.env.OFFICE_GEMINI_API_KEY;
  }finally{globalThis.fetch=savedFetch;session=member}
 }

 {
   const item={kind:119,x:10000,y:0,size:2},layout={wood:3,items:[item,{...item,x:1873}]};
   const save=(rev,items,wood=3)=>call("saveDesktop",{rev,layout:{wood,items}});
   eq("initial desktop",await call("desktop"),{rev:0,shared:false,layout:null});
   eq("personal desktop saved",await save(0,layout.items),{rev:1,shared:false,layout});
   eq("stale desktop rejected",await save(0,[]),400);
   eq("invalid finish rejected",await save(1,[],4),400);
   for(const bad of [{x:-1},{y:10001},{kind:120},{size:3},{x:1.5}])
     eq("invalid desktop field "+JSON.stringify(bad),await save(1,[{...item,...bad}]),400);
   eq("desktop item cap",await save(1,Array(41).fill(item)),400);
   session=root;
   eq("desktop private even from master",await call("desktop",{uid:1}),{rev:0,shared:false,layout:null});
   await call("saveDesktop",{uid:1,rev:0,layout:{wood:0,items:[]}});
   session=member;
   eq("layout and order retained",(await call("desktop")).layout,layout);
   session=root;
   eq("private view blocked even for master",await call("viewDesktop",{target:1}),400);
   session=member;
   eq("explicit share",(await call("saveDesktop",{rev:1,layout,shared:true})).shared,true);
   session=root;
   eq("published desktop is visible",await call("viewDesktop",{target:1}),{layout});
   eq("visitor cannot edit",await call("saveDesktop",{target:1,rev:2,layout}),400);
   session=member;
   eq("empty desk stays empty",(await save(2,[])).layout.items,[]);
   session=root;
   eq("unpublish prevents access",await call("viewDesktop",{target:1}),400);
   session=member;
 }
 await call("send",{to:0,kind:"chat",text:"read test"});
 const sent=await call("send",{to:0,kind:"chat",text:"read test 2"});
 const [older,newer]=sent.messages.slice(-2);
 const post=(await call("group",{group:0,text:"read test group"})).groupMessages.at(-1);
 eq("sender cannot mark own outgoing",await call("markRead",{marks:{d0:newer.id}}),400);
 session=root;
 eq("read scope check",await call("markRead",{marks:{g1:post.id}}),400);
 eq("no future reads",await call("markRead",{marks:{d1:newer.id+1000}}),400);
 eq("read DM only",(await call("markRead",{marks:{d1:newer.id}})).readThrough,{d1:newer.id});
 await call("markRead",{marks:{d1:older.id,g0:post.id}});
 lab.readCache.clear();
 const reads=(await call("state")).readThrough;
 eq("read position never goes backwards",reads.d1,newer.id);
 eq("group read persists",reads.g0,post.id);
 session=member;
 eq("private read position",(await call("state")).readThrough,{});
 eq("member cannot list invitations",await call("tickets",{g:0}),400);
 eq("member cannot change delegates",await call("delegate",{target:1,g:1}),400);
 eq("member cannot list activity",await call("events"),400);
 eq("member cannot export",await call("backup",{confirm:password}),400);
 session=root;
 const [ticket]=await call("tickets",{g:0});
 eq("invite count",[ticket.uses,ticket.quota],[1,2]);
 await call("tickets",{g:0,id:ticket.id});
 eq("revoked ticket rejected",await call("register",{email:"c@example.com",name:"C",password,code}),400);
 await call("delegate",{target:1,g:0});
 session=member;
 eq("department scoped",(await call("state")).teamScope,0);
 eq("out-of-scope ticket denied",await call("invite",{g:1}),400);
 eq("within-scope invite",typeof (await call("invite",{g:0})).code,"string");
 eq("department cannot edit owner",await call("editTeam",{g:0,target:0,rev:lab.data.rev||0,seat:0,name:"X"}),400);
 eq("department edit", (await call("editTeam",{g:0,target:1,rev:lab.data.rev||0,seat:3,name:"社員"})).ok,true);
 eq("outside meeting history denied",await call("meetingChat",{room}),400);
 eq("outside meeting send denied",await call("meetingChat",{room,body:"test"}),400);
 eq("cannot view drawings from outside",await call("drawing",{room}),400);
 const date=(await call("fortune",{})).day;
 eq("private reading",(await call("fortune",{day:date,result:"カード"})).history.length,1);
 eq("reject outdated reading",await call("fortune",{day:"2000-01-01",result:"カード"}),400);
 eq("cannot view board from outside",await call("board",{room}),400);
 session=root;
 await call("profile",{value:{...lab.data.people[0],spot:"m0",mode:2}});
 eq("private history isolation",(await call("fortune",{})).history.length,0);
 eq("tarot history only",Object.keys(await call("fortune",{mode:"archive"})).sort().join(","),"day,history");
 eq("standalone daily retired",await call("fortune",{mode:"daily",theme:"tarot"}),400);
 const daily=await call("fortune",{mode:"spread",theme:"tarot"});
 for(const theme of ["tarot","classic","business"]){
  const deck=await call("fortune",{mode:"spread",theme});
  eq("stable daily "+theme,deck.card,daily.card);
  eq("complete deck "+theme,Object.keys(deck.images).length,23);
 }
 eq("empty board chat denied",await call("meetingChat",{room,body:" "}),400);
 eq("send meeting chat",(await call("meetingChat",{room,body:"会議メモ"})).message.body,"会議メモ");
 eq("own meeting history",(await call("meetingChat",{room})).messages.length,1);
 session=member;
 await call("profile",{value:{...lab.data.people[1],spot:"m0",mode:2}});
 eq("late arrival cannot read earlier meeting chat",(await call("meetingChat",{room})).messages,[]);
 await call("meetingChat",{room,body:"参加しました"});
 await call("profile",{value:{...lab.data.people[1],spot:"",mode:0}});
 eq("no history after leaving",await call("meetingChat",{room}),400);
 session=root;
 eq("shared meeting history",(await call("meetingChat",{room})).messages.map(m=>m.body),["会議メモ","参加しました"]);
 const draw=(k,body,revision=0)=>call("drawing",{room,change:{k:"test-stroke-"+k,body,revision}});
 const note={type:"note",text:"企画",x:250,y:120,color:0};
 eq("note",(await draw(1,note)).item.revision,1);
 eq("stroke",(await draw(2,{type:"pen",points:[10,5,15,20],color:2})).item.revision,1);
 eq("text",(await draw(3,{...note,type:"text"})).item.revision,1);
 eq("reject invalid rotation",await draw(4,{...note,angle:360}),400);
 eq("reject oversized label",await draw(4,{...note,scale:9}),400);
 eq("reject transformed overflow",await draw(4,{...note,x:0,scale:2}),400);
 eq("reject invalid layer",await draw(4,{...note,z:-1}),400);
 const transformed={type:"note",color:0,z:3,x:250,y:120,scale:1.2,angle:45,text:"企画"};
 eq("rotated label",(await draw(4,transformed)).item.body,transformed);
 const layer=await call("drawing",{room,epoch:"",edits:[{k:"test-stroke-4",revision:1,z:1,parts:[null]}]});
 eq("preserve transforms on layer change",layer.items[0].body,{...transformed,z:1});
 eq("delete transformed note",(await draw(4,null,2)).item.body,null);
 eq("reject stale deletion",await draw(1,null),400);
 eq("reject bad position",await draw(4,{...note,x:801}),400);
 eq("move",(await draw(1,{...note,x:100},1)).item.revision,2);
 const batch=edits=>call("drawing",{room,epoch:"",edits});
 const split={k:"test-stroke-2",revision:1,parts:[[10,5,11,8],[14,17,15,20]].map(points=>({type:"pen",color:2,points}))};
 eq("reject stale batch",await batch([split,{k:"test-stroke-1",revision:1,parts:[]}]),400);
 eq("partial erase splits stroke",(await batch([split])).items.length,2);
 eq("reject repeated erase",await batch([split]),400);
 const strokes=(await call("drawing",{room})).items.filter(x=>x.body.type==="pen");
 eq("two fragments",strokes.length,2);
 eq("delete selection",(await batch(strokes.map(({k,revision})=>({k,revision,parts:[]})))).items.length,2);
 eq("other objects persist",(await call("drawing",{room})).items.length,2);
 const snapshot=await call("drawing",{room});
 const replaceInk=(replace,base=snapshot)=>call("drawing",{room,replace,epoch:base.epoch,base:base.items.map(v=>v.k+":"+v.revision)});
 eq("invalid import rejected",await replaceInk([note,{...note,color:9}]),400);
 eq("import limit",await replaceInk(Array(501).fill(note)),400);
 eq("failed import keeps board",(await call("drawing",{room})).items.length,2);
 await draw(1,{...note,x:105},2);
 eq("reject stale clear",await replaceInk([]),400);
 await replaceInk([],await call("drawing",{room}));
 eq("clear all",(await call("drawing",{room})).items.length,0);
 eq("discard old stroke after clear",await draw(4,note),400);
 await replaceInk(snapshot.items.map(i=>i.body),await call("drawing",{room}));
 eq("round trip",(await call("drawing",{room})).items[0].body.x,100);
 {
   const offer=(share,params={})=>call("collaborate",{action:"share",share,targets:[1],room,minutes:30,...params});
   const answer=(id,action="remote")=>call("collaborate",{action,id});
   eq("limited duration",await offer("view",{minutes:90}),400);
   const view=(await offer("view")).offers[0];
   session=member;
   eq("cannot read before acceptance",await call("drawing",{room}),400);
   eq("view does not allow direct entry",await answer(view.id,"accept"),400);
   eq("view accepted",(await answer(view.id)).offers[0].active,"view");
   eq("remote view keeps seat",lab.locationKey(lab.data.people[1])!==room,true);
   eq("remote board read",(await call("drawing",{room})).items.length,2);
   eq("remote view cannot draw",await draw(8,note),400);
   eq("remote view cannot chat",await call("meetingChat",{room}),400);
   eq("remote cannot re-share",await offer("view",{targets:[0]}),400);
   session=root;
   await answer(view.id,"cancel");
   session=member;
   eq("revoked access",await call("drawing",{room}),400);
   session=root;
   eq("invalid image rejected",await offer("image",{png:"test"}),400);
   eq("cannot forward arbitrary message",await offer("forward",{message:999}),400);
   const editor=(await offer("edit",{chat:true})).offers[0];
   session=member;
   await answer(editor.id);
   eq("remote cannot see old chat",(await call("meetingChat",{room})).messages.length,0);
   eq("remote chat post",(await call("meetingChat",{room,body:"remote"})).message.author,1);
   const frame=await call("drawing",{room});
   eq("remote cannot replace all",await replaceInk([],frame),400);
   eq("remote edit",(await call("drawing",{room,epoch:frame.epoch,change:{k:"remote-object-1",revision:0,body:note}})).item.revision,1);
   lab.data.offers.find(o=>o.id===editor.id).exp=Date.now()-1;
   eq("expired edit denied",await call("drawing",{room}),400);
   eq("expired chat denied",await call("meetingChat",{room}),400);
   session=root;
   const chatOnly=(await offer("chat")).offers[0];
   session=member;
   await answer(chatOnly.id);
   eq("chat only cannot see drawings",await call("drawing",{room}),400);
   eq("new grant cannot see prior chat",(await call("meetingChat",{room})).messages.length,0);
   session=root;
   await answer(chatOnly.id,"cancel");
 }

 const board=await call("board",{room,body:"メモ",archive:true,version:0});
 eq("minutes saved",board.minutes?.[0]?.body,"メモ");
 eq("reject stale edit",await call("board",{room,body:"古い",version:0}),400);
 const visit=await call("newVisit",{room,label:"Test",minutes:15});
 const guest=b=>call("",b,"/visit");
 const {client}=await guest({pass:visit.pass});
 eq("guest login",typeof client,"string");
 eq("guest cannot reuse pass",await guest({pass:visit.pass}),400);
 const v=await guest({client,text:"こんにちは"});
 eq("no roster or meeting board",Object.keys(v),["label","exp","room","lines"]);
 const id=(await call("visits"))[0].id;
 eq("host receives guest note",(await call("visitorChat",{id})).lines[0].body,"こんにちは");
 await call("collaborate",{action:"lock",room});
 eq("locked guest refused",await guest({client}),400);
 const lockedOffer=(await call("collaborate",{action:"share",room,share:"view",targets:[1],minutes:10})).offers[0];
 session=member;
 eq("locked invite accepted",(await call("collaborate",{action:"remote",id:lockedOffer.id})).offers[0].active,"view");
 eq("locked view cannot enter",await call("collaborate",{action:"accept",id:lockedOffer.id}),400);
 eq("locked remote cannot invite",await call("collaborate",{action:"share",room,share:"view",targets:[0],minutes:10}),400);
 await call("collaborate",{action:"decline",id:lockedOffer.id});
 session=root;
 await call("collaborate",{action:"unlock",room});
 await call("visits",{id});
 eq("revoked guest refused",await guest({client}),400);
 const rows=[{email:"b@example.com",name:"社員B",group:"営業チーム"},{email:"c@example.com",name:"社員C",group:"開発チーム"}],rev=lab.data.rev||0;
 eq("duplicate CSV rejected",await call("csv",{rows:[rows[0],rows[0]],rev,apply:true}),400);
 eq("preview no commit",(await call("csv",{rows,rev})).created.length,1);
 eq("still only two",lab.data.people.length,2);
 const out=await call("csv",{rows,rev,apply:true});
 eq("CSV update and create",lab.data.people.map(p=>p.name),["Master","社員B","社員C"]);
 eq("initial credential",(await call("resetPassword",{email:rows[1].email,password,code:out.created[0].code})).ok,true);
 eq("cannot replay activation",await call("resetPassword",{email:rows[1].email,password,code:out.created[0].code}),400);
 {
   const social=(action,params)=>call("collaborate",{action,...params});
   const profile=(id,mode,allowWatch)=>call("profile",{value:{...lab.data.people[id],spot:"",mode,allowWatch}});
   eq("watch requires permission",await social("watch",{to:1,enable:true}),400);
   session=member;
   await profile(1,3,true);
   session=root;
   eq("watch break",(await social("watch",{to:1,enable:true})).waiting[0].ready,0);
   session=member;
   eq("waiting list is private",(await call("state")).waiting,[]);
   await profile(1,1,true);
   session=root;
   const ready=(await call("state")).waiting[0].ready;
   eq("return notification recorded",ready>0,true);
   session=member;
   await profile(1,2,true);
   await profile(1,1,true);
   session=root;
   eq("notification fires once",(await call("state")).waiting[0].ready,ready);
   eq("acknowledge return",(await social("watch",{to:1,enable:false})).waiting,[]);
   session=member;
   await profile(1,2,true);
   session=root;
   await social("watch",{to:1,enable:true});
   session=member;
   await profile(1,2,false);
   session=root;
   eq("withdrawal ends watch",(await call("state")).waiting,[]);
   eq("phrases saved",(await social("phrases",{items:["また後ほど"]})).phrases,["また後ほど"]);
   eq("duplicate phrase rejected",await social("phrases",{items:["A","A"]}),400);
   eq("long phrase rejected",await social("phrases",{items:["x".repeat(101)]}),400);
   eq("bad shade rejected",await social("pin",{to:1,shade:6,text:"test"}),400);
   await social("pin",{to:1,shade:3,priority:2,text:"private"});
   const sent=(await call("sentPins"))[0];
   eq("receipt excludes note body",Object.hasOwn(sent,"body"),false);
   eq("sender cannot forge receipt",await social("readPin",{id:sent.id}),400);
   session=member;
   const inbox=await call("state");
   eq("phrase privacy",inbox.phrases,[]);
   eq("color and urgency",[inbox.pins[0].shade,inbox.pins[0].priority,inbox.pins[0].seen],[3,2,0]);
   await social("readPin",{id:sent.id});
   eq("reply cannot redirect",await social("pin",{reply:sent.id,to:2,text:"test"}),400);
   await social("pin",{reply:sent.id,to:0,text:"reply"});
   await social("removePin",{id:sent.id});
   await profile(1,1,true);
   session=root;
   eq("receipt retained after removal",(await call("sentPins"))[0].seen>0,true);
   eq("reply linked",(await call("state")).pins[0].reply,sent.id);
   eq("reject mixed invite containing self",await social("invite",{room,targets:[1,0]}),400);
   eq("invalid batch sends nothing",(await call("state")).offers.length,0);
   const batch=await social("invite",{room,targets:[1,2]});
   eq("two distinct invitations",new Set(batch.offers.map(o=>o.id)).size,2);
   session=member;
   const mine=(await call("state")).offers;
   eq("other invite hidden",mine.length,1);
   await social("decline",{id:mine[0].id});
   session=root;
   eq("decline leaves other offer active",(await call("state")).offers.map(o=>o.dst),[2]);
 }

 const file=await call("backup",{confirm:password});
 eq("encrypted backup",file.format,1);
 eq("tamper rejected",await call("restore",{confirm:password,file:{...file,cipher:"aaaa"}}),400);
 const preview=await call("restore",{confirm:password,file,preview:true});
 await call("board",{room,body:"changed",version:board.version});
 eq("restore snapshot",(await call("restore",{confirm:password,file,at:preview.at,rev:preview.rev})).ok,true);
 eq("restored reply metadata",(await call("state")).pins[0].reply,1);
 eq("board restored",lab.one("SELECT body FROM boards").body,"メモ");
 await lab.fetch(new Request(ORIGIN+"/ws",{headers:{Upgrade:"websocket",Cookie:member}}));
 await lab.fetch(new Request(ORIGIN+"/ws",{headers:{Upgrade:"websocket",Cookie:root}}));
 const devices=await call("devices");
 eq("sessions are opaque",devices.some(d=>d.sid),false);
 eq("device list",devices.length,2);
 await call("devices",{ref:devices.find(d=>d.uid===1).ref});
 eq("only revoked device disconnected",labSockets.map(s=>s.closed),[true,false]);
 eq("operation history",(await call("events")).length>5,true);
 eq("usage counters",(await call("usage")).days.length>0,true);
 eq("no analytics secrets required",(await call("usage")).account,null);
 const before=globalThis.fetch;
 lab.env.ANALYTICS_ACCOUNT="example";
 lab.env.ANALYTICS_READ_TOKEN="mock";
 globalThis.fetch=async()=>Response.json({data:{viewer:{accounts:[{workersInvocationsAdaptive:[{sum:{requests:941,errors:1}}]}]}}});
 eq("optional account analytics",(await call("usage")).account.requests,941);
 globalThis.fetch=before;
 await call("profile",{value:{...lab.data.people[0],spot:"m0",mode:2}});
 const temporary=await call("newVisit",{room,label:"来客",minutes:5});
 lab.run("UPDATE visits SET exp=0 WHERE pass=?",temporary.pass);
 eq("expired guest refused",await guest({pass:temporary.pass}),400);
 session=member;
 eq("forced sign out",await call("state"),401);
}


// Login identities are separate from chat. Real redirects, mocked provider responses.
{
 const env={},prev=globalThis.fetch;
 const providers=["google","microsoft","github","line"];
 for(const p of providers){
   env["OAUTH_"+p.toUpperCase()+"_ID"]="test";
   env["OAUTH_"+p.toUpperCase()+"_SECRET"]="secret";
 }
 const lab=makeOffice(env).office;
 const call=async(op,b={},Cookie="")=>lab.fetch(new Request(ORIGIN+"/api",{
   method:"POST",headers:{Origin:ORIGIN,Cookie,"Content-Type":"application/json"},body:JSON.stringify({op,...b})}));
 const getCookie=(r,n)=>r.headers.getSetCookie().find(c=>c.startsWith(n+"="))?.split(";")[0];
 const confirm="password1234",email="owner@example.com";
 const master=getCookie(await call("register",{code:setupCode,name:"Owner",email,password:confirm}),"dotSession");
 let subject="main";
 globalThis.fetch=async(u,opts)=>opts.method==="POST"?Response.json({access_token:"mock"}):
   Response.json(u.includes("github")?{id:123}:u.includes("line.me")?{userId:subject}:{sub:subject,email,email_verified:true});
 async function start(provider,cookie="",pw=confirm){
   const r=await call("oauth",{provider,signin:true,confirm:pw},cookie);
   if(!r.ok)return r.status;
   const q=new URL((await r.json()).url).searchParams;
   eq(provider+" PKCE",q.get("code_challenge_method"),"S256");
   const url=q.get("redirect_uri")+"?code=test&state="+q.get("state");
   return (session=cookie)=>lab.fetch(new Request(url,{headers:{Cookie:[session,getCookie(r,"dotFlow")].filter(Boolean).join("; ")}}));
 }
 try{
   eq("binding requires password",await start("google",master,"incorrect"),400);
   for(const p of providers){
     const link=await start(p,master);
     eq(p+" attach",(await link()).status,303);
     eq(p+" replay refused",(await link()).status,400);
     const login=await start(p);
     const session=getCookie(await login(),"dotSession");
     eq(p+" returning user",(await (await call("init",{},session)).json()).uid,0);
   }
   eq("login grants no chat",(await (await call("state",{},master)).json()).links,[]);
   const swapped=await start("google",master);
   eq("cannot link after logout",(await swapped("")).status,400);
   subject="different";
   const first=await (await start("google"))();
   eq("same email cannot sign in",getCookie(first,"dotSession"),undefined);
   const pending=getCookie(first,"dotJoin");
   const invite=(await (await call("invite",{g:0},master)).json()).code;
   const registration={join:true,email:"new@example.com",password:confirm,name:"New"};
   eq("SSO requires invitation",(await call("register",registration,pending)).status,400);
   const policy=(domain,off=[])=>call("loginPolicy",{domain,off,confirm},master);
   eq("domain enabled",(await policy("example.com")).status,200);
   registration.code=invite;
   eq("email substitution rejected",(await call("register",registration,pending)).status,400);
   eq("password signup cannot bypass domain",(await call("register",{...registration,join:false})).status,400);
   await policy("");
   const member=getCookie(await call("register",registration,pending),"dotSession");
   eq("SSO invite creates member",(await (await call("init",{},member)).json()).role,"member");
   eq("member cannot disable SSO",(await call("loginPolicy",{off:["github"],domain:"",confirm},member)).status,400);
   eq("member cannot detach master",(await call("loginDetach",{provider:"google",target:0,confirm},member)).status,400);
   eq("owner can revoke",(await call("loginDetach",{provider:"google",target:1,confirm},master)).status,200);
   eq("revoked user has no SSO",(await (await call("loginOptions",{},member)).json()).linked,[]);
   const flow=await start("github");
   await policy("",["github"]);
   eq("disabled during redirect",(await flow()).status,400);
   eq("disabled on server",await start("github"),400);
   const rows=[{name:"初回社員",email:"staff@example.com",group:lab.data.names[0]}];
   const imported=await (await call("csv",{rows,rev:lab.data.rev||0,apply:true},master)).json();
   const claim={email:rows[0].email,password:confirm,code:imported.created[0].code};
   const count=lab.data.people.length,seat=lab.data.people.at(-1).seat;
   eq("CSV needs OAuth",(await call("activateStaff",claim)).status,400);
   subject="staff";
   const attempt=async()=>getCookie(await (await start("google"))(),"dotJoin");
   const mismatch=await attempt();
   eq("CSV wrong Google address",(await call("activateStaff",claim,mismatch)).status,400);
   globalThis.fetch=async(u,opts)=>opts.method==="POST"?Response.json({access_token:"mock"}):
     Response.json({sub:subject,email:claim.email,email_verified:true});
   const flowCookie=await attempt();
   eq("CSV invalid code",(await call("activateStaff",{...claim,code:"wrong"},flowCookie)).status,400);
   lab.rates.delete("signin-edit:0"); // a new administrative rate-limit window
   eq("CSV disable confirmed",(await policy("",["google"])).status,200);
   eq("CSV provider disabled",(await call("activateStaff",claim,flowCookie)).status,400);
   await policy("");
   const activated=await call("activateStaff",claim,flowCookie);
   eq("CSV activation",activated.status,200);
   eq("CSV single use",(await call("activateStaff",claim,flowCookie)).status,400);
   eq("CSV code consumed",(await call("resetPassword",claim)).status,400);
   eq("CSV keeps seat and count",[lab.data.people.length,lab.data.people.at(-1).seat],[count,seat]);
   const next=getCookie(await (await start("google"))(),"dotSession");
   eq("CSV returning login",(await (await call("init",{},next)).json()).uid,count-1);
 }finally{globalThis.fetch=prev}
}

// Real settings and queue, fake transport only. No mail leaves this test.
{
 const old=globalThis.fetch,lab=makeOffice().office,out=[];
 let session="",ok=true;
 globalThis.fetch=async (url,options)=>{
   if(url!=="https://api.resend.com/emails")throw Error("Unexpected URL");
   out.push({...JSON.parse(options.body),key:options.headers["Idempotency-Key"]});
   return Response.json({id:"test"},{status:ok?200:503});
 };
 const call=async(op,params={})=>{
   const r=await lab.fetch(new Request(ORIGIN+"/api",{method:"POST",headers:{Origin:ORIGIN,Cookie:session,"Content-Type":"application/json"},body:JSON.stringify({op,...params})}));
   if(op==="register"&&r.ok)session=r.headers.get("set-cookie").split(";")[0];
   return r.ok?r.json():r.status;
 };
 const flush=async()=>{lab.run("UPDATE mail_queue SET due=?",Date.now()-1);await lab.alarm()};
 const queued=()=>lab.one("SELECT count(*) n FROM mail_queue").n;
 try{
  eq("no anonymous mail settings",await call("mailSettings"),401);
  await call("register",{name:"Owner",email:"one@example.org",password:"Strong-test-1234",code:setupCode});
  const owner=session,code=(await call("invite",{g:0})).code;
  session="";
  await call("register",{name:"Member",email:"two@example.org",password:"Strong-test-2345",code});
  const member=session;
  eq("email defaults off",(await call("mailSettings")).enabled,false);
  eq("own alias forbidden",await call("myLabel",{target:1,value:"Me"}),400);
  eq("long alias forbidden",await call("myLabel",{target:0,value:"x".repeat(33)}),400);
  const renamed=await call("myLabel",{target:0,value:"先生"});
  eq("private label for me",renamed.myNames[0],"先生");
  eq("canonical unchanged",renamed.people[0].name,"Owner");
  session=owner;
  eq("not exposed to target or master",JSON.stringify(await call("state")).includes("先生"),false);
  session=member;
  eq("saved label persists",(await call("state")).myNames[0],"先生");
  eq("reset label",(await call("myLabel",{target:0,value:""})).myNames,{});
  const pref={custom:true,address:"extra@example.net",mask:15};
  eq("no provider draft",(await call("mailSave",pref)).ready,false);
  eq("draft privately stored",(await call("mailSettings")).address,pref.address);
  eq("reject invalid recipient",await call("mailSave",{...pref,address:"a@example.net,other@example.net"}),400);
  Object.assign(lab.env,{RESEND_API_KEY:"mock",MAIL_FROM:"alerts@example.org",MAIL_ORIGIN:"https://example.org"});
  eq("start verification",(await call("mailSave",pref)).pending,true);
  eq("verification destination",out[0]?.to,[pref.address]);
  eq("resend throttle",await call("mailSave",pref),400);
  const otp=out[0].text.match(/[0-9]{8}/)[0];
  eq("wrong code",await call("mailConfirm",{code:"x"}),400);
  session=owner;
  const send=kind=>call("send",{to:1,kind,text:"PRIVATE"});
  await send("chat");
  eq("no alerts until verified",queued(),0);
  eq("private mail not in state",JSON.stringify(await call("state")).includes(pref.address),false);
  eq("other user cannot confirm",await call("mailConfirm",{code:otp}),400);
  session=member;
  eq("confirm target",(await call("mailConfirm",{code:otp})).verified,true);
  eq("single use code",await call("mailConfirm",{code:otp}),400);
  session=owner;
  await send("chat");await send("reply");await send("note");
  await call("collaborate",{action:"pin",to:1,text:"PRIVATE"});
  await call("group",{group:0,text:"PRIVATE"});
  eq("one digest queued",queued(),1);
  await lab.flushMail();
  eq("no early delivery",out.length,1);
  ok=false;
  await flush();
  eq("retry pending",queued(),1);
  ok=true;
  await flush();
  eq("idempotent retry",out[1].key,out[2].key);
  eq("digest accepted",queued(),0);
  eq("all types",out[2].text.split("\n").slice(0,4),["付箋 1件","伝言 1件","個別チャット・返信 2件","グループチャット 1件"]);
  eq("body excluded",out[2].text.includes("PRIVATE"),false);
  session=member;
  await call("mailSave",{...pref,mask:2});
  session=owner;
  await send("chat");
  eq("muted chat skipped",queued(),0);
  await send("note");
  eq("note selected",queued(),1);
  session=member;
  eq("pause keeps destination",(await call("mailPause")).address,pref.address);
  eq("pause clears queue",queued(),0);
  session=owner;
  await send("note");
  eq("paused member excluded",queued(),0);
  session=member;
  await call("mailOff");
  eq("revocation drops queue",queued(),0);
  session=owner;
  eq("login email resolved",(await call("mailSave",{custom:false,address:pref.address,mask:1})).pending,true);
  eq("server selects login address",out.at(-1).to,["one@example.org"]);
  lab.run("UPDATE mail_challenge SET exp=1");
  eq("expired code",await call("mailConfirm",{code:out.at(-1).text.match(/[0-9]{8}/)[0]}),400);
  delete lab.env.RESEND_API_KEY;
  const sender="office@example.org";
  const {secret}=await call("relayPair",{sender,confirm:"Strong-test-1234"});
  const pull=async(payload={})=>(await lab.fetch(new Request(ORIGIN+"/mail-agent",{method:"POST",headers:{Authorization:"Bearer "+secret},body:JSON.stringify({sender,...payload})}))).json();
  eq("new relay empty",(await pull()).jobs,[]);
  session=member;
  lab.rates.delete("mail:1"); // simulate the one-minute resend cooldown elapsing
  eq("relay code queued",(await call("mailSave",pref)).pending,true);
  const verification=(await pull()).jobs[0];
  await pull({ack:verification.key,lease:verification.lease,ok:true});
  eq("relay verified",(await call("mailConfirm",{code:verification.text.match(/[0-9]{8}/)[0]})).verified,true);
  session=owner;
  await send("note");await send("chat");
  await flush();
  const digest=(await pull()).jobs[0];
  eq("relay recipient",digest.to,pref.address);
  eq("relay digest",digest.text.includes("伝言 1件")&&digest.text.includes("個別チャット・返信 1件")&&!digest.text.includes("PRIVATE"),true);
  eq("no concurrent lease",(await pull()).jobs,[]);
  await pull({ack:digest.key,lease:digest.lease,ok:false});
  lab.run("UPDATE mail_dispatch SET due=0");
  eq("retry same job",(await pull()).jobs[0].key,digest.key);
  session=member;
  await call("mailOff");
  eq("stop cancels dispatch",lab.one("SELECT count(*) n FROM mail_dispatch").n,0);
  const confirm="Strong-test-1234";
  eq("member cannot start Gmail",await call("gmailStart",{confirm}),400);
  session=owner;
  await call("relayRemove",{confirm});
  Object.assign(lab.env,{OAUTH_MAIL_ID:"mail-only",OAUTH_MAIL_SECRET:"mail-secret",OAUTH_MAIL_FROM:"notify@example.org"});
  let email="other@example.org",mime="",redirectMail=true;
  globalThis.fetch=async (url,o)=>{
    if(o.redirect!=="manual")throw Error("Mail requests must use workerd manual redirect handling");
    if(redirectMail)return Response.redirect("https://example.org/untrusted");
    if(url==="https://oauth2.googleapis.com/token")return Response.json({access_token:"access",refresh_token:"saved-refresh",scope:"openid email https://www.googleapis.com/auth/gmail.send"});
    if(url==="https://openidconnect.googleapis.com/v1/userinfo")return Response.json({email,email_verified:true});
    if(url==="https://gmail.googleapis.com/gmail/v1/users/me/messages/send"){
      mime=Buffer.from(JSON.parse(o.body).raw,"base64url").toString();
      return Response.json({id:"ok"});
    }
    throw Error("Unexpected call");
  };
  async function startMail(){
    const q=new URL((await call("gmailStart",{confirm})).url).searchParams;
    eq("dedicated client",q.get("client_id"),"mail-only");
    eq("send only",q.get("scope"),"openid email https://www.googleapis.com/auth/gmail.send");
    const state=q.get("state");
    return ()=>lab.fetch(new Request(q.get("redirect_uri")+"?code=test&state="+state,{headers:{Cookie:owner+"; dotFlow="+state}}));
  }
  const blocked=await (await startMail())();
  eq("reject OAuth redirect",blocked.status,400);
  eq("safe token error",(await blocked.text()).includes("送信用のGoogle認証情報を取得できませんでした"),true);
  redirectMail=false;
  eq("reject different account",(await (await startMail())()).status,400);
  email=lab.env.OAUTH_MAIL_FROM;
  const finish=await startMail();
  eq("Gmail connect",(await finish()).status,200);
  eq("no OAuth replay",(await finish()).status,400);
  eq("encrypted refresh",lab.gmailRow().cipher.includes("saved-refresh"),false);
  eq("Gmail accepted",(await call("gmailTest",{confirm,to:"other@example.org"})).gmail.sent,1);
  eq("master only",mime.includes("To: one@example.org")&&!mime.includes("other@example.org"),true);
  eq("Gmail disconnect",(await call("gmailStop",{confirm})).gmail,null);
  eq("delivery off",lab.mailReady(),false);
 }finally{globalThis.fetch=old}
}
// Check the actual client notification logic without a browser audio device.
{
 const {runInNewContext}=await import("node:vm");
 const js=readFileSync(new URL("./notifications.js",import.meta.url),"utf8");
 const heard=[],cache=new Map(),user={g:0},now=Date.now();
 const env={uid:1,me:()=>user,focused:()=>user.focus,performance:{now:()=>2000},
  document:{addEventListener(){}},navigator:{},box:{open:false},data:{messages:[]},
  groupItems:()=>[],localStorage:{getItem:k=>cache.get(k),setItem:(k,v)=>cache.set(k,v)},
  record:k=>heard.push(k)};
 runInNewContext(js.slice(js.indexOf("const officeTones="))+
  "\nchimeContext={state:'running'};playChime=k=>{record(k);return true}",env);
 const receive=m=>{env.data.messages.push(m);env.checkChimes(env.data.messages,[])};
 const msg={id:1,kind:"chat",src:2,t:now};
 receive(msg);
 eq("silent initial messages",heard.length,0);
 receive({...msg,id:2,src:1});
 receive({...msg,id:3,t:now-90000});
 eq("silent outgoing and stale messages",heard.length,0);
 user.focus=true;
 receive({...msg,id:4,kind:"poke"});
 user.focus=false;
 env.checkChimes(env.data.messages,[]);
 eq("no deferred focus alerts",heard.length,0);
 receive({...msg,id:5});
 env.checkChimes(env.data.messages,[]);
 eq("one chime per new message",heard.join(","),"direct");
 receive({...msg,id:6,kind:"poke"});
 eq("poke takes priority",heard.join(","),"direct,poke");
 cache.set("dot:tones:1",JSON.stringify({enabled:false}));
 receive({...msg,id:7,kind:"poke"});
 eq("mute notifications",heard.length,2);
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
