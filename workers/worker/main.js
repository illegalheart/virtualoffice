// 共通の業務処理・HTTPルーター。Cloudflare と server/server.cjs の両方で使用。
// 元: virtualoffice/team/server.cjs (Node.js + node:sqlite)
// 移植先: Worker (静的配信 + KV画像) + Durable Object (SQLite) 1個に全状態を集約
//
// 元との違い:
// - office.sqlite は移行せず新規開始。最初のマスター登録はセットアップコード必須
//   (公開URLを先に開いた第三者がマスターになるのを防ぐ)。コードのハッシュのみ埋め込み。
// - パスワードは scrypt -> PBKDF2-SHA256 100,000回 (WebCrypto)。新規DBなので互換問題なし。
// - セッション/招待コード/OAuth state は DO の SQLite に保存し、再起動・evict で消えない。
//   (元はメモリ保持で再起動失効。招待は24時間・単回という仕様は維持)
// - 在席同期トークン (sources/chatTokens) と seen/レート制限はメモリ保持のまま
//   (元READMEの「再起動で同期終了」と同じ性格)。定期refreshはAPIアクセス時に間引き実行。
// - OAuth設定は config.json の代わりに Worker secret:
//   OAUTH_GOOGLE_ID / OAUTH_GOOGLE_SECRET, OAUTH_MICROSOFT_*, OAUTH_PERSONAL_*,
//   OAUTH_GMAIL_*, OAUTH_WORKS_*, OAUTH_LINE_* (gmail→google, personal→microsoft の
//   フォールバックは元と同じ)。未設定のサービスは無効 (enabled に出ない)。
// - origin はリクエストURLから動的に取得 (workers.dev / 独自ドメインどちらでも動く)。

/*SPACE_RULES*/
const ASSETS = /*__ASSETS__*/{};
const iconLinks = '<link rel="icon" href="/favicon.ico?v=1" sizes="16x16 32x32 48x48"><link rel="apple-touch-icon" href="/apple-touch-icon.png?v=1">';
const SETUP_HASH = "__SETUP_HASH__";

const enc = new TextEncoder();
const b64url = (buf) => {
  let s = "";
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
};
const token = () => b64url(crypto.getRandomValues(new Uint8Array(32)).buffer);
const sha256hex = async (s) => {
  const d = await crypto.subtle.digest("SHA-256", enc.encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
};
const digest = async (s) => b64url(await crypto.subtle.digest("SHA-256", enc.encode(s)));
async function hashPw(pw, salt) {
  const key = await crypto.subtle.importKey("raw", enc.encode(pw), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: enc.encode(salt), iterations: 100000, hash: "SHA-256" }, key, 256);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function timeoutFetch(url, opts = {}, ms = 9000) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try { return await fetch(url, { ...opts, signal: c.signal }); }
  finally { clearTimeout(t); }
}

const fail = (s = "入力内容を確認してください") => { throw new Error(s); };
const check = (v, s) => { if (!v) fail(s); };
const str = (v, n) => { check(typeof v === "string" && v.length <= n); return v.trim(); };
const num = (v, n) => { check(Number.isInteger(v) && v >= 0 && v < n); return v; };
const pacificDay = new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"});
const day = () => new Date(Date.now() + 32400000).toISOString().slice(0, 10);
const cookie = (name, v, seconds) =>
  name + "=" + v + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + seconds + "; Secure";

const providers = {
  google: ["https://accounts.google.com/o/oauth2/v2/auth", "https://oauth2.googleapis.com/token", "https://openidconnect.googleapis.com/v1/userinfo", "https://www.googleapis.com/auth/chat.users.availability.readonly", "https://chat.googleapis.com/v1/users/me/availability"],
  microsoft: ["https://login.microsoftonline.com/common/oauth2/v2.0/authorize", "https://login.microsoftonline.com/common/oauth2/v2.0/token", "https://graph.microsoft.com/oidc/userinfo", "https://graph.microsoft.com/Presence.Read", "https://graph.microsoft.com/v1.0/me/presence"],
};
providers.personal = providers.microsoft.map((v) => v.replace("/common/", "/consumers/"));
providers.gmail = providers.google;
providers.github = ["https://github.com/login/oauth/authorize","https://github.com/login/oauth/access_token","https://api.github.com/user","",""];
providers.works = ["https://auth.worksmobile.com/oauth2/v2.0/authorize", "https://auth.worksmobile.com/oauth2/v2.0/token", "https://www.worksapis.com/v1.0/users/me", "user.read", "https://www.worksapis.com/v1.0/users/me/user-profile-statuses"];
providers.line = ["https://access.line.me/oauth2/v2.1/authorize", "https://api.line.me/oauth2/v2.1/token", "https://api.line.me/v2/profile", "", ""];

const platforms = { microsoft: "Teams 法人", personal: "Teams 個人", gmail: "Google 個人", google: "Google Workspace", works: "LINE WORKS", line: "LINE 個人" };
const endpoints = { microsoft: ["teams.microsoft.com", "teams.cloud.microsoft"], personal: ["teams.live.com", "teams.microsoft.com", "teams.microsoft.us"], google: ["chat.google.com", "mail.google.com"], gmail: ["chat.google.com", "mail.google.com"], works: ["works.do", "talk.worksmobile.com", "line-works.com", "talk.line-works.com"], line: ["line.me", "lin.ee"] };
function contactType(p, val) {
  if (!Object.hasOwn(platforms, p) || typeof val !== "string" || val.length > 512) return "";
  if (!["works", "line"].includes(p) && /^[^\s@:/?#]+@[^\s@/:?#]+\.[^\s@/:?#]+$/.test(val)) return "email";
  try {
    const u = new URL(val);
    if (u.protocol === "https:" && !u.username && !u.password && !u.port && endpoints[p].includes(u.hostname) && u.pathname.length > 1) return "link";
  } catch {}
  return "";
}
const availabilityWrite = "https://www.googleapis.com/auth/chat.users.availability";
const googleChatScope = "https://www.googleapis.com/auth/chat.spaces.create";
const isG = (p) => p === "google" || p === "gmail";
function worksState(v) {
  const current = (v.userProfileStatuses || []).find((o) =>
    (!o.startTime || Date.parse(o.startTime) <= Date.now()) && (!o.endTime || Date.parse(o.endTime) > Date.now()));
  return current ? ({ BUSY: 5, AWAY: 7, LEAVE_OFFICE: 4, ABSENCE: 7 })[current.profileStatusId] ?? 9 : 9;
}

export class Office {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.sql = ctx.storage.sql;
    this.seen = new Map();
    this.rates = new Map();
    this.sources = new Map();
    this.chatTokens = new Map();
    this.lastCleanup = 0;
    this.history = new Map();
    this.readCache = new Map();
    // OAuth設定 (Worker secret から。元 config.json 相当)
    const cfg = {};
    for (const p of Object.keys(providers)) {
      const id = env["OAUTH_" + p.toUpperCase() + "_ID"];
      const secret = env["OAUTH_" + p.toUpperCase() + "_SECRET"];
      if (id && secret) cfg[p] = { id, secret };
    }
    // Workspace clients are internal. Personal Google requires separate credentials.
    cfg.personal ??= cfg.microsoft;
    this.cfg = cfg;
    this.enabled = Object.keys(providers).filter((p) => cfg[p]?.id && cfg[p]?.secret);
    ctx.blockConcurrencyWhile(async () => this.init());
  }

  one(q, ...a) { return this.sql.exec(q, ...a).toArray()[0]; }
  all(q, ...a) { return this.sql.exec(q, ...a).toArray(); }
  run(q, ...a) { this.sql.exec(q, ...a); }

  init() {
    // DO SQLite の exec は1文ずつ実行する
    for (const q of [
      `CREATE TABLE IF NOT EXISTS group_chat(id INTEGER PRIMARY KEY,g INTEGER,src INTEGER,body TEXT,t INTEGER,edited INTEGER DEFAULT 0,deleted INTEGER DEFAULT 0);`,
      `CREATE INDEX IF NOT EXISTS group_idx ON group_chat(g,id);`,
      `CREATE TABLE IF NOT EXISTS state(id INTEGER PRIMARY KEY,body TEXT);`,
      `CREATE TABLE IF NOT EXISTS auth(id INTEGER PRIMARY KEY,email TEXT UNIQUE,salt TEXT,hash TEXT);`,
      `CREATE TABLE IF NOT EXISTS login_ids(id INTEGER,provider TEXT,sub TEXT,UNIQUE(provider,sub),UNIQUE(id,provider));`,
      `CREATE TABLE IF NOT EXISTS login_policy(id INTEGER PRIMARY KEY,body TEXT);`,
      `CREATE TABLE IF NOT EXISTS login_pending(k TEXT PRIMARY KEY,body TEXT,exp INTEGER);`,
      `CREATE TABLE IF NOT EXISTS links(id INTEGER,provider TEXT,sub TEXT,UNIQUE(provider,sub),UNIQUE(id,provider));`,
      `CREATE TABLE IF NOT EXISTS desk_notes(id INTEGER PRIMARY KEY AUTOINCREMENT,src INTEGER,dst INTEGER,body TEXT,at INTEGER);`,
      `CREATE INDEX IF NOT EXISTS notes_recipient ON desk_notes(dst,id);`,
      `CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY,src INTEGER,dst INTEGER,kind TEXT,body TEXT,t INTEGER,edited INTEGER DEFAULT 0,deleted INTEGER DEFAULT 0);`,
      `CREATE INDEX IF NOT EXISTS inbox ON messages(dst,id);`,
      `CREATE TABLE IF NOT EXISTS office_roles(
     uid INTEGER PRIMARY KEY REFERENCES auth(id), role TEXT NOT NULL CHECK(role IN ('master','admin'))
    );`,
      `CREATE UNIQUE INDEX IF NOT EXISTS one_office_master ON office_roles(role) WHERE role='master';`,
      `CREATE TABLE IF NOT EXISTS master_transfers(
        id INTEGER PRIMARY KEY, sender INTEGER NOT NULL, recipient INTEGER NOT NULL,
        created INTEGER NOT NULL, expires INTEGER NOT NULL, status TEXT NOT NULL, ended INTEGER
      );`,
      `CREATE UNIQUE INDEX IF NOT EXISTS single_transfer ON master_transfers(status) WHERE status='pending';`,
      `CREATE TABLE IF NOT EXISTS role_changes(
     id INTEGER PRIMARY KEY,actor INTEGER NOT NULL,target INTEGER NOT NULL,role TEXT NOT NULL,at INTEGER NOT NULL
    );`,
      `CREATE TABLE IF NOT EXISTS recovery(uid INTEGER PRIMARY KEY,actor INTEGER,hash TEXT,exp INTEGER);`,
      `CREATE TABLE IF NOT EXISTS account_log(id INTEGER PRIMARY KEY,actor INTEGER,target INTEGER,action TEXT,at INTEGER);`,
      `CREATE TABLE IF NOT EXISTS sessions(sid TEXT PRIMARY KEY,uid INTEGER,exp INTEGER);`,
      `CREATE TABLE IF NOT EXISTS invites(code TEXT PRIMARY KEY,issuer INTEGER,g INTEGER,exp INTEGER);`,
      `CREATE TABLE IF NOT EXISTS oauth_states(state TEXT PRIMARY KEY,body TEXT,exp INTEGER);`,
    ]) this.sql.exec(q);
    // 編集・削除列を既存DBにも追加 (編集済み/削除済みを表示するため)
    for (const table of ["messages", "group_chat"]) {
      const cols = this.all(`PRAGMA table_info(${table})`).map((r) => r.name);
      for (const col of ["edited", "deleted"])
        if (!cols.includes(col))
          this.run(`ALTER TABLE ${table} ADD COLUMN ${col} INTEGER DEFAULT 0`);
    }
    this.setupOperations();
    this.meetings=new Map();
    this.run("CREATE TABLE IF NOT EXISTS activity(uid INTEGER PRIMARY KEY, last INTEGER)");
    this.activity=new Map(this.all("SELECT uid,last FROM activity").map(r=>[r.uid,r.last]));
    this.savedActivity=new Map(this.activity);
    this.seedMaster();
    this.data = JSON.parse(this.one("SELECT body FROM state WHERE id=1")?.body || "null") ||
      { names: ["営業チーム", "開発チーム"], themes: [0, 1], sizes: [1, 1], posts: [], people: [] };
    if (!Array.isArray(this.data.sizes))
      this.data.sizes = this.data.names.map(() => 1);
    for(const p of this.data.people)if(!this.activity.has(p.id))this.touch(p.id);
    this.expireIdle(Date.now());
  }
  setupOperations(){
    for(const schema of [
      "waiting(uid INTEGER,target INTEGER,expires INTEGER,ready INTEGER,PRIMARY KEY(uid,target))",
      "desktops(uid INTEGER PRIMARY KEY,rev INTEGER,layout TEXT)",
      "phrases(uid INTEGER PRIMARY KEY,items TEXT)",
      "pin_details(id INTEGER PRIMARY KEY,src INTEGER,dst INTEGER,shade INTEGER,priority INTEGER,reply INTEGER,seen INTEGER,at INTEGER)",
      "delegates(uid INTEGER PRIMARY KEY,g INTEGER)",
      "events(id INTEGER PRIMARY KEY,actor INTEGER,detail TEXT,at INTEGER)",
      "device(sid TEXT PRIMARY KEY,ref TEXT UNIQUE,agent TEXT,last INTEGER)",
      "tickets(id INTEGER PRIMARY KEY,code TEXT UNIQUE,issuer INTEGER,g INTEGER,exp INTEGER,issued INTEGER,uses INTEGER,quota INTEGER)",
      "board_images(k TEXT PRIMARY KEY,content TEXT)",
      "meeting_chat(id INTEGER PRIMARY KEY AUTOINCREMENT,room TEXT,author INTEGER,body TEXT,at INTEGER,audience TEXT)",
      "ink_epoch(room TEXT PRIMARY KEY, token TEXT)",
      "drawing(room TEXT,k TEXT,body TEXT,revision INTEGER,author INTEGER,PRIMARY KEY(room,k))",
      "read_positions(uid INTEGER,thread TEXT,last_id INTEGER NOT NULL,PRIMARY KEY(uid,thread))",
      "fortunes(uid INTEGER PRIMARY KEY,history TEXT)",
      "boards(room TEXT PRIMARY KEY,body TEXT,version INTEGER,author INTEGER,at INTEGER)",
      "minutes(id INTEGER PRIMARY KEY AUTOINCREMENT,room TEXT,body TEXT,author INTEGER,at INTEGER)",
      "visits(id INTEGER PRIMARY KEY AUTOINCREMENT,issuer INTEGER,room TEXT,label TEXT,exp INTEGER,pass TEXT UNIQUE,client TEXT UNIQUE,revoked INTEGER)",
      "reception(id INTEGER PRIMARY KEY,visit INTEGER,speaker TEXT,body TEXT,at INTEGER)",
      "daily(date TEXT PRIMARY KEY,hits INTEGER)",
      "private_names(viewer INTEGER,target INTEGER,label TEXT,PRIMARY KEY(viewer,target))",
      "mail_settings(uid INTEGER PRIMARY KEY,address TEXT,custom INTEGER,mask INTEGER,verified INTEGER,failed INTEGER,enabled INTEGER)",
      "gmail_sender(id INTEGER PRIMARY KEY,sender TEXT,origin TEXT,cipher TEXT,sent INTEGER,failed INTEGER)",
      "mail_relay(id INTEGER PRIMARY KEY,proof TEXT,sender TEXT,origin TEXT,last INTEGER,sent INTEGER,failed INTEGER)",
      "mail_dispatch(k TEXT PRIMARY KEY,uid INTEGER,address TEXT,subject TEXT,body TEXT,kind TEXT,exp INTEGER,due INTEGER,tries INTEGER,lease TEXT)",
      "mail_queue(k TEXT PRIMARY KEY,uid INTEGER,counts TEXT,g INTEGER,due INTEGER,tries INTEGER)",
      "mail_challenge(uid INTEGER PRIMARY KEY,salt TEXT,hash TEXT,exp INTEGER,tries INTEGER)",
      "mail_daily(day TEXT PRIMARY KEY,n INTEGER)",
      "ai_policy(id INTEGER PRIMARY KEY,body TEXT)",
      "ai_keys(provider TEXT PRIMARY KEY,iv TEXT,cipher TEXT)",
      "ai_gemini(date TEXT,uid INTEGER,used INTEGER,estimated INTEGER,requests INTEGER,PRIMARY KEY(date,uid))",
      "ai_tokens(date TEXT,provider TEXT,uid INTEGER,used INTEGER,estimated INTEGER,PRIMARY KEY(date,provider,uid))",
      "ai_usage(date TEXT,uid INTEGER,used INTEGER,estimated INTEGER,PRIMARY KEY(date,uid))",
      "ai_pics(date TEXT,uid INTEGER,used INTEGER,PRIMARY KEY(date,uid))",
      "ai_threads(uid INTEGER,id TEXT,model TEXT,title TEXT,updated INTEGER,pinned INTEGER,version INTEGER,body TEXT,PRIMARY KEY(uid,id))",
      "ai_choice(uid INTEGER PRIMARY KEY,model TEXT)",
      "vault(id INTEGER PRIMARY KEY,k TEXT)"
    ])this.run("CREATE TABLE IF NOT EXISTS "+schema);
    this.run("CREATE INDEX IF NOT EXISTS mail_due ON mail_queue(due)");
    this.run("CREATE INDEX IF NOT EXISTS mail_uid ON mail_queue(uid,tries)");
    this.run("CREATE INDEX IF NOT EXISTS meeting_chat_room ON meeting_chat(room,id)");
    this.run("CREATE INDEX IF NOT EXISTS pins_sent ON pin_details(src,id)");
    this.run("INSERT OR IGNORE INTO pin_details SELECT id,src,dst,0,0,NULL,0,at FROM desk_notes");
    this.run("INSERT OR IGNORE INTO tickets(code,issuer,g,exp,issued,uses,quota) SELECT code,issuer,g,exp,exp-86400000,0,1 FROM invites");
    this.run("INSERT OR IGNORE INTO vault VALUES(1,?)",token());
  }
  record(actor,detail){
    this.run("INSERT INTO events(actor,detail,at) VALUES(?,?,?)",actor,detail,Date.now());
  }
  device(sid,agent){
    const now=Date.now();
    let d=this.one("SELECT ref,last FROM device WHERE sid=?",sid);
    if(!d){
      d={ref:token()};
      this.run("INSERT INTO device VALUES(?,?,?,?)",sid,d.ref,(agent||"不明").slice(0,220),now);
    }else if(now-d.last>=60000)this.run("UPDATE device SET last=? WHERE sid=?",now,sid);
    return d.ref;
  }
  // Only server-controlled endpoints and model identifiers may receive credentials.
  aiCatalog(){
    const local=this.env.OFFICE_OLLAMA_MODEL;
    return [
      ...(this.env.AI?.run?[
        {id:"@cf/black-forest-labs/flux-1-schnell",label:"FLUX.1 Schnell",provider:"Cloudflare",generate:true},
        {id:"@cf/google/gemma-4-26b-a4b-it",label:"Gemma 4 26B",provider:"Cloudflare",vision:true,context:256000},
        {id:"@cf/openai/gpt-oss-20b",label:"GPT-OSS 20B",provider:"Cloudflare",vision:false,context:128000}
      ]:[]),
      ...(local&&/^[a-zA-Z0-9_.:/-]{1,100}$/.test(local)?[{id:"local:"+local,label:local,provider:"Ollama",vision:this.env.OFFICE_OLLAMA_VISION==="1",context:0}]:[]),
      {id:"gemini-3.1-flash-lite",label:"Gemini 3.1 Flash-Lite",provider:"Google",vision:true,context:1048576},
      {id:"gemini-3.5-flash-lite",label:"Gemini 3.5 Flash-Lite",provider:"Google",vision:true,context:1048576},
      {id:"gpt-5.4-mini",label:"GPT-5.4 mini",provider:"OpenAI",vision:true,context:400000},
      {id:"claude-sonnet-5-6",label:"Claude Sonnet 5.6",provider:"Anthropic",vision:true,context:1000000},
      {id:"deepseek-flash",label:"DeepSeek Flash",provider:"DeepSeek",vision:true,context:1000000},
      {id:"deepseek-v4-pro",label:"DeepSeek V4 Pro",provider:"DeepSeek",vision:false,context:1000000},
      {id:"mistral-small-2603",label:"Mistral Small 4",provider:"Mistral",vision:true,context:256000},
      {id:"o3-mini",label:"o3-mini",provider:"OpenAI",vision:false,context:200000}
    ];
  }
  aiPolicy(){
    if(this.cachedAI)return this.cachedAI;
    const row=this.one("SELECT body FROM ai_policy WHERE id=1");
    return this.cachedAI=row?JSON.parse(row.body):{enabled:false,rev:0,models:[],daily:100000,personal:20000,images:true,picDaily:20,picPersonal:3};
  }
  aiLimits(cfg){
    const limits=Object.fromEntries(["Cloudflare","Ollama",...this.aiProviders()].map(p=>[p,cfg.limits?.[p]??{daily:cfg.daily,personal:cfg.personal}]));
    if(!cfg.gemini&&!cfg.models.some(id=>id.startsWith("gemini-"))&&limits.Google.daily===100000&&limits.Google.personal===20000)
      limits.Google={daily:1000000,personal:100000};
    return limits;
  }
  geminiPlan(cfg){
    return cfg.gemini??{plan:"free",rpd:0,perUser:20};
  }
  geminiQuota(g){
    // The provider does not report this project's RPD in inference responses.
    if(g.plan==="free")return g.rpd?Math.max(1,Math.floor(g.rpd*9/10)):20;
    return g.rpd;
  }
  aiProviders(){return ["Google","OpenAI","Anthropic","DeepSeek","Mistral"]}
  aiDisplay(cfg){
    return {orgTokens:true,myTokens:false,orgRequests:true,myRequests:true,pictures:true,...cfg.display};
  }
  aiLedger(cfg){
    const date=day(),limits=this.aiLimits(cfg);
    const totals=new Map(),personal=new Map();
    const g=this.geminiPlan(cfg),pt=pacificDay.format(Date.now());
    const byUser=new Map(this.all("SELECT * FROM ai_gemini WHERE date=?",pt).map(r=>[r.uid,r]));
    const sum={used:0,estimated:0,requests:0};
    for(const row of byUser.values())for(const k of Object.keys(sum))sum[k]+=row[k];
    // Old records have no provider. Include them only until the JST rollover.
    const rows=this.all("SELECT provider,uid,used,estimated FROM ai_tokens WHERE date=? UNION ALL SELECT 'legacy',uid,used,estimated FROM ai_usage WHERE date=? UNION ALL SELECT 'pics',uid,used,0 FROM ai_pics WHERE date=?",date,date,date);
    for(const r of rows){
      const t=totals.get(r.provider)||{org:0,estimate:0};
      t.org+=r.used;t.estimate+=r.estimated;
      totals.set(r.provider,t);personal.set(r.provider+":"+r.uid,r.used);
    }
    // Reservations stay in the durable totals for enforcement. Only an active
    // request can be subtracted for display, never a previous day's estimate.
    const active=[...(this.aiPending||[])].filter(r=>r.date===(r.provider==="Google"?pt:date));
    return uid=>{
      const usage=p=>({org:0,estimate:0,...totals.get(p),mine:personal.get(p+":"+uid)||0});
      const legacy=usage("legacy"),pools={};
      for(const [p,limit] of Object.entries(limits)){
        const v=usage(p);
        pools[p]={...limit,org:v.org+legacy.org,mine:v.mine+legacy.mine,estimate:v.estimate+legacy.estimate};
      }
      const mine=byUser.get(uid),google=pools.Google;
      google.org+=sum.used;google.mine+=mine?.used||0;google.estimate+=sum.estimated;
      google.requests={...g,date:pt,cap:this.geminiQuota(g),org:sum.requests,mine:mine?.requests||0};
      for(const r of active){
        const pool=pools[r.provider];
        const held=pool.held??={org:0,mine:0,count:0,myCount:0};
        held.org+=r.reserve;held.count++;
        if(r.uid===uid){held.mine+=r.reserve;held.myCount++}
      }
      return {date,pools,legacy,display:this.aiDisplay(cfg),pics:{...usage("pics"),daily:cfg.picDaily,personal:cfg.picPersonal}};
    };
  }
  aiBudget(uid,cfg=this.aiPolicy()){return this.aiLedger(cfg)(uid)}
  aiEnv(provider){
    return provider==="Google"?this.env.OFFICE_GEMINI_API_KEY:provider==="OpenAI"?this.env.OFFICE_OPENAI_API_KEY:undefined;
  }
  aiInfo(uid,admin=false){
    const cfg=this.aiPolicy(),catalog=this.aiCatalog();
    if(admin){
      check(["master","admin"].includes(this.roleOf(uid)));
      return {...cfg,catalog,environment:this.aiProviders().filter(p=>this.aiEnv(p)),keys:this.all("SELECT provider FROM ai_keys").map(r=>r.provider),budget:this.aiBudget(uid,cfg)};
    }
    check(cfg.enabled,"組織のAIチャットは無効です");
    const models=cfg.models.map(id=>catalog.find(m=>m.id===id)).filter(Boolean);
    check(models.length,"このサーバーで利用できるモデルを管理者が選び直してください");
    const saved=this.one("SELECT model FROM ai_choice WHERE uid=?",uid)?.model;
    return {rev:cfg.rev,images:cfg.images,models,choice:models.find(m=>m.id===saved)?.id||models.find(m=>m.id===cfg.defaultModel)?.id||models.find(m=>!m.generate)?.id||models[0]?.id,budget:this.aiBudget(uid,cfg)};
  }
  async aiKey(provider,value){
    const decode=s=>Uint8Array.from(atob(s.replaceAll("-","+").replaceAll("_","/")),c=>c.charCodeAt(0));
    const secret=this.one("SELECT k FROM vault WHERE id=1").k;
    const key=await crypto.subtle.importKey("raw",await crypto.subtle.digest("SHA-256",enc.encode("office-ai:"+secret)),"AES-GCM",false,["encrypt","decrypt"]);
    const aad=enc.encode("office-ai:"+provider);
    if(value){
      const iv=crypto.getRandomValues(new Uint8Array(12));
      const cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:aad},key,enc.encode(value));
      return [provider,b64url(iv),b64url(cipher)];
    }
    const row=this.one("SELECT * FROM ai_keys WHERE provider=?",provider);
    check(row,"管理者に接続設定をご確認ください");
    return new TextDecoder().decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:decode(row.iv),additionalData:aad},key,decode(row.cipher)));
  }
  aiGuard(uid,sid,rev){
    const person=this.data.people[uid];
    check(person&&!person.deleted&&!person.suspended&&this.one("SELECT uid FROM sessions WHERE sid=?",sid)?.uid===uid,"再ログインしてください");
    check(this.aiPolicy().rev===rev,"設定が変更されました。画面を開き直してください");
  }
  async aiSave(uid,sid,b){
    const admin=()=>check(["master","admin"].includes(this.roleOf(uid)),"管理者のみ設定できます");
    admin();
    this.throttle("aiConfig"+uid,15,60000);
    const catalog=this.aiCatalog(),keys=[],remove=[];
    check(typeof b.enabled==="boolean"&&typeof b.images==="boolean");
    check(Array.isArray(b.models)&&b.models.length<=catalog.length&&new Set(b.models).size===b.models.length&&b.models.every(id=>catalog.some(m=>m.id===id)));
    check(!b.enabled||b.models.length,"許可するモデルを選んでください");
    const limits=this.aiLimits(this.aiPolicy());
    for(const p of Object.keys(limits)){
      const value=b.limits?.[p]??(!b.limits&&b.daily!==undefined&&(!this.aiPolicy().limits||p==="Cloudflare")?b:limits[p]);
      const daily=num(value.daily,1000000001),personal=num(value.personal,1000000001);
      check(personal>=1000&&daily>=personal,p+" の個人枠は1,000以上、組織枠以下で設定してください");
      limits[p]={daily,personal};
    }
    const {daily,personal}=limits.Cloudflare;
    const display=this.aiDisplay(this.aiPolicy());
    for(const k of Object.keys(display)){
      if(b.display?.[k]===undefined)continue;
      check(typeof b.display[k]==="boolean");
      display[k]=b.display[k];
    }
    const setting=b.gemini??this.geminiPlan(this.aiPolicy());
    const gemini={plan:setting.plan,rpd:num(setting.rpd,100000001),perUser:num(setting.perUser,100000001)};
    check(["free","custom"].includes(gemini.plan)&&(gemini.plan==="free"?gemini.perUser>0:!gemini.rpd||gemini.perUser<=gemini.rpd),"Gemini の質問回数を確認してください");
    for(const provider of this.aiProviders()){
      const value=str(b.keys?.[provider]??"",512);
      check(!value||!this.aiEnv(provider),"環境変数で登録済みです");
      if(b.remove?.includes(provider)){
        check(!value,"削除と登録は同時にできません");remove.push(provider);
      }else if(value){
        check(/^[!-~]{15,512}$/.test(value),"キーの形式をご確認ください");
        keys.push(await this.aiKey(provider,value));
      }
    }
    this.aiGuard(uid,sid,b.rev);admin();
    const picDaily=num(b.picDaily??20,100001),picPersonal=num(b.picPersonal??3,100001);
    check(picPersonal<=picDaily&&(!b.enabled||!catalog.some(m=>m.generate&&b.models.includes(m.id))||picPersonal>0),"画像生成枠は1枚以上、組織枠以下で設定してください");
    const previous=this.aiPolicy().defaultModel;
    const defaultModel=b.defaultModel??(b.models.includes(previous)?previous:"");
    check(defaultModel===""||b.models.includes(defaultModel),"最初に使うモデルを許可してください");
    const cfg={enabled:b.enabled,rev:b.rev+1,models:b.models,defaultModel,gemini,display,limits,daily,personal,images:b.images,picDaily,picPersonal};
    this.ctx.storage.transactionSync(()=>{
      for(const provider of remove)this.run("DELETE FROM ai_keys WHERE provider=?",provider);
      for(const row of keys)this.run("INSERT OR REPLACE INTO ai_keys VALUES(?,?,?)",...row);
      for(const m of catalog)if(cfg.enabled&&cfg.models.includes(m.id)&&!["Cloudflare","Ollama"].includes(m.provider)&&!this.aiEnv(m.provider))
        check(this.one("SELECT provider FROM ai_keys WHERE provider=?",m.provider),"選択したAIのキーを登録してください");
      this.run("INSERT OR REPLACE INTO ai_policy VALUES(1,?)",JSON.stringify(cfg));
      this.record(uid,"生成AI設定 "+(cfg.enabled?"有効":"無効")+" ・ "+cfg.models.join(",")+" ・ 既定 "+(defaultModel||"自動")+" ・ 日次枠 "+JSON.stringify(limits)+" Gemini "+JSON.stringify(gemini)+" 表示 "+JSON.stringify(display));
    });
    this.cachedAI=cfg;
    this.broadcast();
    return {ok:true};
  }
  aiNotify(){
    const cfg=this.aiPolicy();
    if(!cfg.enabled)return;
    const forUser=this.aiLedger(cfg);
    for(const ws of this.ctx.getWebSockets()){
      const a=ws.deserializeAttachment();
      if(!a||a.exp<=Date.now())continue;
      try{ws.send(JSON.stringify({type:"aiBudget",rev:cfg.rev,budget:forUser(a.uid)}))}catch{}
    }
  }
  async aiGenerate(uid,sid,b,cfg,model){
    check(!b.image&&Array.isArray(b.turns)&&b.turns.length===1,"画像生成には文章を1件指定してください");
    const prompt=str(b.turns[0],1000);
    check(prompt,"作成する画像を説明してください");
    this.aiGuard(uid,sid,cfg.rev);
    const {date,pics}=this.aiBudget(uid,cfg);
    check(pics.org<pics.daily&&pics.mine<pics.personal,"本日の画像生成枠を使い切りました");
    this.run("DELETE FROM ai_pics WHERE date<?",date);
    this.run("INSERT INTO ai_pics VALUES(?,?,1) ON CONFLICT(date,uid) DO UPDATE SET used=used+1",date,uid);
    this.aiNotify();
    let image;
    try{
      const r=await this.env.AI.run(model.id,{prompt,steps:4});
      image=r?.image;
      if(typeof image!=="string"||!image.startsWith("/9j/")||image.length>6000000)throw Error();
    }catch{
      this.run("UPDATE ai_pics SET used=used-1 WHERE date=? AND uid=?",date,uid);
      this.aiNotify();
      fail("画像生成が完了しませんでした。接続設定、内容、提供元の制限を確認してください");
    }
    this.aiGuard(uid,sid,cfg.rev);
    return {image,budget:this.aiBudget(uid,cfg)};
  }
  aiHistory(uid,b){
    check(this.aiPolicy().enabled,"AIチャットは無効です");
    if(b.action==="list"){
      const q=str(b.q||"",80);
      const columns="SELECT id,title,model,updated,pinned,version FROM ai_threads WHERE uid=?";
      const order=" ORDER BY pinned DESC,updated DESC";
      return {items:q?this.all(columns+" AND (instr(lower(title),lower(?)) OR instr(lower(body),lower(?)))"+order,uid,q,q):this.all(columns+order,uid)};
    }
    const id=str(b.id,64);
    const row=this.one("SELECT * FROM ai_threads WHERE uid=? AND id=?",uid,id);
    check(row,"会話が見つかりません");
    if(b.action==="open")return {id,title:row.title,version:row.version,model:row.model,turns:JSON.parse(row.body)};
    if(b.action==="rename"){
      const title=str(b.title,60);check(title);
      this.run("UPDATE ai_threads SET title=? WHERE uid=? AND id=?",title,uid,id);
    }else if(b.action==="pin"){
      this.run("UPDATE ai_threads SET pinned=? WHERE uid=? AND id=?",b.pinned===true?1:0,uid,id);
    }else if(b.action==="delete"){
      check(b.version===row.version,"更新されています。履歴を開き直してください");
      this.run("DELETE FROM ai_threads WHERE uid=? AND id=?",uid,id);
    }else check(false);
    return {ok:true};
  }
  aiThreadCheck(uid,b){
    if(!b.threadId){
      check(this.one("SELECT count(*) n FROM ai_threads WHERE uid=?",uid).n<50,"履歴は50件までです。不要な会話を削除するか一時チャットを使ってください");
      return [];
    }
    const row=this.one("SELECT body,model,version FROM ai_threads WHERE uid=? AND id=?",uid,str(b.threadId,64));
    check(row&&row.version===b.version&&row.model===b.model,"会話が変更されました。履歴から開き直してください");
    check(row.version<40,"40往復に達しました。新しい会話を始めてください");
    return JSON.parse(row.body);
  }
  aiAppend(uid,b,question,answer){
    // Recheck after inference so a concurrent append or delete cannot be overwritten.
    const turns=this.aiThreadCheck(uid,b);
    const id=b.threadId||crypto.randomUUID(),updated=Date.now();
    turns.push(question,answer);
    const version=turns.length/2,body=JSON.stringify(turns);
    check(enc.encode(body).length<1000000);
    if(b.threadId)this.run("UPDATE ai_threads SET updated=?,version=?,body=? WHERE uid=? AND id=?",updated,version,body,uid,id);
    else this.run("INSERT INTO ai_threads VALUES(?,?,?,?,?,0,?,?)",uid,id,b.model,Array.from(question.replace(/\s+/g," ")).slice(0,36).join(""),updated,version,body);
    return {id,version};
  }
  async aiAsk(uid,sid,b){
    const cfg=this.aiPolicy(),model=this.aiCatalog().find(m=>m.id===b.model);
    check(cfg.enabled&&model&&cfg.models.includes(model.id),"許可されたAIを選択してください");
    check(b.rev===cfg.rev,"設定が変更されました。開き直してください");
    this.throttle("aiAsk"+uid,12,60000);
    if(model.generate)return this.aiGenerate(uid,sid,b,cfg,model);
    const image=b.image||"";
    if(image){
      check(model.vision&&cfg.images,"このモデルでは画像を送れません");
      check(typeof image==="string"&&image.length<=650000&&/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(image),"画像を小さくしてください");
    }
    check(Array.isArray(b.turns)&&b.turns.length<=13&&b.turns.length%2===1);
    const turns=b.turns.map((v,i)=>({role:i%2?"assistant":"user",content:str(v,i%2?12000:4000)}));
    check(turns.every(v=>v.content),"質問を入力してください");
    const size=turns.reduce((n,v)=>n+enc.encode(v.content).length+24,64);
    check(size<=32000,"会話が長くなりました。新しい会話を開始してください");
    const cloud=model.provider==="Cloudflare",local=model.provider==="Ollama";
    if(b.save===true)this.aiThreadCheck(uid,b);
    const key=cloud||local?null:this.aiEnv(model.provider)||await this.aiKey(model.provider);
    this.aiGuard(uid,sid,cfg.rev);
    // Reserve in one synchronous section before awaiting the provider. A failed
    // Gemini counts attempts separately, so release token holds on transport failures.
    const {date,pools}=this.aiBudget(uid,cfg),budget=pools[model.provider];
    const input=size+(image?4096:0);
    const limit=Math.min(2048,budget.daily-budget.org-input,budget.personal-budget.mine-input);
    const orgLeft=budget.daily-budget.org,myLeft=budget.personal-budget.mine;
    const showBalance=this.aiDisplay(cfg)[myLeft<=orgLeft?"myTokens":"orgTokens"];
    check(limit>=256,!showBalance?model.provider+" の本日の利用枠が不足しています。時間をおくか管理者にご確認ください":model.provider+" の"+(myLeft<=orgLeft?"個人":"組織")+"枠が不足しています。残り"+Math.max(0,Math.min(orgLeft,myLeft))+"、送信に最低"+(input+256)+"トークン必要です。設定・残り枠をご確認ください");
    const reserve=input+limit;
    const google=model.provider==="Google",claude=model.provider==="Anthropic";
    let url,payload;
    if(local){
      url=new URL("/api/chat",this.env.OFFICE_OLLAMA_URL||"http://127.0.0.1:11434");
      check(["http:","https:"].includes(url.protocol)&&!url.username&&!url.password);
      if(image)turns.at(-1).images=[image];
      payload={model:this.env.OFFICE_OLLAMA_MODEL,messages:turns,stream:false,options:{num_predict:limit}};
    }else if(google){
      url="https://generativelanguage.googleapis.com/v1beta/models/"+model.id+":generateContent";
      const contents=turns.map(v=>({role:v.role==="assistant"?"model":"user",parts:[{text:v.content}]}));
      if(image)contents.at(-1).parts.unshift({inlineData:{mimeType:"image/jpeg",data:image}});
      payload={contents,generationConfig:{maxOutputTokens:limit}};
    }else if(claude){
      url="https://api.anthropic.com/v1/messages";
      if(image)turns.at(-1).content=[{type:"image",source:{type:"base64",media_type:"image/jpeg",data:image}},{type:"text",text:turns.at(-1).content}];
      payload={model:model.id,messages:turns,max_tokens:limit};
    }else if(model.provider==="DeepSeek"||model.provider==="Mistral"){
      const deep=model.provider==="DeepSeek";
      url=deep?"https://api.deepseek.com/chat/completions":"https://api.mistral.ai/v1/chat/completions";
      const data="data:image/jpeg;base64,"+image;
      if(image)turns.at(-1).content=[{type:"text",text:turns.at(-1).content},{type:"image_url",image_url:deep?{url:data}:data}];
      payload={model:model.id,messages:turns,max_tokens:limit};
      if(deep)payload.thinking={type:"disabled"};
    }else{
      url="https://api.openai.com/v1/chat/completions";
      if(image)turns.at(-1).content=[{type:"text",text:turns.at(-1).content},{type:"image_url",image_url:{url:"data:image/jpeg;base64,"+image,detail:"low"}}];
      payload=cloud?{messages:turns,max_tokens:limit}:{model:model.id,messages:turns,max_completion_tokens:limit,store:false};
    }
    this.run("DELETE FROM ai_usage WHERE date<?",date);
    this.run("DELETE FROM ai_tokens WHERE date<?",date);
    if(google){
      const q=budget.requests;
      check((!q.cap||q.org<q.cap)&&(!q.perUser||q.mine<q.perUser),"Gemini の本日の質問回数に達しました");
      this.run("DELETE FROM ai_gemini WHERE date<?",q.date);
      this.run("INSERT INTO ai_gemini VALUES(?,?,?,?,1) ON CONFLICT(date,uid) DO UPDATE SET used=used+excluded.used,estimated=estimated+excluded.estimated,requests=requests+1",q.date,uid,reserve,reserve);
    }else this.run("INSERT INTO ai_tokens VALUES(?,?,?,?,?) ON CONFLICT(date,provider,uid) DO UPDATE SET used=used+excluded.used,estimated=estimated+excluded.estimated",date,model.provider,uid,reserve,reserve);
    this.run("INSERT OR REPLACE INTO ai_choice VALUES(?,?)",uid,model.id);
    const pending={provider:model.provider,uid,date:google?budget.requests.date:date,reserve};
    (this.aiPending??=new Set()).add(pending);
    let charge=reserve,estimated=reserve,answer="",reason="";
    try{
      this.aiNotify();
      const headers={"content-type":"application/json"};
      if(google)headers["x-goog-api-key"]=key;
      else if(claude){headers["x-api-key"]=key;headers["anthropic-version"]="2023-06-01"}
      else if(key)headers.Authorization="Bearer "+key;
      const res=cloud?Response.json(await this.env.AI.run(model.id,payload)):
        await timeoutFetch(url,{method:"POST",headers,body:JSON.stringify(payload),redirect:"manual"},45000);
      if(!res.ok){
        if(google||[400,401,403,404,413,422,429].includes(res.status))charge=estimated=0;
        reason=res.status===429?"提供元の利用制限に達しました":"提供元に接続できません。管理者に設定をご確認ください";
        if(google){
          const codes={400:"APIキーまたは入力内容を確認してください",401:"APIキーを確認してください",403:"APIキーの権限・利用地域を確認してください",404:"このキーではモデルを利用できません",429:"Googleの利用上限です。AI Studioで制限を確認してください",503:"混雑しています。しばらくしてから再試行してください"};
          reason="Gemini ("+res.status+") "+(codes[res.status]||"Googleから正常な応答がありません");
        }
      }else{
        const r=await res.json();
        const used=claude?r.usage?.input_tokens+r.usage?.output_tokens+(r.usage?.cache_read_input_tokens||0)+(r.usage?.cache_creation_input_tokens||0):local?r.prompt_eval_count+r.eval_count:google?r.usageMetadata?.totalTokenCount:r.usage?.total_tokens??(r.usage?.prompt_tokens+r.usage?.completion_tokens);
        if(Number.isSafeInteger(used)&&used>0){charge=used;estimated=0}
        answer=claude?r.content?.filter(c=>c.type==="text").map(c=>c.text).join(""):local?r.message?.content:google?r.candidates?.[0]?.content?.parts?.filter(p=>!p.thought).map(p=>p.text||"").join(""):(r.choices?.[0]?.message?.content??r.response);
        if(typeof answer!=="string"||!answer.trim())reason="回答がありません。質問や利用枠をご確認ください";
      }
    }catch(err){
      if(google){
        charge=estimated=0;
        reason=err.name==="AbortError"?"Gemini の応答がタイムアウトしました":err.name==="SyntaxError"?"Gemini の応答を読み取れませんでした":"Gemini との通信に失敗しました。時間をおいて再試行してください";
      }else reason="通信結果を確認できないため、予約分を概算で計上しました";
    }
    finally{
      this.aiPending.delete(pending);
      if(google)this.run("UPDATE ai_gemini SET used=used+?,estimated=estimated+? WHERE date=? AND uid=?",charge-reserve,estimated-reserve,budget.requests.date,uid);
      else this.run("UPDATE ai_tokens SET used=used+?,estimated=estimated+? WHERE date=? AND provider=? AND uid=?",charge-reserve,estimated-reserve,date,model.provider,uid);
      this.aiNotify();
    }
    this.aiGuard(uid,sid,cfg.rev);
    check(!reason,reason);
    answer=answer.slice(0,12000);
    let saved=null;
    if(b.save===true){
      try{saved=this.aiAppend(uid,b,b.turns.at(-1).trim(),answer)}
      catch{ /* Keep the paid answer available for manual export. */ }
    }
    return {answer,saved,used:charge,estimated:!!estimated,budget:this.aiBudget(uid,cfg)};
  }

  devicePanel(uid,sid,b){
    const role=this.roleOf(uid);
    const allowed=id=>id===uid||role==="master"||(role==="admin"&&this.roleOf(id)==="member");
    if(b.ref){
      const d=this.one("SELECT s.uid,s.sid FROM device d JOIN sessions s ON s.sid=d.sid WHERE d.ref=?",str(b.ref,64));
      check(d&&allowed(d.uid)&&d.sid!==sid,"この端末は対象外です");
      this.run("DELETE FROM sessions WHERE sid=?",d.sid);
      this.run("DELETE FROM device WHERE sid=?",d.sid);
      this.record(uid,"端末をログアウト ・ "+this.data.people[d.uid].name);
      for(const ws of this.ctx.getWebSockets()){
        const a=ws.deserializeAttachment();
        if(a?.uid===d.uid&&(!a.device||a.device===b.ref))try{ws.close(4001,"signed out")}catch{}
      }
    }
    for(const s of this.all("SELECT sid FROM sessions WHERE exp>? AND sid NOT IN (SELECT sid FROM device)",Date.now()))
      this.run("INSERT INTO device VALUES(?,?,?,?)",s.sid,token(),"更新前の端末",0);
    return this.all("SELECT s.uid,s.exp,d.agent,d.last,d.ref,s.sid=? AS current FROM sessions s JOIN device d ON d.sid=s.sid WHERE s.exp>? ORDER BY d.last DESC",sid,Date.now()).filter(d=>allowed(d.uid));
  }
  scope(uid){return this.one("SELECT g FROM delegates WHERE uid=?",uid)?.g??null}
  authorizeGroup(uid,g){
    num(g,this.data.names.length);
    check(this.roleOf(uid)!=="member"||this.scope(uid)===g,"担当部署のみ操作できます");
  }
  issueTicket(uid,b){
    this.authorizeGroup(uid,b.g);
    const code=token().slice(0,16),now=Date.now(),exp=now+3600000*(num((b.hours??24)-1,168)+1),quota=num((b.quota??1)-1,40)+1;
    this.run("INSERT INTO invites VALUES(?,?,?,?)",code,uid,b.g,exp);
    this.run("INSERT INTO tickets(code,issuer,g,exp,issued,uses,quota) VALUES(?,?,?,?,?,0,?)",code,uid,b.g,exp,now,quota);
    this.record(uid,"社員招待 ・ "+this.data.names[b.g]+" / "+quota+"名");
    return {code,exp};
  }
  ticketPanel(uid,b){
    this.authorizeGroup(uid,b.g);
    if(b.id){
      const item=this.one("SELECT code FROM tickets WHERE id=? AND g=?",num(b.id,1e12),b.g);
      check(item);
      this.run("DELETE FROM invites WHERE code=?",item.code);
      this.record(uid,"社員招待を失効 #"+b.id);
    }
    return this.all("SELECT t.id,t.issuer,t.issued,t.exp,t.uses,t.quota,substr(t.code,-4) suffix,i.code FROM tickets t LEFT JOIN invites i ON i.code=t.code AND i.exp>? WHERE t.g=? ORDER BY i.code IS NOT NULL DESC,t.id DESC LIMIT 200",Date.now(),b.g);
  }
  officeTeam(uid,b){
    const d=this.data;
    if(b.op==="delegate"){
      check(this.roleOf(uid)==="master");
      const id=num(b.target,d.people.length),p=d.people[id];
      check(!p.deleted&&!p.suspended&&this.roleOf(id)==="member");
      this.run("DELETE FROM invites WHERE issuer=?",id);
      if(b.g===null)this.run("DELETE FROM delegates WHERE uid=?",id);
      else this.run("INSERT OR REPLACE INTO delegates VALUES(?,?)",id,num(b.g,d.names.length));
      this.record(uid,p.name+" ・ 部署別管理者 "+(d.names[b.g]||"解除"));
      this.broadcast();
    }
    if(b.op==="delegate"||b.op==="delegates"){
      check(this.roleOf(uid)==="master");
      return this.all("SELECT * FROM delegates");
    }
    this.authorizeGroup(uid,b.g);
    check(b.rev===(d.rev||0),"最新の画面を開き直してください");
    const group=d.names[b.g];
    if(b.op==="themeTeam"){
      d.themes[b.g]=num(b.theme,this.capacity(b.g)===40?4:15);
      this.record(uid,group+" 内装変更 #"+b.theme);
    }else{
      const p=d.people[num(b.target,d.people.length)],name=str(b.name,120),seat=num(b.seat,this.capacity(b.g));
      check(name&&p.g===b.g&&!p.deleted&&this.roleOf(p.id)==="member"&&!d.people.some(x=>!x.deleted&&x.g===b.g&&x.id!==p.id&&x.seat===seat),"対象または空席を確認してください");
      this.record(uid,group+" ・ "+p.name+" 席"+(p.seat+1)+" → "+name+" 席"+(seat+1));
      Object.assign(p,{name,seat});
    }
    d.rev=(d.rev||0)+1;this.persist();this.broadcast();
    return {ok:true};
  }
  async importTeam(uid,sid,b){
    const rows=b.rows;
    check(Array.isArray(rows)&&rows.length>0&&rows.length<=100,"一度に100名までです");
    this.throttle("staff"+uid,12,60000);
    const codes=await Promise.all(rows.map(async()=>{const code=token().slice(0,24);return {code,hash:await sha256hex(code)}}));
    const d=this.data,people=d.people.map(p=>({...p})),seen=new Set(),created=[],updated=[];
    check(this.roleOf(uid)==="master"&&this.one("SELECT uid FROM sessions WHERE sid=? AND exp>?",sid,Date.now())?.uid===uid&&b.rev===(d.rev||0),"権限または社員情報が変わりました");
    rows.forEach((row,i)=>{
      const email=str(row.email,160).toLowerCase(),name=str(row.name,120),g=d.names.indexOf(row.group);
      check(name&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)&&!seen.has(email)&&g>=0&&d.names.lastIndexOf(row.group)===g,(i+2)+"行目の氏名・メール・部署名を確認してください");
      seen.add(email);
      const old=this.one("SELECT id FROM auth WHERE email=?",email);
      if(old){
        const p=people[old.id];
        check(this.roleOf(p.id)==="member"&&!p.deleted&&!p.suspended,"管理者・停止中の社員は対象外です");
        updated.push({email,from:p.name+" / "+d.names[p.g],name,group:row.group});
        if(p.g!==g)Object.assign(p,{seat:-1,spot:"",mode:-1});
        Object.assign(p,{g,name});
      }else{
        const id=people.length;
        created.push({id,name,email,group:row.group,...codes[i]});
        people.push({id,name,g,seat:-1,hair:id%3,tint:id%6,shirt:id%6,glasses:false,mode:-1,place:"未設定",pref:"通常",note:"",fav:[]});
      }
    });
    for(const p of people.filter(x=>!x.deleted&&x.seat<0)){
      let seat=0;
      while(people.some(y=>y.g===p.g&&y.seat===seat))seat++;
      check(seat<this.capacity(p.g),d.names[p.g]+" は満席です");p.seat=seat;
    }
    if(!b.apply)return {updated,created:created.map(({name,email,group})=>({name,email,group}))};
    const exp=Date.now()+86400000,next={...d,people,rev:(d.rev||0)+1};
    this.ctx.storage.transactionSync(()=>{
      for(const p of created){
        this.run("INSERT INTO auth VALUES(?,?,?,?)",p.id,p.email,token(),token());
        this.run("INSERT INTO recovery VALUES(?,?,?,?)",p.id,uid,"csv:"+p.hash,exp);
      }
      this.run("UPDATE state SET body=? WHERE id=1",JSON.stringify(next));
      this.record(uid,"CSV登録 "+created.length+"名 / 更新 "+updated.length+"名 ・ "+[...created,...updated].map(p=>p.name).join("、"));
    });
    this.data=next;
    if(this.cleanRooms())this.persist();
    this.broadcast();
    return {updated,created:created.map(({name,email,code})=>({name,email,code})),exp};
  }
  meetingRoom(uid,room){
    check(this.roomExists(room)&&room.includes(":m")&&this.locationKey(this.data.people[uid])===room,"会議室に入ってください");
  }
  liveShare(o){
    const d=this.data,lock=d.roomLocks?.[o.room],target=d.people[o.dst];
    return o.active&&o.exp>Date.now()&&this.roomExists(o.room)&&target&&!target.deleted&&!target.suspended&&
      (!lock||lock.owner===o.src)&&this.locationKey(d.people[o.src])===o.room;
  }
  roomAccess(uid,room,kind){
    if(!this.roomExists(room)||!room.includes(":m"))return false;
    if(this.locationKey(this.data.people[uid])===room)return true;
    return (this.data.offers||[]).some(o=>o.dst===uid&&o.room===room&&this.liveShare(o)&&
      (kind==="chat"?o.chat:kind==="edit"?o.active==="edit":kind==="view"&&o.active!=="chat"));
  }
  boardImage(uid,b){
    const id=num(b.id,Number.MAX_SAFE_INTEGER);
    const row=this.one("SELECT i.content FROM board_images i JOIN messages m ON m.kind='image:'||i.k WHERE m.id=? AND m.deleted=0 AND (m.src=? OR m.dst=?)",id,uid,uid);
    check(row,"画像を開けません");
    return {png:row.content};
  }
  shareCopy(uid,room,targets,b){
    const now=Date.now(),image=b.share==="image";
    let kind="forward",text,content;
    if(image){
      this.throttle("boardCopy"+uid,6,60000);
      content=str(b.png,900000);
      check(content.startsWith("iVBORw0KGgoAAAANSUhEUgAABOIAAALu")&&/^[A-Za-z0-9+/]+={0,2}$/.test(content),"PNG画像を確認してください");
      kind="image:"+token();text="📋 ホワイトボードの画像";
    }else{
      const m=this.one("SELECT * FROM meeting_chat WHERE room=? AND id=?",room,num(b.message,Number.MAX_SAFE_INTEGER));
      check(m&&JSON.parse(m.audience).includes(uid),"転送できる発言ではありません");
      text="【会議室から転送】"+(this.data.people[m.author]?.name||"メンバー")+"\n"+m.body;
    }
    this.ctx.storage.transactionSync(()=>{
      if(image)this.run("INSERT INTO board_images VALUES(?,?)",kind.slice(6),content);
      for(const y of targets)this.run("INSERT INTO messages(src,dst,kind,body,t) VALUES(?,?,?,?,?)",uid,y.id,kind,text,now);
    });
    this.history.delete("dm:"+uid);
    for(const y of targets){this.history.delete("dm:"+y.id);this.enqueueMail(y.id,4)}
    return id=>id===uid||targets.some(y=>y.id===id);
  }

  signalRoom(room,type,extra={}){
    for(const ws of this.ctx.getWebSockets()){
      const a=ws.deserializeAttachment();
      if(a?.exp>Date.now()&&this.roomAccess(a.uid,room,type==="drawing"?"view":type==="meetingChat"?"chat":"inside"))
        try{ws.send(JSON.stringify({type,room,...extra}))}catch{}
    }
  }
  fortune(uid,b){
    const day=new Date(Date.now()+14400000).toISOString().slice(0,10);
    let h=2166136261;
    for(const c of day+"-"+uid)h=Math.imul(h^c.charCodeAt(0),16777619)>>>0;
    check(!b.mode||b.mode==="archive"||b.mode==="spread","画面を再読み込みしてください");
    if(b.mode==="spread"){
      check(["tarot","classic","business"].includes(b.theme));
      this.throttle("deck"+uid,30,60000);
      return {day,card:h%22,reverse:!!((h>>>12)&1),html:ASSETS.tarotTemplate,images:ASSETS.tarotArt[b.theme]};
    }
    const row=this.one("SELECT * FROM fortunes WHERE uid=?",uid);
    let history=JSON.parse(row?.history||"[]");
    if(b.result!==undefined||b.clear===true){
      this.throttle("reading"+uid,60,60000);
      if(b.clear===true)history=[];
      if(b.result!==undefined){
        const result=str(b.result,500);
        check(result&&b.day===day,"日付が変わりました。占いを開き直してください");
        history=[{day,result},...history.filter(item=>item.day!==day||item.result!==result)].slice(0,20);
      }
      this.run("INSERT OR REPLACE INTO fortunes(uid,history) VALUES(?,?)",uid,JSON.stringify(history));
    }
    return {day,history};
  }
  cleanInk(body){
    check(body && typeof body==="object");
    const {type,color}=body;
    const n=(v,max)=>num(v,max+1);
    check(["pen","note","text"].includes(type));
    const clean={type,color:n(color,4)};
    if(body.z!==undefined)clean.z=n(body.z,1000000000);
    const coord=(v,max)=>{
      check(Number.isFinite(v)&&v>=0&&v<=max);
      return Math.round(v*100)/100;
    };
    if(type==="pen"){
      check(Array.isArray(body.points)&&body.points.length>=2&&body.points.length<=800&&body.points.length%2===0);
      clean.points=body.points.map((v,i)=>coord(v,i%2?600:1000));
    }else{
      const scale=body.scale??1,angle=body.angle??0;
      check(Number.isFinite(scale)&&scale>=0.2&&scale<=4);
      const rad=n(angle,359)*Math.PI/180,c=Math.abs(Math.cos(rad)),s=Math.abs(Math.sin(rad));
      const w=(100*c+70*s)*scale,h=(70*c+100*s)*scale;
      check(Number.isFinite(body.x)&&Number.isFinite(body.y));
      const x=body.x+100,y=body.y+70;
      check(x>=w-.01&&x<=1000-w+.01&&y>=h-.01&&y<=600-h+.01);
      clean.x=body.x;clean.y=body.y;
      if(scale!==1)clean.scale=scale;
      if(angle)clean.angle=angle;
      clean.text=str(body.text,120);check(clean.text);
    }
    return clean;
  }
  meetingChat(uid,b){
    const room=b.room;
    check(this.roomAccess(uid,room,"chat"),"チャット共有が終了しました");
    const inside=this.locationKey(this.data.people[uid])===room;
    const grants=(this.data.offers||[]).filter(o=>o.room===room&&o.chat&&this.liveShare(o));
    if(b.body===undefined){
      const messages=this.all("SELECT * FROM meeting_chat WHERE room=? ORDER BY id DESC LIMIT 100",room)
        .filter(row=>JSON.parse(row.audience).includes(uid)&&(inside||grants.some(o=>o.dst===uid&&row.id>o.after)))
        .map(({id,author,body,at})=>({id,author,body,at})).reverse();
      return {messages};
    }
    const body=str(b.body,500),at=Date.now();
    check(body,"メッセージを入力してください");
    this.throttle("meetingChat"+uid,30,60000);
    const audience=this.data.people.filter(p=>this.locationKey(p)===room||grants.some(o=>o.dst===p.id)).map(p=>p.id);
    this.run("INSERT INTO meeting_chat(room,author,body,at,audience) VALUES(?,?,?,?,?)",room,uid,body,at,JSON.stringify(audience));
    const {id}=this.one("SELECT id FROM meeting_chat WHERE room=? ORDER BY id DESC LIMIT 1",room);
    this.run("DELETE FROM meeting_chat WHERE room=? AND id < (SELECT id FROM meeting_chat WHERE room=? ORDER BY id DESC LIMIT 1 OFFSET 99)",room,room);
    const message={id,author:uid,body,at};
    this.signalRoom(room,"meetingChat",{message});
    return {message};
  }

  drawing(uid,b){
    const room=b.room;
    check(this.roomAccess(uid,room,b.replace!==undefined?"inside":b.change||b.edits!==undefined?"edit":"view"),"この操作の権限がないか共有が終了しました");
    const epoch=this.one("SELECT token FROM ink_epoch WHERE room=?",room)?.token||"";
    const conflict="ボードが更新されました。最新の内容を確認してください";
    if(b.replace!==undefined){
      this.throttle("inkReplace"+uid,8,60000);
      check(b.epoch===epoch && Array.isArray(b.replace) && b.replace.length<=500 && Array.isArray(b.base),conflict);
      const rows=this.all("SELECT k,revision FROM drawing WHERE room=?",room);
      const base=new Set(b.base);
      check(rows.length===base.size && rows.every(r=>base.has(r.k+":"+r.revision)),conflict);
      const bodies=b.replace.map(v=>JSON.stringify(this.cleanInk(v)));
      const token=crypto.randomUUID();
      this.ctx.storage.transactionSync(()=>{
        this.run("DELETE FROM drawing WHERE room=?",room);
        this.run("INSERT OR REPLACE INTO ink_epoch VALUES(?,?)",room,token);
        for(const body of bodies)this.run("INSERT INTO drawing VALUES(?,?,?,?,?)",room,crypto.randomUUID(),body,1,uid);
      });
      this.signalRoom(room,"drawing",{reset:true,epoch:token});
      return {epoch:token};
    }
    if(b.edits!==undefined){
      check(b.epoch===epoch,conflict);
      this.throttle("ink"+uid,200,60000);
      check(Array.isArray(b.edits)&&b.edits.length>0&&b.edits.length<=500);
      const seen=new Set(),items=[];
      let count=this.one("SELECT count(*) n FROM drawing WHERE room=?",room).n;
      for(const {k,revision,parts,z} of b.edits){
        check(typeof k==="string"&&!seen.has(k)&&Array.isArray(parts)&&parts.length<=500);
        seen.add(k);
        const old=this.one("SELECT revision,author,body FROM drawing WHERE room=? AND k=?",room,k);
        check(old&&old.revision===revision,conflict);
        const type=JSON.parse(old.body).type;
        check(z===undefined||parts.length===1);
        check(type==="pen"||parts.length<=1);
        count+=parts.length-1;
        if(!parts.length)items.push({epoch,k,revision:revision+1,author:old.author,body:null});
        for(const [i,part] of parts.entries()){
          const body=this.cleanInk(z===undefined?part:{...JSON.parse(old.body),z});
          check(body.type===type);
          items.push({epoch,k:i?crypto.randomUUID():k,revision:i?1:revision+1,author:old.author,body});
        }
      }
      check(count<=500,"分割後に500件を超えます。不要な線を消してください");
      this.ctx.storage.transactionSync(()=>{
        for(const item of items){
          if(!item.body)this.run("DELETE FROM drawing WHERE room=? AND k=?",room,item.k);
          else this.run("INSERT INTO drawing VALUES(?,?,?,?,?) ON CONFLICT(room,k) DO UPDATE SET body=excluded.body,revision=excluded.revision",room,item.k,JSON.stringify(item.body),item.revision,item.author);
        }
      });
      this.signalRoom(room,"drawing",{items});
      return {items};
    }
    if(!b.change)return {epoch,items:this.all("SELECT k,body,revision,author FROM drawing WHERE room=? ORDER BY rowid",room).map(r=>({...r,body:JSON.parse(r.body)}))};
    check((b.epoch??"")===epoch,conflict);
    this.throttle("ink"+uid,200,60000);
    const {k,revision,body}=b.change;
    check(typeof k==="string"&&/^[a-z0-9-]{12,48}$/.test(k));
    const old=this.one("SELECT revision,author FROM drawing WHERE room=? AND k=?",room,k);
    check((old?.revision||0)===revision,"他の人が変更しました。最新の内容を確認してください");
    const item={epoch,k,revision:revision+1,author:old?.author??uid,body:null};
    if(body===null){
      check(old);
      this.run("DELETE FROM drawing WHERE room=? AND k=?",room,k);
    }else{
      const clean=this.cleanInk(body);
      if(!old)check(this.one("SELECT count(*) n FROM drawing WHERE room=?",room).n<500,"ボードがいっぱいです。不要な項目を消してください");
      item.body=clean;
      this.run("INSERT INTO drawing VALUES(?,?,?,?,?) ON CONFLICT(room,k) DO UPDATE SET body=excluded.body,revision=excluded.revision",room,k,JSON.stringify(clean),item.revision,item.author);
    }
    this.signalRoom(room,"drawing",{item});
    return {item};
  }

  board(uid,b){
    const room=b.room,now=Date.now();
    this.meetingRoom(uid,room);
    const current=this.one("SELECT * FROM boards WHERE room=?",room)||{version:0,body:""};
    if(b.body!==undefined){
      const body=str(b.body,6000);
      check(current.version===b.version,"他の参加者が更新しました。下書きをコピーして最新版を開いてください");
      check(body||!b.archive,"議事録の本文が空です");
      this.throttle("board"+uid,30,60000);
      Object.assign(current,{room,body,version:now>current.version?now:current.version+1,author:uid,at:now});
      this.run("INSERT OR REPLACE INTO boards VALUES(?,?,?,?,?)",room,body,current.version,uid,now);
      if(b.archive)this.run("INSERT INTO minutes(room,body,author,at) VALUES(?,?,?,?)",room,body,uid,now);
      this.signalRoom(room,"boardUpdate");
    }
    return {...current,minutes:this.all("SELECT * FROM minutes WHERE room=? ORDER BY id DESC LIMIT 30",room)};
  }
  visitPanel(uid,b){
    check(this.roleOf(uid)!=="member");
    if(b.op==="newVisit"){
      const label=str(b.label,60),room=b.room,pass=token(),exp=Date.now()+num(b.minutes,1441)*60000;
      this.meetingRoom(uid,room);
      check(label&&b.minutes>=5&&!this.data.roomLocks?.[room],"来客名・時間・解錠を確認してください");
      this.run("INSERT INTO visits(issuer,room,label,exp,pass,revoked) VALUES(?,?,?,?,?,0)",uid,room,label,exp,pass);
      this.record(uid,"来客招待 "+label+" ・ "+room);
      return {pass,exp};
    }
    if(b.id){
      this.run("UPDATE visits SET revoked=1,client=NULL,pass=NULL WHERE id=?",num(b.id,1e12));
      this.run("DELETE FROM reception WHERE visit=?",b.id);
      this.record(uid,"来客招待を失効 #"+b.id);
    }
    return this.all("SELECT id,issuer,room,label,exp,revoked,client IS NOT NULL AS joined FROM visits ORDER BY exp>? DESC,id DESC LIMIT 150",Date.now());
  }
  reception(uid,b){
    const external=uid===null;
    const row=external?this.one("SELECT * FROM visits WHERE "+(b.pass?"pass":"client")+"=?",str(b.pass||b.client,64)):this.one("SELECT * FROM visits WHERE id=?",num(b.id,1e12));
    check(row&&!row.revoked&&row.exp>Date.now(),"招待が無効か期限切れです");
    const {room,id,label,exp}=row;
    check(this.roomExists(room)&&!this.data.roomLocks?.[room]&&this.locationKey(this.data.people[row.issuer])===room&&this.roleOf(row.issuer)!=="member","招待者の入室・解錠をお待ちください");
    if(!external)this.meetingRoom(uid,room);
    let client;
    if(external&&b.pass){
      client=token();
      this.run("UPDATE visits SET pass=NULL,client=? WHERE id=?",client,id);
      this.record(row.issuer,"招待した来客が入室 "+label+" ・ "+room);
    }
    if(b.text){
      this.throttle("visitor"+id+":"+uid,20,60000);
      const text=str(b.text,400);
      check(text);
      this.run("INSERT INTO reception(visit,speaker,body,at) VALUES(?,?,?,?)",id,external?"来客 ・ "+label:"社員 ・ "+this.data.people[uid].name,text,Date.now());
      this.run("DELETE FROM reception WHERE visit=? AND id NOT IN (SELECT id FROM reception WHERE visit=? ORDER BY id DESC LIMIT 50)",id,id);
    }
    if(b.text||client)this.signalRoom(room,"visitorUpdate");
    return {client,label,exp,room:Number(room.split(":m")[1])+1,lines:this.all("SELECT speaker,body,at FROM reception WHERE visit=? ORDER BY id",id)};
  }
  async snapshot(uid,sid,b){
    this.throttle("vault"+uid,8,60000);
    const auth=this.one("SELECT * FROM auth WHERE id=?",uid);
    const hash=await hashPw(str(b.confirm,150),auth.salt);
    const guard=()=>check(this.roleOf(uid)==="master"&&this.one("SELECT uid FROM sessions WHERE sid=? AND exp>?",sid,Date.now())?.uid===uid&&timingSafeEqual(hash,this.one("SELECT hash FROM auth WHERE id=?",uid)?.hash),"マスター本人のパスワードが必要です");
    const bytes=s=>Uint8Array.from(atob(s.replaceAll("-","+").replaceAll("_","/")),c=>c.charCodeAt(0));
    const key=await crypto.subtle.importKey("raw",bytes(this.one("SELECT k FROM vault").k),"AES-GCM",false,["encrypt","decrypt"]);
    guard();
    const tables=["messages","group_chat","desk_notes","boards","minutes","pin_details","drawing","board_images"];
    const d=this.data,ids=this.all("SELECT id,email FROM auth ORDER BY id");
    if(b.op==="backup"){
      const data={names:d.names,themes:d.themes,sizes:d.sizes,posts:d.posts,people:d.people.map(({id,name,g,seat})=>({id,name,g,seat}))};
      const at=Date.now(),payload={ids,data,at};
      for(const table of tables)payload[table]=this.all("SELECT * FROM "+table);
      const raw=enc.encode(JSON.stringify(payload)),iv=crypto.getRandomValues(new Uint8Array(12));
      check(raw.length<5000000,"バックアップ上限の5MBを超えています");
      const cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,raw);
      guard();this.record(uid,"暗号化バックアップ作成");
      return {format:1,iv:b64url(iv),cipher:b64url(cipher)};
    }
    const f=b.file;
    check(f.format===1);
    const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:bytes(f.iv)},key,bytes(f.cipher));
    guard();
    const snap=JSON.parse(new TextDecoder().decode(plain)),cur=this.data;
    check(JSON.stringify(this.all("SELECT id,email FROM auth ORDER BY id"))===JSON.stringify(snap.ids)&&cur.people.length===snap.data.people.length,"社員の登録・削除後はこのファイルを復元できません");
    if(b.preview)return {at:snap.at,count:snap.ids.length,groups:snap.data.names.length,rev:cur.rev||0};
    check(b.at===snap.at&&b.rev===(cur.rev||0),"復元対象を確認してください");
    const next={...snap.data,rev:b.rev+1,people:cur.people.map((p,i)=>({...p,...snap.data.people[i],spot:"",mode:-1}))};
    this.ctx.storage.transactionSync(()=>{
      for(const t of tables){
        if(t==="drawing"&&!snap[t])continue;
        if(t==="board_images"&&!snap[t]){this.run("DELETE FROM board_images");continue;}
        this.run("DELETE FROM "+t);
        if(t==="pin_details"&&!snap[t]){
          this.run("INSERT INTO pin_details SELECT id,src,dst,0,0,NULL,0,at FROM desk_notes");
          continue;
        }
        for(const row of snap[t]){
          const values=Object.values(row);
          this.run("INSERT INTO "+t+" VALUES("+values.map(()=>"?").join(",")+")",...values);
        }
      }
      this.run("UPDATE state SET body=? WHERE id=1",JSON.stringify(next));
      this.run("DELETE FROM invites");this.run("DELETE FROM delegates");
      this.run("UPDATE visits SET revoked=1,client=NULL,pass=NULL");
      this.run("DELETE FROM reception");
      this.run("DELETE FROM mail_dispatch");
      this.run("DELETE FROM mail_queue");
      this.run("DELETE FROM mail_challenge");
      this.record(uid,"復元 ・ "+new Date(snap.at).toISOString());
    });
    this.data=next;this.history.clear();this.readCache.clear();this.meetings.clear();this.broadcast();
    return {ok:true};
  }
  async accountToday(){
    // Optional, read-only Cloudflare Analytics credentials. Never use deployment credentials.
    const {ANALYTICS_ACCOUNT:accountTag,ANALYTICS_READ_TOKEN:auth}=this.env;
    if(!accountTag||!auth)return null;
    const now=new Date(),end=now.toISOString(),start=end.slice(0,10)+"T00:00:00Z";
    if(this.stats?.start===start&&now-this.stats.at<300000)return this.stats;
    try{
      const query=`query Usage($accountTag:string,$start:string,$end:string){
        viewer{accounts(filter:{accountTag:$accountTag}){
          workersInvocationsAdaptive(limit:1,filter:{datetime_geq:$start,datetime_leq:$end}){sum{requests errors}}
        }}
      }`;
      const r=await timeoutFetch("https://api.cloudflare.com/client/v4/graphql",{
        method:"POST",headers:{Authorization:"Bearer "+auth,"Content-Type":"application/json"},
        body:JSON.stringify({query,variables:{accountTag,start,end}})
      },5000);
      const v=await r.json(),sum=v.data?.viewer?.accounts?.[0]?.workersInvocationsAdaptive?.[0]?.sum;
      if(!r.ok||v.errors?.length||!Number.isFinite(sum?.requests))return {error:true};
      return this.stats={start,at:+now,requests:sum.requests,errors:sum.errors};
    }catch{return {error:true}}
  }

  flushDaily(){
    if(!this.hits)return;
    this.run("INSERT INTO daily(date,hits) VALUES(?,?) ON CONFLICT(date) DO UPDATE SET hits=hits+excluded.hits",this.utc,this.hits);
    this.hits=0;
  }
  seedMaster() {
    this.run("INSERT OR IGNORE INTO office_roles(uid,role) SELECT id,'master' FROM auth WHERE id=0 AND NOT EXISTS(SELECT 1 FROM office_roles WHERE role='master')");
  }
  persist() { this.run("INSERT OR REPLACE INTO state VALUES(1,?)", JSON.stringify(this.data)); }
  roleOf(id) { return this.one("SELECT role FROM office_roles WHERE uid=?", id)?.role || "member"; }
  capacity(g) { return this.data.sizes?.[g] === 4 ? 40 : 10; }

  revoke(id) {
    this.invalidateTransfer(id);
    if(this.cleanRooms())this.persist();
    this.dropMeeting(id);
    this.run("UPDATE visits SET revoked=1,pass=NULL,client=NULL WHERE issuer=?",id);
    this.run("DELETE FROM sessions WHERE uid=?", id);
    this.run("DELETE FROM invites WHERE issuer=?", id);
    this.run("DELETE FROM recovery WHERE uid=? OR actor=?", id,id);
    this.sources.delete(id); this.seen.delete(id); this.chatTokens.delete(id);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws.deserializeAttachment()?.uid !== id) continue;
      try { ws.close(4001,"session ended"); } catch {}
    }
  }
  audit(actor, target, action) {
    this.record(actor,"アカウント "+({reset:"パスワード再設定",rescue:"復旧コード発行",issue:"再設定コード発行",end:"全端末ログアウト",suspend:"利用停止",resume:"利用再開"}[action]||action)+" ・ "+this.data.people[target]?.name);
    this.run("INSERT INTO account_log(actor,target,action,at) VALUES(?,?,?,?)",actor,target,action,Date.now());
  }
  async resetPassword(b, ip, activation=null) {
    this.throttle("reset:"+ip, 8, 900000);
    const email=str(b.email,160).toLowerCase(), password=str(b.password,150);
    check(password.length>=10,"パスワードは10文字以上です");
    const invalid="メールアドレス、コードまたは有効期限を確認してください";
    const codeHash=await sha256hex(str(b.code,80));
    const read=()=>this.one("SELECT r.* FROM recovery r JOIN auth a ON a.id=r.uid WHERE a.email=? AND r.exp>?",email,Date.now());
    const rec=read();
    // Only fresh CSV activation codes may bind an identity. Ordinary recovery stays separate.
    const matches=row=>row&&(timingSafeEqual(row.hash,"csv:"+codeHash)||(!activation&&timingSafeEqual(row.hash,codeHash)));
    check(matches(rec),invalid);
    const salt=token(),hash=await hashPw(password,salt);
    this.ctx.storage.transactionSync(()=>{
      const current=read();
      check(matches(current)&&current.uid===rec.uid,invalid);
      if(activation){
        const j=activation.pending(),person=this.data.people[rec.uid],domain=this.loginPolicy().domain;
        check(j&&this.signins().includes(j.p),"認証期限が切れています。ログインからやり直してください");
        check(person&&!person.deleted&&!person.suspended&&this.roleOf(rec.uid)==="member",invalid);
        if(isG(j.p)||domain){
          check(j.verified&&j.email.toLowerCase()===email&&(!domain||email.endsWith("@"+domain)),
            "社員登録と同じ会社のGoogleアカウントで認証してください");
        }
        check(!this.one("SELECT id FROM login_ids WHERE id=? OR (provider=? AND sub=?)",rec.uid,j.p,j.sub),
          "連携済みです。ログイン方法を確認してください");
        this.run("INSERT INTO login_ids VALUES(?,?,?)",rec.uid,j.p,j.sub);
        this.run("DELETE FROM login_pending WHERE k=?",activation.key);
        this.record(rec.uid,"CSV初回ログイン ・ "+j.p);
      }
      this.run("UPDATE auth SET hash=?,salt=? WHERE id=?",hash,salt,rec.uid);
      this.run("DELETE FROM recovery WHERE uid=?",rec.uid);
      this.run("DELETE FROM sessions WHERE uid=?",rec.uid);
      this.audit(rec.actor,rec.uid,"reset");
    });
    this.revoke(rec.uid);
    if(activation)activation.login(rec.uid);
    this.broadcast();
    return {ok:true};
  }
  async manageAccess(b, uid, sid) {
    const target=num(b.target,this.data.people.length), op=b.action;
    this.throttle("access:"+uid,10,60000);
    const auth=this.one("SELECT salt,hash FROM auth WHERE id=?",uid);
    const h=await hashPw(str(b.confirm,150),auth.salt);
    check(timingSafeEqual(h,auth.hash) && this.one("SELECT uid FROM sessions WHERE sid=? AND exp>?",sid,Date.now())?.uid===uid,"本人のパスワードを確認してください");
    const code=token().slice(0,24),hash=await sha256hex(code);
    const role=this.roleOf(uid), other=this.roleOf(target), user=this.data.people[target];
    const rescue=op==="rescue" && uid===target && role==="master";
    check(!user.deleted && (rescue || (uid!==target && other!=="master" &&
      (role==="master" || (role==="admin" && other==="member")))),"対象の権限を確認してください");
    if (op==="issue" || rescue) {
      check(!user.suspended,"停止を解除してから発行してください");
      const exp=Date.now()+(rescue?90*86400000:900000);
      this.run("INSERT OR REPLACE INTO recovery(uid,actor,hash,exp) VALUES(?,?,?,?)",target,uid,hash,exp);
      this.audit(uid,target,op);
      return {code,exp};
    }
    check(["suspend","resume","end"].includes(op));
    if (op!=="end") {
      user.suspended=op==="suspend";
      if(user.suspended)this.clearMail(target);
      this.persist();
    }
    if (op!=="resume") this.revoke(target);
    this.audit(uid,target,op);
    this.broadcast();
    return {ok:true};
  }


  invalidateTransfer(uid) {
    this.run("UPDATE master_transfers SET status='invalid',ended=? WHERE status='pending' AND (sender=? OR recipient=?)",Date.now(),uid,uid);
  }
  pendingTransfer(){
    return this.one("SELECT * FROM master_transfers WHERE status='pending' AND expires>?",Date.now());
  }
  transferInfo(uid){
    const master=this.roleOf(uid)==="master";
    this.run("UPDATE master_transfers SET status='expired',ended=expires WHERE status='pending' AND expires<=?",Date.now());
    const p=this.pendingTransfer();
    return {
      pending:master||p?.recipient===uid?p||null:null,
      history:master?this.all("SELECT * FROM master_transfers ORDER BY id DESC LIMIT 50"):
        this.all("SELECT * FROM master_transfers WHERE sender=? OR recipient=? ORDER BY id DESC LIMIT 50",uid,uid),
      admins:master?this.all("SELECT a.id,a.email FROM auth a JOIN office_roles r ON a.id=r.uid WHERE r.role='admin' ORDER BY a.id")
        .filter(a=>!this.data.people[a.id]?.suspended&&!this.data.people[a.id]?.deleted):[]
    };
  }
  async transferMaster(b,uid,sid){
    const action=b.action;
    check(["request","cancel","accept","decline"].includes(action));
    this.throttle("transfer:"+uid,10,60000);
    if(action==="request"||action==="accept"){
      const auth=this.one("SELECT salt,hash FROM auth WHERE id=?",uid);
      const h=await hashPw(str(b.confirm,150),auth.salt);
      check(timingSafeEqual(h,auth.hash),"本人のログインパスワードを確認してください");
    }
    // Password verification yields. Re-check all authority and the exact request under one transaction.
    this.ctx.storage.transactionSync(()=>{
      const now=Date.now();
      check(this.one("SELECT uid FROM sessions WHERE sid=? AND exp>?",sid,now)?.uid===uid,"ログインし直してください");
      const active=(id,role)=>{
        const p=this.data.people[id];
        return p&&!p.deleted&&!p.suspended&&this.roleOf(id)===role;
      };
      const row=this.pendingTransfer();
      if(action==="request"){
        const target=num(b.target,this.data.people.length);
        check(active(uid,"master")&&active(target,"admin")&&target!==uid,"現在の管理者を選択してください");
        check(!row,"すでに承認待ちの申請があります");
        this.run("UPDATE master_transfers SET status='expired',ended=expires WHERE status='pending'");
        this.run("INSERT INTO master_transfers(sender,recipient,created,expires,status) VALUES(?,?,?,?,'pending')",uid,target,now,now+86400000);
        return;
      }
      check(row&&row.id===b.id,"申請は終了しています。最新の状態を確認してください");
      const {sender,recipient}=row;
      check(uid===(action==="cancel"?sender:recipient)&&active(sender,"master")&&active(recipient,"admin"),"申請の当事者のみ操作できます");
      if(action==="accept"){
        this.run("UPDATE office_roles SET role='admin' WHERE uid=?",sender);
        this.run("UPDATE office_roles SET role='master' WHERE uid=?",recipient);
        check(this.roleOf(sender)==="admin"&&this.roleOf(recipient)==="master");
        this.run("DELETE FROM recovery WHERE uid IN (?,?) OR actor IN (?,?)",sender,recipient,sender,recipient);
      }
      const status={accept:"accepted",cancel:"cancelled",decline:"declined"}[action];
      this.run("UPDATE master_transfers SET status=?,ended=? WHERE id=?",status,now,row.id);
    });
    this.record(uid,"マスター譲渡 "+({request:"申請",cancel:"取消",accept:"承認",decline:"辞退"}[action]));
    this.broadcast();
    return {ok:true};
  }


  changeRole(actor, b) {
    check(this.roleOf(actor) === "master", "マスターのみ変更できます");
    const id = num(b.target, this.data.people.length), old = this.roleOf(id);
    check(id !== actor && old !== "master" && this.one("SELECT id FROM auth WHERE id=?", id), "マスターの権限は変更できません");
    check(["admin", "member"].includes(b.role) && old !== b.role && old === b.previous, "権限が変更されています。最新の一覧で確認してください");
    this.ctx.storage.transactionSync(() => {
      this.run("DELETE FROM recovery WHERE uid=? OR actor=?",id,id);
      this.invalidateTransfer(id);
      if (b.role === "admin") this.run("INSERT INTO office_roles VALUES(?,'admin')", id);
      else this.run("DELETE FROM office_roles WHERE uid=? AND role='admin'", id);
      this.run("INSERT INTO role_changes(actor,target,role,at) VALUES(?,?,?,?)", actor, id, b.role, Date.now());
    });
    this.run("DELETE FROM delegates WHERE uid=?",id);
    this.run("DELETE FROM invites WHERE issuer=?",id);
    this.run("UPDATE visits SET revoked=1,pass=NULL,client=NULL WHERE issuer=?",id);
    this.record(actor,"権限変更 "+this.data.people[id].name+" → "+b.role);
  }

  throttle(k, limit, ms) {
    let r = this.rates.get(k);
    if (!r || r.exp < Date.now()) this.rates.set(k, (r = { exp: Date.now() + ms, n: 0 }));
    check(++r.n <= limit, "しばらく待って再試行してください");
  }

  loginPolicy(){
    return JSON.parse(this.one("SELECT body FROM login_policy WHERE id=1")?.body||'{"off":[],"domain":""}');
  }
  signins(){
    const {off}=this.loginPolicy();
    return this.enabled.filter(p=>!off.includes(p));
  }
  async loginSettings(b,uid,sid){
    const target=b.target===undefined?uid:num(b.target,this.data.people.length);
    const allowed=()=>target===uid||this.roleOf(uid)==="master"||
      (this.roleOf(uid)==="admin"&&this.roleOf(target)==="member");
    check(allowed());
    const list=()=>this.all("SELECT provider FROM login_ids WHERE id=?",target).map(r=>r.provider);
    if(b.op==="loginOptions")return {linked:list(),active:this.signins(),policy:this.roleOf(uid)==="master"?this.loginPolicy():undefined};
    this.throttle("signin-edit:"+uid,10,60000);
    const auth=this.one("SELECT salt,hash FROM auth WHERE id=?",uid);
    const h=await hashPw(str(b.confirm,150),auth.salt);
    check(timingSafeEqual(h,this.one("SELECT hash FROM auth WHERE id=?",uid)?.hash)&&allowed()&&
      this.one("SELECT uid FROM sessions WHERE sid=? AND exp>?",sid,Date.now())?.uid===uid,"本人のパスワードを確認してください");
    if(b.op==="loginPolicy"){
      check(this.roleOf(uid)==="master"&&Array.isArray(b.off)&&b.off.every(p=>this.enabled.includes(p)));
      const domain=str(b.domain,253).toLowerCase();
      check(!domain||/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain),"ドメインを確認してください");
      check(!domain||this.enabled.some(p=>isG(p)&&!b.off.includes(p)),"ドメイン制限にはGoogleを有効にしてください");
      this.run("INSERT OR REPLACE INTO login_policy VALUES(1,?)",JSON.stringify({off:b.off,domain}));
      this.record(uid,"外部ログイン設定 ・ 無効 "+b.off.join(",")+" ・ 参加制限 "+(domain||"なし"));
    }else if(b.op==="loginDetach"){
      check(list().includes(b.provider));
      this.run("DELETE FROM login_ids WHERE id=? AND provider=?",target,b.provider);
      this.record(uid,"ログイン解除 ・ #"+target+" "+b.provider);
    }
    return {ok:true};
  }
  async getJSON(url, t) {
    const r = await timeoutFetch(url, { headers: { Authorization: "Bearer " + t } }, 9000);
    if (!r.ok) fail("連携先の権限を確認してください");
    return r.json();
  }
  async refresh(s) {
    if (s.busy || s.exp < Date.now()) return;
    s.busy = true;
    try {
      const v = await this.getJSON(providers[s.p][4], s.token);
      if (s.p === "works") { s.auto = worksState(v); return; }
      s.auto = ({ ACTIVE: 0, IDLE: 7, AWAY: 7, DO_NOT_DISTURB: 5, Available: 0, Busy: 5, DoNotDisturb: 5, Away: 7, BeRightBack: 7, Offline: 8, InAMeeting: 2, InACall: 6, InAConferenceCall: 6, Presenting: 5 })[v.state || (["InAMeeting", "InACall", "InAConferenceCall", "Presenting"].includes(v.activity) ? v.activity : v.availability)] ?? 9;
    } catch { s.auto = 9; } finally { s.busy = false; }
  }
  async updateBreak(uid, s) {
    const active = () => this.sources.get(uid) === s && s.write && s.p === "google" && s.exp > Date.now();
    if (!active()) return;
    const url = providers.google[4];
    const resting = () => this.data.people[uid].mode === 3;
    const start = resting();
    s.notice = "";
    if (!start && !s.breakUntil) return;
    try {
      const current = await this.getJSON(url, s.token);
      if (!active() || start !== resting()) return;
      const old = current.customStatus;
      if (start && (old || current.state === "DO_NOT_DISTURB")) {
        s.notice = "Google Chat の既存の状態を優先しました";
        return;
      }
      if (!start && (old?.text !== "休憩中" || old.emoji?.unicode !== "☕" ||
          Date.parse(old.expireTime) !== s.breakUntil)) {
        s.breakUntil = 0;
        return;
      }
      const until = Math.floor(Date.now()/1000)*1000 + 1800000;
      const body = {name:"users/me/availability"};
      if (start) body.customStatus = {text:"休憩中", emoji:{unicode:"☕"}, expireTime:new Date(until).toISOString()};
      const r = await timeoutFetch(url + "?updateMask=customStatus", {
        method:"PATCH", headers:{Authorization:"Bearer " + s.token, "Content-Type":"application/json"},
        body: JSON.stringify(body)
      }, 8500);
      if (!r.ok) throw Error();
      s.breakUntil = start ? until : 0;
      s.notice = start ? "Google Chat に休憩中を表示しました（最大30分）" : "Google Chat の休憩表示を解除しました";
    } catch {
      s.notice = "Google Chat の更新に失敗しました。連携設定をご確認ください";
    }
  }
  async googleDM(id, email) {
    const a = this.chatTokens.get(id);
    if (!a || a.exp <= Date.now()) return "";
    const resp = await timeoutFetch("https://chat.googleapis.com/v1/spaces:setup", {
      method: "POST",
      headers: { Authorization: "Bearer " + a.token, "Content-Type": "application/json" },
      body: JSON.stringify({ space: { spaceType: "DIRECT_MESSAGE" }, memberships: [{ member: { name: "users/" + email, type: "HUMAN" } }] }),
    }, 8500);
    if (!resp.ok) return "";
    const v = await resp.json();
    return contactType("google", v.spaceUri) === "link" ? v.spaceUri : "";
  }

  cleanup(now) {
    if (now - this.lastCleanup < 60000) return;
    this.lastCleanup = now;
    this.flushDaily();
    this.run("DELETE FROM device WHERE sid NOT IN (SELECT sid FROM sessions)");
    this.run("DELETE FROM reception WHERE visit IN (SELECT id FROM visits WHERE exp<=?)",now);
    this.run("DELETE FROM pin_details WHERE at<? AND id NOT IN (SELECT id FROM desk_notes)",now-90*86400000);
    this.run("DELETE FROM events WHERE at<?",now-90*86400000);
    this.run("UPDATE visits SET client=NULL,pass=NULL WHERE exp<=? AND (client IS NOT NULL OR pass IS NOT NULL)",now);
    this.run("UPDATE master_transfers SET status='expired',ended=expires WHERE status='pending' AND expires<=?",now);
    this.run("DELETE FROM recovery WHERE exp<?", now);
    this.run("DELETE FROM sessions WHERE exp<?", now);
    this.run("DELETE FROM invites WHERE exp<?", now);
    this.run("DELETE FROM oauth_states WHERE exp<?", now);
    this.run("DELETE FROM login_pending WHERE exp<?",now);
    for (const m of [this.rates, this.sources, this.chatTokens])
      for (const [k, v] of m) if (v.exp < now) m.delete(k);
    // 在席同期の定期refresh (元は60秒interval。ここではアクセス時に間引いて実行)
    for (const s of this.sources.values())
      if (s.exp > now && now - (s.last || 0) > 55000) {
        s.last = now;
        this.ctx.waitUntil(this.refresh(s).catch(() => {}));
      }
  }

  // 1人分の状態表示データ (ポーリング応答とWebSocketプッシュで共用)
  // Bounded per-object cache. SQLite remains authoritative after hibernation.
  recent(key, query, ...args) {
    if (!this.history.has(key)) {
      if (this.history.size >= 64) this.history.delete(this.history.keys().next().value);
      this.history.set(key, this.all(query, ...args).reverse());
    }
    return this.history.get(key);
  }

  presence(now, sockets) {
    const online = new Set(sockets.map(ws => ws.deserializeAttachment()?.uid));
    const today = day();
    return this.data.people.map(y => ({
      lockedOut: !!this.data.roomLocks?.["g"+y.g+":m0"] && !y.spot && !this.data.roomLocks["g"+y.g+":m0"].inside.includes(y.id),
      id: y.id, mode: y.suspended ? 8 : y.idleOut ? 4 : y.day === today ? y.mode : -1,
      auto: online.has(y.id) || now - this.seen.get(y.id) < 15000 ? this.sources.get(y.id)?.auto ?? 0 : 8,
      until: y.until && y.until > now ? y.until : 0
    }));
  }

  readThrough(uid){
    if(!this.readCache.has(uid)){
      if(this.readCache.size>=128)this.readCache.delete(this.readCache.keys().next().value);
      const rows=this.all("SELECT thread,last_id FROM read_positions WHERE uid=?",uid);
      this.readCache.set(uid,Object.fromEntries(rows.map(r=>[r.thread,r.last_id])));
    }
    return this.readCache.get(uid);
  }
  markRead(uid,marks){
    check(marks && typeof marks==="object" && !Array.isArray(marks));
    const entries=Object.entries(marks),before=this.readThrough(uid);
    check(entries.length>0&&entries.length<=101);
    this.throttle("markRead"+uid,180,60000);
    const changes=[];
    for(const [thread,id] of entries){
      check(/^[dg](0|[1-9][0-9]{0,8})$/.test(thread)&&Number.isSafeInteger(id)&&id>0);
      if(id<=(before[thread]||0))continue;
      const target=Number(thread.slice(1));
      if(thread[0]==="g"){
        check(target===this.data.people[uid].g);
        check(this.one("SELECT id FROM group_chat WHERE id=? AND g=? AND src<>?",id,target,uid));
      }else check(this.one("SELECT id FROM messages WHERE id=? AND src=? AND dst=?",id,target,uid));
      changes.push([thread,id]);
    }
    if(changes.length){
      this.ctx.storage.transactionSync(()=>{
        for(const [thread,id] of changes)this.run("INSERT INTO read_positions VALUES(?,?,?) ON CONFLICT(uid,thread) DO UPDATE SET last_id=MAX(last_id,excluded.last_id)",uid,thread,id);
      });
      this.readCache.set(uid,{...before,...Object.fromEntries(changes)});
      this.broadcast(viewer=>viewer===uid);
    }
    return {readThrough:this.readThrough(uid)};
  }

  stateFor(uid, presence, directory) {
    const now = Date.now(), cur = this.data, me = cur.people[uid];
    const roles = directory || new Map(this.all("SELECT * FROM office_roles").map(r => [r.uid, r.role]));
    const role = roles.get(uid) || "member", manager = role === "master" || role === "admin";
    presence ??= this.presence(now, this.ctx.getWebSockets());
    const people = cur.people.map((y, index) => {
      return {
        ...y, role: roles.get(y.id) || "member", suggest: undefined,
        contacts: y.id === uid ? y.contacts : undefined,
        ...presence[index],
      };
    });
    const transfer=manager?this.pendingTransfer():null;
    const messages = this.recent("dm:"+uid, "SELECT * FROM messages WHERE src=? OR dst=? ORDER BY id DESC LIMIT 100", uid, uid);
    const groupMessages = this.recent("group:"+me.g, "SELECT id,src,body,t,edited,deleted FROM group_chat WHERE g=? ORDER BY id DESC LIMIT 100", me.g);
    return {
      transferPending: !!transfer && (transfer.sender===uid||transfer.recipient===uid),
      myNames:Object.fromEntries(this.all("SELECT target,label FROM private_names WHERE viewer=?",uid).map(r=>[r.target,r.label])),
      teamScope:this.scope(uid),
      aiEnabled:this.aiPolicy().enabled,aiRevision:this.aiPolicy().rev,
      ...this.collaborationState(uid),
      uid, people, dmReady: this.chatTokens.get(uid)?.exp > now, suggest: me.suggest,
      readThrough:this.readThrough(uid),groupMessages, names: cur.names, themes: cur.themes, sizes: cur.sizes || cur.names.map(() => 1),
      posts: cur.posts.filter((pp) => manager || pp.g < 0 || pp.g === me.g),
      rev: cur.rev || 0, messages,
      links: this.all("SELECT provider FROM links WHERE id=?", uid).map((y) => y.provider),
      source: this.sources.get(uid)?.p || "",
      googleWrite: !!this.sources.get(uid)?.write && this.sources.get(uid).exp > now,
      googleNotice: this.sources.get(uid)?.notice || "",
    };
  }

  // 接続中の全員へ最新状態をプッシュ (受信者ごとに内容が違うので個別生成)
  broadcast(audience = null, tick = false) {
    const sockets = this.ctx.getWebSockets(), now = Date.now();
    const presence = this.presence(now, sockets);
    const changed=this.advanceWaiting(presence,now);
    let directory;
    for (const ws of sockets) {
      const att = ws.deserializeAttachment(), uid = att?.uid;
      if (uid === undefined || !this.data.people[uid]) continue;
      if (att.exp && att.exp < Date.now()) { try { ws.close(1000, "session expired"); } catch {} continue; }
      if (audience && !audience(uid)&&!changed.has(uid)) continue;
      try {
        if (tick && att.compact&&!changed.has(uid)) {
          ws.send(JSON.stringify({type:"presence", uid, presence,
            source:this.sources.get(uid)?.p || "", dmReady:this.chatTokens.get(uid)?.exp > now}));
        } else {
          directory ??= new Map(this.all("SELECT * FROM office_roles").map(r => [r.uid, r.role]));
          ws.send(JSON.stringify({type:"state", state:this.stateFor(uid, presence, directory)}));
        }
      }
      catch { try { ws.close(); } catch {} }
    }
  }

  // 1分ごとの定期処理: 在席同期refresh・期限切れ掃除・時刻経過による表示変化の反映
  // Contact details stay out of shared state, backups, events and notification bodies.
  // A paired Postfix host can only claim server-generated messages. It cannot specify recipients.
  gmailConfig(){
    const {OAUTH_MAIL_ID:id,OAUTH_MAIL_SECRET:secret,OAUTH_MAIL_FROM:from}=this.env;
    if(id&&secret&&id!==this.env.OAUTH_GOOGLE_ID&&this.mailAddress(from))return {id,secret,from:from.toLowerCase()};
  }
  gmailRow(){
    return this.one("SELECT * FROM gmail_sender WHERE id=1");
  }
  // workerd accepts manual/follow only. Reject redirects before decoding an OAuth response.
  async gmailJSON(url,opts,message){
    try{
      const res=await timeoutFetch(url,{...opts,redirect:"manual"},12000);
      if(res.ok)return await res.json();
    }catch{}
    fail(message);
  }
  async gmailToken(fields){
    const cfg=this.gmailConfig();
    const data=await this.gmailJSON(providers.google[1],{method:"POST",
      body:new URLSearchParams({client_id:cfg.id,client_secret:cfg.secret,...fields})},"送信用のGoogle認証情報を取得できませんでした。再度接続してください");
    check(data.access_token,"送信用のGoogle連携を確認してください");
    return data;
  }
  async gmailCrypt(origin,value,iv){
    const cfg=this.gmailConfig();
    const key=await crypto.subtle.importKey("raw",await crypto.subtle.digest("SHA-256",enc.encode("office-mail:"+cfg.secret)),"AES-GCM",false,["encrypt","decrypt"]);
    const alg={name:"AES-GCM",iv:iv||crypto.getRandomValues(new Uint8Array(12)),additionalData:enc.encode(JSON.stringify([origin,cfg.id,cfg.from]))};
    if(!iv)return btoa(String.fromCharCode(...alg.iv,...new Uint8Array(await crypto.subtle.encrypt(alg,key,enc.encode(value)))));
    return new TextDecoder().decode(await crypto.subtle.decrypt(alg,key,value));
  }
  async gmailFinish(a,sid,origin,code){
    const cfg=this.gmailConfig();
    const session=await digest(sid);
    const guard=()=>check(cfg&&code&&a.session===session&&a.origin===origin&&a.exp>Date.now()&&
      this.one("SELECT uid FROM sessions WHERE sid=? AND exp>?",sid,Date.now())?.uid===a.uid&&this.roleOf(a.uid)==="master"&&
      !this.relay()&&!this.env.RESEND_API_KEY&&!this.gmailRow(),"接続を開始したマスターで再度お試しください");
    guard();
    const data=await this.gmailToken({grant_type:"authorization_code",code,code_verifier:a.verifier,redirect_uri:origin+"/callback/office-mail"});
    check(data.refresh_token&&data.scope?.split(" ").includes("https://www.googleapis.com/auth/gmail.send"),"メール送信権限を許可してください");
    const info=await this.gmailJSON(providers.google[2],{headers:{Authorization:"Bearer "+data.access_token}},
      "送信元のメールアドレスをGoogleに確認できませんでした");
    check(info.email_verified===true&&info.email?.toLowerCase()===cfg.from,"指定した送信元アカウントを選択してください");
    const cipher=await this.gmailCrypt(origin,data.refresh_token).catch(()=>fail("送信用の認証情報を暗号化できませんでした"));
    guard();
    this.run("INSERT INTO gmail_sender VALUES(1,?,?,?,0,0)",cfg.from,origin,cipher);
    this.record(a.uid,"通知用Gmailを接続");
  }
  async gmailSend(row,to,subject,text){
    try{
      check(this.mailAddress(to)&&this.gmailConfig()?.from===row.sender);
      const bytes=Uint8Array.from(atob(row.cipher),c=>c.charCodeAt(0));
      const refresh_token=await this.gmailCrypt(row.origin,bytes.slice(12),bytes.slice(0,12));
      const {access_token}=await this.gmailToken({grant_type:"refresh_token",refresh_token});
      const base=s=>btoa(String.fromCharCode(...enc.encode(s)));
      const words=s=>s.match(/.{1,12}/gu).map(v=>"=?UTF-8?B?"+base(v)+"?=").join("\r\n ");
      const message=["From: "+words("ドットオフィス")+" <"+row.sender+">","To: "+to,"Subject: "+words(subject),
        "MIME-Version: 1.0","Content-Type: text/plain; charset=UTF-8","Content-Transfer-Encoding: base64","",
        base(text).match(/.{1,76}/g).join("\r\n")].join("\r\n");
      check(this.gmailRow()?.cipher===row.cipher);
      const res=await timeoutFetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send",{method:"POST",redirect:"manual",
        headers:{Authorization:"Bearer "+access_token,"Content-Type":"application/json"},body:JSON.stringify({raw:b64url(enc.encode(message))})});
      check(res.ok);
      this.run("UPDATE gmail_sender SET sent=sent+1 WHERE cipher=?",row.cipher);
    }catch{
      this.run("UPDATE gmail_sender SET failed=failed+1 WHERE cipher=?",row.cipher);
      throw Error("メール送信に失敗しました。管理者は通知用のGoogle接続を確認してください");
    }
  }

  relay(){
    return this.one("SELECT * FROM mail_relay WHERE id=1");
  }
  async relaySettings(uid,sid,b,origin,headers){
    const auth=this.one("SELECT * FROM auth WHERE id=?",uid);
    const guard=()=>check(this.roleOf(uid)==="master"&&this.one("SELECT uid FROM sessions WHERE sid=? AND exp>?",sid,Date.now())?.uid===uid&&this.one("SELECT hash FROM auth WHERE id=?",uid)?.hash===auth.hash,"マスター権限を確認してください");
    guard();
    const status=()=>{
      const r=this.relay();
      const g=this.gmailRow();
      return {gmailFrom:this.gmailConfig()?.from,gmail:g?{from:g.sender,sent:g.sent,failed:g.failed}:null,paired:!!r,connected:!!r?.last&&r.last>Date.now()-180000,from:r?.sender,last:r?.last,
        sent:r?.sent||0,failed:r?.failed||0,origin:r?.origin||origin,
        pending:this.one("SELECT count(*) n FROM mail_dispatch WHERE exp>?",Date.now()).n,
        users:this.one("SELECT count(*) n FROM mail_settings WHERE verified=1 AND enabled=1").n,
        external:!!this.env.RESEND_API_KEY};
    };
    if(b.op==="relayInfo")return status();
    this.throttle("relayAdmin:"+uid,8,60000);
    const hash=await hashPw(str(b.confirm,150),auth.salt);
    guard();
    check(timingSafeEqual(hash,auth.hash),"マスター本人のパスワードを確認してください");
    if(b.op==="gmailStart"){
      const cfg=this.gmailConfig();
      check(cfg&&!this.relay()&&!this.gmailRow()&&!this.env.RESEND_API_KEY,"送信用のGoogle設定を確認してください");
      check(origin.startsWith("https://")||origin.startsWith("http://localhost:"));
      const state=token(),verifier=token(),exp=Date.now()+300000;
      const session=await digest(sid),challenge=await digest(verifier);
      guard();
      this.run("INSERT INTO oauth_states VALUES(?,?,?)",state,JSON.stringify({uid,p:"office-mail",origin,session,verifier,exp}),exp);
      headers.append("Set-Cookie",cookie("dotFlow",state,300));
      return {url:providers.google[0]+"?"+new URLSearchParams({client_id:cfg.id,redirect_uri:origin+"/callback/office-mail",
        response_type:"code",scope:"openid email https://www.googleapis.com/auth/gmail.send",access_type:"offline",prompt:"consent select_account",
        login_hint:cfg.from,state,code_challenge:challenge,code_challenge_method:"S256"})};
    }
    if(b.op==="gmailStop"){
      check(this.gmailRow());
      this.ctx.storage.transactionSync(()=>{
        this.run("DELETE FROM gmail_sender");
        this.run("DELETE FROM mail_queue");
        this.run("DELETE FROM mail_challenge");
        this.record(uid,"通知用Gmailを解除");
      });
      return status();
    }
    if(b.op==="gmailTest"){
      const row=this.gmailRow();
      check(row&&this.mailAddress(auth.email),"ログイン用メールを確認してください");
      this.throttle("relayTest:"+uid,1,60000);
      check(this.reserveMail(),"送信枠の上限です");
      await this.gmailSend(row,auth.email,"ドットオフィス｜配信テスト","メール通知の接続テストです。");
      return status();
    }
    if(b.op==="relayTest"){
      const r=this.relay();
      check(r?.last&&r.last>Date.now()-180000,"配信サーバーの接続を確認してください");
      check(this.mailAddress(auth.email),"ログイン用メールを確認してください");
      this.throttle("relayTest:"+uid,1,60000);
      check(this.reserveMail(),"送信枠の上限です");
      this.stageMail(uid,auth.email,"ドットオフィス｜配信テスト","自社の配信サーバーからのテスト通知です。",token(),"test");
      return status();
    }
    const pairing=b.op==="relayPair",secret=pairing?token():null;
    let sender,proof;
    if(pairing){
      check(!this.env.RESEND_API_KEY,"先に環境設定の外部配信を解除してください");
      check(origin.startsWith("https://")||/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin));
      sender=str(b.sender,254).toLowerCase();
      check(this.mailAddress(sender)&&!sender.startsWith("-"),"送信元アドレスを確認してください");
      proof=await digest(secret);
      guard();
      check(!this.gmailRow(),"先にGmailを解除してください");
    }else check(b.op==="relayRemove"&&this.relay());
    this.ctx.storage.transactionSync(()=>{
      this.run("DELETE FROM mail_relay");
      this.run("DELETE FROM mail_dispatch");
      this.run("DELETE FROM mail_queue");
      this.run("DELETE FROM mail_challenge");
      if(pairing)this.run("INSERT INTO mail_relay VALUES(1,?,?,?,0,0,0)",proof,sender,origin);
      this.record(uid,pairing?"自社メール配信キーの発行":"自社メール配信を停止");
    });
    return {...status(),secret};
  }
  stageMail(uid,address,subject,text,key,kind){
    const expires=Date.now()+(kind==="digest"?86400000:600000);
    this.run("INSERT OR IGNORE INTO mail_dispatch VALUES(?,?,?,?,?,?,?,0,0,NULL)",key,uid,address,subject,text,kind,expires);
  }
  async relayPull(request,json){
    const bearer=request.headers.get("authorization")||"";
    if(!/^Bearer [A-Za-z0-9_-]{43}$/.test(bearer))return json({error:"unauthorized"},401);
    const proof=await digest(bearer.slice(7)),current=this.relay();
    if(!current||!timingSafeEqual(proof,current.proof))return json({error:"unauthorized"},401);
    if(Number(request.headers.get("content-length"))>4096)return json({error:"too large"},413);
    const body=await request.text();
    check(body.length<4096);
    const b=JSON.parse(body),r=this.relay(),now=Date.now();
    if(!r||!timingSafeEqual(proof,r.proof))return json({error:"unauthorized"},401);
    check(b.sender===r.sender,"送信元が一致しません");
    this.run("UPDATE mail_relay SET last=? WHERE id=1",now);
    if(b.ack){
      const job=this.one("SELECT * FROM mail_dispatch WHERE k=? AND lease=?",str(b.ack,64),str(b.lease,64));
      if(job){
        if(b.ok===true||job.tries>=3){
          this.run("DELETE FROM mail_dispatch WHERE k=?",job.k);
          this.run(b.ok===true?"UPDATE mail_relay SET sent=sent+1":"UPDATE mail_relay SET failed=failed+1");
          if(job.kind!=="test")this.run("UPDATE mail_settings SET failed=? WHERE uid=? AND address=?",b.ok===true?0:1,job.uid,job.address);
        }else this.run("UPDATE mail_dispatch SET due=?,lease=NULL WHERE k=?",now+60000,job.k);
      }
      return json({ok:true});
    }
    this.run("DELETE FROM mail_dispatch WHERE exp<=? OR (tries>=3 AND due<=?)",now,now);
    const jobs=[];
    for(const j of this.all("SELECT * FROM mail_dispatch WHERE due<=? ORDER BY exp LIMIT 8",now)){
      const user=this.data.people[j.uid];
      const valid=j.kind==="test"?this.roleOf(j.uid)==="master"&&this.one("SELECT email FROM auth WHERE id=?",j.uid)?.email===j.address:
        this.one("SELECT uid FROM mail_settings WHERE uid=? AND enabled=1 AND address=?",j.uid,j.address)&&
        (j.kind==="code"?this.one("SELECT uid FROM mail_challenge WHERE uid=? AND salt=? AND exp>?",j.uid,j.k,now):this.one("SELECT uid FROM mail_settings WHERE uid=? AND verified=1",j.uid));
      if(!valid||!user||user.deleted||user.suspended){
        this.run("DELETE FROM mail_dispatch WHERE k=?",j.k);
        continue;
      }
      const lease=token();
      this.run("UPDATE mail_dispatch SET lease=?,due=?,tries=tries+1 WHERE k=?",lease,now+180000,j.k);
      jobs.push({key:j.k,lease,to:j.address,subject:j.subject,text:j.body});
    }
    return json({jobs});
  }
  mailReady(){
    const g=this.gmailRow();
    if(g)return this.gmailConfig()?.from===g.sender;
    if(this.relay()?.last)return true;
    const {RESEND_API_KEY,MAIL_FROM,MAIL_ORIGIN}=this.env;
    if(!RESEND_API_KEY||!MAIL_FROM||!MAIL_ORIGIN)return false;
    try{return new URL(MAIL_ORIGIN).origin===MAIL_ORIGIN&&MAIL_ORIGIN.startsWith("https://")&&this.mailAddress(MAIL_FROM)}
    catch{return false}
  }
  mailAddress(value){
    return typeof value==="string"&&value.length<=254&&/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,63}$/i.test(value);
  }
  clearMail(uid){
    this.run("DELETE FROM mail_dispatch WHERE uid=?",uid);
    this.run("DELETE FROM mail_queue WHERE uid=?",uid);
    this.run("DELETE FROM mail_challenge WHERE uid=?",uid);
  }
  reserveMail(){
    const day=new Date().toISOString().slice(0,10);
    this.run("DELETE FROM mail_daily WHERE day<?",day.slice(0,7));
    const n=this.one("SELECT n FROM mail_daily WHERE day=?",day)?.n||0;
    if(n>=90||this.one("SELECT sum(n) AS n FROM mail_daily").n>=2700)return false;
    this.run("INSERT OR REPLACE INTO mail_daily VALUES(?,?)",day,n+1);
    return true;
  }
  async deliverMail(uid,to,subject,text,key,kind){
    const relay=this.relay();
    if(relay){
      check(relay.last&&!(kind==="code"&&relay.last<Date.now()-180000),"配信サーバーが未接続です");
      this.stageMail(uid,to,subject,text,key,kind);
      return;
    }
    const g=this.gmailRow();
    if(g)return this.gmailSend(g,to,subject,text);
    const {MAIL_FROM,RESEND_API_KEY}=this.env;
    const res=await timeoutFetch("https://api.resend.com/emails",{
      method:"POST",redirect:"manual",
      headers:{Authorization:"Bearer "+RESEND_API_KEY,"Content-Type":"application/json","Idempotency-Key":key},
      body:JSON.stringify({from:MAIL_FROM,to:[to],subject,text})
    },7000);
    if(!res.ok)throw Error("メール送信に失敗しました。時間をおいて再度お試しください");
  }
  async mailSettings(uid,sid,b){
    const login=this.one("SELECT email FROM auth WHERE id=?",uid).email;
    const get=()=>this.one("SELECT * FROM mail_settings WHERE uid=?",uid);
    const guard=()=>check(this.one("SELECT uid FROM sessions WHERE sid=? AND exp>?",sid,Date.now())?.uid===uid,"ログインし直してください");
    const view=()=>{
      const row=get();
      return {ready:this.mailReady(),configured:!!row,enabled:!!row?.enabled,login,custom:!!row?.custom,address:row?.address||login,mask:row?.mask??7,
        verified:!!row?.verified,failed:!!row?.failed,
        pending:!!this.one("SELECT uid FROM mail_challenge WHERE uid=? AND exp>?",uid,Date.now())};
    };
    if(b.op==="mailSettings")return view();
    if(b.op==="mailPause"){
      this.clearMail(uid);
      this.run("UPDATE mail_settings SET enabled=0 WHERE uid=?",uid);
      return view();
    }
    if(b.op==="mailOff"){
      this.clearMail(uid);
      this.run("DELETE FROM mail_settings WHERE uid=?",uid);
      return view();
    }
    if(b.op==="mailConfirm"){
      const rec=this.one("SELECT * FROM mail_challenge WHERE uid=?",uid);
      check(rec&&rec.exp>Date.now()&&rec.tries<5,"確認コードの期限が切れました。再送してください");
      const code=str(b.code,8);
      this.run("UPDATE mail_challenge SET tries=tries+1 WHERE uid=?",uid);
      const actual=await digest(rec.salt+code);
      guard();
      check(this.one("SELECT uid FROM mail_challenge WHERE uid=? AND salt=? AND exp>?",uid,rec.salt,Date.now()),"確認コードを再送してください");
      if(!timingSafeEqual(rec.hash,actual)){
        if(rec.tries>=4)this.run("DELETE FROM mail_challenge WHERE uid=?",uid);
        fail("確認コードが違います");
      }
      this.run("DELETE FROM mail_challenge WHERE uid=?",uid);
      this.run("UPDATE mail_settings SET verified=1 WHERE uid=?",uid);
      return view();
    }
    check(b.op==="mailSave"&&typeof b.custom==="boolean");
    const address=b.custom?str(b.address,254).toLowerCase():login;
    check(this.mailAddress(address),"メールアドレスを確認してください");
    const mask=num(b.mask,16);
    check(mask>0,"通知する種類を選択してください");
    const prev=get(),same=prev?.address===address,verified=same&&prev.verified?1:0;
    const send=!verified&&this.mailReady();
    let challenge;
    if(send){
      this.throttle("mail:"+uid,1,60000);
      this.throttle("mail-hour:"+uid,5,3600000);
      this.throttle("mail-dst:"+address,5,3600000);
      const code=String(crypto.getRandomValues(new Uint32Array(1))[0]%100000000).padStart(8,"0");
      const salt=token(),hash=await digest(salt+code);
      guard();
      check(this.reserveMail(),"本日のメール送信枠に達しました。後でお試しください");
      challenge={code,salt,hash};
    }
    this.clearMail(uid);
    this.run("INSERT OR REPLACE INTO mail_settings VALUES(?,?,?,?,?,0,1)",uid,address,+b.custom,mask,verified);
    if(challenge){
      const {code,salt,hash}=challenge;
      this.run("INSERT INTO mail_challenge VALUES(?,?,?,?,0)",uid,salt,hash,Date.now()+600000);
      try{
        await this.deliverMail(uid,address,"ドットオフィス｜通知先の確認","確認コードは "+code+" です。10分以内に設定画面へ入力してください。\n心当たりがなければこのメールは破棄してください。",salt,"code");
      }catch{
        this.run("DELETE FROM mail_challenge WHERE uid=? AND salt=?",uid,salt);
        fail("確認メールを送信できませんでした。通知を停止しています。1分後に再度お試しください");
      }
      guard();
    }
    return view();
  }
  enqueueMail(uid,kind,group=-1){
    if(!this.mailReady())return;
    const user=this.data.people[uid];
    if(!user||user.deleted||user.suspended)return;
    const pref=this.one("SELECT mask FROM mail_settings WHERE uid=? AND verified=1 AND enabled=1",uid);
    if(!(pref?.mask&kind))return;
    // Combine activity for five minutes. A retried batch keeps the original body and key.
    const row=this.one("SELECT * FROM mail_queue WHERE uid=? AND tries=0",uid);
    const counts=row?JSON.parse(row.counts):[0,0,0,0];
    if(group>=0&&row&&row.g!==group)counts[3]=0;
    counts[Math.log2(kind)]++;
    this.run("INSERT OR REPLACE INTO mail_queue VALUES(?,?,?,?,?,0)",row?.k||token(),uid,JSON.stringify(counts),
      group>=0?group:row?.g??-1,row?.due??Date.now()+300000);
    if(!row)this.ctx.waitUntil(this.ensureAlarm());
  }
  async flushMail(){
    const now=Date.now();
    if(!this.mailReady())return;
    this.run("DELETE FROM mail_dispatch WHERE exp<=?",now);
    this.run("DELETE FROM mail_challenge WHERE exp<=?",now);
    this.run("DELETE FROM mail_queue WHERE due<?",now-86400000);
    const keys=this.all("SELECT k FROM mail_queue WHERE due<=? ORDER BY due LIMIT 8",now);
    for(const {k} of keys){
      const row=this.one("SELECT * FROM mail_queue WHERE k=? AND due<=?",k,now);
      if(!row)continue;
      const user=this.data.people[row.uid],pref=this.one("SELECT * FROM mail_settings WHERE uid=?",row.uid);
      const counts=JSON.parse(row.counts);
      const lines=["付箋","伝言","個別チャット・返信","グループチャット"].flatMap((label,i)=>
        counts[i]&&(pref?.mask&(1<<i))&&(i!==3||user?.g===row.g)?[label+" "+counts[i]+"件"]:[]);
      if(!pref?.enabled||!pref.verified||!user||user.suspended||user.deleted||!lines.length){
        this.run("DELETE FROM mail_queue WHERE k=?",k);
        continue;
      }
      if(!this.reserveMail()){
        this.run("UPDATE mail_settings SET failed=1 WHERE uid=?",row.uid);
        this.run("DELETE FROM mail_queue WHERE k=?",k);
        continue;
      }
      this.run("UPDATE mail_queue SET tries=tries+1,due=? WHERE k=?",Date.now()+300000,k);
      try{
        await this.deliverMail(row.uid,pref.address,"ドットオフィス｜新着のお知らせ",
          lines.join("\n")+"\n\nオフィスを開く\n"+(this.relay()?.origin||this.gmailRow()?.origin||this.env.MAIL_ORIGIN)+"/\n\n通知の変更・停止は「自分の設定」→「メール通知」から行えます。",k,"digest");
        this.run("DELETE FROM mail_queue WHERE k=?",k);
        this.run("UPDATE mail_settings SET failed=0 WHERE uid=? AND address=?",row.uid,pref.address);
      }catch{
        if(row.tries>=2){
          this.run("DELETE FROM mail_queue WHERE k=?",k);
          this.run("UPDATE mail_settings SET failed=1 WHERE uid=? AND address=?",row.uid,pref.address);
        }
      }
    }
  }
  async alarm() {
    const changed=this.expireIdle(Date.now()) || !!this.one("SELECT id FROM master_transfers WHERE status='pending' AND expires<=?",Date.now());
    this.cleanup(Date.now());
    const roomChange=this.cleanRooms();
    if(roomChange)this.persist();
    this.broadcast(null, !changed&&!roomChange);
    await this.flushMail();
    if (this.ctx.getWebSockets().length || (this.mailReady()&&this.one("SELECT k FROM mail_queue LIMIT 1")))
      await this.ctx.storage.setAlarm(Date.now() + 60000);
  }
  async ensureAlarm() {
    if (!(await this.ctx.storage.getAlarm()))
      await this.ctx.storage.setAlarm(Date.now() + 60000);
  }
  occupants(room) {
    const users = new Map(), routes = {}, sockets = [], now = Date.now();
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment(), p=this.data.people[att?.uid];
      if (!p || p.deleted || p.suspended || att.exp<=now || p.spot!=="s:"+room || ws.readyState>1) continue;
      const pos=att.room===room && att.pos ? att.pos : spawnPoint(spaces[room],p.id);
      // A newly opened tab must not replace an existing walk with its spawn.
      if (!users.has(p.id) || (att.room===room && att.pos)) {
        users.set(p.id,pos);
        const route=att.room===room && att.route;
        if(route && routePoint(pos,route,now).walking)routes[p.id]=route;
      }
      sockets.push({ws,att});
    }
    return {users,sockets,routes,now};
  }
  touch(uid, now=Date.now()) {
    const p=this.data.people[uid];
    if(!p||p.deleted||p.suspended)return;
    this.activity.set(uid,now);
    if(now-(this.savedActivity.get(uid)||0)>=60000){
      this.run("INSERT OR REPLACE INTO activity VALUES(?,?)",uid,now);
      this.savedActivity.set(uid,now);
    }
  }
  expireIdle(now){
    let changed=false;
    for(const p of this.data.people){
      if(p.deleted||p.suspended||p.idleOut||now-(this.activity.get(p.id)??now)<43200000)continue;
      Object.assign(p,{idleOut:true,mode:4,day:day(),spot:"",until:0,focusEnd:0});
      this.clearSpace(p.id);
      this.sources.delete(p.id);
      changed=true;
    }
    if(changed)this.persist();
    return changed;
  }
  meeting(ws,att,b){
    const today=day(),room=this.officeLocation(this.data.people[att.uid],today);
    if(!room||room!==b.room||!/^g\d+:m\d$/.test(room))return;
    this.throttle("meet"+att.uid,15,10000);
    const link=this.meetings.get(room);
    if(link && this.officeLocation(this.data.people[link.id],today)!==room)this.meetings.delete(room);
    const current=this.meetings.get(room);
    if(b.text===undefined){
      ws.send(JSON.stringify({type:"meeting",room,...current}));
      return;
    }
    const raw=str(b.text,1500);
    if(raw){
      let url;
      try{url=new URL(raw)}catch{return}
      if(url.protocol!=="https:"||url.username||url.password)return;
      this.meetings.set(room,{id:att.uid,url:url.href});
    }else{
      if(current?.id!==att.uid)return;
      this.meetings.delete(room);
    }
    this.pushMeeting(room);
  }
  pushMeeting(room){
    const packet=JSON.stringify({type:"meeting",room,...this.meetings.get(room)});
    for(const ws of this.ctx.getWebSockets()){
      const a=ws.deserializeAttachment();
      if(a?.exp>Date.now()&&this.officeLocation(this.data.people[a.uid],day())===room)
        try{ws.send(packet)}catch{}
    }
  }
  dropMeeting(id){
    for(const [room,item] of this.meetings)if(item.id===id){
      this.meetings.delete(room);
      this.pushMeeting(room);
    }
  }


  roomExists(key){
    if(typeof key!=="string")return false;
    if(key.startsWith("s:"))return Object.hasOwn(spaces,key.slice(2));
    const m=/^g(0|[1-9]\d*):([mr])(\d)$/.exec(key);
    return !!m&&+m[1]<this.data.names.length&&+m[3]<(this.capacity(+m[1])===40?(m[2]==="m"?10:4):1);
  }
  locationKey(p){
    if(!p||p.deleted||p.suspended||p.idleOut)return "";
    if(p.spot?.startsWith("s:"))return p.spot;
    return this.officeLocation(p,day())||"";
  }
  cleanRooms(){
    const d=this.data, now=Date.now();
    let changed=false;
    for(const [key,lock] of Object.entries(d.roomLocks||{})){
      if(!this.roomExists(key)||this.locationKey(d.people[lock.owner])!==key){
        delete d.roomLocks[key];changed=true;continue;
      }
      const still=lock.inside.filter(id=>this.locationKey(d.people[id])===key);
      if(still.length!==lock.inside.length){lock.inside=still;changed=true}
    }
    const before=d.offers||[];
    d.offers=before.filter(o=>{
      const a=d.people[o.src],b=d.people[o.dst],lock=d.roomLocks?.[o.room];
      if(o.exp<=now||!a||!b||a.deleted||b.deleted||a.suspended||b.suspended||!this.roomExists(o.room))return false;
      if(o.request)return lock?.owner===o.dst&&!lock.inside.includes(o.src);
      return this.locationKey(a)===o.room&&(!lock||lock.owner===o.src);
    });
    return changed||before.length!==d.offers.length;
  }
  canContact(p,state,now){
    return [0,1].includes(state.mode<0?state.auto:state.mode)&&p.pref!=="集中中"&&p.place!=="休暇"&&!(p.focusEnd>now);
  }
  advanceWaiting(presence,now){
    const notify=new Set();
    for(const w of this.all("SELECT * FROM waiting")){
      const p=this.data.people[w.target];
      if(!p?.allowWatch||p.deleted||p.suspended||w.expires<=now){
        this.run("DELETE FROM waiting WHERE uid=? AND target=?",w.uid,w.target);
      }else if(!w.ready&&this.canContact(p,presence[w.target],now)){
        this.run("UPDATE waiting SET ready=? WHERE uid=? AND target=?",now,w.uid,w.target);
      }else continue;
      notify.add(w.uid);
    }
    return notify;
  }
  desktop(uid,b){
    // Positions are fractions of the free span after subtracting the sprite size.
    const owner=this.data.people[uid];
    if(b.op==="viewDesktop"){
      const id=num(b.target,this.data.people.length),target=this.data.people[id];
      check(target.deskPublished===true&&!target.deleted&&!target.suspended,"このデスクは非公開です");
      const row=this.one("SELECT layout FROM desktops WHERE uid=?",id);
      check(row,"デスクは未設定です");
      return {layout:JSON.parse(row.layout)};
    }
    check(b.target===undefined||b.target===uid,"本人だけが編集できます");
    const current=this.one("SELECT rev,layout FROM desktops WHERE uid=?",uid);
    const rev=current?.rev??0;
    if(b.op==="desktop")return {rev,shared:owner.deskPublished===true,layout:current?JSON.parse(current.layout):null};
    check(b.rev===rev,"別の画面で保存されました。開き直して最新の配置を確認してください");
    this.throttle("desktop"+uid,30,60000);
    const {wood,items}=b.layout;
    check(Array.isArray(items)&&items.length<=40,"小物は40個まで配置できます");
    const layout={wood:num(wood,4),items:items.map(({kind,x,y,size})=>({
      kind:num(kind,120),x:num(x,10001),y:num(y,10001),size:num(size,3)
    }))};
    this.run("INSERT OR REPLACE INTO desktops VALUES(?,?,?)",uid,rev+1,JSON.stringify(layout));
    const shared=b.shared===true;
    if(shared!==(owner.deskPublished===true)){
      owner.deskPublished=shared;
      this.persist();
      this.broadcast();
    }
    return {rev:rev+1,shared,layout};
  }
  collaborationState(uid){
    const locks={};
    for(const [key,l] of Object.entries(this.data.roomLocks||{}))locks[key]={owner:l.owner,inside:l.inside.includes(uid)};
    const here=this.locationKey(this.data.people[uid]);
    const viewers=(this.data.offers||[]).filter(o=>o.room===here&&this.liveShare(o)).map(({dst,active,exp,chat})=>({dst,active,exp,chat}));
    return {locks,viewers,offers:(this.data.offers||[]).filter(o=>(o.src===uid||o.dst===uid)&&o.exp>Date.now()),
      waiting:this.all("SELECT target,expires,ready FROM waiting WHERE uid=? AND expires>?",uid,Date.now()).filter(w=>this.data.people[w.target]?.allowWatch),
      phrases:JSON.parse(this.one("SELECT items FROM phrases WHERE uid=?",uid)?.items||"[]"),
      pins:this.all("SELECT p.*,n.body FROM desk_notes n JOIN pin_details p ON p.id=n.id WHERE n.dst=? ORDER BY p.priority DESC,p.id DESC",uid)};
  }
  collaborate(uid,b){
    const d=this.data,x=d.people[uid],action=b.action,now=Date.now();
    this.throttle("collab"+uid,25,60000);
    const peer=id=>{
      const y=d.people[num(id,d.people.length)];
      check(id!==uid&&!y.deleted&&!y.suspended,"相手を確認してください");
      return y;
    };
    if(action==="watch"){
      const y=peer(b.to);
      if(b.enable===true){
        check(y.allowWatch,"相手が空き待ち通知を許可していません");
        const s=this.presence(now,this.ctx.getWebSockets())[y.id];
        check(!this.canContact(y,s,now),"すでに連絡できます");
        this.run("INSERT OR IGNORE INTO waiting VALUES(?,?,?,0)",uid,y.id,now+86400000);
      }else this.run("DELETE FROM waiting WHERE uid=? AND target=?",uid,y.id);
      return id=>id===uid;
    }
    if(action==="phrases"){
      check(Array.isArray(b.items)&&b.items.length<=30,"定型文は30件までです");
      const items=b.items.map(t=>str(t,100));
      check(items.every(t=>t&&!t.includes("\n")&&!t.includes("\r"))&&new Set(items).size===items.length,"空欄や重複を確認してください");
      this.run("INSERT OR REPLACE INTO phrases VALUES(?,?)",uid,JSON.stringify(items));
      return id=>id===uid;
    }
    if(action==="readPin"){
      const p=this.one("SELECT * FROM pin_details WHERE id=? AND dst=?",num(b.id,Number.MAX_SAFE_INTEGER),uid);
      check(p);
      if(!p.seen)this.run("UPDATE pin_details SET seen=? WHERE id=?",now,p.id);
      return id=>id===uid||id===p.src;
    }
    if(action==="pin"){
      const y=peer(b.to),text=str(b.text,200);
      check(text,"付箋の内容を入力してください");
      this.throttle("pin"+uid,12,60000);
      check(this.one("SELECT count(*) AS n FROM desk_notes WHERE dst=?",y.id).n<50,"相手の付箋がいっぱいです");
      const shade=num(b.shade??0,5),priority=num(b.priority??0,3),reply=b.reply??null;
      if(reply!==null)check(this.one("SELECT id FROM pin_details WHERE id=? AND dst=? AND src=?",num(reply,Number.MAX_SAFE_INTEGER),uid,y.id),"返信先が無効です");
      this.ctx.storage.transactionSync(()=>{
        this.run("INSERT INTO desk_notes(src,dst,body,at) VALUES(?,?,?,?)",uid,y.id,text,now);
        const id=this.one("SELECT id FROM desk_notes ORDER BY id DESC LIMIT 1").id;
        this.run("INSERT INTO pin_details VALUES(?,?,?,?,?,?,0,?)",id,uid,y.id,shade,priority,reply,now);
      });
      this.enqueueMail(y.id,1);
      return id=>id===y.id;
    }
    if(action==="removePin"){
      this.run("DELETE FROM desk_notes WHERE id=? AND dst=?",num(b.id,Number.MAX_SAFE_INTEGER),uid);
      return id=>id===uid;
    }
    d.roomLocks??={};
    this.cleanRooms();
    const offer=d.offers.find(o=>o.id===b.id);
    const room=offer?.room??b.room;
    check(this.roomExists(room),"場所またはお誘いの有効期限を確認してください");
    const lock=d.roomLocks[room];
    const send=(src,dst,request=false)=>{
      d.offers=d.offers.filter(o=>!(o.src===src&&o.dst===dst&&o.request===request));
      d.offers.push({id:token(),src,dst,request,room,exp:now+600000});
    };
    if(action==="share"){
      this.meetingRoom(uid,room);
      check(!lock||lock.owner===uid,"施錠者だけが共有できます");
      check(Array.isArray(b.targets)&&b.targets.length&&b.targets.length<=40&&new Set(b.targets).size===b.targets.length);
      const targets=b.targets.map(peer);
      if(["image","forward"].includes(b.share))return this.shareCopy(uid,room,targets,b);
      check(["join","view","edit","chat"].includes(b.share)&&[10,30,60].includes(b.minutes));
      const note=str(b.note||"",120);
      check(targets.every(y=>this.locationKey(y)!==room),"すでに入室した人を外してください");
      for(const y of targets){
        d.offers=d.offers.filter(o=>!(o.share&&o.room===room&&o.dst===y.id&&o.src===uid));
        d.offers.push({id:token(),src:uid,dst:y.id,room,share:b.share,note,chat:b.share==="chat"||(["view","edit"].includes(b.share)&&b.chat===true),exp:now+b.minutes*60000});
      }
    }else if(action==="remote"){
      check(offer?.share&&!offer.active&&offer.dst===uid&&(!lock||lock.owner===offer.src),"招待が終了しました");
      offer.active=offer.share==="join"?"view":offer.share;
      offer.after=this.one("SELECT max(id) n FROM meeting_chat WHERE room=?",room)?.n||0;
    }else if(action==="lock"){
      check(!lock&&room.includes(":m")&&this.locationKey(x)===room,"会議室に入ってから施錠してください");
      const inside=d.people.filter(p=>this.locationKey(p)===room).map(p=>p.id);
      d.roomLocks[room]={owner:uid,inside};
      d.offers=d.offers.filter(o=>o.room!==room);
    }else if(action==="unlock"){
      check(lock&&(lock.owner===uid||["admin","master"].includes(this.roleOf(uid))),"施錠者または管理者のみ解除できます");
      delete d.roomLocks[room];
    }else if(action==="invite"){
      const ids=Array.isArray(b.targets)?b.targets:[b.to];
      check(ids.length&&ids.length<=40&&new Set(ids).size===ids.length,"招待する相手は1〜40人で選択してください");
      const targets=ids.map(peer);
      check(!lock||lock.owner===uid,"施錠した人だけが招待できます");
      check(targets.every(y=>this.locationKey(y)!==room),"すでに同じ場所にいる人を外してください");
      this.moveToArea(x,room);
      for(const y of targets)send(uid,y.id);
    }else if(action==="knock"){
      check(lock&&!lock.inside.includes(uid),"施錠状態が変わりました");
      send(uid,lock.owner,true);
    }else{
      check(offer,"お誘いは終了しました");
      if(action==="cancel")check(offer.src===uid);
      else{
        check(offer.dst===uid);
        if(action==="approve"){
          check(offer.request&&lock?.owner===uid);
          send(uid,offer.src);
        }else if(action==="accept"){
          check(!offer.request&&(!offer.share||offer.share==="join")&&(!lock||lock.owner===offer.src));
          if(lock&&!lock.inside.includes(uid))lock.inside.push(uid);
          this.moveToArea(x,room);
        }else check(action==="decline");
      }
      d.offers=d.offers.filter(o=>o.id!==offer.id);
    }
    this.cleanRooms();
    this.persist();
    return null;
  }
  moveToArea(p,key){
    if(this.locationKey(p)===key&&p.spot)return;
    const resting=p.mode===3;
    this.clearSpace(p.id);
    Object.assign(p,{spot:key,day:day(),idleOut:false,mode:key.includes(":m")?2:3});
    this.syncBreak(p,resting);
  }
  syncBreak(x,wasResting){
    const uid=x.id,source=this.sources.get(uid);
    if(source?.write && wasResting !== (x.mode===3)){
      source.pending=(source.pending||Promise.resolve()).then(()=>this.updateBreak(uid,source));
      this.ctx.waitUntil(source.pending.then(()=>this.broadcast(id=>id===uid)));
    }
  }


  officeLocation(p,today) {
    if(!p||p.idleOut||p.deleted||p.suspended||p.spot?.startsWith("s:"))return null;
    const mode=p.day===today && p.mode>=0?p.mode:(this.sources.get(p.id)?.auto??0);
    if([4,7,8,9].includes(mode))return null;
    const spot=p.spot||(mode===2?"m0":mode===3?"r0":"desk");
    const key=spot.startsWith("g")?spot:"g"+p.g+":"+spot;
    const lock=this.data.roomLocks?.[key];
    return lock&&!lock.inside.includes(p.id)?null:key;
  }
  officeSpeech(att,b) {
    const id=att.uid, user=this.data.people[id],today=day();
    const room=this.officeLocation(user,today);
    if(!room||room!==b.room)return;
    this.throttle("say"+id,12,10000);
    const erase=b.type==="eraseSpeech";
    const text=erase?"":str(b.text,100);
    if(!erase&&!text)return;
    const near=!erase && !!b.near && room.endsWith(":desk");
    const large=this.capacity(user.g)===40;
    const [x,y]=deskPoint(user.seat,large);
    const now=Date.now(),packet=JSON.stringify({type:b.type,id,room,text,near,now});
    for(const ws of this.ctx.getWebSockets()){
      const other=ws.deserializeAttachment(),peer=this.data.people[other?.uid];
      if(!other||other.exp<=now||ws.readyState>1||this.officeLocation(peer,today)!==room)continue;
      if(near){
        const [u,v]=deskPoint(peer.seat,large);
        if(Math.hypot(x-u,(y-v)*(large ? 0.5 : 0.75))>(large?8:18))continue;
      }
      try{ws.send(packet)}catch{}
    }
  }

  spaceEvent(ws,att,b) {
    if(["activity","walk","say","meeting"].includes(b.type))this.touch(att.uid);
    if(b.type==="activity")return;
    if(b.type==="meeting")return this.meeting(ws,att,b);
    if((b.type==="say"||b.type==="eraseSpeech") && typeof b.room==="string" && b.room.startsWith("g"))return this.officeSpeech(att,b);
    const id=att.uid, user=this.data.people[id], room=b.room;
    if (!Object.hasOwn(spaces,room) || !user || user.deleted || user.suspended ||
        user.spot!=="s:"+room || att.exp<=Date.now()) return;
    const s=spaces[room], {users,sockets,routes,now}=this.occupants(room), from=users.get(id);
    if(!from)return;
    if(b.type==="arrive"){
      ws.serializeAttachment({...att,room,pos:from,route:routes[id]});
      ws.send(JSON.stringify({type:"positions",room,items:[...users],routes,now,probe:Number.isFinite(b.probe)?b.probe:null}));
      return;
    }
    let packet;
    if(b.type==="walk"){
      this.throttle("walk"+id,12,1000);
      let {x,y,seat}=b;
      const pos={x,y};
      if(Number.isInteger(seat) && s.chairs[seat]){
        if([...users].some(([i,p])=>i!==id&&p.seat===seat)){
          ws.send(JSON.stringify({type:"busy",room})); return;
        }
        [pos.x,pos.y]=s.chairs[seat]; pos.seat=seat;
      }else if(!canStand(s,x,y))return;
      const origin=routePoint(from,routes[id],now);
      const route=makeRoute(s,origin,pos,now,!!b.fast);
      for(const peer of sockets)if(peer.att.uid===id)peer.ws.serializeAttachment({...peer.att,room,pos,route});
      packet={type:"walk",room,id,pos,route,now,fast:!!b.fast};
    }else if(b.type==="eraseSpeech"){
      this.throttle("say"+id,12,10000);
      packet={type:"eraseSpeech",room,id,now};
    }else if(b.type==="say"){
      this.throttle("say"+id,12,10000);
      const text=str(b.text,100);
      if(!text)return;
      packet={type:"say",room,id,text,now,near:!!b.near};
    }else return;
    const encoded=JSON.stringify(packet), speaker=routePoint(from,routes[id],now);
    for(const peer of sockets){
      const p=routePoint(users.get(peer.att.uid),routes[peer.att.uid],now);
      if(packet.near && Math.hypot(p.x-speaker.x,p.y-speaker.y)>15)continue;
      try { peer.ws.send(encoded); } catch {}
    }
  }
  clearSpace(id) {
    this.dropMeeting(id);
    for (const ws of this.ctx.getWebSockets()){
      const a=ws.deserializeAttachment();
      if(a?.uid===id)ws.serializeAttachment({...a,room:null,pos:null,route:null});
    }
  }

  webSocketMessage(ws, message) {
    const att=ws.deserializeAttachment();
    if (!att || att.exp<=Date.now() || this.data.people[att.uid]?.suspended) { ws.close(4001,"session ended"); return; }
    if(message==="ping"&&att.device){
      if(!this.one("SELECT 1 FROM device JOIN sessions USING(sid) WHERE ref=?",att.device)){ws.close(4001,"signed out");return}
      this.run("UPDATE device SET last=? WHERE ref=? AND last<?",Date.now(),att.device,Date.now()-60000);
    }
    if (message!=="ping") {
      if(typeof message!=="string" || message.length>1800)return;
      try { this.spaceEvent(ws,att,JSON.parse(message)); }
      catch { try { ws.send(JSON.stringify({type:"slow"})); } catch {} }
      return;
    }
    const uid = ws.deserializeAttachment()?.uid;
    if (uid !== undefined) this.seen.set(uid, Date.now());
    if (message === "ping") { try { ws.send(JSON.stringify({ type: "pong" })); } catch {} }
  }
  webSocketClose(ws) {
    const uid = ws.deserializeAttachment()?.uid;
    if (uid !== undefined) this.seen.set(uid, Date.now());
    if(!this.ctx.getWebSockets().some(w=>w!==ws&&w.deserializeAttachment()?.uid===uid))this.dropMeeting(uid);
    // 15秒の猶予後にオフライン表示へ切り替える (再接続のちらつき防止)
    this.ctx.storage.setAlarm(Date.now() + 16000).catch(() => {});
  }
  webSocketError(ws) { this.webSocketClose(ws); }

  async fetch(request) {
    const url = new URL(request.url);
    const origin = url.origin, path = url.pathname, now = Date.now();
    const utc=new Date(now).toISOString().slice(0,10);
    if(this.utc!==utc){this.flushDaily();this.utc=utc;this.hits=0}
    if(++this.hits>=25)this.flushDaily();
    const headers = new Headers({
      "Cache-Control": "no-store",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
    });
    const json = (obj, status = 200) => {
      headers.set("Content-Type", "application/json; charset=utf-8");
      return new Response(JSON.stringify(obj), { status, headers });
    };
    const redirect = (to) => { headers.set("Location", to); return new Response(null, { status: 303, headers }); };
    const cookies = {};
    for (const part of (request.headers.get("cookie") || "").split("; ")) {
      const i = part.indexOf("=");
      if (i > 0) cookies[part.slice(0, i)] = part.slice(i + 1);
    }
    const sid = cookies.dotSession;
    const sess = sid ? this.one("SELECT uid,exp FROM sessions WHERE sid=?", sid) : null;
    const uid = sess && !this.data.people[sess.uid]?.suspended && sess.exp > now ? sess.uid : null;
    const x = uid === null ? undefined : this.data.people[uid];
    const pending=()=>JSON.parse(this.one("SELECT body FROM login_pending WHERE k=? AND exp>?",cookies.dotJoin||"",Date.now())?.body||"null");
    const agent=request.headers.get("user-agent");
    const device=x?this.device(sid,agent):null;
    const login = (id) => {
      check(!this.data.people[id]?.suspended && !this.data.people[id]?.deleted,"ログインできません。管理者にお問い合わせください");
      const k = token();
      if(cookies.dotJoin){
        this.run("DELETE FROM login_pending WHERE k=?",cookies.dotJoin);
        headers.append("Set-Cookie",cookie("dotJoin","",0));
      }
      if (sid) this.run("DELETE FROM sessions WHERE sid=?", sid);
      this.run("INSERT INTO sessions VALUES(?,?,?)", k, id, Date.now() + 86400000);
      this.device(k,agent);
      headers.append("Set-Cookie", cookie("dotSession", k, 86400));
      this.touch(id);
      const p=this.data.people[id];
      if(p.idleOut){p.idleOut=false;p.mode=-1;this.persist()}
      this.seen.set(id, Date.now());
    };
    this.expireIdle(now);
    this.cleanup(now);

    try {
      if(path==="/mail-agent")return await this.relayPull(request,json);
      if (path === "/ws") {
        if (request.headers.get("upgrade") !== "websocket")
          return new Response("expected websocket", { status: 426, headers });
        if (!x) return json({ error: "ログインしてください" }, 401);
        const attachment={uid,device,exp:sess.exp,compact:url.searchParams.get("compact")==="1"};
        if(this.ctx.upgrade)return this.ctx.upgrade(attachment);
        const pair = new WebSocketPair();
        this.ctx.acceptWebSocket(pair[1]);
        pair[1].serializeAttachment(attachment);
        this.seen.set(uid, now);
        await this.ensureAlarm();
        this.broadcast(); // 本人の初期状態 + 他の人へのオンライン通知を兼ねる
        return new Response(null, { status: 101, webSocket: pair[0] });
      }
      if (path.startsWith("/callback/")) {
        const state = url.searchParams.get("state");
        const row = state ? this.one("SELECT body,exp FROM oauth_states WHERE state=?", state) : null;
        if (state && cookies.dotFlow===state) this.run("DELETE FROM oauth_states WHERE state=?", state);
        const a = row && row.exp > now ? JSON.parse(row.body) : null;
        check(a && cookies.dotFlow === state && path === "/callback/" + a.p && a.uid === uid, "認証期限切れ");
        if(a.p==="office-mail"){
          await this.gmailFinish(a,sid,origin,url.searchParams.get("code"));
          headers.set("Content-Type","text/html; charset=utf-8");
          return new Response('<!doctype html><meta name=viewport content="width=device-width"><title>通知用Gmail</title><p>通知用Gmailを接続しました。メール配信設定からテスト送信できます。</p><a href="/">オフィスに戻る</a>',{headers});
        }
        const p = a.p, [, endpoint, info] = providers[p];
        check(a.origin===origin && this.enabled.includes(p) && url.searchParams.get("code"),"認証を中止しました。もう一度お試しください");
        const r = await timeoutFetch(endpoint, {
          headers:{Accept:"application/json"},
          method: "POST",
          body: new URLSearchParams({
            client_id: this.cfg[p].id, client_secret: this.cfg[p].secret,
            code: url.searchParams.get("code") || "", grant_type: "authorization_code",
            redirect_uri: origin + path, ...(p === "works" ? {} : { code_verifier: a.verifier }),
          }),
        }, 12000);
        check(r.ok, "認証できませんでした");
        const t = await r.json();
        check(typeof t.access_token==="string"&&t.access_token,"認証できませんでした");
        let user;
        if(p==="github"){
          const result=await timeoutFetch(info,{headers:{Authorization:"Bearer "+t.access_token,"User-Agent":"DotOffice",Accept:"application/vnd.github+json"}});
          check(result.ok,"GitHubの本人情報を取得できませんでした");
          user=await result.json();
          check(Number.isSafeInteger(user.id)&&user.id>0);
          user.sub=String(user.id);
        }else user=await this.getJSON(info,t.access_token);
        if (a.write) check(t.scope?.split(" ").includes(availabilityWrite), "在席の書き込みが許可されませんでした");
        user.sub = user.sub || user.userId;
        check(typeof user.sub === "string" && user.sub.length);
        if(a.signin){
          const sessionHash=x?await digest(sid):null;
          check(this.signins().includes(p)&&row.exp>Date.now(),"このログイン方法は利用できません");
          const existing=this.one("SELECT id FROM login_ids WHERE provider=? AND sub=?",p,user.sub);
          if(x){
            check(a.session===sessionHash&&this.one("SELECT uid FROM sessions WHERE sid=? AND exp>?",sid,Date.now())?.uid===uid&&!x.suspended&&!x.deleted);
            check(!existing&&!this.one("SELECT id FROM login_ids WHERE id=? AND provider=?",uid,p),"登録済みです。変更するには先に解除してください");
            this.run("INSERT INTO login_ids VALUES(?,?,?)",uid,p,user.sub);
            this.record(uid,"ログイン追加 ・ "+p);
            return redirect("/?signin=linked");
          }
          if(!existing){
            check(this.data.people.length&&!a.admin,"先に社員ログインから登録してください");
            const k=token(),email=String(user.email||"").slice(0,160);
            const hint={p,sub:user.sub,email,name:String(user.name||user.displayName||user.login||"").slice(0,120),
              verified:isG(p)&&user.email_verified===true};
            this.run("INSERT INTO login_pending VALUES(?,?,?)",k,JSON.stringify(hint),Date.now()+600000);
            headers.append("Set-Cookie",cookie("dotJoin",k,600));
            return redirect("/?signin=join");
          }
          login(existing.id);
          this.broadcast();
          return redirect(a.admin?"/?admin=1":"/");
        }
        check(x,"ログインし直してください");
        let id = this.one("SELECT id FROM links WHERE provider=? AND sub=?", p, user.sub)?.id;
        if (x) {
          check(this.one("SELECT uid FROM sessions WHERE sid=?",sid)?.uid===uid);
          if (a.dm || a.sync) {
            const previous = this.one("SELECT sub FROM links WHERE id=? AND provider=?", uid, p);
            check(!previous || previous.sub === user.sub, "先に連携済みの本人アカウントを選択してください");
          }
          check(id === undefined || id === uid, "別の社員に登録済みです");
          this.run("INSERT OR REPLACE INTO links VALUES(?,?,?)", uid, p, user.sub);
          id = uid;
        }
        check(id !== undefined, "未登録です。先に招待で参加し、本人設定から連携してください。");
        const owner = this.data.people[id];
        check(!owner.suspended && !owner.deleted && (!x || this.one("SELECT uid FROM sessions WHERE sid=?",sid)?.uid===uid),"ログインし直してください");
        if (this.sources.get(id)?.p === p && (!a.dm || id !== uid)) this.sources.delete(id);
        if (this.chatTokens.get(id)?.p === p && (!a.sync || id !== uid)) this.chatTokens.delete(id);
        if (x) {
          let hint = user.email || "";
          if (p === "works") {
            const link = await this.getJSON("https://www.worksapis.com/v1.0/users/me/link-url", t.access_token).catch(() => null);
            hint = link?.linkUrl || "";
          }
          owner.suggest ??= {};
          owner.suggest[p] = contactType(p, hint) ? hint : "";
          this.persist();
        }
        login(id);
        if (a.dm) this.chatTokens.set(id, { p, token: t.access_token, exp: Date.now() + Number(t.expires_in || 3600) * 1000 });
        if (a.sync) {
          owner.mode = -1; this.persist();
          const s = { p, token: t.access_token, auto: 9, exp: Date.now() + Number(t.expires_in || 3600) * 1000, last: Date.now() };
          s.write = a.write === true && p === "google";
          this.sources.set(id, s);
          await this.refresh(s);
        }
        this.broadcast();
        return redirect("/");
      }

      if(path==="/visit"){
        check(request.method==="POST"&&request.headers.get("origin")===origin&&request.headers.get("content-type")==="application/json");
        this.throttle("guest-ip"+request.headers.get("cf-connecting-ip"),90,60000);
        const raw=await request.text();check(raw.length<4096);
        return json(this.reception(null,JSON.parse(raw)));
      }
      if (path !== "/api") return new Response(null, { status: 404, headers });
      check(request.method === "POST" && request.headers.get("origin") === origin &&
        (request.headers.get("content-type") || "").startsWith("application/json"));
      const text = await request.text();
      check(text.length < 100000||(x&&text.length<4100000)||(x&&this.roleOf(uid)==="master"&&text.length<7000000));
      const b = JSON.parse(text), op = b.op;
      check(text.length<100000 || (op==="aiAsk"&&text.length<750000) || op==="drawing" || (op==="collaborate"&&b.action==="share"&&b.share==="image"&&text.length<950000) || this.roleOf(uid)==="master");
      const data = this.data;
      if (x && (x.deleted || x.suspended || this.one("SELECT uid FROM sessions WHERE sid=?",sid)?.uid!==uid))
        return json({error:"ログインし直してください"},401);

      if (op === "init"){
        const j=!x&&pending();
        return json({first:!data.people.length,local:false,enabled:this.enabled,signin:this.signins(),uid,role:this.roleOf(uid),
          join:j?{provider:j.p,name:j.name,email:j.email}:null});
      }
      if(["loginOptions","loginDetach","loginPolicy"].includes(op)){
        check(x);
        return json(await this.loginSettings(b,uid,sid));
      }

      if(op==="activateStaff"){
        check(!x&&pending(),"外部アカウントで再度ログインしてください");
        return json(await this.resetPassword(b,request.headers.get("cf-connecting-ip")||"unknown",
          {pending,key:cookies.dotJoin,login}));
      }
      if (op === "resetPassword") return json(await this.resetPassword(b,request.headers.get("cf-connecting-ip")||"unknown"));
      if (op === "oauth") {
        const p = b.provider;
        check(this.enabled.includes(p));
        const signin=!x||b.signin===true;
        this.throttle("oauth:"+(request.headers.get("cf-connecting-ip")||"unknown"),60,60000);
        if(signin){
          check(this.signins().includes(p)&&!b.sync&&!b.dm&&!b.write,"このログイン方法は利用できません");
          if(x)await this.loginSettings({...b,op:"confirmLogin",target:uid},uid,sid);
        }else check(p!=="github");
        const state = token(), verifier = token();
        const sync = !!(x && b.sync && p !== "personal" && providers[p][4]);
        const dm = !!(x && b.dm && isG(p));
        const write = b.write === true;
        check(!write || (sync && p === "google" && !dm), "本人設定から連携してください");
        this.run("INSERT INTO oauth_states VALUES(?,?,?)", state,
          JSON.stringify({ uid,p,verifier,sync,dm,write,origin,signin,admin:b.admin===true,session:x?await digest(sid):null }), now + 300000);
        headers.append("Set-Cookie", cookie("dotFlow", state, 300));
        return json({ url: providers[p][0] + "?" + new URLSearchParams({
          client_id: this.cfg[p].id, redirect_uri: origin + "/callback/" + p,
          response_type: "code",
          scope: p==="github"?"read:user":p === "works" ? "user.read" : p === "line" ? "profile"
            : "openid profile email" + (sync ? " " + (write ? availabilityWrite : providers[p][3]) : "") + (dm ? " " + googleChatScope : ""),
          state,
          ...(p === "works" ? {} : { code_challenge: await digest(verifier), code_challenge_method: "S256" }),
          ...(["line", "works","github"].includes(p) ? {} : { prompt: "select_account" }),
        }) });
      }

      if (op === "login" || op === "register") {
        this.throttle(request.headers.get("cf-connecting-ip") || "unknown", 20, 60000);
        const email = str(b.email, 160).toLowerCase(), pw = str(b.password, 150);
        const u = this.one("SELECT * FROM auth WHERE email=?", email);
        if (op === "login") {
          const h = await hashPw(pw, u?.salt || "none");
          check(u && timingSafeEqual(h, this.one("SELECT hash FROM auth WHERE id=?",u.id)?.hash), "メールアドレスまたはパスワードが違います");
          login(u.id);
        } else {
          const name = str(b.name, 120);
          check(name && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && pw.length >= 10 && !u,
            "氏名、メールの形式・重複、パスワード（10文字以上）を確認してください");
          const code = typeof b.code === "string" ? b.code.trim() : "";
          const codeOk = timingSafeEqual(await sha256hex(code), SETUP_HASH);
          if (!data.people.length)
            check(codeOk, "セットアップコードを確認してください");
          const salt = token(), hash = await hashPw(pw, salt);
          // await の間に状態が変わりうるので、ここから先は同期的に確定させる
          const id = data.people.length;
          let invite = null;
          if (id === 0) {
            check(codeOk, "セットアップコードを確認してください");
          } else {
            invite = code ? this.one("SELECT * FROM invites WHERE code=?", code) : null;
            check(invite && invite.exp > Date.now(), "有効な招待コードが必要です");
          }
          check(!this.one("SELECT id FROM auth WHERE email=?", email),
            "氏名、メールの形式・重複、パスワード（10文字以上）を確認してください");
          const j=b.join===true?pending():null;
          if(b.join===true){
            check(!x&&invite&&j&&this.signins().includes(j.p),"認証期限切れです。もう一度外部認証してください");
            check(!this.one("SELECT id FROM login_ids WHERE provider=? AND sub=?",j.p,j.sub),"登録済みのアカウントです");
          }
          const {domain}=this.loginPolicy();
          if(domain&&id>0)check(j?.verified&&j.email.toLowerCase()===email&&email.endsWith("@"+domain),"会社のGoogleアカウントで認証し、そのメールアドレスで参加してください");
          const g = invite?.g || 0;
          let seat = 0;
          while (data.people.some((y) => y.g === g && y.seat === seat)) seat++;
          check(seat < this.capacity(g), "満席です");
          this.run("INSERT INTO auth VALUES(?,?,?,?)", id, email, salt, hash);
          if(j)this.run("INSERT INTO login_ids VALUES(?,?,?)",id,j.p,j.sub);
          data.people.push({ id, g, seat, name, hair: id % 3, tint: id % 6, shirt: id % 6, glasses: false, mode: -1, place: "未設定", pref: "通常", note: "", fav: [] });
          data.rev=(data.rev||0)+1;
          this.persist();
          if (id === 0) this.seedMaster();
          if(invite){
            this.run("UPDATE tickets SET uses=uses+1 WHERE code=?",code);
            const ticket=this.one("SELECT id,uses,quota FROM tickets WHERE code=?",code);
            if(!ticket||ticket.uses>=ticket.quota)this.run("DELETE FROM invites WHERE code=?",code);
            this.record(id,"社員登録 ・ 招待 #"+ticket?.id);
          }
          login(id);
        }
        this.broadcast();
        return json({ ok: true });
      }

      if (!x) return json({ error: "ログインしてください" }, 401);
      this.seen.set(uid, now);
      if(op!=="state")this.touch(uid);
      const role = this.roleOf(uid), manager = role === "master" || role === "admin";

      if(["relayInfo","relayPair","relayRemove","relayTest","gmailStart","gmailStop","gmailTest"].includes(op)){
        check(role==="master");
        return json(await this.relaySettings(uid,sid,b,origin,headers));
      }
      if(["mailSettings","mailSave","mailConfirm","mailOff","mailPause"].includes(op))return json(await this.mailSettings(uid,sid,b));
      if(op==="aiHistory")return json(this.aiHistory(uid,b));
      if(op==="aiInfo")return json(this.aiInfo(uid,b.admin===true));
      if(op==="aiSave")return json(await this.aiSave(uid,sid,b));
      if(op==="aiAsk")return json(await this.aiAsk(uid,sid,b));
      if(op==="markRead")return json(this.markRead(uid,b.marks));
      if(op==="devices")return json(this.devicePanel(uid,sid,b));
      if(op==="fortune")return json(this.fortune(uid,b));
      if(op==="meetingChat")return json(this.meetingChat(uid,b));
      if(op==="boardImage")return json(this.boardImage(uid,b));
      if(op==="drawing")return json(this.drawing(uid,b));
      if(op==="board")return json(this.board(uid,b));
      if(op==="visitorChat")return json(this.reception(uid,b));
      if(op==="roomGuests"){
        this.meetingRoom(uid,b.room);
        return json(this.all("SELECT id,label,exp,client IS NOT NULL AS joined FROM visits WHERE room=? AND revoked=0 AND exp>?",b.room,now));
      }
      if(["newVisit","visits"].includes(op))return json(this.visitPanel(uid,b));
      if(op==="tickets")return json(this.ticketPanel(uid,b));
      if(["delegate","delegates","themeTeam","editTeam"].includes(op))return json(this.officeTeam(uid,b));
      if(op==="csv"){check(role==="master");return json(await this.importTeam(uid,sid,b))}
      if(op==="backup"||op==="restore"){check(role==="master");return json(await this.snapshot(uid,sid,b))}
      if(op==="events"){
        check(manager);
        return json(this.all("SELECT * FROM events ORDER BY id DESC LIMIT 200"));
      }
      if(op==="usage"){
        check(manager);
        this.flushDaily();
        return json({runtime:this.env.RUNTIME||"cloudflare",account:await this.accountToday(),days:this.all("SELECT * FROM daily ORDER BY date DESC LIMIT 7"),storage:this.sql.databaseSize||0,online:this.ctx.getWebSockets().length});
      }
      if (op === "manageAccess" || op === "accessLog") {
        check(manager,"管理者のみ操作できます");
        if(op==="accessLog") return json(this.all("SELECT * FROM account_log ORDER BY id DESC LIMIT 50"));
        return json(await this.manageAccess(b,uid,sid));
      }
      if (op==="transferMaster" || op==="transferInfo") {
        check(manager,"管理者のみ操作できます");
        if(op==="transferInfo")return json(this.transferInfo(uid));
        return json(await this.transferMaster(b,uid,sid));
      }
      if (op === "roleDirectory") {
        check(role === "master", "マスターのみアクセスできます");
        const users = this.all(`SELECT a.id,a.email,coalesce(r.role,'member') AS role FROM auth a
          LEFT JOIN office_roles r ON a.id=r.uid
          ORDER BY CASE r.role WHEN 'master' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END,a.id`)
          .map((u) => ({ ...u, name: data.people[u.id].name, g: data.people[u.id].g }));
        return json({ users, history: this.all("SELECT * FROM role_changes ORDER BY id DESC LIMIT 50") });
      }
      if (op === "roleChange") { this.changeRole(uid, b); this.broadcast(); return json({ ok: true }); }
      if (op === "deleteUser") {
        check(manager, "管理者のみ操作できます");
        const target = num(b.target, data.people.length);
        check(target !== uid && (role==="master" || this.roleOf(target)==="member") && this.roleOf(target) !== "master" && !data.people[target].deleted,
          "マスターと自分は削除できません");
        // ログイン情報・権限・連携・セッション・発行した招待を消す
        this.revoke(target);
        this.record(uid,"社員削除 "+data.people[target].name);
        this.run("DELETE FROM delegates WHERE uid=?",target);
        this.run("DELETE FROM desktops WHERE uid=?",target);
        this.run("DELETE FROM phrases WHERE uid=?",target);
        this.run("DELETE FROM waiting WHERE uid=? OR target=?",target,target);
        this.run("DELETE FROM pin_details WHERE dst=?",target);
        this.run("DELETE FROM desk_notes WHERE dst=?",target);
        this.run("DELETE FROM private_names WHERE viewer=? OR target=?",target,target);
        this.clearMail(target);
        this.run("DELETE FROM ai_threads WHERE uid=?",target);
        this.run("DELETE FROM mail_settings WHERE uid=?",target);
        this.run("DELETE FROM auth WHERE id=?", target);
        this.run("DELETE FROM office_roles WHERE uid=?", target);
        this.run("DELETE FROM links WHERE id=?", target);
        this.run("DELETE FROM login_ids WHERE id=?",target);
        // 過去メッセージの参照を壊さないため、プロフィールは匿名の跡だけ残して席を空ける
        Object.assign(data.people[target], {
          deleted: true, name: "（削除済み）", nick: "", note: "", contacts: {},
          fav: [], spot: "", mode: 4, place: "未設定", pref: "通常",
          suggest: undefined, seat: -1 - target,
        });
        data.rev = (data.rev || 0) + 1;
        this.cleanRooms();
        this.persist();
        this.broadcast();
        return json({ ok: true });
      }
      if (op === "logout") {
        if(Object.values(data.roomLocks||{}).some(l=>l.inside.includes(uid))||data.offers?.some(o=>o.src===uid||o.active&&o.dst===uid)){
          data.offers=(data.offers||[]).filter(o=>o.src!==uid&&!(o.active&&o.dst===uid));
          x.spot="";x.mode=-1;
          for(const [key,l] of Object.entries(data.roomLocks))if(l.owner===uid)delete data.roomLocks[key];
          this.cleanRooms();this.persist();
        }
        this.dropMeeting(uid);
        this.chatTokens.delete(uid);
        if (sid) this.run("DELETE FROM sessions WHERE sid=?", sid);
        this.sources.delete(uid);
        this.seen.delete(uid);
        headers.append("Set-Cookie", cookie("dotSession", "", 0));
        for (const ws of this.ctx.getWebSockets())
          if (ws.deserializeAttachment()?.uid === uid) { try { ws.close(1000, "logout"); } catch {} }
        this.broadcast();
        return json({});
      }
      if (op === "unlink") {
        check(this.enabled.includes(b.provider));
        this.run("DELETE FROM links WHERE id=? AND provider=?", uid, b.provider);
        if (this.sources.get(uid)?.p === b.provider) this.sources.delete(uid);
        if (this.chatTokens.get(uid)?.p === b.provider) this.chatTokens.delete(uid);
        if (x.suggest) { delete x.suggest[b.provider]; this.persist(); }
      }
      if (op === "contacts") {
        const p = b.channel;
        check(!p || Object.hasOwn(platforms, p));
        const contacts = {};
        for (const k of Object.keys(platforms)) {
          const value = str(b.values[k] || "", 512);
          if (value) { check(contactType(k, value), "連絡先の形式を確認してください"); contacts[k] = value; }
        }
        check(!p || contacts[p], "優先チャットの連絡先が必要です");
        x.contacts = contacts; x.channel = p; this.persist();
      }
      if (op === "route") {
        const y = data.people[num(b.to, data.people.length)], p = y.channel;
        const value = y.contacts?.[p], type = contactType(p, value);
        check(y !== x && p === b.channel && type, "連絡先が変更されました。プロフィールを開き直してください");
        if (type === "link") return json({ url: value });
        if (p === "microsoft") return json({ url: "https://teams.microsoft.com/l/chat/0/0?users=" + encodeURIComponent(value) });
        if (isG(p) && b.create) {
          this.throttle("dm" + uid, 15, 60000);
          const url2 = await this.googleDM(uid, value).catch(() => "");
          if (url2) return json({ url: url2 });
        }
        return json({ email: value, url: isG(p) ? "https://chat.google.com/" : "https://teams.live.com/" });
      }
      if (op === "stop") this.sources.delete(uid);
      if(op==="invite")return json(this.issueTicket(uid,b));
      if (op === "seat") {
        const seat = num(b.seat, this.capacity(x.g));
        check(x.g === b.group && !data.people.some((y) => y.g === x.g && y.seat === seat),
          "選択した席は使用中です。別の席を選んでください");
        x.seat = seat; data.rev = (data.rev || 0) + 1; this.persist();
      }
      if(op==="desktop"||op==="viewDesktop"||op==="saveDesktop")return json(this.desktop(uid,b));
      if(op==="myLabel"){
        const id=num(b.target,data.people.length),label=str(b.value,32);
        check(id!==uid&&!data.people[id].deleted&&!/[\x00-\x1f\x7f]/.test(label),"表示名を確認してください");
        this.throttle("label:"+uid,30,60000);
        if(label)this.run("INSERT OR REPLACE INTO private_names VALUES(?,?,?)",uid,id,label);
        else this.run("DELETE FROM private_names WHERE viewer=? AND target=?",uid,id);
        this.broadcast(viewer=>viewer===uid);
        return json(this.stateFor(uid));
      }
      if(op==="sentPins")return json(this.all("SELECT id,dst,shade,priority,reply,seen,at FROM pin_details WHERE src=? ORDER BY id DESC LIMIT 100",uid));
      if(op==="collaborate"){
        const audience=this.collaborate(uid,b);
        this.broadcast(audience);
        return json(this.stateFor(uid));
      }
      if (op === "quickProfile") {
        const patch={};
        if (Object.hasOwn(b,"note")) patch.note=str(b.note,60);
        if (Object.hasOwn(b,"until")) {
          check(b.until===0 || (Number.isSafeInteger(b.until) && b.until>now && b.until<=now+365*86400000),
            "1年以内の未来の日時を指定してください");
          patch.until=b.until;
        }
        check(Object.keys(patch).length>0);
        Object.assign(x,patch);
        this.persist();
      }
      if (op === "profile") {
        const z = b.value;
        const previousSpot=x.spot, wasResting=x.mode===3;
        check([-1, 0, 1, 2, 3, 4, 5, 6, 7].includes(z.mode) && Array.isArray(z.fav) && z.fav.every((i) => data.people[i]));
        const until = Number(z.until || 0);
        check(!until || (until > now && until <= now + 365 * 86400000));
        const spot=typeof z.spot==="string"&&/^((g(0|[1-9][0-9]*):)?(m[0-9]|r[0-3])|s:(cafeteria|rooftop|server))$/.test(z.spot||"")?z.spot:"";
        const key=spot.startsWith("s:")||spot.startsWith("g")?spot:"g"+x.g+":"+(spot||(z.mode===2?"m0":"desk"));
        const lock=data.roomLocks?.[key];
        check(!lock||lock.inside.includes(uid),"施錠中です。会議室をクリックして入室申請してください");
        Object.assign(x, {
          idleOut:false, allowWatch: z.allowWatch === true, hair: num(z.hair, 24), tint: num(z.tint, 26),
          shirt: num(z.shirt, 26), glasses: num(+z.glasses, 23), beard: num(z.beard ?? 0, 22),
          head: num(z.head ?? 0, 46), hand:num(z.hand??0,25), neck:num(z.neck??0,25), shoes:num(z.shoes??0,25), face: num(z.face ?? 0, 22), skin: num(z.skin ?? 0, 21),
          nick: str(z.nick ?? "", 32), place: str(z.place, 15), pref: str(z.pref, 12),
          mode: z.mode, day: day(), note: str(z.note, 60), until, fav: [...new Set(z.fav)],
          spot,
        });
        if(previousSpot===x.spot&&x.mode!==2)this.dropMeeting(uid);
        if(previousSpot!==x.spot)this.clearSpace(uid);
        this.cleanRooms();
        this.persist();
        this.syncBreak(x,wasResting);
      }
      if (op === "manage") {
        check(manager, "管理者のみ操作できます");
        let { names, themes, sizes, posts, people } = b.value;
        check(b.rev === (data.rev || 0) && people.length === data.people.length,
          "他の変更があります。再読み込みしてください");
        check(names.length >= data.names.length && names.length <= 100 &&
          names.length === themes.length && posts.length <= 60);
        if (!Array.isArray(sizes)) sizes = names.map((_, i) => data.sizes?.[i] || 1);
        check(sizes.length === names.length && sizes.every((v) => v === 1 || v === 4));
        names = names.map((n) => { const s = str(n, 20); check(s && !/[<>&"']/.test(s)); return s; });
        const used = new Set();
        const users = data.people.map((u, i) => {
          const v = people[i];
          if (u.deleted) return u;
          const g = num(v.g, names.length), seat = num(v.seat, sizes[g] === 4 ? 40 : 10), n = str(v.name, 120);
          check(role === "master" || u.name === n || this.roleOf(i) !== "master",
            "マスターの氏名は本人だけが変更できます");
          check(n && !used.has(g * 100 + seat));
          used.add(g * 100 + seat);
          return { ...u, name: n, g, seat };
        });
        const diff=users.filter((p,i)=>["name","seat","g"].some(k=>p[k]!==data.people[i][k])).map(p=>p.name+" → "+names[p.g]+" 席"+(p.seat+1));
        this.data = {
          names, themes: themes.map((t,i) => num(t, sizes[i]===4?4:15)), sizes,
          posts: posts.map((v) => ({ title: str(v.title, 60), body: str(v.body, 350), g: v.g === -1 ? -1 : num(v.g, names.length) })),
          people: users, rev: b.rev + 1, roomLocks:data.roomLocks,offers:data.offers,
        };
        this.record(uid,"オフィス設定 ・ "+names.map((n,i)=>n+" 内装"+themes[i]+" サイズ"+sizes[i]).join(" / ")+" ・ お知らせ"+posts.length+"件 "+diff.join("、"));
        this.cleanRooms();
        this.persist();
      }
      if (op === "focus") {
        const n = num(b.minutes, 181);
        x.focusEnd = n ? now + 60000 * n : 0;
        this.persist();
      }
      let audience = null;
      if (op === "group") {
        check(b.group === x.g, "所属グループが変わりました。開き直してください");
        const text2 = str(b.text, 500);
        check(text2);
        this.throttle("group" + uid, 40, 60000);
        this.run("INSERT INTO group_chat(g,src,body,t) VALUES(?,?,?,?)", x.g, uid, text2, now);
        this.run("DELETE FROM group_chat WHERE g=? AND id NOT IN (SELECT id FROM group_chat WHERE g=? ORDER BY id DESC LIMIT 100)", x.g, x.g);
        if(this.mailReady()){
          for(const r of this.all("SELECT uid FROM mail_settings WHERE verified=1 AND enabled=1 AND (mask & 8)!=0"))
            if(r.uid!==uid&&data.people[r.uid]?.g===x.g)this.enqueueMail(r.uid,8,x.g);
        }
        this.history.delete("group:"+x.g);
        audience = id => data.people[id].g === x.g;
      }
      if (op === "send") {
        const y = data.people[b.to], msg = str(b.text, 500);
        check(y && y !== x && msg && ["chat", "note", "poke", "wave", "reply"].includes(b.kind));
        this.throttle("msg" + uid, 40, 60000);
        if (["poke", "wave"].includes(b.kind)) {
          check(!(y.focusEnd > now) && (now - this.seen.get(y.id) < 15000 || this.ctx.getWebSockets().some(ws=>ws.deserializeAttachment()?.uid===y.id)) && y.pref !== "集中中" &&
            y.place !== "休暇" && ![2, 4, 6, 8, 9].includes(y.mode < 0 ? this.sources.get(y.id)?.auto : y.mode),
            "現在は声かけできません");
          if (b.kind === "poke") this.throttle("poke" + uid + ":" + y.id, 1, 300000);
        }
        this.run("INSERT INTO messages(src,dst,kind,body,t) VALUES(?,?,?,?,?)", uid, y.id, b.kind, msg, now);
        if(b.kind==="note")this.enqueueMail(y.id,2);
        if(b.kind==="chat"||b.kind==="reply")this.enqueueMail(y.id,4);
        this.history.delete("dm:"+uid);
        this.history.delete("dm:"+y.id);
        audience = id => id === uid || id === y.id;
      }

      if (["editMessage", "deleteMessage", "editGroup", "deleteGroup"].includes(op)) {
        const table = op.endsWith("Group") ? "group_chat" : "messages";
        check(Number.isInteger(b.id) && b.id > 0);
        const m = this.one(`SELECT src,deleted,${table === "messages" ? "dst,kind" : "g"} FROM ${table} WHERE id=?`, b.id);
        check(m && m.src === uid && !m.deleted, "自分のメッセージだけ編集・削除できます");
        this.throttle("edit" + uid, 40, 60000);
        if (op.startsWith("edit")) {
          check(!m.kind?.startsWith("image:")&&m.kind!=="forward");
          const text2 = str(b.text, 500);
          check(text2);
          this.run(`UPDATE ${table} SET body=?,edited=? WHERE id=?`, text2, now, b.id);
        } else {
          // 本文は消し、削除された跡だけ残す
          this.run(`UPDATE ${table} SET body='',deleted=1 WHERE id=?`, b.id);
        }
        if (table === "messages") {
          if(m.kind?.startsWith("image:")&&!this.one("SELECT id FROM messages WHERE kind=? AND deleted=0",m.kind))
            this.run("DELETE FROM board_images WHERE k=?",m.kind.slice(6));
          this.history.delete("dm:"+uid);
          this.history.delete("dm:"+m.dst);
          audience = id => id === uid || id === m.dst;
        } else {
          this.history.delete("group:"+m.g);
          audience = id => data.people[id].g === m.g;
        }
      }
      if (op !== "state") this.broadcast(audience);
      return json(this.stateFor(uid));
    } catch (e) {
      if(path.startsWith("/callback/")){
        const message=/^[ぁ-龥]/.test(e.message||"")?e.message:"認証できませんでした。再度お試しください";
        headers.set("Content-Type","text/html; charset=utf-8");
        return new Response('<!doctype html><meta name=viewport content="width=device-width">'+iconLinks+'<title>認証エラー</title><p>'+message.replace(/[<>&]/g,"")+'</p><a href="/">ログイン画面へ戻る</a>',{status:400,headers});
      }
      return json({ error: /^[ぁ-龥]/.test(e.message || "") ? e.message : "処理できませんでした。設定と入力を確認してください" }, 400);
    }
  }
}


// ---- 共有パスワードゲート (全ページ・API・画像の前段) ----
// パスワード自体は埋め込まず SHA-256 ハッシュのみ。クッキーは
// GATE_HASH を鍵にした HMAC 署名付き有効期限 (30日) で、改ざん・偽造不可。
const GATE_HASH = "__GATE_HASH__";
const gateAttempts = new Map(); // isolate内のみの簡易レート制限 (本命はパスワードの強さ)
async function gateSign(exp) {
  const key = await crypto.subtle.importKey("raw", enc.encode(GATE_HASH),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(await crypto.subtle.sign("HMAC", key, enc.encode("dot-office-gate:" + exp)));
}
async function gateOk(request) {
  const m = (request.headers.get("cookie") || "").match(/(?:^|; )dotGate=([^;]+)/);
  if (!m) return false;
  const [exp, sig] = m[1].split(".");
  if (!exp || !sig || !(Number(exp) > Date.now())) return false;
  return timingSafeEqual(sig, await gateSign(exp));
}
function gatePage(error, base) {
  const html = `<!doctype html><html lang=ja><meta charset=utf-8>
<meta name=viewport content="width=device-width,initial-scale=1">
${iconLinks}<title>ドットオフィス</title>
<style>body{margin:0;background:#f3f7fd;color:#142344;font:15px "Yu Gothic UI",Meiryo,sans-serif;
display:grid;place-items:center;min-height:100vh}
.card{background:white;border-radius:26px;box-shadow:0 18px 55px #27477b25;
padding:36px 40px;width:min(380px,90vw);box-sizing:border-box}
h1{font-size:22px;margin:0 0 8px}p{color:#5a6b8c;margin:0 0 20px}
label{display:block;margin-bottom:14px}input{width:100%;box-sizing:border-box;
padding:11px 13px;border:1px solid #c9d6ee;border-radius:12px;font-size:16px;margin-top:6px}
button{width:100%;padding:12px;border:0;border-radius:12px;background:#2787ff;color:white;
font-size:16px;cursor:pointer}.err{color:#d33;margin:0 0 14px}</style>
<body><form class=card method=post action=/gate>
<h1>🏙️ ドットオフィス</h1>
<p>このオフィスは招待制です。共有パスワードを入力してください。</p>
${error ? '<p class=err>パスワードが違います。</p>' : ""}
<label>共有パスワード<input type=password name=password required autofocus
autocomplete=current-password></label>
<button>入室する</button></form></body></html>`;
  return new Response(html, {
    status: 401,
    headers: { ...base, "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}
async function handleGate(request, base) {
  if (request.method !== "POST") return gatePage(false, base);
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  const now = Date.now();
  let r = gateAttempts.get(ip);
  if (!r || r.exp < now) gateAttempts.set(ip, (r = { exp: now + 60000, n: 0 }));
  if (++r.n > 10) return gatePage(true, base);
  const form = await request.formData().catch(() => null);
  const pw = String(form?.get("password") || "").trim();
  if (!timingSafeEqual(await sha256hex(pw), GATE_HASH)) return gatePage(true, base);
  const exp = now + 30 * 86400000;
  return new Response(null, {
    status: 303,
    headers: {
      ...base, Location: "/",
      "Set-Cookie": cookie("dotGate", exp + "." + (await gateSign(exp)), 30 * 86400),
    },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const base = { "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer" };
    if(path==="/visit"){
      if(request.method==="GET")return new Response(ASSETS["visitor.html"].replace("<title>",iconLinks+"<title>"),{headers:{...base,"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store"}});
      if(request.method==="POST")return env.OFFICE.get(env.OFFICE.idFromName("office")).fetch(request);
      return new Response(null,{status:405});
    }
    if(path==="/mail-agent"){
      if(request.method!=="POST"||!/^Bearer [A-Za-z0-9_-]{43}$/.test(request.headers.get("authorization")||""))
        return new Response(null,{status:401,headers:base});
      return env.OFFICE.get(env.OFFICE.idFromName("office")).fetch(request);
    }
    if (path === "/favicon.ico" || path === "/apple-touch-icon.png") {
      const bytes = Uint8Array.from(atob(ASSETS[path.slice(1)]), c => c.charCodeAt(0));
      return new Response(bytes, {headers:{...base,
        "Content-Type":path.endsWith(".ico") ? "image/x-icon" : "image/png",
        "Cache-Control":"public, max-age=86400"}});
    }
    if (path === "/gate") return handleGate(request, base);
    if (!(await gateOk(request))) {
      if (path === "/api")
        return new Response(JSON.stringify({ error: "共有パスワードが必要です" }), {
          status: 401,
          headers: { ...base, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
        });
      return gatePage(false, base);
    }
    if (path === "/" || path === "/index.html")
      return new Response(ASSETS["index.html"].replace("<title>",iconLinks+"<title>"), {
        headers: { ...base, "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
      });
    const sticker=/^\/stickers\/([a-z0-9-]+)\.webp$/.exec(path);
    if(sticker && Object.hasOwn(ASSETS.stickers,sticker[1])){
      const encoded=ASSETS.stickers[sticker[1]];
      let bytes;
      if(Uint8Array.fromBase64)bytes=Uint8Array.fromBase64(encoded);
      else{
        const binary=atob(encoded);
        bytes=new Uint8Array(binary.length);
        for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
      }
      return new Response(bytes,{headers:{...base,"Content-Type":"image/webp","Cache-Control":"private, max-age=604800"}});
    }
    if(path==="/desktop-atlas")
      return new Response(ASSETS["desktop-atlas"],{headers:{...base,"Content-Type":"text/plain; charset=us-ascii","Cache-Control":"private, max-age=31536000, immutable"}});
    if (path === "/app.js" || path === "/style.css")
      return new Response(ASSETS[path.slice(1)], {
        headers: {
          ...base,
          "Content-Type": path.endsWith(".js") ? "text/javascript; charset=utf-8" : "text/css; charset=utf-8",
          "Cache-Control": "no-cache",
        },
      });
    if (/^\/office-(standard-([2-9]|1[0-4])|wide-[23])\.png$/.test(path)) {
      const img=await env.IMAGES.get("virtualoffice-interior-"+path.slice(1),"arrayBuffer");
      return new Response(img,{status:img?200:404,headers:{...base,"Content-Type":"image/png","Cache-Control":img?"private, max-age=604800":"no-store"}});
    }
    if (path === "/0.png" || path === "/1.png" || path === "/2.png" ||
        /^\/shared-(cafeteria|rooftop|server)\.png$/.test(path)) {
      const prefix = path.startsWith("/shared-") ? "virtualoffice-front1-" : "virtualoffice-";
      const img = await env.IMAGES.get(prefix + path.slice(1), "arrayBuffer");
      if (!img) return new Response("not found", { status: 404, headers: base });
      return new Response(img, {
        headers: { ...base, "Content-Type": "image/png", "Cache-Control": "private, max-age=86400" },
      });
    }
    if (path === "/api" || path === "/ws" || path.startsWith("/callback/")) {
      const stub = env.OFFICE.get(env.OFFICE.idFromName("office"));
      return stub.fetch(request);
    }
    return new Response("not found", { status: 404, headers: base });
  },
};
