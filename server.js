
const express=require('express'),multer=require('multer'),path=require('path');
const {createClient}=require('@supabase/supabase-js');
const app=express(),PORT=process.env.PORT||3000,ADMIN_PASSWORD=process.env.ADMIN_PASSWORD;
const supabase=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY);
app.use(express.json());app.use(express.urlencoded({extended:true}));
app.use(express.static(path.join(__dirname,'public')));
const upload=multer({storage:multer.memoryStorage(),fileFilter:(r,f,c)=>['image/jpeg','image/png','image/jpg','image/webp'].includes(f.mimetype)?c(null,true):c(new Error('Only picture files allowed')),limits:{fileSize:5*1024*1024}});
app.post('/api/register',upload.single('proofOfPayment'),async(req,res)=>{try{
const{programme,nin,email,agreed}=req.body;
if(!['UTME','HND'].includes(programme))return res.status(400).json({error:'Please select UTME or HND.'});
if(!nin||nin.trim().length<10)return res.status(400).json({error:'Enter a valid NIN.'});
if(!email||!email.includes('@'))return res.status(400).json({error:'Enter a valid email.'});
if(!req.file)return res.status(400).json({error:'Upload proof of payment picture.'});
if(agreed!=='true')return res.status(400).json({error:'Accept Terms and Conditions.'});
const ext=path.extname(req.file.originalname)||'.jpg';
const fileName=Date.now()+'-'+Math.round(Math.random()*1e9)+ext;
const {error:upErr}=await supabase.storage.from('proofs').upload(fileName,req.file.buffer,{contentType:req.file.mimetype});
if(upErr)throw upErr;
const regCode='OFU-'+Math.random().toString(36).substring(2,8).toUpperCase();
const {error}=await supabase.from('applications').insert({programme,nin:nin.trim(),email:email.trim(),proof_url:fileName,reg_code:regCode,status:'Pending'});
if(error){await supabase.storage.from('proofs').remove([fileName]);
 if(error.code==='23505')return res.status(400).json({error:'This email has already been registered.'});
 throw error;}
res.json({success:true,regCode});
}catch(e){res.status(500).json({error:e.message})}});
const auth=(r,s,n)=>r.headers['x-admin-password']===ADMIN_PASSWORD?n():s.status(401).json({error:'Wrong admin password'});
app.get('/api/admin/applications',auth,async(req,res)=>{
const {data,error}=await supabase.from('applications').select('*').order('created_at',{ascending:false});
if(error)return res.status(500).json({error:error.message});
const apps=await Promise.all(data.map(async a=>{
 const {data:signed}=await supabase.storage.from('proofs').createSignedUrl(a.proof_url,3600);
 return {id:a.id,programme:a.programme,nin:a.nin,email:a.email,proofPicture:signed?signed.signedUrl:'',regCode:a.reg_code,status:a.status,submittedAt:a.created_at};
}));
res.json(apps);});
app.post('/api/admin/status/:id',auth,async(req,res)=>{
const {error}=await supabase.from('applications').update({status:req.body.status}).eq('id',req.params.id);
if(error)return res.status(500).json({error:error.message});
res.json({success:true});});
app.listen(PORT,()=>console.log('OFU Portal: http://localhost:'+PORT));
