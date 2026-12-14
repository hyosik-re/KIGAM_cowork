'use strict';
const {Pool}=require('pg');
const {randomBytes,createHash,scrypt,timingSafeEqual}=require('node:crypto');
const derive=require('node:util').promisify(scrypt);
const hashPassword=(value,salt)=>derive(value,salt,64,{N:32768,r:8,p:3,maxmem:64*1024*1024});
const digest=value=>createHash('sha256').update(value).digest('hex');
const fresh=()=>randomBytes(32).toString('hex');
const dummy=fresh();
const ttl=43200;
let pool,initialization;
const schema=`
 CREATE TABLE IF NOT EXISTS gw_members (
  id text PRIMARY KEY, salt text NOT NULL, verifier bytea NOT NULL,
  sites jsonb NOT NULL DEFAULT '[]', revision integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
 );
 CREATE TABLE IF NOT EXISTS gw_sessions (
  token_hash text PRIMARY KEY, owner text NOT NULL REFERENCES gw_members(id) ON DELETE CASCADE,
  expires timestamptz NOT NULL
 );
 CREATE INDEX IF NOT EXISTS gw_session_expiry ON gw_sessions(expires);
 CREATE TABLE IF NOT EXISTS gw_limits (bucket text PRIMARY KEY,hits integer NOT NULL,expires timestamptz NOT NULL);
 CREATE INDEX IF NOT EXISTS gw_limit_expiry ON gw_limits(expires);
 ALTER TABLE gw_members
  ADD COLUMN IF NOT EXISTS recovery_hash text,
  ADD COLUMN IF NOT EXISTS email text,
  ADD COLUMN IF NOT EXISTS pending_email text,
  ADD COLUMN IF NOT EXISTS verify_hash text,
  ADD COLUMN IF NOT EXISTS verify_until timestamptz,
  ADD COLUMN IF NOT EXISTS reset_hash text,
  ADD COLUMN IF NOT EXISTS reset_until timestamptz;
 CREATE UNIQUE INDEX IF NOT EXISTS gw_verify_token ON gw_members(verify_hash) WHERE verify_hash IS NOT NULL;
 CREATE UNIQUE INDEX IF NOT EXISTS gw_reset_token ON gw_members(reset_hash) WHERE reset_hash IS NOT NULL;`;
async function ready(){
 if(!pool){
   const uri=new URL(process.env.DATABASE_URL);
   for(const key of ['sslmode','ssl','sslrootcert','channel_binding'])uri.searchParams.delete(key);
   pool=new Pool({connectionString:uri.href,ssl:{rejectUnauthorized:true},max:3,
      idleTimeoutMillis:10000,connectionTimeoutMillis:10000,query_timeout:15000});
   pool.on('error',()=>console.error('Account database connection closed.'));
 }
 if(!initialization)initialization=(async()=>{
   const db=await pool.connect();
   try{
     await db.query('BEGIN');
     await db.query('SELECT pg_advisory_xact_lock(74205248)');
     await db.query(schema);
     await db.query('COMMIT');
   }catch(err){await db.query('ROLLBACK');throw err}
   finally{db.release()}
 })().catch(err=>{initialization=null;throw err});
 await initialization;
 return pool;
}
async function allowed(db,bucket,max){
 const result=await db.query(`INSERT INTO gw_limits(bucket,hits,expires) VALUES($1,1,now()+interval '10 minutes')
 ON CONFLICT(bucket) DO UPDATE SET hits=CASE WHEN gw_limits.expires<=now() THEN 1 ELSE gw_limits.hits+1 END,
 expires=CASE WHEN gw_limits.expires<=now() THEN excluded.expires ELSE gw_limits.expires END RETURNING hits`,[digest(bucket)]);
 return result.rows[0].hits<=max;
}
function validSites(sites){
 return Array.isArray(sites)&&sites.length<=5000&&new Set(sites.map(s=>s?.id)).size===sites.length&&
 sites.every(s=>s&&typeof s.id==='string'&&s.id.length>0&&s.id.length<=200&&
    typeof s.name==='string'&&s.name.trim()&&s.name.length<=150&&
    (s.category==null||typeof s.category==='string'&&s.category.length<=40)&&
    (s.note==null||typeof s.note==='string'&&s.note.length<=5000)&&
    (s.address==null||typeof s.address==='string')&&
    (s.soil?.records==null||Array.isArray(s.soil.records)&&s.soil.records.every(r=>Array.isArray(r?.fields)&&r.fields.every(f=>f&&typeof f==='object')))&&
    (s.waterResultHistory==null||Array.isArray(s.waterResultHistory))&&
    Number.isFinite(s.lat)&&Number.isFinite(s.lon)&&Math.abs(s.lat)<=90&&Math.abs(s.lon)<=180);
}
const origin='https://gwcenter.vercel.app';
const sender=cleanEmail(process.env.GW_GMAIL_USER);
const appPassword=(process.env.GW_GMAIL_APP_PASSWORD||'').replace(/\s/g,'');
const configured=/^[a-z0-9.]+@gmail\.com$/.test(sender)&&/^[a-zA-Z0-9]{16}$/.test(appPassword);
let transport,emailReady=false,checkAfter=0,checking;
async function refreshMail(){
 if(!configured||Date.now()<checkAfter)return;
 if(checking)return checking;
 checking=(async()=>{
  try{
   if(!transport)transport=require('nodemailer').createTransport({
    host:'smtp.gmail.com',port:465,secure:true,tls:{minVersion:'TLSv1.2',rejectUnauthorized:true},
    auth:{user:sender,pass:appPassword},connectionTimeout:4000,greetingTimeout:4000,
    socketTimeout:7500,dnsTimeout:3000,disableFileAccess:true,disableUrlAccess:true
   });
   emailReady=Boolean(await transport.verify());
   checkAfter=Date.now()+(emailReady?900000:120000);
  }catch(e){
   emailReady=false;checkAfter=Date.now()+(e.code==='EAUTH'?600000:120000);
   console.error('Email transport verification failed',e.code==='EAUTH'?'authentication':'connection');
  }
 })();
 try{await checking}finally{checking=null}
}
const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCode(){
 const text=Array.from(randomBytes(20),b=>alphabet[b&31]).join('');
 return 'GW-'+text.match(/.{4}/g).join('-');
}
function codeDigest(code){return digest('recovery:'+code.toUpperCase().replace(/[\s-]/g,''))}
function cleanEmail(value){
 if(typeof value!=='string')return '';
 const e=value.trim().toLowerCase();
 return e.length<=254&&/^[a-z0-9_+.%'-]{1,64}@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(e)&&!e.includes('..')?e:'';
}
function maskEmail(value){
 if(!value)return '';
 const [n,host]=value.split('@');
 return n.slice(0,1)+'***@'+host;
}
async function mail(to,subject,text){
 if(!emailReady||!transport||cleanEmail(to)!==to)return false;
 try{
  const info=await transport.sendMail({
   from:{name:'지하수 정보 한눈에',address:sender},to:[{address:to}],
   subject:'[지하수 정보 한눈에] '+subject,text
  });
  return Boolean(info.accepted?.length)&&!info.rejected?.length;
 }catch(e){
  if(e.code==='EAUTH'){emailReady=false;checkAfter=Date.now()+600000}
  console.error('Email delivery failed',e.code==='EAUTH'?'authentication':'transport');
  return false;
 }
}
async function requestLink(db,action,id,email,ip,salt){
 const verify=action==='verify';
 if(!emailReady||!email)return false;
 if(!await allowed(db,'mail-ip:'+ip,10)||!await allowed(db,'mail-to:'+email,3)||!await allowed(db,'mail-all',25))return false;
 const raw=fresh(),hash=digest(action+':'+raw);
 const result=verify?
   await db.query("UPDATE gw_members SET pending_email=$1,verify_hash=$2,verify_until=now()+interval '30 minutes' WHERE id=$3 AND salt=$4 RETURNING id",[email,hash,id,salt]):
   await db.query("UPDATE gw_members SET reset_hash=$1,reset_until=now()+interval '15 minutes' WHERE id=$2 AND email=$3 AND salt=$4 RETURNING id",[hash,id,email,salt]);
 if(!result.rows.length)return false;
 const link=origin+'/?view=fieldwork#gw-'+action+'='+raw;
 const subject=verify?'복구 이메일 인증':'비밀번호 재설정';
 return mail(email,subject,id+' 님의 '+subject+' 요청입니다.\n\n'+link+'\n\n링크는 '+(verify?'30':'15')+'분간 한 번만 사용할 수 있습니다. 본인이 요청하지 않았다면 링크를 열지 마세요.');
}
async function recoveryAction(db,data,tokenHash,ip,send,fail){
 const limited=()=>fail(429,'시도 횟수가 많습니다. 10분 뒤 다시 시도하세요.');
 const invalid=()=>fail(400,'유효하지 않거나 만료된 링크입니다. 새 링크를 요청하세요.');
 const id=typeof data.id==='string'?data.id.trim().normalize('NFC').toLowerCase().slice(0,64):'';
 const link=typeof data.link==='string'&&/^[a-f0-9]{64}$/.test(data.link)?data.link:'';
 if(data.action==='verify'){
   if(!link||!await allowed(db,'verify:'+ip,20))return invalid();
   const updated=await db.query(`UPDATE gw_members SET email=pending_email,pending_email=NULL,verify_hash=NULL,verify_until=NULL,reset_hash=NULL,reset_until=NULL
    WHERE verify_hash=$1 AND verify_until>now() AND pending_email IS NOT NULL RETURNING id`,[digest('verify:'+link)]);
   return updated.rows.length?send(200,{verified:true}):invalid();
 }
 if(data.action==='requestReset'){
   if(!emailReady)return fail(503,'이메일 발송 준비 중입니다. 복구 코드를 이용하세요.');
   if(!await allowed(db,'reset-request:'+ip,12))return limited();
   const email=cleanEmail(data.email);
   const start=Date.now();
   const {rows:[found]}=await db.query('SELECT salt FROM gw_members WHERE id=$1 AND email=$2',[id,email]);
   if(found)await requestLink(db,'reset',id,email,ip,found.salt);
   await new Promise(resolve=>setTimeout(resolve,Math.max(0,1800-Date.now()-start)));
   return send(200,{requested:true});
 }
 if(data.action==='reset'){
   const pw=data.password;
   if(typeof pw!=='string'||pw.length<12||pw.length>128)return fail(400,'새 비밀번호를 12~128자로 입력하세요.');
   if(!await allowed(db,'recover-ip:'+ip,15)||(!link&&!await allowed(db,'recover-id:'+id,8)))return limited();
   const code=typeof data.code==='string'?data.code.slice(0,100):'';
   if(!link&&!/^GW[A-HJ-NP-Z2-9]{20}$/.test(code.toUpperCase().replace(/[\s-]/g,'')))return fail(400,'아이디와 복구 코드를 확인하세요.');
   const salt=fresh(),verifier=await hashPassword(pw,salt),replacement=newCode();
   const client=await db.connect();
   let owner;
   try{
     await client.query('BEGIN');
     const result=await client.query(`UPDATE gw_members SET salt=$1,verifier=$2,recovery_hash=$3,
       pending_email=NULL,verify_hash=NULL,verify_until=NULL,reset_hash=NULL,reset_until=NULL,updated_at=now()
       WHERE `+(link?'reset_hash=$4 AND reset_until>now()':'recovery_hash=$4 AND id=$5')+' RETURNING id,email',
       [salt,verifier,codeDigest(replacement),...(link?[digest('reset:'+link)]:[codeDigest(code),id])]);
     owner=result.rows[0];
     if(owner)await client.query('DELETE FROM gw_sessions WHERE owner=$1',[owner.id]);
     await client.query('COMMIT');
   }catch(err){await client.query('ROLLBACK');throw err}finally{client.release()}
   if(!owner)return link?invalid():fail(400,'아이디와 복구 코드를 확인하세요.');
   if(owner.email&&emailReady)await mail(owner.email,'비밀번호 변경 알림','비밀번호가 변경되어 모든 기기에서 로그아웃되었습니다. 본인이 변경하지 않았다면 즉시 비밀번호를 재설정하세요.');
   return send(200,{recoveryCode:replacement});
 }
 const {rows:[user]}=await db.query(`SELECT m.id,m.salt,m.verifier FROM gw_members m JOIN gw_sessions s ON s.owner=m.id
 WHERE s.token_hash=$1 AND s.expires>now() AND s.owner=$2`,[tokenHash,data.user]);
 if(!user)return fail(401,'다시 로그인해 주세요.');
 if(!await allowed(db,'recheck:'+user.id,8))return limited();
 if(typeof data.password!=='string'||data.password.length>128||!timingSafeEqual(await hashPassword(data.password,user.salt),user.verifier))
   return fail(403,'현재 비밀번호를 확인하세요.');
 if(data.action==='reissue'){
   const code=newCode();
   const result=await db.query('UPDATE gw_members SET recovery_hash=$1,reset_hash=NULL,reset_until=NULL WHERE id=$2 AND salt=$3 RETURNING id',[codeDigest(code),user.id,user.salt]);
   return result.rows.length?send(200,{recoveryCode:code}):fail(401,'다시 로그인해 주세요.');
 }
 if(data.action==='removeEmail'){
   await db.query('UPDATE gw_members SET email=NULL,pending_email=NULL,verify_hash=NULL,verify_until=NULL,reset_hash=NULL,reset_until=NULL WHERE id=$1 AND salt=$2',[user.id,user.salt]);
   return send(200,{removed:true});
 }
 if(!emailReady)return fail(503,'지금은 인증 메일을 보낼 수 없습니다. 잠시 뒤 다시 시도하세요.');
 const email=cleanEmail(data.email);
 if(!email)return fail(400,'이메일 주소를 확인하세요.');
 const sent=await requestLink(db,'verify',user.id,email,ip,user.salt);
 return sent?send(200,{sent:true}):fail(503,'인증 메일을 보낼 수 없습니다. 잠시 뒤 다시 시도하세요.');
}

async function handler(req,res){
 const send=(code,value)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify({...value,emailReady}))};
 const fail=(code,message)=>send(code,{message});
 try {
   if(req.method!=='POST'||req.headers.origin!=='https://gwcenter.vercel.app'||req.headers['content-type']?.split(';')[0]!=='application/json')return fail(403,'허용되지 않은 요청입니다.');
   if(Number(req.headers['content-length'])>4000000)return fail(413,'저장 용량 4MB를 초과했습니다.');
   let data=req.body;
   if(data===undefined){const parts=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>4000000)return fail(413,'저장 용량을 초과했습니다.');parts.push(chunk)}data=Buffer.concat(parts)}
   if(typeof data==='string'||Buffer.isBuffer(data)){
     try{data=JSON.parse(data.toString())}catch{return fail(400,'입력 오류입니다.')}
   }
   if(!data||!['login','register','logout','me','save','delete','reissue','verify','requestReset','reset','addEmail','removeEmail'].includes(data.action))return fail(400,'잘못된 요청입니다.');
   if(data.action!=='save')await refreshMail();
   const token=req.headers.cookie?.match(/(?:^|;\s*)__Host-gwSession=([0-9a-f]{64})(?:;|$)/)?.[1];
   const tokenHash=digest(token||'');
   const cookie=(val,seconds)=>res.setHeader('Set-Cookie','__Host-gwSession='+val+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+seconds);
   if(data.action==='me'&&!token)return send(200,{user:null,emailReady});
   const db=await ready();
   const ip=String(req.headers['x-vercel-forwarded-for']||req.headers['x-forwarded-for']||req.socket.remoteAddress).split(',')[0].trim();
   if(['reissue','verify','requestReset','reset','addEmail','removeEmail'].includes(data.action))
     return await recoveryAction(db,data,tokenHash,ip,send,fail);
   const show=async id=>{
     const {rows}=await db.query('SELECT id AS username,sites,revision,email,recovery_hash IS NOT NULL AS has_code FROM gw_members WHERE id=$1',[id]);
     return rows.length?{user:rows[0].username,sites:rows[0].sites,revision:rows[0].revision,emailHint:maskEmail(rows[0].email),hasCode:rows[0].has_code}:{user:null};
   };
   const expire=async()=>{if(token)await db.query('DELETE FROM gw_sessions WHERE token_hash=$1',[tokenHash])};
   if(data.action==='logout'){await expire();cookie('',0);return send(200,{user:null,emailReady})}
   if(data.action==='me'||data.action==='save'||data.action==='delete'){
     const {rows}=await db.query('SELECT owner FROM gw_sessions WHERE token_hash=$1 AND expires>now()',[tokenHash]);
     const current=rows[0]?.owner;
     if(data.action==='me')return send(200,current?await show(current):{user:null});
     if(!current||current!==data.user)return fail(401,'로그인이 변경되었거나 만료되었습니다. 다시 로그인하세요.');
     if(data.action==='delete'){
       if(typeof data.password!=='string'||data.password.length>128||!await allowed(db,'close:'+current,5))return fail(403,'계정 정보를 확인하세요.');
       const {rows:[row]}=await db.query('SELECT salt,verifier FROM gw_members WHERE id=$1',[current]);
       if(!timingSafeEqual(await hashPassword(data.password,row.salt),row.verifier))return fail(403,'비밀번호를 확인하세요.');
       await db.query('DELETE FROM gw_members WHERE id=$1 AND salt=$2',[current,row.salt]);cookie('',0);return send(200,{user:null,emailReady});
     }
     if(!Number.isSafeInteger(data.revision)||!validSites(data.sites))return fail(400,'저장할 지점 정보를 확인하세요.');
     const sites=JSON.stringify(data.sites);
     if(Buffer.byteLength(sites)>3900000)return fail(413,'저장 용량을 초과했습니다. 지점 수를 줄여 주세요.');
     const result=await db.query(`UPDATE gw_members SET sites=$1::jsonb,revision=revision+1,updated_at=now()
      WHERE id=$2 AND revision=$3 AND EXISTS(SELECT 1 FROM gw_sessions WHERE token_hash=$4 AND owner=$2 AND expires>now()) RETURNING revision`,[sites,current,data.revision,tokenHash]);
     if(!result.rows.length)return fail(409,'다른 기기에서 자료가 변경됐습니다. 입력 내용을 복사한 뒤 새로고침하세요.');
     return send(200,{revision:result.rows[0].revision});
   }
   const id=typeof data.id==='string'?data.id.trim().normalize('NFC').toLowerCase():'';
   if(!/^[a-z0-9가-힣_-]{3,32}$/.test(id)||typeof data.password!=='string'||data.password.length<12||data.password.length>128)
     return fail(400,'아이디는 한글·영문·숫자·밑줄·하이픈 3~32자, 비밀번호는 12~128자로 입력하세요.');

   if(!await allowed(db,data.action+':'+ip,data.action==='register'?6:40)||!await allowed(db,'attempt:'+id,12))
     return fail(429,'시도 횟수가 많습니다. 10분 뒤 다시 시도하세요.');
   await db.query('DELETE FROM gw_limits WHERE expires<=now()');
   await db.query('DELETE FROM gw_sessions WHERE expires<=now()');
   await db.query('UPDATE gw_members SET pending_email=NULL,verify_hash=NULL,verify_until=NULL WHERE verify_until<=now()');
   let recoveryCode,loginSalt,mailSent;
   if(data.action==='register'){
     const email=cleanEmail(data.email);
     if(data.email&&!email)return fail(400,'이메일 주소를 확인하세요.');
     if(email&&!emailReady)return fail(503,'현재 메일을 보낼 수 없습니다. 이메일을 비우면 가입할 수 있습니다.');
     recoveryCode=newCode();
     loginSalt=fresh();
     const verifier=await hashPassword(data.password,loginSalt);
     const result=await db.query('INSERT INTO gw_members(id,salt,verifier,recovery_hash) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id',[id,loginSalt,verifier,codeDigest(recoveryCode)]);
     if(!result.rows.length)return fail(409,'사용할 수 없는 아이디입니다.');
     if(email)mailSent=await requestLink(db,'verify',id,email,ip,loginSalt).catch(()=>false);
   }else{
     const {rows:[row]}=await db.query('SELECT salt,verifier FROM gw_members WHERE id=$1',[id]);
     const attempt=await hashPassword(data.password,row?.salt||dummy);
     if(!row||!timingSafeEqual(attempt,row.verifier))return fail(401,'아이디 또는 비밀번호를 확인하세요.');
     loginSalt=row.salt;
   }
   await expire();
   const session=fresh();
   const added=await db.query(`INSERT INTO gw_sessions(token_hash,owner,expires)
     SELECT $1,id,now()+interval '12 hours' FROM gw_members WHERE id=$2 AND salt=$3 FOR SHARE RETURNING owner`,[digest(session),id,loginSalt]);
   if(!added.rows.length)return fail(401,'다시 로그인해 주세요.');
   const state=await show(id);
   cookie(session,ttl);return send(200,{...state,recoveryCode,mailSent});
 }catch(error){
   console.error('Account service error',String(error.code||error.name).slice(0,30));
   return fail(503,'계정 서버에 연결할 수 없습니다. 잠시 뒤 다시 시도하세요.');
 }
}
module.exports=handler;
