// Saf karar fonksiyonları (Firebase'e bağlı değil, ayrıca test edilebilir)
export const TZ='Europe/Istanbul';
export const WATER_HOURS=[10,13,16,19];          // su hatırlatma saatleri (Türkiye saati)
export const HOUR=3600e3;

export function trParts(ms){
  const f=new Intl.DateTimeFormat('en-CA',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23',weekday:'short'});
  const o=Object.fromEntries(f.formatToParts(new Date(ms)).map(p=>[p.type,p.value]));
  return {date:`${o.year}-${o.month}-${o.day}`,hour:+o.hour,minute:+o.minute,wd:['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].indexOf(o.weekday)+1};
}

// Randevu: 24 saat ve 1 saat önce hatırlatma. appt: {status, atMs, r24, r1}
export function apptAction(a,now){
  if(a.status!=='ok')return null;
  const d=a.atMs-now;
  if(d<=0)return null;
  if(d<=HOUR&&!a.r1)return {kind:'r1',flags:{r1:true,r24:true}};
  if(d<=24*HOUR&&d>2*HOUR&&!a.r24)return {kind:'r24',flags:{r24:true}};
  return null;
}

// Su hatırlatma: sadece saat başındaki ilk 40 dakikada, o saat için bir kez
export function waterAction(c,now,todayMl){
  const t=trParts(now);
  if(!WATER_HOURS.includes(t.hour)||t.minute>=40)return null;
  const slot=`${t.date}-${t.hour}`;
  if(c.wslot===slot)return null;
  const goal=+c.water||0;
  if(!(goal>0))return {skip:true,slot};
  if(todayMl>=goal)return {skip:true,slot};
  if(c.lastWater&&now-c.lastWater<HOUR)return {skip:true,slot};
  return {slot,ml:todayMl,goal};
}

// Danışandan gelen okunmamış mesajlar (diyetisyene bildirim). msgs: [{from,ts}]
export function newClientMsgs(msgs,unread,pushTs){
  if(!(unread>0))return [];
  return msgs.filter(m=>m.from==='c'&&m.ts>(pushTs||0)).sort((a,b)=>a.ts-b.ts).slice(-unread);
}

// Tartı günü: diyetisyenin seçtiği gün (1=Pzt..7=Paz), sabah 09:00-09:59 arasında bir kez
export const WEIGH_HOUR=9;
export function weighAction(c,now){
  const d=+c.tday||0;if(!d)return null;
  const t=trParts(now);
  if(t.wd!==d||t.hour!==WEIGH_HOUR)return null;
  if(c.tslot===t.date)return null;
  return {slot:t.date};
}
