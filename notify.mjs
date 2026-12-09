import admin from 'firebase-admin';
import {trParts,apptAction,waterAction,newClientMsgs,TZ} from './logic.mjs';

const sa=JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
admin.initializeApp({credential:admin.credential.cert(sa)});
const db=admin.firestore(),fm=admin.messaging();
const now=Date.now(),URL_='./';
let sent=0;

async function send(tokenDocs,title,body,tag){
  for(const t of tokenDocs){
    try{
      await fm.send({token:t.id,data:{title,body,tag:tag||'',url:URL_},webpush:{headers:{Urgency:'high',TTL:'86400'}}});
      sent++;
    }catch(e){
      const c=e.code||'';
      if(c.includes('registration-token-not-registered')||c.includes('invalid-argument')||c.includes('invalid-registration')){await t.ref.delete().catch(()=>{})}
      else console.error('gönderilemedi',c);
    }
  }
}
const tokensOf=async ref=>(await ref.collection('tokens').get()).docs;

async function adminTokens(){
  const out=[];
  for(const a of (await db.collection('admins').get()).docs)out.push(...await tokensOf(a.ref));
  return out;
}

const clients=(await db.collection('clients').get()).docs;
const byId=Object.fromEntries(clients.map(d=>[d.id,{id:d.id,ref:d.ref,...d.data()}]));
let admTok=null;const getAdm=async()=>admTok??=await adminTokens();

// 1) Diyetisyenin danışana yazdığı bildirimler (yeni mesaj, yeni program, randevu durumu)
for(const c of Object.values(byId)){
  const q=await c.ref.collection('notes').where('ts','>',now-6*3600e3).get();
  const fresh=q.docs.filter(d=>!d.data().pushed);
  if(!fresh.length)continue;
  const tk=await tokensOf(c.ref);
  for(const d of fresh){
    const text=d.data().text||'Yeni bildiriminiz var.';
    if(tk.length)await send(tk,'Turuncu Diyet',text,text);
    await d.ref.update({pushed:true});
  }
}

// 2) Danışandan gelen mesajlar → diyetisyene
for(const c of Object.values(byId)){
  if(!(c.unread>0))continue;
  const ms=(await c.ref.collection('msgs').orderBy('ts','desc').limit(10).get()).docs.map(d=>d.data());
  const fresh=newClientMsgs(ms,c.unread,c.pushTs);
  if(!fresh.length)continue;
  const text=`${c.name} yeni mesaj gönderdi.`;
  await send(await getAdm(),'Turuncu Diyet',text,text);
  await c.ref.update({pushTs:fresh[fresh.length-1].ts});
}

// 3) Randevular: yeni talep → diyetisyene; 24 saat / 1 saat önce → danışana
const today=trParts(now).date;
const appts=(await db.collection('appts').where('date','>=',today).get()).docs;
for(const d of appts){
  const a=d.data(),c=byId[a.cid];
  if(!c)continue;
  const hhmm=a.time,date=a.date;
  if(a.status==='pending'&&!a.adminNotified){
    const text=`${c.name} randevu talep etti (${date.split('-').reverse().join('.')} ${hhmm}).`;
    await send(await getAdm(),'Turuncu Diyet',text,text);
    await d.ref.update({adminNotified:true});
    continue;
  }
  const atMs=a.at?.toMillis?.()??0;
  const act=apptAction({status:a.status,atMs,r24:a.r24,r1:a.r1},now);
  if(!act)continue;
  const text=act.kind==='r1'?`Randevunuza 1 saat kaldı (saat ${hhmm}).`:`Yarın saat ${hhmm} randevunuz var.`;
  await send(await tokensOf(c.ref),'Turuncu Diyet',text,'appt-'+d.id+'-'+act.kind);
  await d.ref.update(act.flags);
}

// 4) Su hatırlatma (10:00, 13:00, 16:00, 19:00)
for(const c of Object.values(byId)){
  const probe=waterAction(c,now,0);
  if(!probe)continue;
  if(probe.skip){await c.ref.update({wslot:probe.slot}).catch(()=>{});continue}
  const w=await c.ref.collection('wl').doc(trParts(now).date).get();
  const ml=w.exists?(w.data().ml||0):0;
  const act=waterAction(c,now,ml);
  if(!act)continue;
  await c.ref.update({wslot:act.slot});
  if(act.skip)continue;
  const tk=await tokensOf(c.ref);
  if(tk.length)await send(tk,'Turuncu Diyet',`💧 Su içme vakti! Bugün ${act.ml} / ${act.goal} ml.`,'water');
}
console.log(`tamam, gönderilen: ${sent}`);
