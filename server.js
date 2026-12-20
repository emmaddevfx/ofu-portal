
const express=require('express'),multer=require('multer'),path=require('path');
const {createClient}=require('@supabase/supabase-js');
const app=express(),PORT=process.env.PORT||3000,ADMIN_PASSWORD=process.env.ADMIN_PASSWORD;
const supabase=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY);
app.use(express.json());app.use(express.urlencoded({extended:true}));
app.use(express.static(path.join(__dirname,'public')));
const upload=multer({storage:multer.memoryStorage(),fileFilter:(r,f,c)=>['image/jpeg','image/png','image/jpg','image/webp'].includes(f.mimetype)?c(null,true):c(new Error('Only picture files allowed')),limits:{fileSize:5*1024*1024}});
app.post('/api/register',upload.fields([{name:'passport',maxCount:1},{name:'proofOfPayment',maxCount:1}]),async(req,res)=>{try{
const{programme,course,subjects,nin,email,agreed}=req.body;
const COURSES=['Medicine','Nursing','Pharmacy','Mechanical Engineering','Civil Engineering','Electrical Engineering','Economics','Finance','Accounting','Law','Mass Communication','Tourism','Computer Science'];
const SUBJECTS=['Mathematics','Biology','Physics','Chemistry','Economics','Computer Studies','Accounting','Commerce','Literature in English','Government'];
if(!COURSES.includes(course))return res.status(400).json({error:'Please select a valid course of study.'});
let sel=[];try{sel=JSON.parse(subjects||'[]')}catch{return res.status(400).json({error:'Invalid subject selection.'})}
if(!Array.isArray(sel)||sel.length!==3||sel.some(x=>!SUBJECTS.includes(x))||new Set(sel).size!==3)return res.status(400).json({error:'Select exactly 3 additional subjects.'});
if(!['UTME','HND'].includes(programme))return res.status(400).json({error:'Please select UTME or HND.'});
if(!nin||nin.trim().length<10)return res.status(400).json({error:'Enter a valid NIN.'});
if(!email||!email.includes('@'))return res.status(400).json({error:'Enter a valid email.'});
if(!req.files||!req.files.passport)return res.status(400).json({error:'Passport photograph is required.'});
if(!req.files||!req.files.proofOfPayment)return res.status(400).json({error:'Proof of payment picture is required.'});
if(agreed!=='true')return res.status(400).json({error:'Accept Terms and Conditions.'});
async function upPic(file,prefix){const n=prefix+'-'+Date.now()+'-'+Math.round(Math.random()*1e9)+(path.extname(file.originalname)||'.jpg');const {error:e}=await supabase.storage.from('proofs').upload(n,file.buffer,{contentType:file.mimetype});if(e)throw e;return n;}
const passport_url=await upPic(req.files.passport[0],'passport');
const fileName=await upPic(req.files.proofOfPayment[0],'proof');
const regCode='OFU-'+Math.random().toString(36).substring(2,8).toUpperCase();
const {error}=await supabase.from('applications').insert({programme,course,subjects:['Use of English',...sel],passport_url,nin:nin.trim(),email:email.trim(),proof_url:fileName,reg_code:regCode,status:'Pending'});
if(error){await supabase.storage.from('proofs').remove([fileName,passport_url]);
 if(error.code==='23505')return res.status(400).json({error:'This email has already been registered.'});
 throw error;}
res.json({success:true,regCode});
}catch(e){res.status(500).json({error:e.message})}});
const auth=(r,s,n)=>r.headers['x-admin-password']===ADMIN_PASSWORD?n():s.status(401).json({error:'Wrong admin password'});
app.get('/api/admin/applications',auth,async(req,res)=>{
const {data,error}=await supabase.from('applications').select('*').order('created_at',{ascending:false});
if(error)return res.status(500).json({error:error.message});
const apps=await Promise.all(data.map(async a=>{
 const sign=async f=>{if(!f)return'';const {data:x}=await supabase.storage.from('proofs').createSignedUrl(f,3600);return x?x.signedUrl:''};
 return {id:a.id,programme:a.programme,course:a.course||'',subjects:a.subjects||[],nin:a.nin,email:a.email,passportPicture:await sign(a.passport_url),proofPicture:await sign(a.proof_url),regCode:a.reg_code,status:a.status,submittedAt:a.created_at,examStartedAt:a.exam_started_at,examSubmitted:a.exam_submitted,score:a.score,totalQuestions:a.total_questions,breakdown:a.breakdown};
}));
res.json(apps);});
app.post('/api/admin/status/:id',auth,async(req,res)=>{
const upd={status:req.body.status};if(req.body.resetExam){Object.assign(upd,{exam_started_at:null,exam_submitted:false,exam_submitted_at:null,exam_auto_submitted:false,answers:{},shuffled_questions:null,score:null,total_questions:null,breakdown:null});}
const {error}=await supabase.from('applications').update(upd).eq('id',req.params.id);
if(error)return res.status(500).json({error:error.message});
res.json({success:true});});

// CBT
const fs=require('fs');
const shuffle=a=>{const c=[...a];for(let i=c.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[c[i],c[j]]=[c[j],c[i]]}return c};
const norm=s=>s==='Use of English'?'English':s;
async function getStudent(id){const {data}=await supabase.from('applications').select('*').eq('id',id).single();return data}
async function gradeAndSubmit(st,auto){
 if(st.exam_submitted)return;
 let score=0,total=0;const breakdown={};
 if(st.shuffled_questions){Object.keys(st.shuffled_questions).forEach(sub=>{const list=st.shuffled_questions[sub];let sc=0;
  list.forEach(q=>{total++;if(st.answers&&st.answers[q.id]===q.answer){sc++;score++}});breakdown[sub]={score:sc,total:list.length}})}
 await supabase.from('applications').update({exam_submitted:true,exam_auto_submitted:!!auto,exam_submitted_at:new Date().toISOString(),score,total_questions:total,breakdown}).eq('id',st.id);
}
app.post('/api/cbt/login',async(req,res)=>{
 const {regCode,nin}=req.body;if(!regCode||!nin)return res.status(400).json({error:'Enter Registration Code and NIN.'});
 const {data:st}=await supabase.from('applications').select('*').ilike('reg_code',regCode.trim()).eq('nin',nin.trim()).single();
 if(!st)return res.status(404).json({error:'Invalid Registration Code or NIN.'});
 if(st.status!=='Approved')return res.status(403).json({error:'Your application has not been approved by Admin yet.'});
 if(st.exam_submitted)return res.status(403).json({examDone:true,error:'Exam Done'});
 let passportPicture='';if(st.passport_url){const {data:x}=await supabase.storage.from('proofs').createSignedUrl(st.passport_url,3600);passportPicture=x?x.signedUrl:''}
 res.json({success:true,student:{id:st.id,regCode:st.reg_code,programme:st.programme,course:st.course,subjects:st.subjects,passportPicture,examStartedAt:st.exam_started_at}});
});
app.post('/api/cbt/confirm-passport',async(req,res)=>{
 const st=await getStudent(req.body.id);if(!st)return res.status(404).json({error:'Student not found'});
 if(st.exam_submitted)return res.status(403).json({examDone:true});res.json({success:true});
});
app.post('/api/cbt/enter-exam',async(req,res)=>{
 let st=await getStudent(req.body.id);if(!st)return res.status(404).json({error:'Student not found'});
 if(st.exam_submitted)return res.status(403).json({examDone:true,error:'Exam Done'});
 if(!st.exam_started_at||!st.shuffled_questions){
  const bank=JSON.parse(fs.readFileSync(path.join(__dirname,'questions.json'),'utf-8'));
  const shuffled={};
  (st.subjects||[]).forEach(sub=>{const k=norm(sub);shuffled[k]=shuffle(bank[k]||[]).map(q=>{
   const opts=shuffle((q.options||[]).map((text,i)=>({text,letter:String.fromCharCode(65+i)})));
   const ci=opts.findIndex(o=>o.letter===q.answer);
   return {id:q.id,type:q.type||'mcq',passage:q.passage||null,question:q.question,options:opts.map(o=>o.text),answer:String.fromCharCode(65+(ci>=0?ci:0))};
  })});
  const started=new Date().toISOString();
  await supabase.from('applications').update({exam_started_at:started,shuffled_questions:shuffled,answers:st.answers||{}}).eq('id',st.id);
  st={...st,exam_started_at:started,shuffled_questions:shuffled};
 }
 const remain=Math.max(0,7200-Math.floor((Date.now()-new Date(st.exam_started_at).getTime())/1000));
 if(remain===0){await gradeAndSubmit(st,true);return res.status(403).json({examDone:true,error:'Time up! Exam auto-submitted.'})}
 const safe={};Object.keys(st.shuffled_questions).forEach(k=>{safe[k]=st.shuffled_questions[k].map(({answer,...r})=>r)});
 res.json({success:true,remainingSeconds:remain,subjects:st.subjects,questionsBySubject:safe,savedAnswers:st.answers||{}});
});
app.post('/api/cbt/autosave',async(req,res)=>{
 const st=await getStudent(req.body.id);if(!st)return res.status(404).json({error:'Not found'});
 if(st.exam_submitted)return res.status(403).json({examDone:true});
 if(st.exam_started_at&&Date.now()-new Date(st.exam_started_at).getTime()>=7200000){await gradeAndSubmit(st,true);return res.status(403).json({examDone:true,autoSubmitted:true})}
 const answers={...(st.answers||{}),[req.body.questionId]:req.body.selectedOption};
 await supabase.from('applications').update({answers}).eq('id',st.id);res.json({success:true});
});
app.post('/api/cbt/submit',async(req,res)=>{
 const st=await getStudent(req.body.id);if(!st)return res.status(404).json({error:'Not found'});
 await gradeAndSubmit(st,req.body.isAuto);res.json({success:true,examDone:true});
});

app.listen(PORT,()=>console.log('OFU Portal: http://localhost:'+PORT));
