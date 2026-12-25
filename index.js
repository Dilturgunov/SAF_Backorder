import express from "express";
import { google } from "googleapis";
const app=express(); app.use(express.json());
const BOT_TOKEN=process.env.BOT_TOKEN, SPREADSHEET_ID=process.env.SPREADSHEET_ID, GOOGLE_SERVICE_ACCOUNT_JSON=process.env.GOOGLE_SERVICE_ACCOUNT_JSON, PORT=process.env.PORT||10000;
const sessions=new Map();
const MAIN_MENU={keyboard:[[{text:"➕ Новый заказ"}],[{text:"❌ Отмена"}]],resize_keyboard:true};
function norm(s){return String(s||"").toLowerCase().replace(/[➕+❌]/g,"").replace(/\s+/g," ").trim();}
async function tg(method,payload){const r=await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payload)});const j=await r.json();if(!j.ok)throw Error(`Telegram ${method}: ${JSON.stringify(j)}`);return j;}
async function send(chatId,text,kb){const p={chat_id:chatId,text};if(kb)p.reply_markup=kb;return tg("sendMessage",p);}
function sheets(){const credentials=JSON.parse(GOOGLE_SERVICE_ACCOUNT_JSON);const auth=new google.auth.GoogleAuth({credentials,scopes:["https://www.googleapis.com/auth/spreadsheets"]});return google.sheets({version:"v4",auth});}
async function read(range){const r=await sheets().spreadsheets.values.get({spreadsheetId:SPREADSHEET_ID,range});return r.data.values||[];}
async function dealers(){const rows=await read("Dealers_Master!A:F");return rows.slice(1).filter(r=>r[0]&&r[1]&&String(r[5]??"Yes").toLowerCase()!=="no").map(r=>({id:String(r[0]).trim(),name:String(r[1]).trim()}));}
async function saveOrder(s,qty,userId){const headers=(await read("Dealer_Orders!1:1"))[0]||[];const id="ORD-"+Math.random().toString(36).slice(2,10).toUpperCase(),now=new Date().toISOString();const obj={Order_Line_ID:id,Dealer_ID:s.dealerId,Dealer_Name:s.dealerName,Dealer_Order_No:id,Part_Code:s.partCode,Part_Name:"",Qty:qty,Order_Date:now,Priority:"Normal",Order_Type:"Regular",Status:"New",Supplier:"",Expected_Date:"",Delivered_Qty:0,Balance_Qty:qty,Assigned_To:"",Next_Action:"Проверить наличие и подтвердить заказ",Last_Update:now,Notes:"Telegram User ID: "+userId};await sheets().spreadsheets.values.append({spreadsheetId:SPREADSHEET_ID,range:"Dealer_Orders!A1",valueInputOption:"USER_ENTERED",insertDataOption:"INSERT_ROWS",requestBody:{values:[headers.map(h=>obj[h]!==undefined?obj[h]:"")]}});return id;}
async function handle(m){if(!m?.text)return;const chat=m.chat.id,uid=m.from.id,text=m.text.trim(),n=norm(text);let s=sessions.get(uid);
if(text==="/start"){sessions.delete(uid);return send(chat,"ISUZU Parts Control\nВыбери действие:",MAIN_MENU);}
if(n.includes("отмена")){sessions.delete(uid);return send(chat,"Оформление отменено.\nВыбери действие:",MAIN_MENU);}
if(n.includes("новый заказ")){const list=await dealers();if(!list.length)return send(chat,"Список дилеров пуст. Проверь лист Dealers_Master.");sessions.set(uid,{step:"dealer",dealers:list});const kb=list.map(d=>[{text:d.name}]);kb.push([{text:"❌ Отмена"}]);return send(chat,"Выбери дилера:",{keyboard:kb,resize_keyboard:true});}
if(!s)return send(chat,"Нажми «Новый заказ», чтобы зарегистрировать заявку.",MAIN_MENU);
if(s.step==="dealer"){const d=s.dealers.find(x=>norm(x.name)===n||norm(x.id)===n);if(!d)return send(chat,"Не удалось распознать дилера. Выбери дилера из списка.");s.dealerId=d.id;s.dealerName=d.name;s.step="part";sessions.set(uid,s);return send(chat,`Дилер: ${d.name}\n\nВведи код запчасти:`);}
if(s.step==="part"){if(text.length<2)return send(chat,"Код слишком короткий. Введи код запчасти:");s.partCode=text;s.step="qty";sessions.set(uid,s);return send(chat,`Код: ${text}\nВведи количество:`);}
if(s.step==="qty"){const q=Number(text);if(!Number.isInteger(q)||q<=0)return send(chat,"Количество должно быть целым числом больше нуля. Попробуй снова:");const id=await saveOrder(s,q,uid);sessions.delete(uid);return send(chat,`✅ Заказ зарегистрирован!\n\nНомер: ${id}\nДилер: ${s.dealerName}\nКод запчасти: ${s.partCode}\nКоличество: ${q}\nСтатус: New`,MAIN_MENU);}
sessions.delete(uid);return send(chat,"Состояние сброшено. Начни заново.",MAIN_MENU);}
app.get("/",(_q,r)=>r.status(200).send("ISUZU Parts Control bot is running."));
app.get("/health",(_q,r)=>r.json({status:"ok"}));
app.post("/telegram-webhook",(req,res)=>{res.status(200).send("OK");handle(req.body?.message).catch(e=>console.error("Update failed:",e));});
app.post("/set-webhook",async(_q,res)=>{try{const u=process.env.RENDER_EXTERNAL_URL;if(!u)return res.status(400).json({ok:false,error:"RENDER_EXTERNAL_URL missing"});res.json(await tg("setWebhook",{url:u+"/telegram-webhook"}));}catch(e){res.status(500).json({ok:false,error:e.message});}});
app.get("/webhook-info",async(_q,res)=>{try{const r=await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/getWebhookInfo`);res.status(r.status).send(await r.text());}catch(e){res.status(500).json({error:e.message});}});
app.listen(PORT,()=>console.log("Bot running on port "+PORT));
