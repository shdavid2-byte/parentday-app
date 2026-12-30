import { useState, useEffect, useRef } from "react";
import { initializeApp } from "firebase/app";
import { getDatabase, ref, set, get, remove, onValue, runTransaction } from "firebase/database";

const firebaseConfig = {
  apiKey: "AIzaSyBZR0f8bcFuiN-IGkPto0p67GXqCU70g0Q",
  authDomain: "parentday-27fc4.firebaseapp.com",
  databaseURL: "https://parentday-27fc4-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "parentday-27fc4",
  storageBucket: "parentday-27fc4.firebasestorage.app",
  messagingSenderId: "705530887879",
  appId: "1:705530887879:web:5eeccba1e045e3cda408e2"
};
const _app = initializeApp(firebaseConfig);
const _db = getDatabase(_app);

const C = {
  bg:"#F3F6FE", card:"#FFFFFF", primary:"#1B2A78", accent:"#3B7DEB",
  warm:"#FF7043", muted:"#5B6486", danger:"#E53935", border:"#D3DAF0",
  text:"#151B3B", light:"#E4EAFB", purple:"#7C4DFF",
  arrived:"#DDF7E8", arrivedB:"#16A97A",
  cancelled:"#FFE3E3", cancelledB:"#E53935",
  noshow:"#FFEFD6", noshowB:"#FF7043",
  changed:"#E6E9FF", changedB:"#4C5FE0",
  gold:"#F2A100",
};
const GRAD="linear-gradient(135deg,#17205E 0%,#2F5FD0 100%)";

const pad = n => String(n).padStart(2,"0");
const toMin = t => { const [h,m]=t.split(":").map(Number); return h*60+m; };
const fromMin = m => `${pad(Math.floor(m/60))}:${pad(m%60)}`;
const uid = () => Math.random().toString(36).slice(2,9);

const genSlots = (start,end,dur) => {
  const slots=[]; let cur=toMin(start), e=toMin(end);
  while(cur+dur<=e){
    slots.push({id:uid(),start:fromMin(cur),end:fromMin(cur+dur),type:"free",booking:null,status:null,note:""});
    cur+=dur;
  }
  return slots;
};

const fmtDate = d => {
  if(!d) return "";
  const days=["ראשון","שני","שלישי","רביעי","חמישי","שישי","שבת"];
  const months=["ינואר","פברואר","מרץ","אפריל","מאי","יוני","יולי","אוגוסט","ספטמבר","אוקטובר","נובמבר","דצמבר"];
  const dt=new Date(d+"T12:00:00");
  return `יום ${days[dt.getDay()]}, ${dt.getDate()} ב${months[dt.getMonth()]} ${dt.getFullYear()}`;
};

const defaultInvite = (teacherName, subject, date, duration, link) =>
`*אסיפת הורים | מחצית ב' 📅*

שלום רב,

הגיע הזמן לשבת יחד! 🌱
אני מזמינ/ה אותך לפגישה אישית עם ילדך ואיתי — שיחה חמה ומשמעותית על ההתקדמות, החוזקות, והצעדים הבאים.

📆 *תאריך:* ${fmtDate(date)}
👤 *מורה:* ${teacherName}${subject?" ("+subject+")":""}
⏱ *משך הפגישה:* ${duration} דקות

הפגישה חשובה לקידום ילדך — ונעשה אותה יחד 💚

להרשמה לחצ/י כאן:
${link}`;

const reminderRegistered = (teacherName, subject, date, slot) =>
`*תזכורת — אסיפת הורים מחר 📅*

שלום, רצינו להזכיר לך שמחר, ${fmtDate(date)}, יש לך שיחה עם ${teacherName}${subject?" ("+subject+")":""}.
🕐 *שעה:* ${slot.start}–${slot.end}
נשמח לראותך! 😊`;

const reminderUnregistered = (teacherName, subject, date, link, studentName) =>
`*תזכורת הרשמה — אסיפת הורים 📅*

שלום, שמנו לב שטרם נרשמת לשיחת הורים עם ${teacherName}${subject?" ("+subject+")":""} בנוגע ל${studentName}.
📆 *תאריך:* ${fmtDate(date)}

עדיין יש שעות פנויות — להרשמה:
${link}

נשמח לראותך! 💚`;

// ── DATA LAYER (Firebase) ─────────────────────────────────────────────────────
// session:SID          -> public: details + slots {id,start,end,type,taken}   (parents read this)
// book:SID:SLOTID      -> a booking {booking,status,note}                      (teacher reads this)
// private:SID:KEY      -> {students:[...]}  KEY is secret and lives only in the teacher's admin link
const arr = x => Array.isArray(x) ? x.filter(Boolean) : Object.values(x||{});
const codeHash = async (hid,c) => { const buf=await crypto.subtle.digest("SHA-256",new TextEncoder().encode("pdc:"+hid+":"+String(c||"").trim())); return Array.from(new Uint8Array(buf)).map(b=>b.toString(16).padStart(2,"0")).join("").slice(0,24); };
const kidHash = async (name,cls) => { const k=nameKey(name), c=normClass(cls); if(!k||!c) return null; const buf=await crypto.subtle.digest("SHA-256",new TextEncoder().encode("pdk1:"+k+"|"+c)); return Array.from(new Uint8Array(buf)).map(b=>b.toString(16).padStart(2,"0")).join("").slice(0,24); };
const inviteHashes = async students => { const out=[]; for(const st of (students||[]).filter(x=>x.inv!==false)){ for(const ph of studentPhones(st)){ const h=await phoneHash(ph); if(h) out.push(h); } const kh=await kidHash(st.name,st.class); if(kh) out.push(kh); } return [...new Set(out)]; };
const secretKey = () => Array.from(crypto.getRandomValues(new Uint8Array(12))).map(b=>b.toString(36).padStart(2,"0")).join("").slice(0,20);
const normPhone = p => { let d=String(p||"").replace(/\D/g,""); if(d.startsWith("972")) d="0"+d.slice(3); if(d.length===9&&!d.startsWith("0")) d="0"+d; return d; };
const phoneHash = async p => { const n=normPhone(p); if(n.length<9) return null; const buf=await crypto.subtle.digest("SHA-256",new TextEncoder().encode("pd1:"+n)); return Array.from(new Uint8Array(buf)).map(b=>b.toString(16).padStart(2,"0")).join("").slice(0,24); };
const nameKey = x => String(x||"").toLowerCase().replace(/[׳'"״`]/g,"").replace(/[^\p{L}\p{N} ]/gu," ").split(/\s+/).filter(Boolean).sort().join(" ");
// does this student already have a booking? by phone OR by (forgiving) name
const kidBooked = (st,slots) => slots.some(sl=>sl.booking&&(nameKey(sl.booking.childName)===nameKey(st.name)||studentPhones(st).some(p=>normPhone(p)&&normPhone(p)===normPhone(sl.booking.phone))));
const toIntl = p => { const n=normPhone(p); return n?"972"+n.slice(1):""; };
const normClass = x => String(x||"").replace(/[\s'׳"״\-]/g,"");
const classMatch = (tClasses,cls) => { const c=normClass(cls); return arr(tClasses).some(t=>{ const x=normClass(t); return x==="*"||x==="הכל"||x==="הכול"||x===c||(!!x&&!/\d$/.test(x)&&c.startsWith(x)); }); };
const splitPhones = v => String(v==null?"":v).split(/[\/,;\n]+/).map(x=>normPhone(x)).filter(x=>x.length>=9&&x.length<=10);
const studentPhones = st => st.phones||(st.phone?[st.phone]:[]);
// Reads the school "דוח אלפון" export (or a simple "name, phone, class" list) into students
function parseRosterRows(rows){
  const cell=c=>String(c==null?"":c).trim();
  const hi=rows.findIndex(r=>r.some(c=>cell(c)==="שם מלא")&&r.some(c=>cell(c)==="כיתה"));
  const hf=rows.findIndex(r=>r.some(c=>/^שם\s*פרטי$/.test(cell(c)))&&r.some(c=>/^שם\s*משפחה$/.test(cell(c)))&&r.some(c=>cell(c)==="כיתה"));
  if(hi<0&&hf>=0){
    const H=rows[hf].map(cell); const iF=H.findIndex(h=>/^שם\s*פרטי$/.test(h)), iL=H.findIndex(h=>/^שם\s*משפחה$/.test(h)), iCls=H.indexOf("כיתה");
    const pcols=H.map((h,i)=>/טלפון|נייד/.test(h)?i:-1).filter(i=>i>=0);
    return rows.slice(hf+1).map((r,k)=>{ const name=(cell(r[iF])+" "+cell(r[iL])).trim(); if(!name) return null;
      return {id:"r"+k,name,class:cell(r[iCls]),phones:[...new Set(pcols.flatMap(i=>splitPhones(r[i])))],parent:""}; }).filter(Boolean);
  }
  if(hi>=0){
    const H=rows[hi].map(cell);
    const iName=H.indexOf("שם מלא"), iCls=H.indexOf("כיתה"), iFirst=H.indexOf("שם פרטי הורה 1");
    const pcols=H.map((h,i)=>/טלפון/.test(h)&&/הורה/.test(h)?i:-1).filter(i=>i>=0).sort((a,b)=>(/נייד/.test(H[b])?1:0)-(/נייד/.test(H[a])?1:0));
    return rows.slice(hi+1).map((r,k)=>{
      const name=cell(r[iName]); if(!name) return null;
      return {id:"r"+k,name,class:cell(r[iCls]),phones:[...new Set(pcols.flatMap(i=>splitPhones(r[i])))],parent:iFirst>=0?cell(r[iFirst]):""};
    }).filter(Boolean);
  }
  return rows.map((r,k)=>{
    const t=r.map(cell).filter(Boolean); if(!t.length) return null;
    const phones=[...new Set(t.flatMap(x=>/\d{9}/.test(x.replace(/\D/g,""))&&x.replace(/\D/g,"").length>=9?splitPhones(x):[]))];
    const rest=t.slice(1).filter(x=>!(x.replace(/\D/g,"").length>=9));
    return {id:"r"+k,name:t[0],class:rest[0]||"",phones,parent:""};
  }).filter(Boolean);
}
// Staff list: from a file/sheet with headers (שם, תפקיד, מקצוע, כיתות) or from text lines "שם, מקצוע, כיתות"
function parseStaffRows(rows){
  const cell=c=>String(c==null?"":c).trim();
  const clsOf=t=>{ const x=cell(t); return /כל/.test(x)?["*"]:x.split(/[\s,;،]+/).filter(Boolean); };
  const mk=(name,role,subject,classes,phone)=>{
    const home=/מחנ/.test(role)||/מחנ/.test(subject);
    const sub=subject&&!/^מחנ/.test(subject)?subject:"";
    const cl=classes.length?classes:["*"];
    return {name,role:home?"homeroom":"subject",subject:sub||(home?("מחנך/ת "+cl.filter(c=>c!=="*").join(", ")).trim():""),classes:cl,phone:phone||""};
  };
  const hi=rows.findIndex(r=>r.some(c=>/^שם/.test(cell(c)))&&r.some(c=>/כיתה|כיתות|שכבה/.test(cell(c))));
  if(hi>=0){
    const H=rows[hi].map(cell);
    const iF=H.findIndex(h=>/^שם\s*פרטי/.test(h)), iL=H.findIndex(h=>/^שם\s*(משפחה|family)/.test(h)); const iN=iF>=0?iF:H.findIndex(h=>/^שם/.test(h)), iR=H.findIndex(h=>/תפקיד|סוג/.test(h)), iS=H.findIndex(h=>/מקצוע/.test(h)), iC=H.findIndex(h=>/כיתה|כיתות|שכבה/.test(h)), iP=H.findIndex(h=>/טלפון|נייד|פלאפון|סלולר/.test(h));
    return rows.slice(hi+1).map(r=>{ const name=(cell(r[iN])+(iF>=0&&iL>=0?" "+cell(r[iL]):"")).trim(); if(!name) return null; return mk(name,iR>=0?cell(r[iR]):"",iS>=0?cell(r[iS]):"",iC>=0?clsOf(r[iC]):[],iP>=0?cell(r[iP]):""); }).filter(Boolean);
  }
  return rows.map(r=>{ const t0=r.map(cell); if(!t0[0]) return null;
    const pi=t0.findIndex((x,i)=>i>0&&x.replace(/\D/g,"").length>=9); const phone=pi>=0?t0[pi]:""; const t=t0.filter((_,i)=>i!==pi);
    return mk(t[0],"",t[1]||"",clsOf(t.slice(2).join(" ")),phone); }).filter(Boolean);
}
const PLACEHOLDER = {parentName:"נרשם/ה",phone:"",childName:""};

const splitSession = d => ({
  pub:{teacherName:d.teacherName,subject:d.subject||"",date:d.date,startTime:d.startTime,endTime:d.endTime,duration:d.duration,sid:d.sid,...(d.hid?{hid:d.hid}:{}),
    slots:d.slots.map(s=>({id:s.id,start:s.start,end:s.end,type:s.type==="break"?"break":"free",taken:!!s.booking}))},
  books:Object.fromEntries(d.slots.filter(s=>s.booking).map(s=>[s.id,{booking:s.booking,status:s.status||null,note:s.note||""}])),
});

const mergeSession = (pub,books,students) => ({
  ...pub,
  slots:arr(pub.slots).map(s=>{
    const b=books?.[s.id];
    return s.taken
      ? {id:s.id,start:s.start,end:s.end,type:"booked",booking:b?.booking||PLACEHOLDER,status:b?.status||null,note:b?.note||""}
      : {id:s.id,start:s.start,end:s.end,type:s.type==="break"?"break":"free",booking:null,status:null,note:""};
  }),
  students:arr(students),
});

const db = {
  async createSession(d,key){
    const {pub}=splitSession(d);
    await set(ref(_db,`session:${d.sid}`),pub);
    await set(ref(_db,`private:${d.sid}:${key}`),{students:d.students||[],...(d.jk?{jk:d.jk}:{})});
  },
  async createHub(h,key){
    await set(ref(_db,`hub:${h.hid}`),{name:h.name,date:h.date,startTime:h.startTime,endTime:h.endTime,duration:h.duration});
    await set(ref(_db,`hubprivate:${h.hid}:${key}`),{created:new Date().toISOString()});
  },
  async joinHub(hid,d,classes,role){
    const hashes=await inviteHashes(d.students);
    await set(ref(_db,`invite:${d.sid}/h`),hashes.length?hashes:["-"]);
    await set(ref(_db,`hub:${hid}/teachers/${d.sid}`),{name:d.teacherName,subject:d.subject||"",role:role||"subject",classes:classes&&classes.length?classes:["*"]});
  },
  // new students added by the manager after this teacher joined: pull those of the teacher's classes into her list
  async syncFromHub(hid,jk,sid,current){
    const [tn,sn]=await Promise.all([get(ref(_db,`hub:${hid}/teachers/${sid}`)),get(ref(_db,`private:${hid}:J:${jk}`))]);
    if(!tn.exists()||!sn.exists()) return null;
    const t=tn.val(), all=arr(sn.val().students);
    const key=x=>String(x.name||"").trim().toLowerCase()+"|"+normClass(x.class);
    const have=new Set(current.map(key));
    const add=all.filter(st=>classMatch(t.classes,st.class)&&!have.has(key(st))).map(st=>({id:st.id,name:st.name,class:st.class||"",phone:(st.phones||[])[0]||"",phones:st.phones||[],inv:t.role==="homeroom"}));
    return add.length?[...current,...add]:null;
  },
  // lets a staff member who logs in again (phone + code) get back to her own board
  async saveTeacherKey(hid,jk,staffId,sid,key){ await set(ref(_db,`private:${hid}:J:${jk}/tk/${staffId}`),{sid,key}); },
  async getTeacherKey(hid,jk,staffId){ try{ const s=await get(ref(_db,`private:${hid}:J:${jk}/tk/${staffId}`)); return s.exists()?s.val():null; }catch(e){ return null; } },
  async getHubTeachers(hid){ const s=await get(ref(_db,`hub:${hid}/teachers`)); return s.exists()?Object.entries(s.val()).map(([sid,t])=>({sid,...t})):[]; },
  // a teacher (e.g. homeroom) recommends that this student's parents also meet other teachers
  async recommend(targets,st,by){
    const hs=await inviteHashes([{...st,inv:true}]);
    for(const sid of targets){
      const cur=await get(ref(_db,`invite:${sid}/rh`)); const old=cur.exists()?arr(cur.val()):[];
      await set(ref(_db,`invite:${sid}/rh`),[...new Set([...old,...hs])]);
      await set(ref(_db,`invite:${sid}/recs/${st.id}`),{name:st.name,class:st.class||"",by});
    }
  },
  async setInvite(sid,students){
    const hashes=await inviteHashes(students);
    await set(ref(_db,`invite:${sid}/h`),hashes.length?hashes:["-"]);
  },
  async setDelay(sid,min){
    if(min>0) await set(ref(_db,`session:${sid}/delay`),{min,at:Date.now()});
    else await remove(ref(_db,`session:${sid}/delay`));
  },
  async saveHubRoster(hid,key,students,jkey){
    const roster={};
    for(const st of students){ const c=normClass(st.class); if(!c) continue;
      for(const ph of st.phones||[]){ const h=await phoneHash(ph); if(!h) continue; const cs=new Set((roster[h]||"").split(",").filter(Boolean)); cs.add(c); roster[h]=[...cs].join(","); } }
    const classes=[...new Set(students.map(x=>normClass(x.class)).filter(Boolean))].sort();
    let jk=jkey; if(!jk){ jk=secretKey(); await set(ref(_db,`hubprivate:${hid}:${key}/jkey`),jk); }
    // copy for the staff (read with the join-link secret) so every teacher gets the students of his own classes automatically
    await set(ref(_db,`private:${hid}:J:${jk}/students`),students.map(x=>({id:x.id,name:x.name,class:x.class||"",phones:(x.phones||[]).slice(0,4)})));
    await set(ref(_db,`hubprivate:${hid}:${key}/students`),students);
    if(Object.keys(roster).length) await set(ref(_db,`hub:${hid}/roster`),roster); else await remove(ref(_db,`hub:${hid}/roster`));
    if(classes.length) await set(ref(_db,`hub:${hid}/classes`),classes); else await remove(ref(_db,`hub:${hid}/classes`));
  },
  async addStaff(hid,list){ await Promise.all(list.map(async t=>{ const ph=await phoneHash(t.phone); const o={name:t.name,role:t.role||"subject",subject:t.subject||"",classes:t.classes.length?t.classes:["*"]}; if(ph) o.ph=ph; return set(ref(_db,`hub:${hid}/staff/${uid()}${uid()}`),o); })); },
  async setCode(hid,key,code){ await set(ref(_db,`hubprivate:${hid}:${key}/code`),String(code)); await set(ref(_db,`hub:${hid}/codeHash`),await codeHash(hid,code)); },
  // everything about every teacher's day (slots + bookings + statuses) for the manager's report
  async fullReport(teachers){
    return await Promise.all(teachers.map(async t=>{
      const ps=await get(ref(_db,`session:${t.sid}`)); const slots=ps.exists()?arr(ps.val().slots):[];
      const full=await Promise.all(slots.map(async sl=>{
        if(!sl.taken) return {...sl,booking:null,status:null,note:""};
        const b=await get(ref(_db,`book:${t.sid}:${sl.id}`)); const v=b.exists()?b.val():{};
        return {...sl,booking:v.booking||null,status:v.status||null,note:v.note||""};
      }));
      return {t,slots:full};
    }));
  },
  async ensureJkey(hid,key){ await set(ref(_db,`hubprivate:${hid}:${key}/jkey`),secretKey()); },
  async removeStaff(hid,id){ await remove(ref(_db,`hub:${hid}/staff/${id}`)); },
  async claimStaff(hid,id,sid){ const r=await runTransaction(ref(_db,`hub:${hid}/staff/${id}/sid`),c=>c?undefined:sid); return r.committed; },
  // every booking of every teacher in the hub (used for "my appointments" and for finding who did not register)
  async scanBookings(teachers){
    const out=[];
    await Promise.all(teachers.map(async t=>{
      const ps=await get(ref(_db,`session:${t.sid}`)); if(!ps.exists()) return;
      await Promise.all(arr(ps.val().slots).map(async sl=>{
        if(!sl.taken) return;
        const b=await get(ref(_db,`book:${t.sid}:${sl.id}`)); const bk=b.exists()?b.val().booking:null;
        if(bk) out.push({sid:t.sid,teacher:t.name,subject:t.subject,slotId:sl.id,start:sl.start,end:sl.end,booking:bk,status:b.val().status||null,note:b.val().note||""});
      }));
    }));
    return out;
  },
  async cancelMine(sid,slotId){
    const ps=await get(ref(_db,`session:${sid}`)); if(!ps.exists()) return;
    const sl=arr(ps.val().slots); const idx=sl.findIndex(x=>x.id===slotId); if(idx<0) return;
    const bm=await get(ref(_db,`book:${sid}:${slotId}`)); const conts=bm.exists()?arr(bm.val().booking&&bm.val().booking.conts):[];
    await remove(ref(_db,`book:${sid}:${slotId}`));
    await set(ref(_db,`session:${sid}/slots/${idx}/taken`),false);
    for(const cid of conts){ const ci=sl.findIndex(x=>x.id===cid); if(ci>=0){ await remove(ref(_db,`book:${sid}:${cid}`)); await set(ref(_db,`session:${sid}/slots/${ci}/taken`),false); } }
  },
  async isInvited(sid,hashes){
    try{ const s=await get(ref(_db,`invite:${sid}`)); const hs=[].concat(hashes).filter(Boolean); return s.exists()&&hs.some(h=>arr(s.val().h).includes(h)||arr(s.val().rh).includes(h)); }catch(e){ return false; }
  },
  // Teacher saves: writes only what changed compared with what she sees, so parents' bookings are never overwritten.
  async saveChanges(sid,key,oldD,newD){
    const o=splitSession(oldD), n=splitSession(newD), jobs=[];
    n.pub.slots.forEach((sl,i)=>{ if(JSON.stringify(sl)!==JSON.stringify(o.pub.slots[i])) jobs.push(set(ref(_db,`session:${sid}/slots/${i}`),sl)); });
    const ids=new Set([...Object.keys(o.books),...Object.keys(n.books)]);
    ids.forEach(id=>{
      const a=o.books[id], b=n.books[id];
      if(JSON.stringify(a)===JSON.stringify(b)) return;
      jobs.push(b?set(ref(_db,`book:${sid}:${id}`),b):remove(ref(_db,`book:${sid}:${id}`)));
    });
    if(JSON.stringify(newD.students||[])!==JSON.stringify(oldD.students||[])) jobs.push(set(ref(_db,`private:${sid}:${key}/students`),newD.students||[]));
    await Promise.all(jobs);
  },
  async extendDay(sid,newEnd){ await set(ref(_db,`session:${sid}/endTime`),newEnd); },
  async renameTeacher(sid,hid,name,subject){
    await set(ref(_db,`session:${sid}/teacherName`),name); await set(ref(_db,`session:${sid}/subject`),subject||"");
    if(hid){ await set(ref(_db,`hub:${hid}/teachers/${sid}/name`),name); await set(ref(_db,`hub:${hid}/teachers/${sid}/subject`),subject||""); }
  },
  // Parent books: atomic claim of the slot. Only one parent can win.
  async book(sid,pub,slotId,booking){
    const idx=arr(pub.slots).findIndex(s=>s.id===slotId);
    if(idx<0) return "gone";
    const r=await runTransaction(ref(_db,`session:${sid}/slots/${idx}/taken`),cur=>cur===true?undefined:true);
    if(!r.committed) return "taken";
    try{ await set(ref(_db,`book:${sid}:${slotId}`),{booking,status:null,note:""}); return "ok"; }
    catch(e){ try{await set(ref(_db,`session:${sid}/slots/${idx}/taken`),false);}catch(_){} throw e; }
  },
};

// Live subscription. Parents: only the public node. Teacher (key given): also bookings + roster.
function useLive(sid,key){
  const [pub,setPub]=useState(undefined);   // undefined = loading, null = not found
  const [err,setErr]=useState(null);
  const [books,setBooks]=useState({});
  const [priv,setPriv]=useState(undefined);
  useEffect(()=>onValue(ref(_db,`session:${sid}`),s=>setPub(s.exists()?s.val():null),e=>{console.error(e);setErr(e.message||"error");}),[sid]);
  useEffect(()=>{ if(!key) return; return onValue(ref(_db,`private:${sid}:${key}`),s=>setPriv(s.exists()?s.val():null),e=>{console.error(e);setErr(e.message||"error");}); },[sid,key]);
  const ids=key&&pub?arr(pub.slots).map(s=>s.id).join(","):"";
  useEffect(()=>{
    if(!ids) return;
    const un=ids.split(",").map(id=>onValue(ref(_db,`book:${sid}:${id}`),s=>setBooks(b=>({...b,[id]:s.exists()?s.val():null})),e=>setErr(e.message||"error")));
    return ()=>un.forEach(u=>u());
  },[sid,ids]);
  let data=null;
  if(pub) data=mergeSession(pub,books,priv?.students);
  if(data&&priv?.jk) data={...data,jk:priv.jk};
  const ready = pub===null || (pub!==undefined && (!key || priv!==undefined));
  const valid = pub && (!key || priv!==null);   // wrong key => priv null => treated as not found
  return {data:valid?data:null,pub,loading:!ready&&!err,notfound:ready&&!valid,err};
}

const parseStudents = (text) =>
  text.split("\n").map(l=>l.trim()).filter(Boolean).map(line=>{
    const parts=line.split(/\t|,|  +/).map(p=>p.trim()).filter(Boolean);
    const phoneIdx=parts.findIndex(p=>/^[\d\-\+\s]{7,}$/.test(p));
    if(parts.length>=2&&phoneIdx>=0){
      const name=parts.filter((_,i)=>i!==phoneIdx).join(" ");
      return {id:uid(),name,phone:parts[phoneIdx]};
    }
    return {id:uid(),name:parts.join(" "),phone:""};
  });

const gradeOf = c => String(c||"").replace(/\d+$/,"");
// scope: {type:"school"} | {type:"grade",values:["ז"]} | {type:"classes",values:["ז1","ח2"]}
const exportHubReport = async (hub,teachers,staff,students,scope={type:"school"}) => {
  const XLSX=await import("xlsx");
  const rep=await db.fullReport(teachers);
  const SL={arrived:"השיחה התקיימה",cancelled:"בוטלה",noshow:"לא התקיימה (לא הגיע/ה)",changed:"שונה שעה"};
  const inScope=cls=>{ if(scope.type==="school") return true; const c=normClass(cls); if(!c) return false; return scope.type==="grade"?scope.values.includes(gradeOf(c)):scope.values.map(normClass).includes(c); };
  const byPhone=new Map(), byName=new Map();
  (students||[]).forEach(st=>{ studentPhones(st).forEach(p=>byPhone.set(normPhone(p),st)); byName.set(nameKey(st.name),st); });
  const stOf=bk=>byPhone.get(normPhone(bk.phone))||byName.get(nameKey(bk.childName))||null;
  const wb=XLSX.utils.book_new(); const wide=(ws,w)=>{ ws["!cols"]=w.map(x=>({wch:x})); ws["!views"]=[{RTL:true}]; return ws; };
  const sum=[["מורה","מקצוע","שעות פנויות","נרשמו","התקיימו","בוטלו","לא התקיימו","ממתינים"]];
  const T={free:0,booked:0,arrived:0,cancelled:0,noshow:0,pending:0};
  const all=[["מורה","שעה","שם ההורה","טלפון","שם התלמיד/ה","כיתה","סטטוס","הערת המורה"]];
  const regPhones=new Set(), regKids=new Set();
  for(const {t,slots} of rep){
    const bk=slots.filter(x=>x.taken&&x.booking&&!x.booking.cont&&inScope((stOf(x.booking)||{}).class));
    const free=scope.type==="school"?slots.filter(x=>x.type!=="break"&&!x.taken).length:"";
    if(scope.type!=="school"&&!bk.length) continue;
    const c=k=>bk.filter(x=>x.status===k).length, pend=bk.filter(x=>!x.status||x.status==="changed").length;
    sum.push([t.name,t.subject||"",free,bk.length,c("arrived"),c("cancelled"),c("noshow"),pend]);
    if(free!=="") T.free+=free; T.booked+=bk.length; T.arrived+=c("arrived"); T.cancelled+=c("cancelled"); T.noshow+=c("noshow"); T.pending+=pend;
    bk.sort((a,b)=>toMin(a.start)-toMin(b.start)).forEach(x=>{
      all.push([t.name,`${x.start}–${x.end}`,x.booking.parentName||"",x.booking.phone||"",x.booking.childName||"",(stOf(x.booking)||{}).class||"",SL[x.status]||"נקבע",x.note||""]);
      if(x.status!=="cancelled"){ regPhones.add(normPhone(x.booking.phone)); regKids.add(nameKey(x.booking.childName)); }
    });
  }
  sum.push(["סה״כ","",scope.type==="school"?T.free:"",T.booked,T.arrived,T.cancelled,T.noshow,T.pending]);
  if(scope.type==="school"){ const nj=staff.filter(x=>!x.sid); if(nj.length){ sum.push([]); sum.push(["עדיין לא הצטרפו:"]); nj.forEach(x=>sum.push([x.name,x.subject||""])); } }
  const title=scope.type==="school"?"כל בית הספר":scope.type==="grade"?"שכבה "+scope.values.join(", "):"כיתות "+scope.values.join(", ");
  sum.unshift([`${hub.name} · ${title} · ${hub.date||""}`],[]);
  XLSX.utils.book_append_sheet(wb,wide(XLSX.utils.aoa_to_sheet(sum),[22,18,12,10,10,10,12,10]),"סיכום לפי מורה");
  XLSX.utils.book_append_sheet(wb,wide(XLSX.utils.aoa_to_sheet(all),[22,14,18,14,18,8,22,30]),"כל השיחות");
  const scoped=(students||[]).filter(st=>inScope(st.class));
  if(scoped.length){
    const isReg=st=>studentPhones(st).some(p=>regPhones.has(normPhone(p)))||regKids.has(nameKey(st.name));
    const byC={}; const un=[["שם התלמיד/ה","כיתה","טלפון הורה 1","טלפון הורה 2"]];
    scoped.forEach(st=>{ const k=st.class||"ללא כיתה"; const o=byC[k]||(byC[k]={n:0,r:0}); o.n++; if(isReg(st)) o.r++; else { const ps=studentPhones(st); un.push([st.name,st.class||"",ps[0]||"",ps[1]||""]); } });
    const cls=[["כיתה","תלמידים","נרשמו","לא נרשמו","אחוז נרשמו"]];
    Object.keys(byC).sort().forEach(k=>{ const o=byC[k]; cls.push([k,o.n,o.r,o.n-o.r,Math.round(100*o.r/o.n)+"%"]); });
    const tn=scoped.length, tr=Object.values(byC).reduce((a,o)=>a+o.r,0); cls.push(["סה״כ",tn,tr,tn-tr,Math.round(100*tr/tn)+"%"]);
    XLSX.utils.book_append_sheet(wb,wide(XLSX.utils.aoa_to_sheet(cls),[14,10,10,10,12]),"לפי כיתה");
    XLSX.utils.book_append_sheet(wb,wide(XLSX.utils.aoa_to_sheet(un),[22,10,14,14]),"לא נרשמו");
  }
  const tag=scope.type==="school"?"בית_ספר":scope.values.join("_");
  XLSX.writeFile(wb,`דוח_דו_שיח_${tag}_${hub.date||""}.xlsx`);
};
const printSchedule = (data) => {
  const esc=x=>String(x==null?"":x).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const SL={arrived:"השיחה התקיימה",cancelled:"בוטלה",noshow:"לא התקיימה"};
  const slots=[...data.slots].sort((a,b)=>toMin(a.start)-toMin(b.start));
  const booked=slots.filter(x=>x.booking&&!x.booking.cont).length;
  const rows=slots.map(x=>{
    if(x.booking&&x.booking.cont) return `<tr class="fr"><td>${x.start}–${x.end}</td><td colspan="4">↳ המשך השיחה</td></tr>`;
    if(x.type==="break") return `<tr class="br"><td>${x.start}–${x.end}</td><td colspan="4">☕ הפסקה</td></tr>`;
    if(!x.booking) return `<tr class="fr"><td>${x.start}–${x.end}</td><td colspan="4">פנוי</td></tr>`;
    return `<tr><td>${x.start}–${x.end}</td><td><b>${esc(x.booking.childName)}</b></td><td>${esc(x.booking.parentName)}<br><span class="ph">${esc(x.booking.phone)}</span></td><td class="ck">${x.status?esc(SL[x.status]||""):"☐ התקיימה &nbsp; ☐ לא"}</td><td class="nt">${esc(x.note)}</td></tr>`;
  }).join("");
  const html=`<!DOCTYPE html><html dir="rtl" lang="he"><head><meta charset="utf-8"><title>לוח שיחות</title><style>
    body{font-family:Arial,'Heebo',sans-serif;margin:18px;color:#111}
    h1{font-size:20px;margin:0 0 2px} .sub{color:#555;font-size:13px;margin-bottom:12px}
    table{width:100%;border-collapse:collapse;font-size:13px} th,td{border:1px solid #999;padding:6px 8px;text-align:right;vertical-align:top}
    th{background:#e4eafb} tr{page-break-inside:avoid} .br td{background:#f0f0f0;color:#555} .fr td{color:#999} .ph{color:#555;font-size:12px;direction:ltr;unicode-bidi:embed}
    .ck{white-space:nowrap;font-size:12px} .nt{min-width:130px;height:34px} .ft{margin-top:12px;font-size:11px;color:#777;text-align:center}
  </style></head><body>
    <h1>${esc(data.teacherName)}${data.subject?" · "+esc(data.subject):""}</h1>
    <div class="sub">${esc(fmtDate(data.date))} · ${esc(data.startTime)}–${esc(data.endTime)} · ${booked} שיחות</div>
    <table><thead><tr><th>שעה</th><th>תלמיד/ה</th><th>הורה</th><th>סטטוס</th><th>הערות</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="ft">דו שיח · © SD | שירן דוד</div>
  </body></html>`;
  const f=document.createElement("iframe"); f.style.cssText="position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  document.body.appendChild(f); const d=f.contentWindow.document; d.open(); d.write(html); d.close();
  setTimeout(()=>{ try{ f.contentWindow.focus(); f.contentWindow.print(); }catch(e){ alert("ההדפסה לא נפתחה."); } setTimeout(()=>f.remove(),60000); },300);
};
const exportXLSX = async (data) => {
  const XLSX=await import("xlsx");
  const wb=XLSX.utils.book_new();
  const statusLabel={arrived:"השיחה התקיימה",cancelled:"בוטלה",noshow:"לא התקיימה (לא הגיע/ה)",changed:"שונה שעה"};
  const rows1=[
    [`סיכום יום הורים — ${data.teacherName}${data.subject?" ("+data.subject+")":""}`],
    [`תאריך: ${fmtDate(data.date)}`],[],
    ["שעה","עד","שם הורה","שם ילד/ה","טלפון","סטטוס","הערה"],
  ];
  data.slots.forEach(s=>{
    if(s.type==="break"){rows1.push([s.start,s.end,"—הפסקה—","","","",""]);return;}
    if(!s.booking){rows1.push([s.start,s.end,"פנוי","","","",""]);return;}
    if(s.booking.cont){rows1.push([s.start,s.end,"↳ המשך שיחה","","","",""]);return;}
    rows1.push([s.start,s.end,s.booking.parentName,s.booking.childName,s.booking.phone||"",statusLabel[s.status]||"נרשם/ה",s.note||""]);
  });
  const booked=data.slots.filter(s=>s.booking&&!s.booking.cont).length;
  const arrived=data.slots.filter(s=>s.status==="arrived").length;
  const cancelled=data.slots.filter(s=>s.status==="cancelled").length;
  const noshow=data.slots.filter(s=>s.status==="noshow").length;
  rows1.push([],[],["סיכום:","נרשמו:",booked,"התקיימו:",arrived,"בוטלו:",cancelled,"לא התקיימו:",noshow]);
  const ws1=XLSX.utils.aoa_to_sheet(rows1);
  ws1["!cols"]=[{wch:10},{wch:10},{wch:20},{wch:18},{wch:14},{wch:12},{wch:24}];
  XLSX.utils.book_append_sheet(wb,ws1,"לוח שעות");
  if(data.students?.length){
    const regNames=data.slots.filter(s=>s.booking).map(s=>s.booking.childName.trim().toLowerCase());
    const unreg=data.students.filter(s=>!kidBooked(s,data.slots));
    const rows2=[["תלמידים שלא נרשמו"],[],["שם תלמיד","טלפון הורה"],...unreg.map(s=>[s.name,s.phone||""])];
    const ws2=XLSX.utils.aoa_to_sheet(rows2);
    ws2["!cols"]=[{wch:22},{wch:16}];
    XLSX.utils.book_append_sheet(wb,ws2,"לא נרשמו");
  }
  XLSX.writeFile(wb,`יום_הורים_${data.teacherName}_${data.date||"לוח"}.xlsx`);
};

// ── UI ────────────────────────────────────────────────────────────────────────
const iStyle={width:"100%",padding:"9px 12px",border:`1.5px solid ${C.border}`,borderRadius:8,fontSize:14,background:C.card,color:C.text,boxSizing:"border-box",fontFamily:"inherit",outline:"none"};
function useHub(hid,key){
  const [hub,setHub]=useState(undefined);
  const [priv,setPriv]=useState(undefined);
  const [err,setErr]=useState(null);
  useEffect(()=>onValue(ref(_db,`hub:${hid}`),s=>setHub(s.exists()?s.val():null),e=>{console.error(e);setErr(e.message||"error");}),[hid]);
  useEffect(()=>{ if(!key) return; return onValue(ref(_db,`hubprivate:${hid}:${key}`),s=>setPriv(s.exists()?s.val():null),e=>{console.error(e);setErr(e.message||"error");}); },[hid,key]);
  const teachers=hub?Object.entries(hub.teachers||{}).map(([sid,t])=>({sid,...t})):[];
  const staff=hub?Object.entries(hub.staff||{}).map(([id,t])=>({id,...t})):[];
  const ready=hub!==undefined&&(!key||priv!==undefined);
  const valid=!!hub&&(!key||!!priv);
  return {hub:valid?hub:null,priv:valid?priv:null,teachers,staff,loading:!ready&&!err,notfound:ready&&!valid,err};
}

function Lbl({children}){ return <label style={{display:"block",fontSize:11,fontWeight:700,color:C.primary,marginBottom:5,textTransform:"uppercase",letterSpacing:.6}}>{children}</label>; }
function Btn({onClick,disabled,color=C.primary,ghost,full,sm,danger,children,style:sx={}}){
  return <button onClick={onClick} disabled={disabled} style={{padding:sm?"6px 13px":"10px 20px",width:full?"100%":undefined,background:ghost?"transparent":disabled?C.border:danger?C.danger:color,color:ghost?(danger?C.danger:color):"white",border:ghost?`1.5px solid ${danger?C.danger:C.border}`:"none",borderRadius:9,fontWeight:700,fontSize:sm?13:14,cursor:disabled?"not-allowed":"pointer",fontFamily:"inherit",transition:"all .15s",opacity:disabled?.6:1,...sx}}>{children}</button>;
}
function Tag({color,children}){ return <span style={{padding:"3px 10px",borderRadius:20,background:color+"22",color,fontSize:12,fontWeight:700,whiteSpace:"nowrap"}}>{children}</span>; }
function Modal({onClose,children,wide}){
  return(
    <div style={{position:"fixed",inset:0,background:"#0009",display:"flex",alignItems:"center",justifyContent:"center",zIndex:400,padding:16}} onClick={onClose}>
      <div style={{background:C.card,borderRadius:18,padding:26,width:"100%",maxWidth:wide?520:440,boxShadow:"0 28px 70px #0005",maxHeight:"92vh",overflowY:"auto"}} onClick={e=>e.stopPropagation()}>{children}</div>
    </div>
  );
}

function Footer(){
  return(
    <div style={{textAlign:"center",padding:"20px 16px 32px",borderTop:`1px solid ${C.border}`,marginTop:32}}>
      <div style={{fontFamily:"Georgia, serif",fontSize:13,color:C.muted,letterSpacing:"0.08em"}}>
        <span style={{fontWeight:700,color:C.primary,fontSize:14}}>© SD</span>
        <span style={{margin:"0 6px",color:C.border}}>|</span>
        <span style={{fontSize:12}}>שירן דוד · 2026</span>
        <span style={{margin:"0 6px",color:C.border}}>|</span>
        <span style={{fontSize:11,fontStyle:"italic"}}>כל הזכויות שמורות</span>
      </div>
    </div>
  );
}

// ── WELCOME / INSTRUCTIONS ────────────────────────────────────────────────────
function Welcome({onStart,onHub}){
  const steps=[
    {icon:"⚙️", title:"הגדר את היום", desc:"הכנס שם, תאריך, שעות ומשך כל שיחה"},
    {icon:"📋", title:"הוסף רשימת תלמידים", desc:"הדבק שמות וטלפונים כדי לעקוב מי לא נרשם"},
    {icon:"🔐", title:"שמור את קישור הניהול", desc:"קישור קבוע שרק אתה/את שומרת — לניהול ומעקב"},
    {icon:"📤", title:"שלח להורים", desc:"קישור הרשמה — הורים בוחרים שעה בעצמם"},
    {icon:"📊", title:"ביום עצמו", desc:"סמן שהשיחה התקיימה / בוטלה / לא התקיימה, הוסף הערה, ובסוף ייצא לאקסל"},
  ];

  return(
    <div style={{minHeight:"100vh",background:C.bg,fontFamily:"'Heebo','Arial Hebrew',Arial,sans-serif",direction:"rtl",color:C.text}}>
      <div style={{background:GRAD,padding:"28px 20px",textAlign:"center"}}>
        <img src="/logo.png" alt="DS" width="84" height="84" style={{borderRadius:22,display:"block",margin:"0 auto 14px",boxShadow:"0 6px 18px #0004"}}/>
        <h1 style={{color:"white",margin:"0 0 6px",fontSize:26,fontWeight:900}}>דו שיח</h1>
        <p style={{color:"#D8E2FF",margin:0,fontSize:15}}>מערכת הרשמה חכמה לשיחות הורים</p>
      </div>

      <div style={{maxWidth:480,margin:"0 auto",padding:"28px 16px"}}>

        <div style={{background:C.card,borderRadius:16,border:`1.5px solid ${C.border}`,padding:22,marginBottom:20}}>
          <h2 style={{margin:"0 0 16px",fontSize:17,color:C.primary,fontWeight:800}}>איך זה עובד? 👇</h2>
          <div style={{display:"flex",flexDirection:"column",gap:14}}>
            {steps.map((s,i)=>(
              <div key={i} style={{display:"flex",gap:14,alignItems:"flex-start"}}>
                <div style={{width:38,height:38,borderRadius:10,background:C.light,display:"flex",alignItems:"center",justifyContent:"center",fontSize:20,flexShrink:0}}>{s.icon}</div>
                <div>
                  <div style={{fontWeight:700,fontSize:14,color:C.text,marginBottom:2}}>{s.title}</div>
                  <div style={{fontSize:13,color:C.muted,lineHeight:1.5}}>{s.desc}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div style={{background:"#FFF8E7",border:`1.5px solid ${C.gold}44`,borderRadius:12,padding:"14px 16px",marginBottom:24}}>
          <div style={{fontSize:13,color:C.gold,fontWeight:700,marginBottom:4}}>💡 חשוב לדעת</div>
          <div style={{fontSize:13,color:C.text,lineHeight:1.7}}>
            בסוף ההגדרה תקבל/י <strong>קישור ניהול קבוע</strong> — שמור/י אותו! זה הקישור שלך לכל הנתונים.<br/>
            ההורים מקבלים קישור נפרד <strong>להרשמה בלבד</strong>.
          </div>
        </div>

        <Btn full onClick={onStart} style={{fontSize:17,padding:"15px",fontWeight:900}}>
          🚀 התחל/י עכשיו
        </Btn>
        {onHub&&<div style={{marginTop:14}}><Btn full ghost onClick={onHub}>👑 מנהל/ת: פתיחת יום הורים לכל בית הספר</Btn></div>}
      </div>
      <Footer/>
    </div>
  );
}

// ── SAVE LINKS SCREEN ─────────────────────────────────────────────────────────
function SaveLinks({data,sessionId,adminKey,onDone}){
  const baseUrl=window.location.href.split("?")[0];
  const adminLink=`${baseUrl}?admin=${sessionId}&k=${adminKey}`;
  const parentLink=data.hid?`${baseUrl}?h=${data.hid}`:`${baseUrl}?s=${sessionId}`;
  const [copiedA,setCopiedA]=useState(false);
  const [copiedP,setCopiedP]=useState(false);

  const copy=(text,setCopied)=>navigator.clipboard.writeText(text).then(()=>{setCopied(true);setTimeout(()=>setCopied(false),2000);});

  const selfMsg=`*קישור ניהול — יום הורים שלי 🔐*\n\n${data.teacherName}${data.subject?" ("+data.subject+")":""}\n${fmtDate(data.date)}\n\nקישור הניהול שלי (לשמור!):\n${adminLink}\n\nקישור להורים:\n${parentLink}`;

  return(
    <div style={{minHeight:"100vh",background:C.bg,fontFamily:"'Heebo','Arial Hebrew',Arial,sans-serif",direction:"rtl",color:C.text,display:"flex",alignItems:"center",justifyContent:"center",padding:20}}>
      <div style={{width:"100%",maxWidth:460}}>
        <div style={{textAlign:"center",marginBottom:24}}>
          <div style={{fontSize:56,marginBottom:8}}>🎉</div>
          <h1 style={{fontSize:22,fontWeight:900,color:C.primary,margin:"0 0 6px"}}>יום ההורים שלך מוכן!</h1>
          <p style={{color:C.muted,fontSize:14,margin:0}}>שמור/י את הקישורים הבאים לפני שממשיכים</p>
        </div>

        {/* Admin link */}
        <div style={{background:C.card,borderRadius:14,border:`2px solid ${C.primary}`,padding:20,marginBottom:14}}>
          <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:10}}>
            <span style={{fontSize:20}}>🔐</span>
            <div>
              <div style={{fontWeight:800,fontSize:15,color:C.primary}}>קישור ניהול — שלך בלבד!</div>
              <div style={{fontSize:12,color:C.muted}}>פתח/י אותו בכל זמן כדי לראות הרשמות ולנהל</div>
            </div>
          </div>
          <div style={{background:C.light,borderRadius:8,padding:"8px 12px",fontSize:11,color:C.muted,wordBreak:"break-all",direction:"ltr",marginBottom:10}}>{adminLink}</div>
          <div style={{display:"flex",gap:8}}>
            <Btn sm full color={copiedA?C.accent:C.primary} onClick={()=>copy(adminLink,setCopiedA)}>{copiedA?"✓ הועתק":"📋 העתק"}</Btn>
            <a href={`https://wa.me/?text=${encodeURIComponent(selfMsg)}`} target="_blank" rel="noopener noreferrer"
              style={{flex:1,display:"block",padding:"6px 13px",background:"#25D366",color:"white",textDecoration:"none",borderRadius:9,fontWeight:700,fontSize:13,textAlign:"center"}}>
              📱 שלח לעצמי
            </a>
          </div>
        </div>

        {/* Parent link */}
        <div style={{background:C.card,borderRadius:14,border:`1.5px solid ${C.border}`,padding:20,marginBottom:20}}>
          <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:10}}>
            <span style={{fontSize:20}}>👪</span>
            <div>
              <div style={{fontWeight:800,fontSize:15,color:C.text}}>קישור להורים</div>
              <div style={{fontSize:12,color:C.muted}}>{data.hid?"הקישור הכללי של בית הספר: ההורה רואה את כל המורים":"שלח/י לאחר מכן דרך לוח הניהול"}</div>
            </div>
          </div>
          <div style={{background:C.bg,borderRadius:8,padding:"8px 12px",fontSize:11,color:C.muted,wordBreak:"break-all",direction:"ltr",marginBottom:10}}>{parentLink}</div>
          <Btn sm full ghost onClick={()=>copy(parentLink,setCopiedP)}>{copiedP?"✓ הועתק":"📋 העתק"}</Btn>
        </div>

        <div style={{background:"#FFF8E7",border:`1px solid ${C.gold}44`,borderRadius:10,padding:"12px 16px",marginBottom:20,fontSize:13,color:C.text,lineHeight:1.7}}>
          ⚠️ <strong>שמור/י את קישור הניהול!</strong> בלעדיו לא תוכל/י לחזור לנתונים. שלח/י אותו לעצמך בוואטסאפ עכשיו.
        </div>

        <Btn full onClick={onDone} style={{fontSize:16,padding:"14px"}}>כניסה לניהול יום ההורים ←</Btn>
        <Footer/>
      </div>
    </div>
  );
}

// ── STUDENT ROSTER ────────────────────────────────────────────────────────────
function StudentRoster({onDone}){
  const [mode,setMode]=useState("paste");
  const [text,setText]=useState("");
  const [preview,setPreview]=useState([]);
  const [error,setError]=useState("");
  const fileRef=useRef();

  const parseAndPreview=(t)=>{
    const parsed=parseStudents(t);
    setPreview(parsed);
    setError(parsed.length===0?"לא זוהו תלמידים — בדוק/י את הפורמט":"");
  };

  const handleFile=async(e)=>{
    const file=e.target.files[0]; if(!file) return;
    const ext=file.name.split(".").pop().toLowerCase();
    if(ext==="csv"||ext==="txt"){ const t=await file.text(); setText(t); parseAndPreview(t); }
    else if(ext==="xlsx"||ext==="xls"){
      try{
        const XLSX=await import("xlsx");
        const buf=await file.arrayBuffer();
        const wb=XLSX.read(buf,{type:"array"});
        const ws=wb.Sheets[wb.SheetNames[0]];
        const rows=XLSX.utils.sheet_to_json(ws,{header:1});
        const t=rows.filter(r=>r.length>=1).map(r=>r.join("\t")).join("\n");
        setText(t); parseAndPreview(t);
      }catch(err){setError("שגיאה: "+err.message);}
    } else { setError("פורמט לא נתמך — CSV, XLSX, או TXT"); }
  };

  return(
    <div style={{background:C.card,borderRadius:16,border:`1.5px solid ${C.border}`,padding:22}}>
      <h3 style={{margin:"0 0 4px",color:C.primary,fontSize:16}}>📋 רשימת תלמידים</h3>
      <p style={{margin:"0 0 16px",color:C.muted,fontSize:13}}>אופציונלי — לשליחת תזכורות למי שלא נרשם</p>
      <div style={{display:"flex",gap:0,marginBottom:16,background:C.border+"55",borderRadius:9,padding:3}}>
        {[["paste","📝 הדבקה"],["upload","📂 קובץ"]].map(([m,l])=>(
          <button key={m} onClick={()=>setMode(m)} style={{flex:1,padding:"7px",borderRadius:7,border:"none",background:mode===m?C.card:"transparent",color:mode===m?C.primary:C.muted,fontWeight:700,fontSize:13,cursor:"pointer",fontFamily:"inherit"}}>{l}</button>
        ))}
      </div>
      {mode==="paste"&&(
        <div>
          <Lbl>שם + טלפון הורה (שורה לכל תלמיד)</Lbl>
          <div style={{fontSize:11,color:C.muted,marginBottom:6}}>דוגמה: דניאל כהן, 050-1234567</div>
          <textarea style={{...iStyle,height:150,resize:"vertical",fontSize:13,lineHeight:1.8}} placeholder={"דניאל כהן, 050-1234567\nנועה לוי\t052-9876543"} value={text} onChange={e=>{setText(e.target.value);parseAndPreview(e.target.value);}}/>
        </div>
      )}
      {mode==="upload"&&(
        <div onClick={()=>fileRef.current.click()} style={{border:`2px dashed ${C.accent}`,borderRadius:12,padding:"28px 20px",textAlign:"center",cursor:"pointer",background:C.light}}>
          <div style={{fontSize:32,marginBottom:8}}>📂</div>
          <div style={{fontWeight:700,color:C.primary,marginBottom:4}}>לחץ/י להעלאת קובץ</div>
          <div style={{fontSize:12,color:C.muted}}>CSV, XLSX, TXT · עמודות: שם, טלפון</div>
          <input ref={fileRef} type="file" accept=".csv,.xlsx,.xls,.txt" style={{display:"none"}} onChange={handleFile}/>
        </div>
      )}
      {error&&<div style={{color:C.danger,fontSize:13,marginTop:8}}>⚠️ {error}</div>}
      {preview.length>0&&(
        <div style={{marginTop:14}}>
          <div style={{fontSize:12,fontWeight:700,color:C.accent,marginBottom:8}}>✓ זוהו {preview.length} תלמידים</div>
          <div style={{maxHeight:150,overflowY:"auto",display:"flex",flexDirection:"column",gap:5}}>
            {preview.slice(0,6).map((s,i)=>(
              <div key={i} style={{display:"flex",justifyContent:"space-between",padding:"6px 10px",borderRadius:7,background:C.light,fontSize:13}}>
                <span style={{fontWeight:600}}>{s.name}</span>
                <span style={{color:C.muted}}>{s.phone||"ללא טלפון"}</span>
              </div>
            ))}
            {preview.length>6&&<div style={{fontSize:12,color:C.muted,textAlign:"center",padding:"4px 0"}}>ועוד {preview.length-6}...</div>}
          </div>
          <Btn full style={{marginTop:12}} onClick={()=>onDone(preview)}>✓ אשר רשימה ({preview.length})</Btn>
        </div>
      )}
      <button onClick={()=>onDone([])} style={{background:"none",border:"none",color:C.muted,cursor:"pointer",fontSize:13,fontFamily:"inherit",marginTop:12,width:"100%",textAlign:"center"}}>דלג/י — ללא רשימת תלמידים</button>
    </div>
  );
}

// ── SETUP ─────────────────────────────────────────────────────────────────────
function Setup({onComplete,hub,hid,staff,autoStudents,onBack,jk}){
  const [name,setName]=useState(staff?.name||""); const [subject,setSubject]=useState(staff?.subject||"");
  const [date,setDate]=useState(hub?.date||""); const [start,setStart]=useState(hub?.startTime||"08:00");
  const [end,setEnd]=useState(hub?.endTime||"14:00"); const [dur,setDur]=useState(hub?.duration||10);
  const [step,setStep]=useState("info");
  const [saving,setSaving]=useState(false);
  const canNext=name.trim()&&date&&toMin(end)>toMin(start)+dur;

  const go=async(students)=>{
    setSaving(true);
    const sid=uid().toUpperCase();
    if(hid&&staff){ let ok=false; try{ ok=await db.claimStaff(hid,staff.id,sid); }catch(e){ console.error(e); } if(!ok){ alert("השם הזה כבר נתפס. פני למנהל/ת."); setSaving(false); return; } }
    const slots=genSlots(start,end,dur);
    const key=secretKey();
    const d={teacherName:name.trim(),subject,date,startTime:start,endTime:end,duration:dur,slots,students,sid,...(hid?{hid}:{}),...(jk?{jk}:{})};
    try{ await db.createSession(d,key); if(hid) await db.joinHub(hid,d,staff?arr(staff.classes):null,staff?.role); }
    catch(e){ console.error(e); alert("לא הצלחנו לשמור. בדקי חיבור לאינטרנט ונסי שוב."); setSaving(false); return; }
    if(hid&&jk&&staff){ try{ await db.saveTeacherKey(hid,jk,staff.id,sid,key); }catch(e){ console.error(e); } }
    onComplete({...d,adminKey:key});
    setSaving(false);
  };

  return(
    <div style={{minHeight:"100vh",background:C.bg,display:"flex",alignItems:"center",justifyContent:"center",padding:20,fontFamily:"'Heebo','Arial Hebrew',Arial,sans-serif",direction:"rtl"}}>
      <div style={{width:"100%",maxWidth:480}}>
        <div style={{textAlign:"center",marginBottom:20}}>
          {(onBack||step==="students")&&<div style={{textAlign:"right",marginBottom:6}}><button onClick={()=>step==="students"?setStep("info"):onBack()} style={{background:"none",border:"none",color:C.primary,fontWeight:700,fontSize:14,cursor:"pointer",fontFamily:"inherit",padding:"4px 0"}}>→ חזרה</button></div>}
          <h1 style={{fontSize:22,fontWeight:900,color:C.primary,margin:"0 0 4px"}}>הגדרת יום הורים</h1>
          {hub&&<div style={{background:C.light,border:`1.5px solid ${C.accent}55`,borderRadius:10,padding:"8px 12px",fontSize:13,color:C.primary,marginTop:8}}>מצטרפ/ת אל: <strong>{hub.name}</strong><br/><span style={{color:C.muted,fontSize:12}}>השעות ממולאות לפי המנהל/ת. אפשר לשנות אותן, והפסקות מוסיפים אחר כך בלוח.</span></div>}
          <div style={{display:"flex",alignItems:"center",gap:8,justifyContent:"center",marginTop:12}}>
            {[["info","1","פרטים"],["students","2","תלמידים"]].map(([s,n,l],i)=>(
              <div key={s} style={{display:"flex",alignItems:"center",gap:8}}>
                <div style={{display:"flex",alignItems:"center",gap:6}}>
                  <div style={{width:26,height:26,borderRadius:"50%",background:step===s?C.primary:step==="students"&&s==="info"?C.accent:C.border+"99",color:step===s||(step==="students"&&s==="info")?"white":C.muted,display:"flex",alignItems:"center",justifyContent:"center",fontWeight:800,fontSize:12,transition:"all .2s"}}>{step==="students"&&s==="info"?"✓":n}</div>
                  <span style={{fontSize:13,fontWeight:600,color:step===s?C.primary:C.muted}}>{l}</span>
                </div>
                {i===0&&<div style={{width:20,height:2,background:C.border}}/>}
              </div>
            ))}
          </div>
        </div>

        {step==="info"&&(
          <div style={{background:C.card,borderRadius:16,border:`1.5px solid ${C.border}`,padding:22,display:"flex",flexDirection:"column",gap:16}}>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12}}>
              <div><Lbl>שם המורה *</Lbl><input style={iStyle} placeholder="שם מלא..." value={name} onChange={e=>setName(e.target.value)}/></div>
              <div><Lbl>מקצוע</Lbl><input style={iStyle} placeholder="מתמטיקה..." value={subject} onChange={e=>setSubject(e.target.value)}/></div>
            </div>
            <div><Lbl>תאריך *</Lbl><input style={iStyle} type="date" value={date} onChange={e=>setDate(e.target.value)}/></div>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12}}>
              <div><Lbl>שעת התחלה</Lbl><input style={iStyle} type="time" value={start} onChange={e=>setStart(e.target.value)}/></div>
              <div><Lbl>שעת סיום</Lbl><input style={iStyle} type="time" value={end} onChange={e=>setEnd(e.target.value)}/></div>
            </div>
            <div>
              <Lbl>משך כל שיחה (דקות)</Lbl>
              <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
                {[5,8,10,12,15,20].map(d=>(
                  <button key={d} onClick={()=>setDur(d)} style={{padding:"7px 16px",borderRadius:8,border:`2px solid ${dur===d?C.primary:C.border}`,background:dur===d?C.primary:"white",color:dur===d?"white":C.text,fontWeight:700,cursor:"pointer",fontSize:14,fontFamily:"inherit"}}>{d}′</button>
                ))}
              </div>
            </div>
            <Btn disabled={!canNext||saving} onClick={()=>autoStudents?go(autoStudents):setStep("students")} full style={{fontSize:15,padding:"12px",marginTop:4}}>{autoStudents?(saving?"⏳ יוצר לוח...":`יצירת הלוח (${autoStudents.length} תלמידים שלך) ←`):"המשך לרשימת תלמידים →"}</Btn>
          </div>
        )}

        {step==="students"&&(
          <>
            <StudentRoster onDone={go}/>
            {saving&&<div style={{textAlign:"center",marginTop:12,color:C.muted,fontSize:14}}>⏳ יוצר יום הורים...</div>}
          </>
        )}
        <Footer/>
      </div>
    </div>
  );
}

// ── PARENT VIEW ───────────────────────────────────────────────────────────────
function ParentView({data,onBook}){
  const [parentName,setParentName]=useState("");
  const [phone,setPhone]=useState("");
  const [childName,setChildName]=useState("");
  const [chosenSlot,setChosenSlot]=useState(null);
  const [step,setStep]=useState("form");
  const [saving,setSaving]=useState(false);
  const freeSlots=data.slots.filter(s=>s.type==="free"&&!s.booking);
  const canNext=parentName.trim()&&phone.trim()&&childName.trim();

  const book=async()=>{
    setSaving(true);
    const r=await onBook(chosenSlot.id,{parentName:parentName.trim(),phone:phone.trim(),childName:childName.trim()});
    setSaving(false);
    if(r==="ok") setStep("done");
    else if(r==="taken"||r==="gone"){ alert("מצטערים, השעה הזו נתפסה ברגע זה על ידי הורה אחר. אפשר לבחור שעה אחרת 🙂"); setChosenSlot(null); }
    else alert("ההרשמה לא הצליחה. בדקו חיבור לאינטרנט ונסו שוב.");
  };

  return(
    <div style={{minHeight:"100vh",background:C.bg,fontFamily:"'Heebo','Arial Hebrew',Arial,sans-serif",direction:"rtl",color:C.text}}>
      <div style={{background:GRAD,padding:"14px 20px"}}>
        <div style={{maxWidth:480,margin:"0 auto"}}>
          <h1 style={{color:"white",margin:0,fontSize:17,fontWeight:800}}>📅 {data.teacherName}{data.subject?` · ${data.subject}`:""}</h1>
          <div style={{color:"#D8E2FF",fontSize:13,marginTop:2}}>{fmtDate(data.date)} · {data.duration}′ לשיחה</div>
        </div>
      </div>
      <div style={{maxWidth:480,margin:"0 auto",padding:"24px 16px"}}>
        <DelayBanner delay={data.delay} name={data.teacherName}/>
        {step==="done"&&(
          <div style={{background:C.card,borderRadius:16,border:`1.5px solid ${C.border}`,padding:"40px 24px",textAlign:"center"}}>
            <div style={{fontSize:56,marginBottom:12}}>✅</div>
            <h2 style={{color:C.primary,margin:"0 0 8px"}}>נרשמת בהצלחה!</h2>
            <p style={{color:C.muted,fontSize:15,margin:"0 0 20px"}}>{childName} · {chosenSlot.start}–{chosenSlot.end}</p>
            <div style={{background:C.light,borderRadius:10,padding:"14px 16px",fontSize:14,color:C.primary,lineHeight:1.9}}>
              📍 {fmtDate(data.date)}<br/>🕐 {chosenSlot.start}–{chosenSlot.end}<br/>👤 שיחה עם {data.teacherName}
            </div>
          </div>
        )}
        {step==="form"&&(
          <>
            <div style={{marginBottom:20}}>
              <h2 style={{fontSize:18,fontWeight:800,color:C.primary,margin:"0 0 4px"}}>הרשמה לשיחת הורים</h2>
              <p style={{color:C.muted,fontSize:14,margin:0}}>מלא/י את הפרטים ובחר/י שעה</p>
            </div>
            <div style={{background:C.card,borderRadius:14,border:`1.5px solid ${C.border}`,padding:20,display:"flex",flexDirection:"column",gap:14,marginBottom:16}}>
              <div><Lbl>שם ההורה *</Lbl><input style={iStyle} placeholder="שם מלא..." value={parentName} onChange={e=>setParentName(e.target.value)}/></div>
              <div><Lbl>מספר פלאפון *</Lbl><input style={iStyle} type="tel" placeholder="050-0000000" value={phone} onChange={e=>setPhone(e.target.value)}/></div>
              <div><Lbl>שם הילד/ה *</Lbl><input style={iStyle} placeholder="שם הילד/ה..." value={childName} onChange={e=>setChildName(e.target.value)}/></div>
            </div>
            <Btn full disabled={!canNext} onClick={()=>setStep("slot")}>המשך לבחירת שעה →</Btn>
          </>
        )}
        {step==="slot"&&(
          <>
            <button onClick={()=>setStep("form")} style={{background:"none",border:"none",color:C.muted,cursor:"pointer",fontSize:14,marginBottom:16,fontFamily:"inherit",padding:0}}>← חזרה לפרטים</button>
            <div style={{marginBottom:16}}>
              <h2 style={{fontSize:18,fontWeight:800,color:C.primary,margin:"0 0 2px"}}>בחר/י שעה</h2>
              <div style={{color:C.muted,fontSize:14}}>{parentName} · {childName}</div>
            </div>
            {freeSlots.length===0
              ?<div style={{background:C.card,borderRadius:14,border:`1.5px solid ${C.border}`,padding:32,textAlign:"center",color:C.muted}}><div style={{fontSize:36,marginBottom:10}}>😕</div>אין שעות פנויות</div>
              :<>
                <div style={{display:"flex",flexDirection:"column",gap:8,marginBottom:20}}>
                  {freeSlots.map(sl=>(
                    <button key={sl.id} onClick={()=>setChosenSlot(sl)} style={{padding:"13px 18px",borderRadius:12,border:`2px solid ${chosenSlot?.id===sl.id?C.primary:C.border}`,background:chosenSlot?.id===sl.id?C.light:"white",cursor:"pointer",fontFamily:"inherit",display:"flex",alignItems:"center",justifyContent:"space-between",transition:"all .15s"}}>
                      <span style={{fontSize:16,fontWeight:700,direction:"ltr"}}>{sl.start} – {sl.end}</span>
                      {chosenSlot?.id===sl.id&&<span style={{color:C.primary,fontSize:18}}>✓</span>}
                    </button>
                  ))}
                </div>
                <Btn full disabled={!chosenSlot||saving} onClick={book}>{saving?"⏳ שומר...":"✓ אשר הרשמה — "+(chosenSlot?.start||"")}</Btn>
              </>
            }
          </>
        )}
      </div>
      <Footer/>
    </div>
  );
}

// ── SLOT MODAL ────────────────────────────────────────────────────────────────
function SlotModal({slot,allSlots,onClose,onSave}){
  const [status,setStatus]=useState(slot.status||"");
  const [note,setNote]=useState(slot.note||"");
  const [moveTo,setMoveTo]=useState("");
  const [tab,setTab]=useState("status");
  const freeSlots=allSlots.filter(s=>s.id!==slot.id&&s.type==="free"&&!s.booking);
  const opts=[{v:"arrived",label:"✅ השיחה התקיימה",color:C.accent},{v:"cancelled",label:"❌ בוטלה",color:C.danger},{v:"noshow",label:"⏳ לא התקיימה",color:C.warm}];
  return(
    <Modal onClose={onClose}>
      <div style={{marginBottom:16}}>
        <div style={{fontWeight:800,fontSize:17,color:C.primary}}>{slot.start} – {slot.end}</div>
        {slot.booking&&<div style={{color:C.muted,fontSize:14,marginTop:2}}>{slot.booking.parentName} · {slot.booking.childName}{slot.booking.phone&&` · ${slot.booking.phone}`}</div>}
      </div>
      <div style={{display:"flex",gap:0,marginBottom:16,background:C.border+"55",borderRadius:9,padding:3}}>
        {[["status","סטטוס"],["move","שינוי שעה"],["note","הערה"]].map(([t,l])=>(
          <button key={t} onClick={()=>setTab(t)} style={{flex:1,padding:"7px",borderRadius:7,border:"none",background:tab===t?C.card:"transparent",color:tab===t?C.primary:C.muted,fontWeight:700,fontSize:13,cursor:"pointer",fontFamily:"inherit"}}>{l}</button>
        ))}
      </div>
      {tab==="status"&&<div style={{display:"flex",flexDirection:"column",gap:8}}>{opts.map(o=><button key={o.v} onClick={()=>setStatus(status===o.v?"":o.v)} style={{padding:"12px 16px",borderRadius:10,border:`2px solid ${status===o.v?o.color:C.border}`,background:status===o.v?o.color+"18":"white",cursor:"pointer",fontFamily:"inherit",fontWeight:700,fontSize:15,color:status===o.v?o.color:C.text,textAlign:"right",transition:"all .15s"}}>{o.label}</button>)}</div>}
      {tab==="move"&&(freeSlots.length===0?<div style={{color:C.muted,textAlign:"center",padding:"20px 0",fontSize:14}}>אין שעות פנויות</div>:<div style={{display:"flex",flexDirection:"column",gap:8}}>{freeSlots.map(sl=><button key={sl.id} onClick={()=>setMoveTo(moveTo===sl.id?"":sl.id)} style={{padding:"11px 16px",borderRadius:10,border:`2px solid ${moveTo===sl.id?C.primary:C.border}`,background:moveTo===sl.id?C.light:"white",cursor:"pointer",fontFamily:"inherit",fontWeight:700,fontSize:15,direction:"ltr",textAlign:"center",transition:"all .15s"}}>{sl.start} – {sl.end}</button>)}</div>)}
      {tab==="note"&&<textarea style={{...iStyle,height:100,resize:"vertical"}} placeholder="הוסף הערה..." value={note} onChange={e=>setNote(e.target.value)}/>}
      <div style={{display:"flex",gap:10,marginTop:18}}>
        <Btn ghost full onClick={onClose}>ביטול</Btn>
        <Btn full onClick={()=>onSave({status:status||null,note,moveTo:moveTo||null})}>💾 שמור</Btn>
      </div>
    </Modal>
  );
}

// ── SHARE MODAL ───────────────────────────────────────────────────────────────
function ShareModal({data,sessionId,onClose}){
  const baseUrl=window.location.href.split("?")[0];
  const link=data.hid?`${baseUrl}?h=${data.hid}`:`${baseUrl}?s=${sessionId}`;
  const [msg,setMsg]=useState(defaultInvite(data.teacherName,data.subject,data.date,data.duration,link));
  const [editing,setEditing]=useState(false);
  const [copied,setCopied]=useState(false);
  const copy=()=>navigator.clipboard.writeText(link).then(()=>{setCopied(true);setTimeout(()=>setCopied(false),2000);});
  return(
    <Modal onClose={onClose}>
      <h3 style={{margin:"0 0 4px",color:C.primary}}>📤 שלח הזמנה להורים</h3>
      <p style={{margin:"0 0 14px",color:C.muted,fontSize:13}}>הודעה מנוסחת מראש — ניתן לערוך</p>
      <div style={{position:"relative",marginBottom:14}}>
        {editing?<textarea value={msg} onChange={e=>setMsg(e.target.value)} style={{...iStyle,height:220,resize:"vertical",fontSize:13,lineHeight:1.7}}/>
          :<div style={{background:"#F0F7F0",border:`1.5px solid ${C.accent}44`,borderRadius:10,padding:"12px 14px",fontSize:13,color:C.text,lineHeight:1.8,whiteSpace:"pre-wrap"}}>{msg}</div>}
        <button onClick={()=>setEditing(e=>!e)} style={{position:"absolute",top:8,left:8,background:C.card,border:`1px solid ${C.border}`,borderRadius:7,padding:"3px 10px",fontSize:12,cursor:"pointer",color:C.muted,fontFamily:"inherit",fontWeight:600}}>{editing?"✓ סיים":"✏️ ערוך"}</button>
      </div>
      <div style={{display:"flex",flexDirection:"column",gap:10}}>
        <a href={`https://wa.me/?text=${encodeURIComponent(msg)}`} target="_blank" rel="noopener noreferrer" style={{display:"block",padding:"12px",background:"#25D366",color:"white",textDecoration:"none",borderRadius:9,fontWeight:700,fontSize:15,textAlign:"center"}}>📱 שלח בוואטסאפ</a>
        <Btn full color={copied?C.accent:C.primary} onClick={copy}>{copied?"✓ הועתק!":"📋 העתק קישור"}</Btn>
        <button onClick={()=>setMsg(defaultInvite(data.teacherName,data.subject,data.date,data.duration,link))} style={{background:"none",border:"none",color:C.muted,cursor:"pointer",fontSize:12,fontFamily:"inherit"}}>↺ שחזר הודעה מקורית</button>
        <Btn ghost full onClick={onClose}>סגור</Btn>
      </div>
    </Modal>
  );
}

// ── REMINDERS MODAL ───────────────────────────────────────────────────────────
function RemindersModal({data,sessionId,onClose}){
  const baseUrl=window.location.href.split("?")[0];
  const link=data.hid?`${baseUrl}?h=${data.hid}`:`${baseUrl}?s=${sessionId}`;
  const regWithPhone=data.slots.filter(s=>s.booking?.phone&&s.type!=="break");
  const regNames=data.slots.filter(s=>s.booking).map(s=>s.booking.childName.trim().toLowerCase());
  const unreg=(data.students||[]).filter(s=>s.inv!==false&&!kidBooked(s,data.slots));
  const unregWithPhone=unreg.filter(s=>s.phone);
  const unregNoPhone=unreg.filter(s=>!s.phone);
  const toIntl=p=>{ const n=p.replace(/[-\s]/g,""); return n.startsWith("0")?"972"+n.slice(1):n; };
  const [tab,setTab]=useState("registered");
  return(
    <Modal onClose={onClose} wide>
      <h3 style={{margin:"0 0 4px",color:C.primary}}>🔔 שליחת תזכורות</h3>
      <p style={{margin:"0 0 14px",color:C.muted,fontSize:13}}>לחץ/י על הורה לשליחת תזכורת אישית בוואטסאפ</p>
      <div style={{display:"flex",gap:0,marginBottom:16,background:C.border+"55",borderRadius:9,padding:3}}>
        {[["registered",`נרשמו (${regWithPhone.length})`],["unreg",`לא נרשמו (${unreg.length})`]].map(([t,l])=>(
          <button key={t} onClick={()=>setTab(t)} style={{flex:1,padding:"7px",borderRadius:7,border:"none",background:tab===t?C.card:"transparent",color:tab===t?C.primary:C.muted,fontWeight:700,fontSize:13,cursor:"pointer",fontFamily:"inherit"}}>{l}</button>
        ))}
      </div>
      {tab==="registered"&&(regWithPhone.length===0?<div style={{textAlign:"center",padding:"28px 0",color:C.muted}}>אין הרשמות עם טלפון</div>:
        <div style={{display:"flex",flexDirection:"column",gap:8}}>
          {regWithPhone.map(sl=>(
            <a key={sl.id} href={`https://wa.me/${toIntl(sl.booking.phone)}?text=${encodeURIComponent(reminderRegistered(data.teacherName,data.subject,data.date,sl))}`} target="_blank" rel="noopener noreferrer"
              style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"12px 14px",borderRadius:10,border:`1.5px solid ${C.border}`,background:C.card,textDecoration:"none",color:C.text}}>
              <div>
                <div style={{fontWeight:700,fontSize:14}}>{sl.booking.parentName} · <span style={{color:C.muted,fontWeight:400}}>{sl.booking.childName}</span></div>
                <div style={{fontSize:12,color:C.muted,marginTop:2,direction:"ltr"}}>{sl.start} · {sl.booking.phone}</div>
              </div>
              <span style={{background:"#25D366",color:"white",borderRadius:8,padding:"5px 12px",fontSize:13,fontWeight:700,whiteSpace:"nowrap"}}>📱 שלח</span>
            </a>
          ))}
        </div>
      )}
      {tab==="unreg"&&(unreg.length===0?<div style={{textAlign:"center",padding:"28px 0",color:C.muted}}><div style={{fontSize:36,marginBottom:8}}>🎉</div>כל התלמידים נרשמו!</div>:
        <>
          {unregWithPhone.map(s=>(
            <a key={s.id} href={`https://wa.me/${toIntl(s.phone)}?text=${encodeURIComponent(reminderUnregistered(data.teacherName,data.subject,data.date,link,s.name))}`} target="_blank" rel="noopener noreferrer"
              style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"12px 14px",borderRadius:10,border:`1.5px solid ${C.noshowB}44`,background:C.noshow,textDecoration:"none",color:C.text,marginBottom:8}}>
              <div>
                <div style={{fontWeight:700,fontSize:14}}>{s.name}</div>
                <div style={{fontSize:12,color:C.muted,marginTop:2}}>{s.phone}</div>
              </div>
              <span style={{background:"#25D366",color:"white",borderRadius:8,padding:"5px 12px",fontSize:13,fontWeight:700,whiteSpace:"nowrap"}}>📱 שלח</span>
            </a>
          ))}
          {unregNoPhone.length>0&&<div style={{background:C.border+"44",borderRadius:10,padding:"10px 14px",marginTop:8}}><div style={{fontSize:12,fontWeight:700,color:C.muted,marginBottom:6}}>ללא טלפון:</div>{unregNoPhone.map(s=><div key={s.id} style={{fontSize:13,color:C.muted,marginBottom:2}}>• {s.name}</div>)}</div>}
        </>
      )}
      <Btn ghost full onClick={onClose} style={{marginTop:16}}>סגור</Btn>
    </Modal>
  );
}

function DelayBanner({delay,name}){
  if(!delay||!delay.min) return null;
  return <div style={{background:C.noshow,border:`1.5px solid ${C.noshowB}`,borderRadius:10,padding:"10px 14px",marginBottom:14,fontSize:14,color:C.text,fontWeight:600}}>⏱ {name?name+" ":""}מתעכב/ת בכ-{delay.min} דקות. תודה על ההבנה 🙏</div>;
}
const addMin=(t,m)=>fromMin(toMin(t)+m);

function DelayModal({data,sessionId,onClose}){
  const [min,setMin]=useState(data.delay?.min||10);
  const [busy,setBusy]=useState(false);
  const pending=data.slots.filter(s=>s.booking?.phone&&!s.status&&s.type!=="break");
  const msg=(sl)=>`שלום ${sl.booking.parentName} 🙏\nעדכון קטן: ${data.teacherName}${data.subject?" ("+data.subject+")":""} מתעכב/ת בכ-${min} דקות.\nהשיחה על ${sl.booking.childName} שנקבעה ל-${sl.start} צפויה להתחיל בסביבות ${addMin(sl.start,min)}.\nתודה על ההבנה! 💚`;
  const apply=async(m)=>{ setBusy(true); try{ await db.setDelay(sessionId,m); }catch(e){ alert("השמירה נכשלה, נסי שוב."); } setBusy(false); };
  return(
    <Modal onClose={onClose} wide>
      <h3 style={{margin:"0 0 4px",color:C.primary}}>⏱ עדכון על עיכוב</h3>
      <p style={{margin:"0 0 12px",color:C.muted,fontSize:13}}>כמה דקות את/ה מתעכב/ת?</p>
      <div style={{display:"flex",gap:8,marginBottom:12}}>
        {[5,10,15,20,30].map(m=><button key={m} onClick={()=>setMin(m)} style={{flex:1,padding:"9px 0",borderRadius:9,border:`2px solid ${min===m?C.primary:C.border}`,background:min===m?C.light:"white",fontWeight:800,cursor:"pointer",fontFamily:"inherit"}}>{m}</button>)}
      </div>
      <div style={{display:"flex",gap:8,marginBottom:16}}>
        <Btn full color={C.warm} disabled={busy} onClick={()=>apply(min)}>{data.delay?.min?`עדכן בדף ההרשמה ל-${min} דק׳`:"הצג הודעה בדף ההורים"}</Btn>
        {data.delay?.min>0&&<Btn ghost disabled={busy} onClick={()=>apply(0)}>בטל עיכוב</Btn>}
      </div>
      <div style={{fontSize:13,fontWeight:700,color:C.muted,marginBottom:8}}>הודעה אישית בוואטסאפ ל-{pending.length} הורים שעוד לא נכנסו:</div>
      {pending.length===0&&<div style={{color:C.muted,fontSize:13}}>אין הורים ממתינים עם טלפון.</div>}
      {pending.map(sl=>(
        <a key={sl.id} href={`https://wa.me/${toIntl(sl.booking.phone)}?text=${encodeURIComponent(msg(sl))}`} target="_blank" rel="noopener noreferrer"
          style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"11px 14px",borderRadius:10,border:`1.5px solid ${C.border}`,background:C.card,textDecoration:"none",color:C.text,marginBottom:7}}>
          <div><div style={{fontWeight:700,fontSize:14}}>{sl.booking.parentName} · <span style={{color:C.muted,fontWeight:400}}>{sl.booking.childName}</span></div><div style={{fontSize:12,color:C.muted,direction:"ltr",textAlign:"right"}}>{sl.start} → {addMin(sl.start,min)}</div></div>
          <span style={{background:"#25D366",color:"white",borderRadius:8,padding:"5px 12px",fontSize:13,fontWeight:700}}>📱 שלח</span>
        </a>
      ))}
      <Btn ghost full onClick={onClose} style={{marginTop:12}}>סגור</Btn>
    </Modal>
  );
}

function HubBroadcast({hid,hub,teachers,students,onClose}){
  const link=`${window.location.href.split("?")[0]}?h=${hid}`;
  const [rows,setRows]=useState(null);
  const [msg,setMsg]=useState(`שלום! 🌱\nתזכורת: עדיין לא נרשמתם לשיחות הורים ביום ${fmtDate(hub.date)}.\nלהרשמה ובחירת שעות:\n${link}\nנשמח לראותכם! 💚`);
  const [copied,setCopied]=useState(false);
  useEffect(()=>{ let dead=false; db.scanBookings(teachers).then(r=>{ if(!dead) setRows(r); }).catch(()=>{ if(!dead) setRows([]); }); return ()=>{dead=true;}; },[]);
  const phones=new Set((rows||[]).map(r=>normPhone(r.booking.phone)));
  const kids=new Set((rows||[]).map(r=>nameKey(r.booking.childName)));
  const unreg=(students||[]).filter(st=>!studentPhones(st).some(p=>phones.has(normPhone(p)))&&!kids.has(nameKey(st.name)));
  const withPhone=unreg.filter(x=>studentPhones(x).some(p=>normPhone(p).length>=9)), noPhone=unreg.filter(x=>!studentPhones(x).some(p=>normPhone(p).length>=9));
  return(
    <Modal onClose={onClose} wide>
      <h3 style={{margin:"0 0 4px",color:C.primary}}>📣 הודעה למי שלא נרשם</h3>
      {rows===null?<p style={{color:C.muted}}>בודק מי נרשם...</p>:<>
        <p style={{margin:"0 0 10px",color:C.muted,fontSize:13}}>{unreg.length} מתוך {(students||[]).length} תלמידים עוד לא נרשמו אצל אף מורה.</p>
        <textarea value={msg} onChange={e=>setMsg(e.target.value)} style={{...iStyle,height:130,resize:"vertical",fontSize:13,lineHeight:1.6,marginBottom:8}}/>
        <div style={{display:"flex",gap:8,marginBottom:6}}>
          <Btn full sm color={copied?C.accent:C.primary} onClick={()=>navigator.clipboard.writeText(msg).then(()=>{setCopied(true);setTimeout(()=>setCopied(false),2000);})}>{copied?"✓ הועתק":"📋 העתק הודעה (לקבוצת וואטסאפ)"}</Btn>
        </div>
        <div style={{fontSize:12,color:C.muted,marginBottom:12}}>וואטסאפ לא מאפשר שליחה אוטומטית לכולם. כל לחיצה על "שלח" פותחת הודעה מוכנה להורה אחד.</div>
        {withPhone.map(st=>{ const ps=studentPhones(st).filter(p=>normPhone(p).length>=9).slice(0,2); return(
          <div key={st.id} style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:8,padding:"10px 14px",borderRadius:10,border:`1.5px solid ${C.noshowB}55`,background:C.noshow,marginBottom:7}}>
            <div style={{minWidth:0}}><div style={{fontWeight:700,fontSize:14}}>{st.name}</div>{st.class&&<div style={{fontSize:12,color:C.muted}}>כיתה {st.class}</div>}</div>
            <div style={{display:"flex",gap:6}}>{ps.map((ph,i)=><a key={i} href={`https://wa.me/${toIntl(ph)}?text=${encodeURIComponent(msg)}`} target="_blank" rel="noopener noreferrer" style={{background:"#25D366",color:"white",borderRadius:8,padding:"5px 11px",fontSize:13,fontWeight:700,textDecoration:"none",whiteSpace:"nowrap"}}>📱 {ps.length>1?`הורה ${i+1}`:"שלח"}</a>)}</div>
          </div>); })}
        {noPhone.length>0&&<div style={{background:C.border+"55",borderRadius:10,padding:"10px 14px",marginTop:6,fontSize:13,color:C.muted}}>ללא טלפון תקין: {noPhone.map(x=>x.name).join(", ")}</div>}
        {unreg.length===0&&<div style={{textAlign:"center",padding:"20px 0",color:C.muted}}>🎉 כולם נרשמו!</div>}
      </>}
      <Btn ghost full onClick={onClose} style={{marginTop:12}}>סגור</Btn>
    </Modal>
  );
}

function HubRosterModal({hid,hkey,jkey,onClose,add,existing}){
  const [text,setText]=useState(""); const [students,setStudents]=useState(null); const [err,setErr]=useState(""); const [busy,setBusy]=useState(false);
  const fromRows=rows=>{ const st=parseRosterRows(rows); setStudents(st); setErr(st.length?"":"לא זוהו תלמידים. בדקי את הפורמט."); };
  const fromText=t=>{ setText(t); fromRows(t.split("\n").map(l=>l.split(/\t|,/))); };
  const onFile=async e=>{
    const f=e.target.files[0]; if(!f) return; setErr("");
    try{
      const XLSX=await import("xlsx");
      const wb=XLSX.read(await f.arrayBuffer(),{type:"array"});
      fromRows(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,raw:false,defval:""}));
    }catch(x){ console.error(x); setErr("לא הצלחנו לקרוא את הקובץ."); }
  };
  const byClass=students?Object.entries(students.reduce((m,x)=>{ const k=x.class||"ללא כיתה"; m[k]=(m[k]||0)+1; return m; },{})):[];
  const noPhone=students?students.filter(x=>!x.phones.length).length:0;
  const save=async()=>{ setBusy(true); try{
      let all=students;
      if(add){
        const key=x=>String(x.name||"").trim().toLowerCase()+"|"+normClass(x.class);
        const have=new Set((existing||[]).map(key)); const stamp=Date.now().toString(36);
        all=[...(existing||[]),...students.filter(x=>!have.has(key(x))).map((x,i)=>({...x,id:"a"+stamp+i}))];
      }
      await db.saveHubRoster(hid,hkey,all,jkey); onClose(); }catch(e){ console.error(e); alert("השמירה נכשלה."); setBusy(false); } };
  return(
    <Modal wide onClose={onClose}>
      <h3 style={{margin:"0 0 4px",color:C.primary}}>{add?"➕ הוספת תלמידים לרשימה":"📋 רשימת תלמידים של בית הספר"}</h3>
      <p style={{margin:"0 0 12px",color:C.muted,fontSize:13}}>{add?"התלמידים החדשים יתווספו לרשימה הקיימת (בלי למחוק). שורה לכל תלמיד: שם, טלפון, כיתה.":"אפשר להעלות את \"דוח אלפון\" כמו שהוא (אקסל), או להדביק שורות בצורה: שם, טלפון, כיתה."}</p>
      <input type="file" accept=".xlsx,.xls,.csv,.txt" onChange={onFile} style={{marginBottom:10,fontSize:13}}/>
      <textarea value={text} onChange={e=>fromText(e.target.value)} placeholder={"נועה לוי, 0501234567, ז1"} style={{...iStyle,height:90,resize:"vertical",fontSize:13,marginBottom:10}}/>
      {err&&<div style={{color:C.danger,fontSize:13,marginBottom:8}}>{err}</div>}
      {students&&students.length>0&&<div style={{background:C.light,borderRadius:10,padding:"10px 14px",fontSize:13,marginBottom:12,lineHeight:1.8}}>
        <b>נמצאו {students.length} תלמידים</b><br/>{byClass.map(([k,v])=>`${k}: ${v}`).join(" · ")}<br/>{noPhone>0?`⚠️ ${noPhone} תלמידים בלי טלפון הורה`:"✓ לכולם יש טלפון הורה"}
      </div>}
      <div style={{display:"flex",gap:8}}><Btn full disabled={!students||!students.length||busy} onClick={save}>{busy?"⏳ שומר...":add?"✓ הוספה לרשימה":"✓ שמירת הרשימה"}</Btn><Btn ghost onClick={onClose}>ביטול</Btn></div>
    </Modal>
  );
}

function HubStaffCard({hid,staff,classes}){
  const [text,setText]=useState(""); const [fileList,setFileList]=useState(null); const [busy,setBusy]=useState(false); const [err,setErr]=useState("");
  const textList=parseStaffRows(text.split("\n").map(l=>l.trim()).filter(Boolean).map(l=>l.split(",")));
  const list=fileList||textList;
  const onFile=async e=>{
    const f=e.target.files[0]; if(!f) return; setErr("");
    try{ const XLSX=await import("xlsx"); const wb=XLSX.read(await f.arrayBuffer(),{type:"array"});
      const l=parseStaffRows(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,raw:false,defval:""}));
      setFileList(l); if(!l.length) setErr("לא זוהו מורים. בדקי את הכותרות (שם, תפקיד, מקצוע, כיתות)."); }
    catch(x){ console.error(x); setErr("לא הצלחנו לקרוא את הקובץ."); }
  };
  const template=async()=>{ const XLSX=await import("xlsx");
    const ws=XLSX.utils.aoa_to_sheet([["שם","תפקיד","מקצוע","כיתות","טלפון"],["רונית כהן","מחנך","","ז1","0501111111"],["דנה לוי","מחנך","","ז2","0502222222"],["אבי מזרחי","מקצועי","מתמטיקה","ז1 ז2","0503333333"],["מזכירות","מקצועי","תשלומי הורים","כל הכיתות","0504444444"]]);
    ws["!cols"]=[{wch:18},{wch:10},{wch:16},{wch:14},{wch:14}]; const wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb,ws,"מורים"); XLSX.writeFile(wb,"תבנית מורים.xlsx"); };
  const add=async()=>{ if(!list.length) return; setBusy(true); try{ await db.addStaff(hid,list); setText(""); setFileList(null); }catch(e){ alert("השמירה נכשלה."); } setBusy(false); };
  return(
    <div style={{background:C.card,borderRadius:14,border:`1.5px solid ${C.border}`,padding:16,margin:"4px 0 12px"}}>
      <div style={{fontWeight:800,fontSize:15,color:C.primary}}>👩‍🏫 רשימת מורים וכיתות</div>
      <div style={{fontSize:12,color:C.muted,margin:"2px 0 10px",lineHeight:1.6}}>המורים נכנסים עם מספר הטלפון שלהם והקוד (בלי לראות את שאר הצוות), ומקבלים אוטומטית את התלמידים של הכיתות שלהם. <b>מחנך</b> רואה את כיתתו. <b>מקצועי</b> רואה את כל הכיתות שהוא מלמד.{classes.length?` כיתות ברשימה: ${classes.join(", ")}`:""}</div>
      {staff.length>0&&<div style={{display:"flex",flexDirection:"column",gap:6,marginBottom:10}}>
        {staff.map(t=><div key={t.id} style={{display:"flex",alignItems:"center",gap:8,padding:"8px 12px",borderRadius:9,border:`1.5px solid ${C.border}`}}>
          <div style={{flex:1,minWidth:0}}><div style={{fontWeight:700,fontSize:14}}>{t.name}{t.subject?` · ${t.subject}`:""}</div><div style={{fontSize:12,color:C.muted}}>{t.role==="homeroom"?"מחנך/ת · ":"מקצועי/ת · "}{arr(t.classes).includes("*")?"כל הכיתות":arr(t.classes).join(", ")}</div></div>
          {!t.ph&&<Tag color={C.warm}>⚠️ אין טלפון</Tag>}<Tag color={t.sid?C.accent:C.muted}>{t.sid?"הצטרף/ה":"טרם"}</Tag>
          <button onClick={()=>{ if(window.confirm("למחוק את "+t.name+" מהרשימה?")) db.removeStaff(hid,t.id); }} style={{background:"none",border:"none",color:C.danger,cursor:"pointer",fontSize:16}}>✕</button>
        </div>)}
      </div>}
      <div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:8,alignItems:"center"}}>
        <input type="file" accept=".xlsx,.xls,.csv" onChange={onFile} style={{fontSize:13,maxWidth:"100%"}}/>
        <Btn sm ghost onClick={template}>⬇️ הורדת תבנית אקסל</Btn>
      </div>
      <textarea value={text} onChange={e=>{ setText(e.target.value); setFileList(null); }} placeholder={"או להדביק, שורה לכל מורה:\nרונית כהן, מחנך, ז1, 0501234567\nאבי לוי, מתמטיקה, ז1 ז2, 0507654321"} style={{...iStyle,height:80,resize:"vertical",fontSize:13,marginBottom:8}}/>
      {err&&<div style={{color:C.danger,fontSize:13,marginBottom:6}}>{err}</div>}
      {list.length>0&&<div style={{background:C.light,borderRadius:9,padding:"8px 12px",fontSize:13,marginBottom:8,lineHeight:1.7}}>
        נמצאו {list.length} מורים: {list.filter(x=>x.role==="homeroom").length} מחנכים, {list.filter(x=>x.role!=="homeroom").length} מקצועיים<br/>
        <span style={{color:C.muted,fontSize:12}}>{list.slice(0,4).map(x=>x.name).join(", ")}{list.length>4?"…":""}</span>
      </div>}
      <Btn sm disabled={busy||!list.length} onClick={add}>{busy?"⏳":`➕ הוספה לרשימה${list.length?` (${list.length})`:""}`}</Btn>
    </div>
  );
}

function StaffLogin({hid,hub,staff,onPick,jk}){
  const [ph,setPh]=useState(""); const [code,setCode]=useState(""); const [err,setErr]=useState(""); const [busy,setBusy]=useState(false); const [fails,setFails]=useState(0);
  const go=async()=>{
    setErr(""); setBusy(true);
    try{
      const h=await phoneHash(ph); const t=h?staff.find(x=>x.ph===h):null;
      const okCode=!hub.codeHash||(await codeHash(hid,code))===hub.codeHash;
      if(!t||!okCode){ setFails(f=>f+1); setErr("הפרטים לא נמצאו. בדקו את הטלפון והקוד, או פנו למנהל/ת."); }
      else if(t.sid){
        const tk=jk?await db.getTeacherKey(hid,jk,t.id):null;
        if(tk&&tk.sid&&tk.key){ window.location.href=`${window.location.href.split("?")[0]}?admin=${tk.sid}&k=${tk.key}`; return; }
        setErr("כבר פתחת לוח, אבל אין לנו קישור שמור. היכנסו מהקישור האישי שקיבלתם, או פנו למנהל/ת.");
      }
      else onPick(t);
    }catch(e){ console.error(e); setErr("משהו השתבש, נסו שוב."); }
    setBusy(false);
  };
  const locked=fails>=6;
  return(
    <div style={{minHeight:"100vh",background:C.bg,fontFamily:"'Heebo','Arial Hebrew',Arial,sans-serif",direction:"rtl",color:C.text}}>
      <div style={{background:GRAD,padding:"14px 20px"}}><div style={{maxWidth:480,margin:"0 auto"}}><h1 style={{color:"white",margin:0,fontSize:17,fontWeight:800}}>📅 {hub.name}</h1></div></div>
      <div style={{maxWidth:480,margin:"0 auto",padding:"24px 16px"}}>
        <h2 style={{fontSize:18,fontWeight:800,color:C.primary,margin:"0 0 4px"}}>כניסת צוות 🔐</h2>
        <p style={{color:C.muted,fontSize:14,margin:"0 0 16px"}}>הקלידו את מספר הטלפון שלכם ואת הקוד שקיבלתם מההנהלה.</p>
        <div style={{background:C.card,borderRadius:14,border:`1.5px solid ${C.border}`,padding:18,display:"flex",flexDirection:"column",gap:14}}>
          <div><Lbl>טלפון נייד</Lbl><input style={iStyle} type="tel" inputMode="tel" placeholder="050-1234567" value={ph} onChange={e=>setPh(e.target.value)}/></div>
          {hub.codeHash&&<div><Lbl>קוד כניסה</Lbl><input style={iStyle} type="password" inputMode="numeric" placeholder="••••" value={code} onChange={e=>setCode(e.target.value)} onKeyDown={e=>e.key==="Enter"&&ph&&!busy&&!locked&&go()}/></div>}
          {err&&<div style={{color:C.danger,fontSize:13}}>{err}</div>}
          {locked&&<div style={{color:C.danger,fontSize:13}}>יותר מדי ניסיונות. רעננו את הדף או פנו למנהל/ת.</div>}
          <Btn full disabled={!ph.trim()||busy||locked||(hub.codeHash&&!code.trim())} onClick={go}>{busy?"⏳ בודק...":"כניסה ←"}</Btn>
        </div>
        <p style={{color:C.muted,fontSize:12,marginTop:12}}>הטלפון שלכם לא ברשימה? פנו למנהל/ת.</p>
      </div>
      <Footer/>
    </div>
  );
}

function StaffPick({hub,staff,onPick}){
  return(
    <div style={{minHeight:"100vh",background:C.bg,fontFamily:"'Heebo','Arial Hebrew',Arial,sans-serif",direction:"rtl",color:C.text}}>
      <div style={{background:GRAD,padding:"14px 20px"}}><div style={{maxWidth:480,margin:"0 auto"}}><h1 style={{color:"white",margin:0,fontSize:17,fontWeight:800}}>📅 {hub.name}</h1></div></div>
      <div style={{maxWidth:480,margin:"0 auto",padding:"24px 16px"}}>
        <h2 style={{fontSize:18,fontWeight:800,color:C.primary,margin:"0 0 4px"}}>מי את/ה?</h2>
        <p style={{color:C.muted,fontSize:14,margin:"0 0 16px"}}>בחרו את השם שלכם מהרשימה כדי לפתוח לוח.</p>
        {staff.map(t=><button key={t.id} disabled={!!t.sid} onClick={()=>onPick(t)} style={{display:"flex",width:"100%",alignItems:"center",justifyContent:"space-between",padding:"13px 16px",marginBottom:8,borderRadius:12,border:`2px solid ${C.border}`,background:t.sid?"#f3f3f3":"white",color:t.sid?C.muted:C.text,cursor:t.sid?"not-allowed":"pointer",fontFamily:"inherit",fontSize:15,fontWeight:700,textAlign:"right"}}>
          <span>{t.name}{t.subject?<span style={{fontWeight:400,color:C.muted}}> · {t.subject}</span>:null}</span>{t.sid&&<Tag color={C.muted}>כבר הצטרף/ה</Tag>}
        </button>)}
        <p style={{color:C.muted,fontSize:12}}>השם שלכם לא ברשימה? פנו למנהל/ת.</p>
      </div>
      <Footer/>
    </div>
  );
}

// ── DASHBOARD ─────────────────────────────────────────────────────────────────
function RecModal({data,sessionId,st,onClose}){
  const [list,setList]=useState(null); const [sel,setSel]=useState([]); const [busy,setBusy]=useState(false); const [done,setDone]=useState(false);
  useEffect(()=>{ db.getHubTeachers(data.hid).then(l=>setList(l.filter(t=>t.sid!==sessionId))).catch(()=>setList([])); },[]);
  const toggle=sid=>setSel(x=>x.includes(sid)?x.filter(y=>y!==sid):[...x,sid]);
  const link=`${window.location.href.split("?")[0]}?h=${data.hid}`;
  const chosen=(list||[]).filter(t=>sel.includes(t.sid));
  const ph=(st.phones&&st.phones[0])||st.phone||"";
  const msg=`שלום 🙂 כאן ${data.teacherName}. מומלץ לתאם שיחה על ${st.name} גם עם: ${chosen.map(t=>t.name+(t.subject?` (${t.subject})`:"")).join(", ")}.\nלקביעת שעה: ${link}`;
  const save=async()=>{ setBusy(true); try{ await db.recommend(sel,st,data.teacherName); setDone(true); }catch(e){ console.error(e); alert("השמירה נכשלה."); } setBusy(false); };
  return(
    <Modal onClose={onClose}>
      <h3 style={{margin:"0 0 4px",color:C.primary}}>📌 המלצה לשיחה אצל מורה נוספת</h3>
      <p style={{margin:"0 0 12px",color:C.muted,fontSize:13}}>{st.name}{st.class?` · ${st.class}`:""}: ההורה יראה ⭐ אצל המורים שתבחרי, והמורים יראו שהומלצה שיחה.</p>
      {list===null?<div style={{color:C.muted}}>טוען מורים...</div>
        :list.length===0?<div style={{color:C.muted,fontSize:13}}>עוד אין מורים אחרים שהצטרפו.</div>
        :<div style={{display:"flex",flexDirection:"column",gap:6,marginBottom:14,maxHeight:260,overflowY:"auto"}}>
          {list.map(t=><label key={t.sid} style={{display:"flex",alignItems:"center",gap:10,padding:"9px 12px",borderRadius:10,border:`1.5px solid ${sel.includes(t.sid)?C.primary:C.border}`,cursor:"pointer"}}>
            <input type="checkbox" checked={sel.includes(t.sid)} onChange={()=>toggle(t.sid)} style={{width:18,height:18,accentColor:C.primary}}/>
            <span style={{fontWeight:700,fontSize:14}}>{t.name}</span><span style={{fontSize:12,color:C.muted}}>{t.subject}</span>
          </label>)}
        </div>}
      {!done?<div style={{display:"flex",gap:8}}><Btn full disabled={busy||!sel.length} onClick={save}>{busy?"⏳ שומר...":"✓ שמירת המלצה"}</Btn><Btn ghost onClick={onClose}>ביטול</Btn></div>
        :<div>
          <div style={{background:C.light,borderRadius:10,padding:"9px 12px",fontSize:14,color:C.primary,fontWeight:700,marginBottom:10}}>✓ נשמר! ההורה יראה ⭐ אצל {chosen.map(t=>t.name).join(", ")}</div>
          {ph&&<a href={`https://wa.me/${toIntl(ph)}?text=${encodeURIComponent(msg)}`} target="_blank" rel="noopener noreferrer" style={{display:"block",textAlign:"center",background:"#25D366",color:"white",borderRadius:10,padding:"11px",fontWeight:800,textDecoration:"none",marginBottom:8}}>📱 שלחי להורה בוואטסאפ</a>}
          <Btn ghost full onClick={onClose}>סגירה</Btn>
        </div>}
    </Modal>
  );
}

function Dashboard({data,sessionId,adminKey}){
  const [tab,setTab]=useState("schedule");
  const [others,setOthers]=useState([]); const [othBusy,setOthBusy]=useState(false);
  const loadOthers=async()=>{ if(!data.hid) return; setOthBusy(true); try{ const ts=(await db.getHubTeachers(data.hid)).filter(t=>t.sid!==sessionId); const r=await db.scanBookings(ts); setOthers(r.filter(x=>!x.booking.cont)); }catch(e){ console.error(e); } setOthBusy(false); };
  useEffect(()=>{ if(tab==="roster") loadOthers(); },[tab]);
  const elsewhere=st=>others.filter(o=>nameKey(o.booking.childName)===nameKey(st.name)||studentPhones(st).some(p=>normPhone(p)&&normPhone(p)===normPhone(o.booking.phone))).sort((a,b)=>a.start.localeCompare(b.start));
  const [rq,setRq]=useState(""); const [rc,setRc]=useState(""); const [rg,setRg]=useState("");
  const [syncMsg,setSyncMsg]=useState(""); const [addF,setAddF]=useState(null);
  const [activeSlot,setActiveSlot]=useState(null);
  const [manSlot,setManSlot]=useState(null); const [manF,setManF]=useState({parentName:"",phone:"",childName:"",span:1}); const [manBusy,setManBusy]=useState(false);
  const [recSt,setRecSt]=useState(null); const [recs,setRecs]=useState([]);
  useEffect(()=>onValue(ref(_db,`invite:${sessionId}/recs`),sn=>setRecs(sn.exists()?Object.values(sn.val()):[]),()=>{}),[sessionId]);
  const [shareOpen,setShareOpen]=useState(false);
  const [remindOpen,setRemindOpen]=useState(false);
  const [delayOpen,setDelayOpen]=useState(false);
  const [nameEd,setNameEd]=useState(null);
  const [extOpen,setExtOpen]=useState(false); const [extEnd,setExtEnd]=useState("");
  const [exporting,setExporting]=useState(false);

  const save=async(nd)=>{ try{ await db.saveChanges(sessionId,adminKey,data,nd); }catch(e){ console.error(e); alert("השמירה נכשלה, נסי שוב."); } };
  const toggleBreak=async(id)=>{ const slots=data.slots.map(s=>s.id!==id?s:{...s,type:s.type==="break"?"free":"break",booking:null,status:null,note:""}); await save({...data,slots}); };
  const cancelSlot=async(id)=>{ const slots=data.slots.map(s=>(s.id===id||(s.booking&&s.booking.cont===id))?{...s,booking:null,type:"free",status:null,note:""}:s); await save({...data,slots}); };
  // next slot after a call (and its continuations) if it's free
  const nextFreeAfter=(id)=>{ const i=data.slots.findIndex(s=>s.id===id); let last=i; data.slots.forEach((s,k)=>{ if(s.booking&&s.booking.cont===id&&k>last) last=k; }); const nx=data.slots[last+1]; return nx&&nx.type==="free"&&!nx.booking?nx:null; };
  const extendSlot=async(id)=>{
    const nx=nextFreeAfter(id); if(!nx){ alert("השעה הבאה תפוסה או סגורה, אי אפשר להאריך."); return; }
    const slots=data.slots.map(s=>{
      if(s.id===nx.id) return {...s,type:"booked",booking:{parentName:data.slots.find(x=>x.id===id).booking.parentName,phone:data.slots.find(x=>x.id===id).booking.phone||"",childName:data.slots.find(x=>x.id===id).booking.childName,cont:id},status:null,note:""};
      if(s.id===id) return {...s,booking:{...s.booking,conts:[...arr(s.booking.conts),nx.id]}};
      return s;
    });
    await save({...data,slots});
  };
  const handleSlotSave=async({status,note,moveTo})=>{
    let slots=[...data.slots];
    if(moveTo) slots=slots.map(s=>s.booking&&s.booking.cont===activeSlot.id?{...s,booking:null,type:"free",status:null,note:""}:s);
    const idx=slots.findIndex(s=>s.id===activeSlot.id);
    if(moveTo){ const ti=slots.findIndex(s=>s.id===moveTo); slots[ti]={...slots[ti],booking:slots[idx].booking,type:"booked",status:"changed",note:"שונה שעה"}; slots[idx]={...slots[idx],booking:null,type:"free",status:null,note:""}; }
    else slots[idx]={...slots[idx],status,note};
    await save({...data,slots}); setActiveSlot(null);
  };

  const booked=data.slots.filter(s=>s.booking&&!s.booking.cont);
  const arrived=data.slots.filter(s=>s.status==="arrived");
  const cancelled=data.slots.filter(s=>s.status==="cancelled");
  const noshow=data.slots.filter(s=>s.status==="noshow");
  const pending=booked.filter(s=>!s.status);
  const free=data.slots.filter(s=>s.type==="free"&&!s.booking);
  const regNames=booked.map(s=>s.booking.childName.trim().toLowerCase());
  const unregistered=(data.students||[]).filter(s=>s.inv!==false&&!kidBooked(s,data.slots));
  const rClasses=[...new Set((data.students||[]).map(x=>x.class).filter(Boolean))].sort();
  const rGrades=[...new Set(rClasses.map(gradeOf))]; const needGrade=rGrades.length>1;
  const classesShown=needGrade?rClasses.filter(c=>gradeOf(c)===rg):rClasses;
  const effRc=rc||((!needGrade||rg)&&classesShown.length===1&&rClasses.length>1?classesShown[0]:"");
  const needPick=rClasses.length>1&&!effRc&&!rq.trim();
  const shown=(data.students||[]).filter(x=>(!effRc||x.class===effRc)&&(!rq.trim()||x.name.includes(rq.trim())));
  const rlink=data.hid?`${window.location.href.split("?")[0]}?h=${data.hid}`:`${window.location.href.split("?")[0]}?s=${sessionId}`;
  const sync=async(silent)=>{
    if(!data.hid||!data.jk) return;
    try{
      const cur=data.students||[]; const ns=await db.syncFromHub(data.hid,data.jk,sessionId,cur);
      if(ns){ await save({...data,students:ns}); await db.setInvite(sessionId,ns); setSyncMsg(`✓ נוספו ${ns.length-cur.length} תלמידים חדשים מרשימת בית הספר`); }
      else if(!silent) setSyncMsg("הרשימה מעודכנת ✓");
    }catch(e){ console.error(e); if(!silent) setSyncMsg("הרענון נכשל, נסי שוב."); }
  };
  useEffect(()=>{ sync(true); },[data.hid,data.jk]);
  const addStudent=async()=>{
    const nm=addF.name.trim(); if(!nm) return; const ph=addF.phone.trim();
    const st={id:"m"+Date.now().toString(36),name:nm,class:addF.cls.trim(),phone:ph,phones:ph?[ph]:[],inv:true};
    const students=[...(data.students||[]),st]; await save({...data,students}); try{ await db.setInvite(sessionId,students); }catch(e){ console.error(e); }
    setAddF(null); setSyncMsg("✓ התלמיד/ה נוסף/ה");
  };
  const setInv=async(ids,val)=>{ const set_=new Set(ids); const students=data.students.map(x=>set_.has(x.id)?{...x,inv:val}:x); await save({...data,students}); try{ await db.setInvite(sessionId,students); }catch(e){ console.error(e); } };

  const slotStyle={
    arrived:{bg:C.arrived,border:C.arrivedB,tag:{color:C.accent,label:"✅ התקיימה"}},
    cancelled:{bg:C.cancelled,border:C.cancelledB,tag:{color:C.danger,label:"❌ ביטל/ה"}},
    noshow:{bg:C.noshow,border:C.noshowB,tag:{color:C.warm,label:"⏳ לא התקיימה"}},
    changed:{bg:C.changed,border:C.changedB,tag:{color:"#5B6FD4",label:"🔄 שונה שעה"}},
  };

  return(
    <div style={{minHeight:"100vh",background:C.bg,fontFamily:"'Heebo','Arial Hebrew',Arial,sans-serif",direction:"rtl",color:C.text}}>
      {nameEd&&<div style={{position:"fixed",inset:0,background:"#0008",zIndex:300,display:"flex",alignItems:"center",justifyContent:"center",padding:16}} onClick={()=>setNameEd(null)}>
        <div style={{background:"white",borderRadius:16,padding:20,width:"100%",maxWidth:380,direction:"rtl"}} onClick={e=>e.stopPropagation()}>
          <div style={{fontWeight:800,fontSize:17,marginBottom:12}}>✏️ עריכת שם</div>
          <input style={{...iStyle,marginBottom:8}} placeholder="שם מלא (פרטי ומשפחה)" value={nameEd.name} onChange={e=>setNameEd({...nameEd,name:e.target.value})}/>
          <input style={{...iStyle,marginBottom:12}} placeholder="מקצוע / תפקיד (אפשר להשאיר ריק)" value={nameEd.subject} onChange={e=>setNameEd({...nameEd,subject:e.target.value})}/>
          <div style={{display:"flex",gap:8}}>
            <Btn full disabled={!nameEd.name.trim()} onClick={async()=>{ try{ await db.renameTeacher(sessionId,data.hid,nameEd.name.trim(),nameEd.subject.trim()); setNameEd(null); }catch(e){ alert("השמירה נכשלה."); } }}>שמירה</Btn>
            <Btn ghost onClick={()=>setNameEd(null)}>ביטול</Btn>
          </div>
        </div>
      </div>}
      <div style={{background:C.primary,position:"sticky",top:0,zIndex:100,boxShadow:"0 2px 12px #0004"}}>
        <div style={{maxWidth:620,margin:"0 auto",padding:"12px 16px",display:"flex",alignItems:"center",justifyContent:"space-between"}}>
          <div>
            <h1 style={{color:"white",margin:0,fontSize:16,fontWeight:800}}>📅 {data.teacherName}{data.subject?` · ${data.subject}`:""} <span onClick={()=>setNameEd({name:data.teacherName,subject:data.subject||""})} style={{cursor:"pointer",fontSize:13}} title="עריכת שם">✏️</span></h1>
            <div style={{color:"#D8E2FF",fontSize:12,marginTop:1}}>{fmtDate(data.date)}</div>
          </div>
          <div style={{display:"flex",gap:7}}>
            <Btn sm color={C.warm} onClick={()=>setShareOpen(true)}>📤 הזמנה</Btn>
            <Btn sm color={C.purple} onClick={()=>setRemindOpen(true)}>🔔</Btn>
            <Btn sm color={data.delay?.min?C.danger:C.gold} onClick={()=>setDelayOpen(true)}>⏱ עיכוב</Btn>
            <Btn sm ghost onClick={()=>printSchedule(data)}>🖨️</Btn>
            <Btn sm color={C.gold} disabled={exporting} onClick={async()=>{setExporting(true);try{await exportXLSX(data);}catch(e){alert(e.message);}finally{setExporting(false);}}}>
              {exporting?"...":"📊"}
            </Btn>
          </div>
        </div>
      </div>

      <div style={{maxWidth:620,margin:"0 auto",padding:"16px 14px"}}>
        <div style={{display:"grid",gridTemplateColumns:"repeat(5,1fr)",gap:7,marginBottom:16}}>
          {[["נרשמו",booked.length,C.primary],["התקיימו",arrived.length,C.accent],["בוטלו",cancelled.length,C.danger],["ממתין",pending.length,C.warm],["פנויים",free.length,C.muted]].map(([l,v,col])=>(
            <div key={l} style={{background:C.card,border:`1.5px solid ${C.border}`,borderRadius:10,padding:"9px 6px",textAlign:"center"}}>
              <div style={{fontSize:20,fontWeight:900,color:col}}>{v}</div>
              <div style={{fontSize:11,color:C.muted}}>{l}</div>
            </div>
          ))}
        </div>

        {unregistered.length>0&&(
          <div style={{background:C.noshow,border:`1.5px solid ${C.noshowB}55`,borderRadius:12,padding:"12px 16px",marginBottom:14,display:"flex",alignItems:"center",justifyContent:"space-between"}}>
            <div style={{fontSize:14,color:C.warm,fontWeight:700}}>⚠️ {unregistered.length} תלמידים עדיין לא נרשמו</div>
            <Btn sm color={C.warm} onClick={()=>setRemindOpen(true)}>שלח תזכורת</Btn>
          </div>
        )}

        <div style={{display:"flex",gap:0,marginBottom:14,background:C.border+"55",borderRadius:10,padding:3}}>
          {[["schedule","לוח שעות"],["tracking","מעקב ביום"],["roster","רשימת תלמידים"]].map(([t,l])=>(
            <button key={t} onClick={()=>setTab(t)} style={{flex:1,padding:"8px",borderRadius:8,border:"none",background:tab===t?C.card:"transparent",color:tab===t?C.primary:C.muted,fontWeight:700,fontSize:13,cursor:"pointer",fontFamily:"inherit",transition:"all .15s"}}>{l}</button>
          ))}
        </div>

        {tab==="schedule"&&(
          <div style={{display:"flex",flexDirection:"column",gap:7}}>
            {data.slots.map(sl=>{
              const isBooked=!!sl.booking,isBreak=sl.type==="break",isCont=!!(sl.booking&&sl.booking.cont);
              const ss=sl.status?slotStyle[sl.status]:null;
              let bg=C.card,border=C.border;
              if(isBreak){bg="#F3EFF9";border=C.purple;}
              else if(ss){bg=ss.bg;border=ss.border;}
              else if(isBooked){bg="#F0F7FF";border="#90BEE8";}
              return(
                <div key={sl.id} style={{display:"flex",alignItems:"center",gap:10,padding:"11px 14px",borderRadius:10,border:`1.5px solid ${border}`,background:bg,cursor:isBooked&&!isCont?"pointer":"default",transition:"all .15s",marginRight:isCont?14:0}} onClick={()=>isBooked&&!isCont&&setActiveSlot(sl)}>
                  <span style={{fontWeight:700,fontSize:13,direction:"ltr",whiteSpace:"nowrap",minWidth:100}}>{sl.start} – {sl.end}</span>
                  <div style={{flex:1,minWidth:0}}>
                    {isCont&&<span style={{fontSize:13,color:C.muted}}>↳ המשך שיחה · {sl.booking.childName}</span>}
                    {isBooked&&!isCont&&<div><span style={{fontWeight:700,fontSize:14,color:C.primary}}>{sl.booking.parentName}</span><span style={{color:C.muted,fontSize:13}}> · {sl.booking.childName}</span></div>}
                    {isBreak&&<span style={{fontSize:13,color:C.purple,fontWeight:600}}>☕ הפסקה</span>}
                    {!isBooked&&!isBreak&&<span style={{fontSize:13,color:C.muted}}>פנוי</span>}
                  </div>
                  <div style={{display:"flex",gap:6,alignItems:"center"}}>
                    {ss&&<Tag color={ss.tag.color}>{ss.tag.label}</Tag>}
                    {sl.note&&<span title={sl.note} style={{fontSize:14,cursor:"help"}}>📝</span>}
                    {!isBooked&&!isBreak&&<button title="הוספת שיחה ידנית" onClick={e=>{e.stopPropagation();setManF({parentName:"",phone:"",childName:"",span:1});setManSlot(sl);}} style={{background:C.accent+"18",color:C.accent,border:`1px solid ${C.accent}44`,borderRadius:7,width:28,height:28,cursor:"pointer",fontWeight:800,fontSize:15,fontFamily:"inherit"}}>+</button>}
                    {!isBooked&&<button onClick={e=>{e.stopPropagation();toggleBreak(sl.id);}} style={{background:isBreak?C.accent+"22":C.purple+"18",color:isBreak?C.accent:C.purple,border:`1px solid ${isBreak?C.accent:C.purple}33`,borderRadius:7,width:28,height:28,cursor:"pointer",fontSize:14,fontFamily:"inherit"}}>{isBreak?"↺":"☕"}</button>}
                    {isBooked&&!isCont&&nextFreeAfter(sl.id)&&<button title="הארכת השיחה בשעה נוספת" onClick={e=>{e.stopPropagation();extendSlot(sl.id);}} style={{background:C.accent+"18",color:C.accent,border:`1px solid ${C.accent}44`,borderRadius:7,minWidth:28,height:28,cursor:"pointer",fontWeight:800,fontSize:13,fontFamily:"inherit",padding:"0 6px"}}>⏩</button>}
                    {isBooked&&!isCont&&<button onClick={e=>{e.stopPropagation();cancelSlot(sl.id);}} style={{background:C.danger+"18",color:C.danger,border:`1px solid ${C.danger}33`,borderRadius:7,width:28,height:28,cursor:"pointer",fontWeight:800,fontSize:12,fontFamily:"inherit"}}>✕</button>}
                  </div>
                </div>
              );
            })}
            {!extOpen
              ?<button onClick={()=>{ const last=data.slots[data.slots.length-1]; setExtEnd(last?fromMin(toMin(last.end)+(data.duration||10)*3):""); setExtOpen(true); }} style={{padding:"12px",borderRadius:10,border:`2px dashed ${C.accent}`,background:"white",color:C.accent,fontWeight:700,fontSize:14,cursor:"pointer",fontFamily:"inherit"}}>➕ הוספת שעות אחרי סוף היום</button>
              :<div style={{padding:14,borderRadius:12,border:`1.5px solid ${C.accent}`,background:"white"}}>
                <div style={{fontWeight:700,color:C.primary,marginBottom:4}}>עד איזו שעה להאריך?</div>
                <div style={{fontSize:12,color:C.muted,marginBottom:8}}>היום מסתיים כרגע ב-{data.slots.length?data.slots[data.slots.length-1].end:data.endTime}. השעות החדשות יתווספו אחריו, בנות {data.duration||10} דקות.</div>
                <input type="time" value={extEnd} onChange={e=>setExtEnd(e.target.value)} style={{...iStyle,marginBottom:10,direction:"ltr"}}/>
                <div style={{display:"flex",gap:8}}>
                  <Btn full disabled={!extEnd||!data.slots.length||toMin(extEnd)<=toMin(data.slots[data.slots.length-1].end)} onClick={async()=>{
                    const last=data.slots[data.slots.length-1]; const dur=data.duration||10;
                    const add=genSlots(last.end,extEnd,dur);
                    if(!add.length){ alert("הטווח קצר מדי לשיחה אחת."); return; }
                    await save({...data,slots:[...data.slots,...add]});
                    try{ await db.extendDay(sessionId,add[add.length-1].end); }catch(e){ console.error(e); }
                    setExtOpen(false);
                  }}>הוספה</Btn>
                  <Btn ghost onClick={()=>setExtOpen(false)}>ביטול</Btn>
                </div>
              </div>}
          </div>
        )}

        {tab==="tracking"&&(
          <div style={{display:"flex",flexDirection:"column",gap:14}}>
            {pending.length>0&&(
              <div>
                <div style={{fontSize:13,fontWeight:700,color:C.warm,marginBottom:8,display:"flex",alignItems:"center",gap:6}}>
                  <span style={{background:C.warm,color:"white",borderRadius:20,padding:"2px 9px",fontSize:12}}>{pending.length}</span> ממתינים לסימון
                </div>
                <div style={{display:"flex",flexDirection:"column",gap:6}}>
                  {pending.map(sl=>(
                    <div key={sl.id} style={{padding:"12px 14px",borderRadius:10,border:`1.5px solid ${C.border}`,background:C.card,display:"flex",alignItems:"center",justifyContent:"space-between",cursor:"pointer"}} onClick={()=>setActiveSlot(sl)}>
                      <div>
                        <div style={{fontWeight:700,color:C.primary}}>{sl.booking.parentName} <span style={{color:C.muted,fontWeight:400}}>· {sl.booking.childName}</span></div>
                        <div style={{fontSize:12,color:C.muted,direction:"ltr",marginTop:2}}>{sl.start} – {sl.end}{sl.booking.phone&&` · ${sl.booking.phone}`}</div>
                      </div>
                      <span style={{color:C.muted,fontSize:13}}>סמן ←</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {[{list:arrived,label:"התקיימו",color:C.accent,icon:"✅"},{list:cancelled,label:"בוטלו",color:C.danger,icon:"❌"},{list:noshow,label:"לא התקיימו",color:C.warm,icon:"⏳"}].filter(g=>g.list.length>0).map(g=>(
              <div key={g.label}>
                <div style={{fontSize:13,fontWeight:700,color:g.color,marginBottom:8,display:"flex",alignItems:"center",gap:6}}>
                  <span style={{background:g.color,color:"white",borderRadius:20,padding:"2px 9px",fontSize:12}}>{g.list.length}</span> {g.label}
                </div>
                <div style={{display:"flex",flexDirection:"column",gap:6}}>
                  {g.list.map(sl=>(
                    <div key={sl.id} style={{padding:"11px 14px",borderRadius:10,border:`1.5px solid ${g.color}44`,background:g.color+"11",display:"flex",alignItems:"center",justifyContent:"space-between",cursor:"pointer"}} onClick={()=>setActiveSlot(sl)}>
                      <div>
                        <div style={{fontWeight:700,color:C.primary}}>{sl.booking.parentName} <span style={{color:C.muted,fontWeight:400}}>· {sl.booking.childName}</span></div>
                        <div style={{fontSize:12,color:C.muted,direction:"ltr",marginTop:1}}>{sl.start}{sl.note&&` · 📝 ${sl.note}`}</div>
                      </div>
                      <span style={{fontSize:18}}>{g.icon}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
            {booked.length===0&&<div style={{textAlign:"center",padding:"40px 20px",color:C.muted}}><div style={{fontSize:40,marginBottom:10}}>📭</div>אין הרשמות עדיין</div>}
          </div>
        )}

        {tab==="roster"&&(
          <div>
            <div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:10}}>
              <Btn sm ghost onClick={()=>setAddF({name:"",cls:"",phone:""})}>➕ הוספת תלמיד</Btn>
              {data.hid&&data.jk&&<Btn sm ghost onClick={()=>{ setSyncMsg(""); sync(false); }}>🔄 רענון מרשימת בית הספר</Btn>}
              {data.hid&&<Btn sm ghost disabled={othBusy} onClick={loadOthers}>{othBusy?"⏳ טוען...":"📅 רענון שיחות אצל מורים אחרים"}</Btn>}
            </div>
            {recs.length>0&&<div style={{background:C.noshow,border:`1.5px solid ${C.warm}66`,borderRadius:12,padding:"10px 14px",marginBottom:12}}>
              <div style={{fontWeight:800,fontSize:14,color:C.primary,marginBottom:4}}>📌 הומלצו לשיחה אצלך ({recs.length})</div>
              {recs.map((r,i)=><div key={i} style={{fontSize:13,color:C.text}}>{r.name}{r.class?` · ${r.class}`:""} <span style={{color:C.muted}}>· מומלץ/ת על ידי {r.by}</span></div>)}
              <div style={{fontSize:11,color:C.muted,marginTop:4}}>המחנך/ת מזמינ/ה את ההורים, והם יראו ⭐ אצלך כשהם נכנסים.</div>
            </div>}
            {syncMsg&&<div style={{background:C.light,borderRadius:9,padding:"7px 12px",fontSize:13,marginBottom:10,color:C.primary}}>{syncMsg}</div>}
            {addF&&<div style={{background:C.card,border:`1.5px solid ${C.border}`,borderRadius:12,padding:12,marginBottom:12,display:"flex",flexDirection:"column",gap:8}}>
              <input style={iStyle} placeholder="שם התלמיד/ה *" value={addF.name} onChange={e=>setAddF({...addF,name:e.target.value})}/>
              <div style={{display:"flex",gap:8}}><input style={iStyle} placeholder="כיתה (ז1)" value={addF.cls} onChange={e=>setAddF({...addF,cls:e.target.value})}/><input style={iStyle} type="tel" placeholder="טלפון הורה" value={addF.phone} onChange={e=>setAddF({...addF,phone:e.target.value})}/></div>
              <div style={{display:"flex",gap:8}}><Btn sm disabled={!addF.name.trim()} onClick={addStudent}>✓ הוספה</Btn><Btn sm ghost onClick={()=>setAddF(null)}>ביטול</Btn></div>
            </div>}
            {(!data.students||data.students.length===0)
              ?<div style={{textAlign:"center",padding:"40px 20px",color:C.muted}}><div style={{fontSize:40,marginBottom:10}}>📋</div>לא הוזנה רשימת תלמידים</div>
              :<>
                <div style={{fontSize:13,fontWeight:700,color:C.muted,marginBottom:4}}>{data.students.length} תלמידים · {data.students.filter(x=>x.inv!==false).length} מוזמנים · {unregistered.length} מוזמנים שלא נרשמו</div>
                <div style={{fontSize:12,color:C.muted,marginBottom:10}}>סמני ✓ ליד מי שאת רוצה להזמין. ההורה יראה ⭐ "הוזמנת" אצלך, ותוכלי לשלוח לו הזמנה בוואטסאפ.</div>
                <div style={{display:"flex",gap:8,marginBottom:8,flexWrap:"wrap"}}>
                  <input style={{...iStyle,flex:1,minWidth:130}} placeholder="🔍 חיפוש שם..." value={rq} onChange={e=>setRq(e.target.value)}/>
                  </div>
                {rClasses.length>1&&<>
                  {needGrade&&<div style={{display:"flex",gap:6,flexWrap:"wrap",marginBottom:8}}>
                    <span style={{fontSize:12,color:C.muted,alignSelf:"center"}}>שכבה:</span>
                    {rGrades.map(g=>{ const n=data.students.filter(x=>gradeOf(x.class)===g).length, on=rg===g; return <button key={g} onClick={()=>{ setRg(on?"":g); setRc(""); }} style={{padding:"6px 14px",borderRadius:20,border:`2px solid ${on?C.primary:C.border}`,background:on?C.primary:"white",color:on?"white":C.text,fontWeight:700,fontSize:14,cursor:"pointer",fontFamily:"inherit"}}>{g||"ללא"} <span style={{opacity:.7,fontWeight:500,fontSize:12}}>({n})</span></button>; })}
                  </div>}
                  {(!needGrade||rg)&&classesShown.length>1&&<div style={{display:"flex",gap:6,flexWrap:"wrap",marginBottom:10}}>
                    <span style={{fontSize:12,color:C.muted,alignSelf:"center"}}>כיתה:</span>
                    {classesShown.map(c=>{ const n=data.students.filter(x=>x.class===c).length, on=effRc===c; return <button key={c} onClick={()=>setRc(on?"":c)} style={{padding:"6px 14px",borderRadius:20,border:`2px solid ${on?C.primary:C.border}`,background:on?C.primary:"white",color:on?"white":C.text,fontWeight:700,fontSize:14,cursor:"pointer",fontFamily:"inherit"}}>{c} <span style={{opacity:.7,fontWeight:500,fontSize:12}}>({n})</span></button>; })}
                  </div>}
                  {needPick&&<div style={{textAlign:"center",padding:"22px 12px",color:C.muted,fontSize:14,border:`1.5px dashed ${C.border}`,borderRadius:12}}>👆 {needGrade&&!rg?"בחרי שכבה, ואז כיתה, כדי לראות את התלמידים":"בחרי כיתה כדי לראות את התלמידים"}, או חפשי שם</div>}
                </>}
                {!needPick&&<div style={{display:"flex",gap:8,marginBottom:10}}>
                  <Btn sm ghost onClick={()=>setInv(shown.map(x=>x.id),true)}>סמני את כל המוצגים</Btn>
                  <Btn sm ghost onClick={()=>setInv(shown.map(x=>x.id),false)}>נקי</Btn>
                </div>}
                <div style={{display:"flex",flexDirection:"column",gap:6}}>
                  {(needPick?[]:shown).map(st=>{
                    const isReg=kidBooked(st,data.slots);
                    const slot=isReg?data.slots.find(sl=>sl.booking&&(nameKey(sl.booking.childName)===nameKey(st.name)||studentPhones(st).some(p=>normPhone(p)&&normPhone(p)===normPhone(sl.booking.phone)))):null;
                    const on=st.inv!==false; const ph=(st.phones&&st.phones[0])||st.phone||"";
                    const wmsg=`שלום 🙂 כאן ${data.teacherName}${data.subject?" ("+data.subject+")":""}. אשמח לשוחח איתכם על ${st.name} ביום ההורים (${fmtDate(data.date)}). לקביעת שיחה: ${rlink}`;
                    return(
                      <div key={st.id} style={{padding:"9px 12px",borderRadius:10,border:`1.5px solid ${isReg?C.arrivedB+"55":on?C.warm+"88":C.border}`,background:isReg?C.arrived:on?C.noshow:"white",display:"flex",alignItems:"center",gap:10}}>
                        <input type="checkbox" checked={on} onChange={e=>setInv([st.id],e.target.checked)} style={{width:20,height:20,accentColor:C.primary}}/>
                        <div style={{flex:1,minWidth:0}}>
                          <div style={{fontWeight:700,fontSize:14,color:C.primary}}>{st.name}{st.class?<span style={{fontWeight:400,color:C.muted}}> · {st.class}</span>:null}</div>
                          {ph&&<div style={{fontSize:12,color:C.muted}}>{[...new Set([...(st.phones||[]),st.phone].filter(Boolean))].slice(0,2).join(" · ")}</div>}
                          {elsewhere(st).length>0&&<div style={{display:"flex",gap:4,flexWrap:"wrap",marginTop:3}}>{elsewhere(st).map((o,i)=><span key={i} style={{fontSize:11,background:C.light,color:C.primary,borderRadius:6,padding:"2px 7px",fontWeight:600}}>📅 {o.subject||o.teacher} · {o.start}</span>)}</div>}
                        </div>
                        {data.hid&&<button title="המלצה לשיחה אצל מורה נוספת" onClick={()=>setRecSt(st)} style={{background:"white",border:`1px solid ${C.border}`,borderRadius:8,padding:"4px 8px",fontSize:12,cursor:"pointer",fontFamily:"inherit",color:C.primary,fontWeight:700,whiteSpace:"nowrap"}}>📌 המלצה</button>}
                        {isReg?<Tag color={C.accent}>✓ {slot?.start}</Tag>:on&&ph?<span style={{display:"flex",gap:4}}>{(()=>{ const all=[...new Set([...(st.phones||[]),st.phone].filter(Boolean))].slice(0,2); return all.map((p2,i2)=><a key={i2} href={`https://wa.me/${toIntl(p2)}?text=${encodeURIComponent(wmsg)}`} target="_blank" rel="noopener noreferrer" style={{background:"#25D366",color:"white",borderRadius:8,padding:"5px 9px",fontSize:12,fontWeight:700,textDecoration:"none",whiteSpace:"nowrap"}}>📱 {all.length>1?`הורה ${i2+1}`:"הזמנה"}</a>); })()}</span>:on?<Tag color={C.muted}>אין טלפון</Tag>:null}
                      </div>
                    );
                  })}
                </div>
              </>
            }
          </div>
        )}
      </div>

      <Footer/>
      {activeSlot&&<SlotModal slot={activeSlot} allSlots={data.slots} onClose={()=>setActiveSlot(null)} onSave={handleSlotSave}/>}
      {manSlot&&<Modal onClose={()=>setManSlot(null)}>
        <h3 style={{margin:"0 0 4px",color:C.primary}}>➕ הוספת שיחה ידנית</h3>
        <p style={{margin:"0 0 12px",color:C.muted,fontSize:13}}>שעה {manSlot.start}–{manSlot.end}. מתאים להורה שהתקשר, או מכיתה אחרת.</p>
        <div style={{display:"flex",flexDirection:"column",gap:10,marginBottom:14}}>
          <input style={iStyle} placeholder="שם ההורה *" value={manF.parentName} onChange={e=>setManF({...manF,parentName:e.target.value})}/>
          <input style={iStyle} type="tel" placeholder="טלפון" value={manF.phone} onChange={e=>setManF({...manF,phone:e.target.value})}/>
          <input style={iStyle} placeholder="שם הילד/ה (וכיתה, אם רוצים) *" value={manF.childName} onChange={e=>setManF({...manF,childName:e.target.value})}/>
          <div><Lbl>אורך השיחה</Lbl><div style={{display:"flex",gap:8}}>{[1,2,3].map(n=><button key={n} onClick={()=>setManF({...manF,span:n})} style={{flex:1,padding:"8px",borderRadius:10,border:`2px solid ${manF.span===n?C.primary:C.border}`,background:manF.span===n?C.primary:"white",color:manF.span===n?"white":C.text,fontWeight:700,fontSize:14,cursor:"pointer",fontFamily:"inherit"}}>{n===1?"רגילה":n===2?"כפולה":"משולשת"}</button>)}</div></div>
        </div>
        <div style={{display:"flex",gap:8}}>
          <Btn full disabled={manBusy||!manF.parentName.trim()||!manF.childName.trim()} onClick={async()=>{
            setManBusy(true);
            try{
              const i0=data.slots.findIndex(x=>x.id===manSlot.id); const need=data.slots.slice(i0+1,i0+manF.span);
              if(need.length<manF.span-1||need.some(x=>x.type!=="free"||x.booking)){ alert("אין מספיק שעות פנויות ברצף לשיחה ארוכה כזו."); setManBusy(false); return; }
              const base={parentName:manF.parentName.trim(),phone:manF.phone.trim(),childName:manF.childName.trim()};
              const r=await db.book(sessionId,{slots:data.slots},manSlot.id,{...base,...(need.length?{conts:need.map(x=>x.id)}:{})});
              if(r==="ok"){ for(const x of need) await db.book(sessionId,{slots:data.slots},x.id,{...base,cont:manSlot.id}); setManSlot(null); }
              else alert("השעה כבר נתפסה. אפשר לבחור אחרת.");
            }
            catch(e){ console.error(e); alert("השמירה נכשלה."); }
            setManBusy(false);
          }}>{manBusy?"⏳ שומר...":"✓ הוספה ללוח"}</Btn>
          <Btn ghost onClick={()=>setManSlot(null)}>ביטול</Btn>
        </div>
      </Modal>}
      {recSt&&<RecModal data={data} sessionId={sessionId} st={recSt} onClose={()=>setRecSt(null)}/>}
      {shareOpen&&<ShareModal data={data} sessionId={sessionId} onClose={()=>setShareOpen(false)}/>}
      {delayOpen&&<DelayModal data={data} sessionId={sessionId} onClose={()=>setDelayOpen(false)}/>}
      {remindOpen&&<RemindersModal data={data} sessionId={sessionId} onClose={()=>setRemindOpen(false)}/>}
    </div>
  );
}

// ── HUB (whole-school day) ────────────────────────────────────────────────────
function HubSetup({onDone}){
  const [name,setName]=useState(""); const [date,setDate]=useState("");
  const [start,setStart]=useState("08:00"); const [end,setEnd]=useState("14:00"); const [dur,setDur]=useState(10);
  const [saving,setSaving]=useState(false);
  const ok=name.trim()&&date&&toMin(end)>toMin(start)+dur;
  const go=async()=>{
    setSaving(true);
    const hid=uid().toUpperCase()+uid().toUpperCase(), key=secretKey();
    try{ await db.createHub({hid,name:name.trim(),date,startTime:start,endTime:end,duration:dur},key); }
    catch(e){ console.error(e); alert("לא הצלחנו לשמור. בדקי חיבור לאינטרנט ונסי שוב."); setSaving(false); return; }
    onDone(hid,key);
  };
  return(
    <div style={{minHeight:"100vh",background:C.bg,display:"flex",alignItems:"center",justifyContent:"center",padding:20,fontFamily:"'Heebo','Arial Hebrew',Arial,sans-serif",direction:"rtl"}}>
      <div style={{width:"100%",maxWidth:480}}>
        <h1 style={{fontSize:22,fontWeight:900,color:C.primary,margin:"0 0 4px",textAlign:"center"}}>👑 יום הורים לכל בית הספר</h1>
        <p style={{textAlign:"center",color:C.muted,fontSize:13,margin:"0 0 16px"}}>את/ה מגדיר/ה תאריך ושעות. כל מורה, מקצועי או מזכירות, מצטרף בקישור ומנהל את הלוח שלו.</p>
        <div style={{background:C.card,borderRadius:16,border:`1.5px solid ${C.border}`,padding:22,display:"flex",flexDirection:"column",gap:16}}>
          <div><Lbl>שם האירוע / בית הספר *</Lbl><input style={iStyle} placeholder="אסיפת הורים – בית ספר ..." value={name} onChange={e=>setName(e.target.value)}/></div>
          <div><Lbl>תאריך *</Lbl><input style={iStyle} type="date" value={date} onChange={e=>setDate(e.target.value)}/></div>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12}}>
            <div><Lbl>משעה</Lbl><input style={iStyle} type="time" value={start} onChange={e=>setStart(e.target.value)}/></div>
            <div><Lbl>עד שעה</Lbl><input style={iStyle} type="time" value={end} onChange={e=>setEnd(e.target.value)}/></div>
          </div>
          <div><Lbl>משך שיחה (דקות)</Lbl>
            <div style={{display:"flex",gap:8}}>{[5,10,15,20].map(d=><button key={d} onClick={()=>setDur(d)} style={{flex:1,padding:"9px",borderRadius:9,border:`2px solid ${dur===d?C.primary:C.border}`,background:dur===d?C.light:"white",fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>{d}</button>)}</div>
          </div>
          <Btn full disabled={!ok||saving} onClick={go}>{saving?"⏳ יוצר...":"המשך ←"}</Btn>
        </div>
      </div>
      <Footer/>
    </div>
  );
}

function CopyRow({title,sub,link,msg,color}){
  const [c,setC]=useState(false);
  return(
    <div style={{background:C.card,borderRadius:14,border:`2px solid ${color}`,padding:18,marginBottom:12}}>
      <div style={{fontWeight:800,fontSize:15,color}}>{title}</div>
      <div style={{fontSize:12,color:C.muted,marginBottom:8}}>{sub}</div>
      <div style={{background:C.light,borderRadius:8,padding:"8px 12px",fontSize:11,color:C.muted,wordBreak:"break-all",direction:"ltr",marginBottom:10}}>{link}</div>
      <div style={{display:"flex",gap:8}}>
        <Btn sm full color={c?C.accent:color} onClick={()=>navigator.clipboard.writeText(link).then(()=>{setC(true);setTimeout(()=>setC(false),2000);})}>{c?"✓ הועתק":"📋 העתק"}</Btn>
        <a href={`https://wa.me/?text=${encodeURIComponent(msg)}`} target="_blank" rel="noopener noreferrer" style={{flex:1,display:"block",padding:"6px 13px",background:"#25D366",color:"white",textDecoration:"none",borderRadius:9,fontWeight:700,fontSize:13,textAlign:"center"}}>📱 וואטסאפ</a>
      </div>
    </div>
  );
}

function TeacherRow({t}){
  const live=useLive(t.sid,null);
  const slots=live.data?live.data.slots:[];
  const real=slots.filter(x=>x.type!=="break");
  const booked=real.filter(x=>x.booking&&!x.booking.cont).length;
  const [open,setOpen]=useState(false); const [rows,setRows]=useState(null);
  const stLbl={arrived:"✅ התקיימה",cancelled:"❌ בוטלה",noshow:"⏳ לא התקיימה"};
  const toggle=async()=>{ const o=!open; setOpen(o); if(o){ setRows(null); try{ const r=await db.scanBookings([t]); setRows(r.filter(x=>!x.booking.cont).sort((a,b)=>a.start.localeCompare(b.start))); }catch(e){ setRows([]); } } };
  return(
    <div style={{borderRadius:10,border:`1.5px solid ${C.border}`,background:C.card}}>
      <div style={{display:"flex",alignItems:"center",gap:10,padding:"10px 14px",cursor:"pointer"}} onClick={toggle}>
        <div style={{flex:1}}><div style={{fontWeight:700,fontSize:14}}>{t.name}</div>{t.subject&&<div style={{fontSize:12,color:C.muted}}>{t.subject}</div>}</div>
        <Tag color={C.accent}>{booked}/{real.length} נרשמו</Tag>
        <span style={{color:C.muted,fontSize:12}}>{open?"▲":"📅 לוח"}</span>
      </div>
      {open&&<div style={{borderTop:`1px solid ${C.border}`,padding:"8px 14px 12px"}}>
        {rows===null&&<div style={{color:C.muted,fontSize:13}}>⏳ טוען...</div>}
        {rows&&rows.length===0&&<div style={{color:C.muted,fontSize:13}}>עדיין אין שיחות.</div>}
        {rows&&rows.map(r=><div key={r.slotId} style={{display:"flex",gap:8,padding:"5px 0",fontSize:13,borderBottom:`1px dashed ${C.border}`,alignItems:"baseline"}}>
          <b style={{color:C.primary,minWidth:90}}>{r.start}–{r.end}</b>
          <span style={{flex:1}}>{r.booking.childName} <span style={{color:C.muted}}>· {r.booking.parentName}</span></span>
          {r.status&&<span style={{fontSize:11}}>{stLbl[r.status]||""}</span>}
        </div>)}
        <div style={{fontSize:11,color:C.muted,marginTop:6}}>צפייה בלבד. הרשימה מתעדכנת בכל פתיחה.</div>
      </div>}
    </div>
  );
}

function ReportModal({hub,teachers,staff,students,onClose}){
  const classes=arr(hub.classes); const grades=[...new Set(classes.map(gradeOf))];
  const [type,setType]=useState("school"); const [vals,setVals]=useState([]); const [busy,setBusy]=useState(false);
  const toggle=v=>setVals(x=>x.includes(v)?x.filter(y=>y!==v):[...x,v]);
  const pool=type==="grade"?grades:classes;
  const chip=v=><button key={v} onClick={()=>toggle(v)} style={{padding:"6px 14px",borderRadius:20,border:`2px solid ${vals.includes(v)?C.primary:C.border}`,background:vals.includes(v)?C.primary:"white",color:vals.includes(v)?"white":C.text,fontWeight:700,fontSize:14,cursor:"pointer",fontFamily:"inherit"}}>{v}</button>;
  const ok=type==="school"||vals.length>0;
  const run=async()=>{ setBusy(true); try{ await exportHubReport(hub,teachers,staff,students,type==="school"?{type}:{type,values:vals}); onClose(); }catch(e){ console.error(e); alert("יצירת הדוח נכשלה."); setBusy(false); } };
  return(
    <Modal onClose={onClose}>
      <h3 style={{margin:"0 0 4px",color:C.primary}}>📊 דוח אקסל</h3>
      <p style={{margin:"0 0 12px",color:C.muted,fontSize:13}}>בחרי מה לכלול בדוח:</p>
      <div style={{display:"flex",gap:8,marginBottom:12,flexWrap:"wrap"}}>
        {[["school","🏫 כל בית הספר"],["grade","📚 שכבה"],["classes","🧑‍🎓 כיתות"]].map(([k,l])=><button key={k} onClick={()=>{setType(k);setVals([]);}} style={{padding:"8px 14px",borderRadius:10,border:`2px solid ${type===k?C.primary:C.border}`,background:type===k?C.light:"white",color:C.primary,fontWeight:800,fontSize:14,cursor:"pointer",fontFamily:"inherit"}}>{l}</button>)}
      </div>
      {type!=="school"&&(pool.length?<div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:12}}>{pool.map(chip)}</div>:<div style={{color:C.muted,fontSize:13,marginBottom:12}}>כדי לסנן לפי כיתה או שכבה, צריך להעלות קודם את רשימת התלמידים.</div>)}
      {type!=="school"&&<div style={{fontSize:12,color:C.muted,marginBottom:12}}>הדוח יכלול רק שיחות של תלמידים מהכיתות שנבחרו (לפי התאמה לרשימת התלמידים).</div>}
      <div style={{display:"flex",gap:8}}><Btn full disabled={!ok||busy} onClick={run}>{busy?"⏳ מכין דוח...":"⬇️ הורדה"}</Btn><Btn ghost onClick={onClose}>ביטול</Btn></div>
    </Modal>
  );
}

function HubAdmin({hid,hkey,hub,teachers,staff,priv}){
  const [rosterOpen,setRosterOpen]=useState(false);
  const [bcOpen,setBcOpen]=useState(false); const [addOpen,setAddOpen]=useState(false);
  const students=arr(priv?.students);
  const base=window.location.href.split("?")[0];
  useEffect(()=>{ if(priv&&!priv.jkey){ db.ensureJkey(hid,hkey).catch(()=>{}); } },[!!(priv&&priv.jkey)]);
  useEffect(()=>{ if(priv&&!priv.code){ db.setCode(hid,hkey,String(1000+Math.floor(Math.random()*9000))).catch(()=>{}); } },[!!(priv&&priv.code)]);
  const [newCode,setNewCode]=useState(""); const [repOpen,setRepOpen]=useState(false);
  const joinLink=`${base}?join=${hid}${priv?.jkey?`&j=${priv.jkey}`:""}`, parentLink=`${base}?h=${hid}`, adminLink=`${base}?hub=${hid}&k=${hkey}`;
  return(
    <div style={{minHeight:"100vh",background:C.bg,fontFamily:"'Heebo','Arial Hebrew',Arial,sans-serif",direction:"rtl",color:C.text}}>
      <div style={{background:GRAD,padding:"14px 20px"}}><div style={{maxWidth:520,margin:"0 auto"}}>
        <h1 style={{color:"white",margin:0,fontSize:17,fontWeight:800}}>👑 {hub.name}</h1>
        <div style={{color:"#D8E2FF",fontSize:13,marginTop:2}}>{fmtDate(hub.date)} · {hub.startTime}–{hub.endTime} · {hub.duration}′ לשיחה</div>
      </div></div>
      <div style={{maxWidth:520,margin:"0 auto",padding:"20px 16px"}}>
        <CopyRow color={C.primary} title="🔐 קישור ניהול שלך – לשמור!" sub="חזרה לעמוד הזה בכל זמן" link={adminLink} msg={`קישור ניהול – ${hub.name}\n${adminLink}`}/>
        <CopyRow color={C.warm} title="👩‍🏫 קישור למורים ולמזכירות" sub="כל מורה נכנס, מצטרף ומקבל לוח משלו (אפשר לשנות שעות ולהוסיף הפסקות)" link={joinLink} msg={`שלום! 🙂\nנא להצטרף ליום ההורים (${fmtDate(hub.date)}) ולפתוח לוח שלכם בקישור:\n${joinLink}\nהכניסה עם מספר הטלפון שלכם וקוד: ${priv?.code||""}`}/>
        <CopyRow color={C.accent} title="👨‍👩‍👧 קישור להורים (אחד לכולם)" sub="ההורה רואה את כל המורים, אצל מי הוזמן, ובוחר עוד" link={parentLink} msg={`*${hub.name}* 📅\nשלום רב,\nהגיע הזמן לשבת יחד! 🌱\nאפשר להירשם לשיחות עם המורים ביום ${fmtDate(hub.date)} בקישור:\n${parentLink}`}/>
        <div style={{background:C.card,borderRadius:14,border:`1.5px solid ${C.border}`,padding:16,margin:"4px 0 12px"}}>
          <div style={{fontWeight:800,fontSize:15,color:C.primary}}>🔑 קוד כניסה לצוות</div>
          <div style={{fontSize:12,color:C.muted,margin:"2px 0 10px"}}>אותו קוד לכל הצוות, יחד עם מספר הטלפון של כל אחד. הקוד נכלל בהודעת הוואטסאפ של קישור המורים.</div>
          <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}>
            <div style={{fontSize:26,fontWeight:900,letterSpacing:4,color:C.warm,minWidth:90}}>{priv?.code||"..."}</div>
            <input style={{...iStyle,width:120}} inputMode="numeric" placeholder="קוד חדש" value={newCode} onChange={e=>setNewCode(e.target.value.replace(/\s/g,""))}/>
            <Btn sm ghost disabled={newCode.length<3} onClick={async()=>{ await db.setCode(hid,hkey,newCode); setNewCode(""); }}>שינוי קוד</Btn>
          </div>
        </div>
        <HubStaffCard hid={hid} staff={staff} classes={arr(hub.classes)}/>
        <div style={{background:C.card,borderRadius:14,border:`1.5px solid ${C.border}`,padding:16,margin:"4px 0 12px"}}>
          <div style={{fontWeight:800,fontSize:15,color:C.primary}}>📊 דוח מסכם</div>
          <div style={{fontSize:12,color:C.muted,margin:"2px 0 10px"}}>אקסל לכל בית הספר, לשכבה או לכיתות שתבחרי: סיכום לכל מורה (נרשמו, התקיימו, בוטלו, לא התקיימו), כל השיחות עם ההערות של המורים, פילוח לפי כיתה, ורשימת מי שלא נרשם.</div>
          <Btn sm color={C.accent} disabled={!teachers.length} onClick={()=>setRepOpen(true)}>⬇️ הורדת דוח אקסל</Btn>
        </div>
        <div style={{background:C.card,borderRadius:14,border:`1.5px solid ${C.border}`,padding:16,margin:"4px 0 12px"}}>
          <div style={{fontWeight:800,fontSize:15,color:C.primary}}>📣 הודעה למי שלא נרשם</div>
          <div style={{fontSize:12,color:C.muted,margin:"2px 0 10px"}}>{students.length?`רשימת בית הספר: ${students.length} תלמידים${arr(hub.classes).length?" · כיתות: "+arr(hub.classes).join(", "):""}`:"כדי לדעת מי לא נרשם, יש להעלות רשימת תלמידים וטלפונים של כל בית הספר."}</div>
          <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
            <Btn sm ghost onClick={()=>setRosterOpen(true)}>{students.length?"החלפת רשימה":"העלאת רשימה"}</Btn>
            {students.length>0&&<Btn sm ghost onClick={()=>setAddOpen(true)}>➕ הוספת תלמידים</Btn>}
            <Btn sm color={C.warm} disabled={!students.length} onClick={()=>setBcOpen(true)}>שלחי הודעה למי שלא נרשם</Btn>
          </div>
        </div>
        {repOpen&&<ReportModal hub={hub} teachers={teachers} staff={staff} students={students} onClose={()=>setRepOpen(false)}/>}
        {addOpen&&<HubRosterModal hid={hid} hkey={hkey} jkey={priv?.jkey} add existing={students} onClose={()=>setAddOpen(false)}/>}
        {rosterOpen&&<HubRosterModal hid={hid} hkey={hkey} jkey={priv?.jkey} onClose={()=>setRosterOpen(false)}/>}
        {bcOpen&&<HubBroadcast hid={hid} hub={hub} teachers={teachers} students={students} onClose={()=>setBcOpen(false)}/>}
        <h3 style={{margin:"20px 0 10px",color:C.primary}}>מורים שהצטרפו ({teachers.length})</h3>
        <div style={{display:"flex",flexDirection:"column",gap:8}}>
          {teachers.length===0&&<div style={{color:C.muted,fontSize:14}}>עדיין אף אחד לא הצטרף. שלחי את קישור המורים.</div>}
          {teachers.map(t=><TeacherRow key={t.sid} t={t}/>)}
        </div>
      </div>
      <Footer/>
    </div>
  );
}

function TeacherCard({t,invited,me,mine,onBooked,onCancel,bookedElsewhere}){
  const live=useLive(t.sid,null);
  const [open,setOpen]=useState(false);
  const [busy,setBusy]=useState(false);
  const free=live.data?live.data.slots.filter(x=>x.type==="free"&&!x.booking):[];
  const clash=sl=>bookedElsewhere.some(b=>b.sid!==t.sid&&toMin(sl.start)<toMin(b.end)&&toMin(b.start)<toMin(sl.end));
  const choose=async(sl)=>{
    setBusy(true);
    let r; try{ r=await db.book(t.sid,live.pub,sl.id,me); }catch(e){ console.error(e); r="error"; }
    setBusy(false);
    if(r==="ok"){ onBooked({sid:t.sid,teacher:t.name,subject:t.subject,slotId:sl.id,start:sl.start,end:sl.end}); setOpen(false); }
    else if(r==="taken"||r==="gone") alert("השעה הזו נתפסה ברגע זה. אפשר לבחור אחרת 🙂");
    else alert("ההרשמה לא הצליחה. נסו שוב.");
  };
  return(
    <div style={{background:C.card,borderRadius:14,border:`2px solid ${invited?C.warm:C.border}`,padding:16,marginBottom:10}}>
      <div style={{display:"flex",alignItems:"center",gap:10}}>
        <div style={{flex:1}}>
          <div style={{fontWeight:800,fontSize:15,color:C.primary}}>{t.name}</div>
          {t.subject&&<div style={{fontSize:13,color:C.muted}}>{t.subject}</div>}
        </div>
        {invited?<Tag color={C.warm}>⭐ הוזמנת</Tag>:<Tag color={C.muted}>אפשר גם</Tag>}
      </div>
      {live.data?.delay?.min>0&&<div style={{marginTop:8,fontSize:13,color:C.noshowB,fontWeight:700}}>⏱ מתעכב/ת בכ-{live.data.delay.min} דקות</div>}
      {mine?<div style={{marginTop:10,background:C.light,borderRadius:9,padding:"9px 12px",fontSize:14,color:C.primary,fontWeight:700,display:"flex",justifyContent:"space-between",alignItems:"center",gap:8}}><span>✅ נרשמת: {mine.start}–{mine.end}</span><Btn sm ghost danger disabled={busy} onClick={()=>onCancel(mine)}>ביטול</Btn></div>
        :<div style={{marginTop:10}}>
          {!live.data?<span style={{fontSize:13,color:C.muted}}>טוען...</span>
            :free.length===0?<span style={{fontSize:13,color:C.muted}}>אין שעות פנויות</span>
            :<Btn sm ghost={!open} onClick={()=>setOpen(o=>!o)}>{open?"סגור":`בחירת שעה (${free.length} פנויות)`}</Btn>}
          {open&&<div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginTop:10}}>
            {free.map(sl=>{ const c=clash(sl); return <button key={sl.id} disabled={busy||c} onClick={()=>choose(sl)} title={c?"חופף לשעה אחרת שלך":""} style={{padding:"11px",borderRadius:10,border:`2px solid ${C.border}`,background:c?"#f3f3f3":"white",color:c?C.muted:C.text,cursor:c?"not-allowed":"pointer",fontFamily:"inherit",fontWeight:700,direction:"ltr"}}>{sl.start}–{sl.end}</button>; })}
          </div>}
        </div>}
    </div>
  );
}

function HubParent({hub,teachers}){
  const saved=(()=>{ try{ return JSON.parse(localStorage.getItem("pd_me_"+hub.name)||"{}"); }catch(e){ return {}; } })();
  const [parentName,setParentName]=useState(saved.parentName||""); const [phone,setPhone]=useState(saved.phone||""); const [childName,setChildName]=useState(saved.childName||""); const [pcls,setPcls]=useState(saved.pcls||"");
  const [step,setStep]=useState("form");
  const [loadingMine,setLoadingMine]=useState(false);
  const [inv,setInv]=useState({});
  const [cls,setCls]=useState(null);
  const [mine,setMine]=useState([]);
  const canNext=parentName.trim()&&normPhone(phone).length>=9&&childName.trim();
  const me={parentName:parentName.trim(),phone:phone.trim(),childName:childName.trim()};
  const ids=teachers.map(t=>t.sid).join(",");
  useEffect(()=>{
    if(step!=="list") return;
    let dead=false;
    (async()=>{ const h=await phoneHash(phone); const kh=await kidHash(childName,pcls); const mc=h&&hub.roster?hub.roster[h]:null; if(!dead) setCls(mc?mc.split(","):[]); const out={}; for(const t of teachers) out[t.sid]=(h||kh)?await db.isInvited(t.sid,[h,kh]):false; if(!dead) setInv(out); })();
    return ()=>{dead=true;};
  },[step,ids]);
  const isInv=t=>!!inv[t.sid];
  const sorted=[...teachers].sort((a,b)=>(isInv(b)?1:0)-(isInv(a)?1:0)||((b.role==="homeroom"?1:0)-(a.role==="homeroom"?1:0))||a.name.localeCompare(b.name,"he"));
  const summary=mine.slice().sort((a,b)=>toMin(a.start)-toMin(b.start));
  const waText=`*${hub.name}* 📅\n${fmtDate(hub.date)}\n${childName}\n\n`+summary.map(m=>`🕐 ${m.start}–${m.end} · ${m.teacher}${m.subject?" ("+m.subject+")":""}`).join("\n");
  return(
    <div style={{minHeight:"100vh",background:C.bg,fontFamily:"'Heebo','Arial Hebrew',Arial,sans-serif",direction:"rtl",color:C.text}}>
      <div style={{background:GRAD,padding:"14px 20px"}}><div style={{maxWidth:480,margin:"0 auto"}}>
        <h1 style={{color:"white",margin:0,fontSize:17,fontWeight:800}}>📅 {hub.name}</h1>
        <div style={{color:"#D8E2FF",fontSize:13,marginTop:2}}>{fmtDate(hub.date)} · {hub.duration}′ לשיחה</div>
      </div></div>
      <div style={{maxWidth:480,margin:"0 auto",padding:"24px 16px"}}>
        {step==="form"&&<>
          <h2 style={{fontSize:18,fontWeight:800,color:C.primary,margin:"0 0 4px"}}>הרשמה לשיחות הורים</h2>
          <p style={{color:C.muted,fontSize:14,margin:"0 0 16px"}}>מלאו פרטים ותראו אצל מי הוזמנתם, ואפשר לקבוע גם שיחות נוספות</p>
          <div style={{background:C.card,borderRadius:14,border:`1.5px solid ${C.border}`,padding:20,display:"flex",flexDirection:"column",gap:14,marginBottom:16}}>
            <div><Lbl>שם ההורה *</Lbl><input style={iStyle} value={parentName} onChange={e=>setParentName(e.target.value)} placeholder="שם מלא..."/></div>
            <div><Lbl>מספר פלאפון *</Lbl><input style={iStyle} type="tel" value={phone} onChange={e=>setPhone(e.target.value)} placeholder="050-0000000"/></div>
            <div><Lbl>שם הילד/ה *</Lbl><input style={iStyle} value={childName} onChange={e=>setChildName(e.target.value)} placeholder="שם הילד/ה..."/></div>
            {arr(hub.classes).length>0&&<div><Lbl>כיתה</Lbl><select style={iStyle} value={pcls} onChange={e=>setPcls(e.target.value)}><option value="">בחרו כיתה...</option>{arr(hub.classes).map(c=><option key={c} value={c}>{c}</option>)}</select><div style={{fontSize:11,color:C.muted,marginTop:4}}>הכיתה עוזרת לנו לזהות מי הזמין אתכם, גם אם הטלפון שונה מהרשום בבית הספר.</div></div>}
          </div>
          <Btn full disabled={!canNext||loadingMine} onClick={async()=>{
            try{ localStorage.setItem("pd_me_"+hub.name,JSON.stringify({parentName,phone,childName,pcls})); }catch(e){}
            setLoadingMine(true);
            try{ const all=await db.scanBookings(teachers); const n=normPhone(phone); setMine(all.filter(r=>!r.booking.cont&&normPhone(r.booking.phone)===n).map(r=>({sid:r.sid,teacher:r.teacher,subject:r.subject,slotId:r.slotId,start:r.start,end:r.end}))); }catch(e){ console.error(e); }
            setLoadingMine(false); setStep("list");
          }}>{loadingMine?"⏳ בודק...":"המשך →"}</Btn>
          <p style={{color:C.muted,fontSize:12,margin:"10px 0 0",textAlign:"center"}}>נרשמתם כבר? הקלידו את אותו טלפון ותראו את כל השעות שקבעתם.</p>
        </>}
        {step==="list"&&<>
          <button onClick={()=>setStep("form")} style={{background:"none",border:"none",color:C.muted,cursor:"pointer",fontSize:14,marginBottom:12,fontFamily:"inherit",padding:0}}>← חזרה לפרטים</button>
          <h2 style={{fontSize:18,fontWeight:800,color:C.primary,margin:"0 0 2px"}}>שלום {parentName} 👋</h2>
          <p style={{color:C.muted,fontSize:14,margin:"0 0 6px"}}>⭐ = המורה הזמין/ה אתכם. אפשר לקבוע גם אצל כל אחד אחר.</p>
          {cls&&cls.length>0&&<p style={{color:C.primary,fontSize:13,fontWeight:700,margin:"0 0 14px"}}>הכיתה של הילד/ה: {cls.join(", ")}</p>}
          {cls&&cls.length===0&&hub.roster&&<p style={{color:C.muted,fontSize:12,margin:"0 0 14px"}}>לא מצאנו את הטלפון ברשימת בית הספר, אבל אפשר להירשם לכל מורה.</p>}
          {teachers.length===0&&<div style={{background:C.card,borderRadius:14,border:`1.5px solid ${C.border}`,padding:28,textAlign:"center",color:C.muted}}>עדיין אין מורים. נסו שוב מאוחר יותר.</div>}
          {sorted.map(t=><TeacherCard key={t.sid} t={t} invited={!!inv[t.sid]} me={me} mine={mine.find(m=>m.sid===t.sid)} bookedElsewhere={mine} onBooked={b=>setMine(m=>[...m,b])} onCancel={async m=>{ try{ await db.cancelMine(m.sid,m.slotId); setMine(x=>x.filter(y=>y.sid!==m.sid)); }catch(e){ alert("הביטול נכשל, נסו שוב."); } }}/>)}
          {summary.length>0&&<div style={{background:C.light,borderRadius:14,padding:16,marginTop:16}}>
            <div style={{fontWeight:800,color:C.primary,marginBottom:8}}>השעות שלכם ✅</div>
            {summary.map(m=><div key={m.sid} style={{fontSize:14,lineHeight:1.9}}>🕐 {m.start}–{m.end} · {m.teacher}{m.subject?` (${m.subject})`:""}</div>)}
            <a href={`https://wa.me/?text=${encodeURIComponent(waText)}`} target="_blank" rel="noopener noreferrer" style={{display:"block",marginTop:12,padding:"10px",background:"#25D366",color:"white",textDecoration:"none",borderRadius:9,fontWeight:700,fontSize:14,textAlign:"center"}}>📱 שמרו לעצמכם בוואטסאפ</a>
          </div>}
        </>}
      </div>
      <Footer/>
    </div>
  );
}

// ── MAIN ──────────────────────────────────────────────────────────────────────
export default function App(){
  const params=new URLSearchParams(window.location.search);
  const urlSid=params.get("s");        // parent link
  const urlAdmin=params.get("admin");  // teacher admin link
  const urlKey=params.get("k");        // teacher secret key
  const urlHubParent=params.get("h");   // whole-school parent link
  const urlJoin=params.get("join");     // teacher join link
  const urlHubAdmin=params.get("hub");  // whole-school admin link
  const hubId=urlHubAdmin||urlJoin||urlHubParent;
  const H=useHub(hubId||"_none_",urlHubAdmin?(urlKey||"_nokey_"):null);
  const liveSid=urlAdmin||urlSid;
  const live=useLive(liveSid||"_none_",urlAdmin?(urlKey||"_nokey_"):null);

  const [phase,setPhase]=useState(hubId?"hub":liveSid?"live":"welcome");
  const [newData,setNewData]=useState(null);
  const [staffPick,setStaffPick]=useState(null);
  const urlJ=params.get("j");
  const [autoSt,setAutoSt]=useState(undefined); // undefined = loading, null = none, array = students of this teacher's classes
  useEffect(()=>{
    if(!staffPick) return;
    (async()=>{
      if(!urlJ||!urlJoin){ setAutoSt(null); return; }
      try{
        const sn=await get(ref(_db,`private:${urlJoin}:J:${urlJ}`));
        const all=sn.exists()?arr(sn.val().students):[];
        const mine=all.filter(st=>classMatch(staffPick.classes,st.class)).map(st=>({id:st.id,name:st.name,class:st.class,phone:(st.phones||[])[0]||"",phones:st.phones||[],inv:staffPick.role==="homeroom"}));
        setAutoSt(all.length?mine:null);
      }catch(e){ console.error(e); setAutoSt(null); }
    })();
  },[staffPick]);
  const handleSetupComplete=d=>{ setNewData(d); setPhase("savelinks"); };
  const handleSaveDone=()=>{ window.location.href=`${window.location.href.split("?")[0]}?admin=${newData.sid}&k=${newData.adminKey}`; };

  const handleBook=async(slotId,booking)=>{
    try{ return await db.book(liveSid,live.pub,slotId,booking); }
    catch(e){ console.error(e); return "error"; }
  };

  const Center=({icon,title,sub})=>(
    <div style={{minHeight:"100vh",background:C.bg,display:"flex",alignItems:"center",justifyContent:"center",fontFamily:"'Heebo','Arial Hebrew',Arial,sans-serif",direction:"rtl",padding:20}}>
      <div style={{textAlign:"center"}}><div style={{fontSize:48,marginBottom:12}}>{icon}</div><div style={{fontWeight:700,color:C.text,marginBottom:6,fontSize:18}}>{title}</div>{sub&&<div style={{fontSize:14,color:C.muted}}>{sub}</div>}</div>
    </div>
  );

  const goHubAdmin=(hid,k)=>{ window.location.href=`${window.location.href.split("?")[0]}?hub=${hid}&k=${k}`; };
  if(phase==="hub"){
    if(H.err) return <Center icon="⚠️" title="אין חיבור למסד הנתונים" sub="ייתכן שהרשאות Firebase לא מוגדרות."/>;
    if(H.loading) return <Center icon="📅" title="טוען..."/>;
    if(H.notfound||!H.hub) return <Center icon="🔍" title="קישור לא נמצא" sub="בדקי שהעתקת את הקישור המלא"/>;
    if(urlHubAdmin) return <HubAdmin hid={urlHubAdmin} hkey={urlKey} hub={H.hub} priv={H.priv} teachers={H.teachers} staff={H.staff}/>;
    if(urlJoin){
      if(newData) return <SaveLinks data={newData} sessionId={newData.sid} adminKey={newData.adminKey} onDone={handleSaveDone}/>;
      if(H.staff.length>0&&!staffPick) return H.staff.some(t=>t.ph)?<StaffLogin hid={urlJoin} jk={urlJ} hub={H.hub} staff={H.staff} onPick={setStaffPick}/>:<StaffPick hub={H.hub} staff={H.staff} onPick={setStaffPick}/>;
      if(staffPick&&autoSt===undefined) return <Center icon="📋" title="טוען את התלמידים שלך..."/>;
      return <Setup hub={H.hub} hid={urlJoin} staff={staffPick} autoStudents={autoSt||null} jk={urlJ} onBack={staffPick?()=>{ setStaffPick(null); setAutoSt(undefined); }:null} onComplete={handleSetupComplete}/>;
    }
    return <HubParent hub={H.hub} teachers={H.teachers}/>;
  }
  if(phase==="live"){
    if(live.err) return <Center icon="⚠️" title="אין חיבור למסד הנתונים" sub="ייתכן שהרשאות Firebase לא מוגדרות. פני לשירן."/>;
    if(live.loading) return <Center icon="📅" title="טוען..."/>;
    if(live.notfound||!live.data) return <Center icon="🔍" title="קישור לא נמצא" sub="בדקי שהעתקת את הקישור המלא"/>;
    if(urlAdmin) return <Dashboard data={live.data} sessionId={urlAdmin} adminKey={urlKey}/>;
    return <ParentView data={live.data} onBook={handleBook}/>;
  }
  if(phase==="hubsetup")  return <HubSetup onDone={goHubAdmin}/>;
  if(phase==="welcome")   return <Welcome onStart={()=>setPhase("setup")} onHub={()=>setPhase("hubsetup")}/>;
  if(phase==="setup")     return <Setup onComplete={handleSetupComplete}/>;
  if(phase==="savelinks") return <SaveLinks data={newData} sessionId={newData.sid} adminKey={newData.adminKey} onDone={handleSaveDone}/>;
  return null;
}
