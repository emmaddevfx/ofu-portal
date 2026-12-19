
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
 return {id:a.id,programme:a.programme,course:a.course||'',subjects:a.subjects||[],nin:a.nin,email:a.email,passportPicture:await sign(a.passport_url),proofPicture:await sign(a.proof_url),regCode:a.reg_code,status:a.status,submittedAt:a.created_at};
}));
res.json(apps);});
app.post('/api/admin/status/:id',auth,async(req,res)=>{
const {error}=await supabase.from('applications').update({status:req.body.status}).eq('id',req.params.id);
if(error)return res.status(500).json({error:error.message});
res.json({success:true});});
app.listen(PORT,()=>console.log('OFU Portal: http://localhost:'+PORT));
