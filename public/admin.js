
(function(){
"use strict";

if(window.MerrytaskAdminV1)return;
window.MerrytaskAdminV1=true;

const ROOT=document.getElementById("merrytask-admin");
if(!ROOT)return;

const API={
overview:"/api/admin-overview",
users:"/api/admin-users",
affiliates:"/api/admin-affiliates",
settings:"/api/admin-settings",
payouts:"/api/referral-payouts"
};

const PAYMENT_KEYS=["dynamicPaga","virtualPaga","dynamicPalmpay","movantraCheckout"];

const DEFAULT_SETTINGS={
paymentMethods:{
dynamicPaga:false,
virtualPaga:false,
dynamicPalmpay:false,
movantraCheckout:true
},
accountDetails:{},
activationFees:{
trial:3500,
novice:5500,
director:10500,
master:15500,
creator:20500
},
telegramUrl:"",
raffle:{min:800,max:4800,winningAmount:800},
referralPayouts:{},
loanSettings:{}
};

let settings=structuredClone(DEFAULT_SETTINGS);
let users=[];
let affiliates=[];
let payouts=[];
let currentPage="home";
let searchTimer=null;
let toastTimer=null;
let loadingUsers=false;
let loadingPayouts=false;

const $=id=>document.getElementById(id);

async function request(url,options={}){
const response=await fetch(url,{
cache:"no-store",
...options,
headers:{
"Content-Type":"application/json",
...(options.headers||{})
}
});

let result;

try{
result=await response.json();
}catch{
throw new Error("The server returned an invalid response");
}

if(!response.ok||result.success===false){
throw new Error(result.message||result.error||"Request failed");
}

return result;
}

function notify(message,error=false){
const toast=$("ma-toast");
if(!toast)return;

toast.textContent=message;
toast.style.background=error?"#A92E38":"#20202C";
toast.classList.add("show");

clearTimeout(toastTimer);
toastTimer=setTimeout(()=>toast.classList.remove("show"),2800);
}

function escapeHTML(value){
return String(value??"").replace(/[&<>"']/g,char=>({
"&":"&amp;",
"<":"&lt;",
">":"&gt;",
'"':"&quot;",
"'":"&#39;"
}[char]));
}

function money(value){
return "₦"+Number(value||0).toLocaleString("en-NG");
}

function formatPayoutDate(value){
const date=new Date(value);
if(Number.isNaN(date.getTime()))return "Date unavailable";

return date.toLocaleDateString("en-NG",{
day:"2-digit",
month:"short",
year:"numeric"
})+" · "+date.toLocaleTimeString("en-NG",{
hour:"2-digit",
minute:"2-digit",
hour12:true
});
}

function mergeSettings(base,incoming){
const result={...base};

for(const [key,value] of Object.entries(incoming||{})){
if(
value&&typeof value==="object"&&!Array.isArray(value)&&
result[key]&&typeof result[key]==="object"&&!Array.isArray(result[key])
){
result[key]=mergeSettings(result[key],value);
}else{
result[key]=value;
}
}

return result;
}

function setButtonLoading(button,loading,originalText){
if(!button)return;
button.disabled=loading;
button.textContent=loading?"SAVING...":originalText;
}

/* NAVIGATION */

function closeDrawer(){
ROOT.classList.remove("ma-menu-open");
}

function openDrawer(){
ROOT.classList.add("ma-menu-open");
}

function navigate(page){
const target=$("ma-page-"+page);
if(!target)return;

currentPage=page;

ROOT.querySelectorAll(".ma-page").forEach(section=>{
section.classList.toggle("active",section.id==="ma-page-"+page);
});

ROOT.querySelectorAll("[data-page]").forEach(button=>{
button.classList.toggle("active",button.dataset.page===page);
});

const searchWrap=$("ma-search-wrap");

if(searchWrap){
searchWrap.hidden=!["home","users","affiliates"].includes(page);
}

const search=$("ma-search");

if(search){
search.placeholder=page==="affiliates"
?"Search affiliates by username or email"
:"Search users by username or email";
search.value="";
}

closeDrawer();

if(page==="users")loadUsers();
if(page==="affiliates")loadAffiliates();
if(page==="payouts")loadPayouts();

ROOT.scrollTo({top:0,behavior:"smooth"});
}

$("ma-menu-open")?.addEventListener("click",openDrawer);
$("ma-menu-close")?.addEventListener("click",closeDrawer);
$("ma-overlay")?.addEventListener("click",closeDrawer);

ROOT.querySelectorAll("[data-page]").forEach(button=>{
button.addEventListener("click",()=>navigate(button.dataset.page));
});

/* THEME */

const savedTheme=localStorage.getItem("merrytask_admin_theme_v1");

if(savedTheme==="dark")ROOT.classList.add("ld-dark");

$("ma-theme-toggle")?.addEventListener("click",()=>{
ROOT.classList.toggle("ld-dark");

localStorage.setItem(
"merrytask_admin_theme_v1",
ROOT.classList.contains("ld-dark")?"dark":"light"
);
});

/* DASHBOARD */

async function loadOverview(){
try{
const result=await request(API.overview);
const stats=result.statistics||{};

$("ma-total-users").textContent=
Number(stats.totalUsers||0).toLocaleString("en-NG");

$("ma-activated-users").textContent=
Number(stats.activatedUsers||0).toLocaleString("en-NG");

$("ma-referral-activations").textContent=
Number(stats.activeReferralActivations||0).toLocaleString("en-NG");

}catch(error){
notify("Unable to load dashboard statistics",true);
console.error("[ADMIN OVERVIEW]",error);
}
}

/* SETTINGS */

async function loadSettings(){
try{
const result=await request(API.settings);

settings=mergeSettings(
structuredClone(DEFAULT_SETTINGS),
result.settings||{}
);

renderSettings();

}catch(error){
notify("Unable to load settings",true);
console.error("[ADMIN SETTINGS]",error);
}
}

function renderSettings(){
renderPaymentMethods(
settings.paymentMethods||DEFAULT_SETTINGS.paymentMethods
);

const fees=settings.activationFees||{};

["trial","novice","director","master","creator"].forEach(key=>{
const input=$("ma-fee-"+key);
if(input)input.value=fees[key]??"";
});

const telegram=$("ma-telegram-url");
if(telegram)telegram.value=settings.telegramUrl||"";

const slider=$("ma-raffle-slider");

if(slider){
const raffle=settings.raffle||DEFAULT_SETTINGS.raffle;
slider.min=raffle.min??800;
slider.max=raffle.max??4800;
slider.value=raffle.winningAmount??800;
updateRaffleDisplay();
}
}

async function saveSettings(updates,button,label){
setButtonLoading(button,true,label);

try{
const result=await request(API.settings,{
method:"POST",
body:JSON.stringify({settings:updates})
});

settings=mergeSettings(settings,result.settings||updates);

renderSettings();
notify("Settings saved successfully");

return true;

}catch(error){
notify(error.message||"Unable to save settings",true);
return false;

}finally{
setButtonLoading(button,false,label);
}
}

/* SHARED PAYMENT METHOD CONTROLS */

function renderPaymentMethods(methods){
PAYMENT_KEYS.forEach(key=>{
ROOT.querySelectorAll(`[data-payment="${key}"]`).forEach(input=>{
input.checked=methods[key]===true;
});
});
}

ROOT.querySelectorAll("[data-payment]").forEach(input=>{
input.addEventListener("change",async()=>{
const selected=input.dataset.payment;
const wasChecked=input.checked;
const previous={...settings.paymentMethods};
const next={};

PAYMENT_KEYS.forEach(key=>{
next[key]=wasChecked&&key===selected;
});

renderPaymentMethods(next);

const saved=await saveSettings(
{paymentMethods:next},
null,
""
);

if(!saved)renderPaymentMethods(previous);
});
});

/* ACTIVATION FEES */

$("ma-save-fees")?.addEventListener("click",async()=>{
const fees={};

for(const key of ["trial","novice","director","master","creator"]){
const value=Number($("ma-fee-"+key).value);

if(!Number.isFinite(value)||value<=0){
notify("Enter valid activation fees",true);
return;
}

fees[key]=value;
}

await saveSettings(
{activationFees:fees},
$("ma-save-fees"),
"SAVE ACTIVATION FEES"
);
});

/* TELEGRAM */

$("ma-save-telegram")?.addEventListener("click",async()=>{
const url=$("ma-telegram-url").value.trim();

if(url){
try{
const parsed=new URL(url);
if(!["https:","http:"].includes(parsed.protocol))throw new Error();
}catch{
notify("Enter a valid Telegram URL",true);
return;
}
}

await saveSettings(
{telegramUrl:url},
$("ma-save-telegram"),
"SAVE TELEGRAM URL"
);
});

/* RAFFLE */

function updateRaffleDisplay(){
const slider=$("ma-raffle-slider");
const display=$("ma-raffle-display");

if(slider&&display){
display.textContent=money(slider.value);
}
}

$("ma-raffle-slider")?.addEventListener("input",updateRaffleDisplay);

$("ma-save-raffle")?.addEventListener("click",async()=>{
const winningAmount=Number($("ma-raffle-slider").value);

await saveSettings({
raffle:{
min:Number(settings.raffle?.min??800),
max:Number(settings.raffle?.max??4800),
winningAmount
}
},$("ma-save-raffle"),"SAVE RAFFLE SETTINGS");
});

/* USERS */

async function loadUsers(search=""){
if(loadingUsers)return;

loadingUsers=true;

const container=$("ma-users-list");

if(container){
container.innerHTML='<p class="ma-loading">Loading users...</p>';
}

try{
const url=new URL(API.users,window.location.origin);

if(search)url.searchParams.set("search",search);

const result=await request(url.pathname+url.search);

users=Array.isArray(result.users)?result.users:[];

renderUsers(users);

}catch(error){
if(container){
container.innerHTML=
'<p class="ma-empty">Unable to load users. Please try again.</p>';
}

console.error("[ADMIN USERS]",error);

}finally{
loadingUsers=false;
}
}

function renderUsers(list){
const container=$("ma-users-list");
if(!container)return;

if(!list.length){
container.innerHTML='<p class="ma-empty">No activated users found.</p>';
return;
}

container.innerHTML=list.map(user=>`
<article class="ma-user-card">
<div class="ma-user-info">
<strong>${escapeHTML(user.username||"No username")}</strong>
<p>${escapeHTML(user.email||"")}</p>
<div class="ma-user-meta">${escapeHTML(user.packageId||"Activated account")}</div>
</div>
</article>
`).join("");
}

/* AFFILIATES */

async function loadAffiliates(search=""){
const container=$("ma-affiliates-list");
if(!container)return;

container.innerHTML='<p class="ma-loading">Loading affiliates...</p>';

try{
const url=new URL(API.affiliates,window.location.origin);

if(search)url.searchParams.set("search",search);

const result=await request(url.pathname+url.search);

affiliates=Array.isArray(result.affiliates)?result.affiliates:[];

renderAffiliates(affiliates);

}catch(error){
container.innerHTML='<p class="ma-empty">Unable to load affiliates.</p>';
console.error("[ADMIN AFFILIATES]",error);
}
}

function renderAffiliates(list){
const container=$("ma-affiliates-list");
if(!container)return;

if(!list.length){
container.innerHTML='<p class="ma-empty">No active affiliates found.</p>';
return;
}

container.innerHTML=list.map(user=>`
<article class="ma-affiliate-card">
<div class="ma-count-pill">${Number(user.referralCount||0)}</div>
<div class="ma-affiliate-info">
<strong>${escapeHTML(user.username||"No username")}</strong>
<p>${escapeHTML(user.email||"")}</p>
<p>${Number(user.referralCount||0)} activated referrals</p>
</div>
</article>
`).join("");
}

/* REFERRAL PAYOUTS */

async function loadPayouts(){
if(loadingPayouts)return;

loadingPayouts=true;

const container=$("ma-payouts-list");

if(container){
container.innerHTML='<p class="ma-loading">Loading payout requests...</p>';
}

try{
const result=await request(API.payouts+"?action=list");

payouts=Array.isArray(result.payouts)?result.payouts:[];

renderPayouts(payouts);

}catch(error){
if(container){
container.innerHTML=
'<p class="ma-empty">Unable to load payout requests. Please try again.</p>';
}

console.error("[ADMIN PAYOUTS]",error);
notify(error.message||"Unable to load referral payouts",true);

}finally{
loadingPayouts=false;
}
}

function renderPayouts(list){
const container=$("ma-payouts-list");
if(!container)return;

if(!list.length){
container.innerHTML=
'<p class="ma-empty">No payout requests found.</p>';
return;
}

container.innerHTML=list.map(payout=>{
const status=String(payout.status||"Pending");
const processed=status.toLowerCase()!=="pending";

const avatar=payout.profileImage
? `<img src="${escapeHTML(payout.profileImage)}" alt="" style="width:42px;height:42px;border-radius:50%;object-fit:cover;flex-shrink:0;">`
: `<div style="width:42px;height:42px;border-radius:50%;background:var(--ma-purple-card);display:flex;align-items:center;justify-content:center;font-weight:700;flex-shrink:0;">${escapeHTML(String(payout.username||"U").charAt(0).toUpperCase())}</div>`;

return `
<article class="ma-request-card" style="display:grid;grid-template-columns:minmax(0,1fr) minmax(145px,1fr) auto;gap:16px;align-items:center;">
<div style="display:flex;align-items:center;gap:10px;min-width:0;">
${avatar}
<div style="min-width:0;">
<strong style="display:block;overflow-wrap:anywhere;">${escapeHTML(payout.username||"User")}</strong>
<p style="margin:4px 0;font-size:12px;color:var(--ma-muted);overflow-wrap:anywhere;">${escapeHTML(payout.email||"")}</p>
<p style="margin:0;font-size:11px;color:var(--ma-muted);">${escapeHTML(formatPayoutDate(payout.createdAt))}</p>
<p style="margin:5px 0 0;font-weight:700;">${escapeHTML(money(payout.amount))}</p>
</div>
</div>

<div style="min-width:0;font-size:12px;display:flex;flex-direction:column;gap:6px;">
<strong style="overflow-wrap:anywhere;">${escapeHTML(payout.accountNumber||"")}</strong>
<span style="color:var(--ma-muted);">${escapeHTML(payout.bank||"")}</span>
<span style="color:var(--ma-muted);overflow-wrap:anywhere;">${escapeHTML(payout.accountName||"")}</span>
<button type="button" class="ma-btn ma-btn-secondary" data-copy-account="${escapeHTML(payout.accountNumber||"")}" style="width:max-content;padding:5px 10px;font-size:11px;">COPY ACCOUNT</button>
</div>

<div style="display:flex;flex-direction:column;align-items:stretch;gap:7px;min-width:85px;">
<span style="font-size:11px;font-weight:700;text-align:center;color:${status.toLowerCase()==="approved"?"#16A36A":status.toLowerCase()==="rejected"?"#D34B55":"var(--ma-muted)"};">${escapeHTML(status)}</span>
${processed?"":
`<button type="button" class="ma-btn ma-btn-primary" data-payout-action="approve" data-payout-id="${escapeHTML(payout.id)}" style="padding:8px 10px;font-size:11px;">APPROVE</button>
<button type="button" class="ma-btn ma-btn-secondary" data-payout-action="reject" data-payout-id="${escapeHTML(payout.id)}" style="padding:8px 10px;font-size:11px;">REJECT</button>`
}
</div>
</article>
`;
}).join("");
}

/* COPY ACCOUNT NUMBER */

ROOT.addEventListener("click",async event=>{
const button=event.target.closest("[data-copy-account]");
if(!button)return;

const accountNumber=button.dataset.copyAccount||"";
if(!accountNumber)return;

try{
if(navigator.clipboard&&navigator.clipboard.writeText){
await navigator.clipboard.writeText(accountNumber);
}else{
const field=document.createElement("textarea");
field.value=accountNumber;
field.style.position="fixed";
field.style.opacity="0";
document.body.appendChild(field);
field.select();
document.execCommand("copy");
field.remove();
}

notify("Account number copied");

}catch(error){
notify("Unable to copy account number",true);
}
});

/* APPROVE / REJECT PAYOUT */

ROOT.addEventListener("click",async event=>{
const button=event.target.closest("[data-payout-action]");
if(!button)return;

const action=button.dataset.payoutAction;
const id=button.dataset.payoutId;

if(!id||!["approve","reject"].includes(action))return;

const originalText=button.textContent;
const card=button.closest(".ma-request-card");

if(card){
card.querySelectorAll("[data-payout-action]").forEach(item=>{
item.disabled=true;
});
}

button.textContent="PLEASE WAIT...";

try{
const result=await request(API.payouts,{
method:"POST",
body:JSON.stringify({
action,
id
})
});

if(!result.success){
throw new Error(result.message||"Unable to update payout.");
}

notify(action==="approve"?"Payout approved successfully":"Payout rejected successfully");

await loadPayouts();

}catch(error){
notify(error.message||"Unable to update payout",true);
console.error("[ADMIN PAYOUT ACTION]",error);

if(card){
card.querySelectorAll("[data-payout-action]").forEach(item=>{
item.disabled=false;
});
}

button.textContent=originalText;
}
});

/* SEARCH */

$("ma-search")?.addEventListener("input",event=>{
clearTimeout(searchTimer);

const value=event.target.value.trim();

searchTimer=setTimeout(()=>{
if(currentPage==="users"){
loadUsers(value);
}else if(currentPage==="affiliates"){
loadAffiliates(value);
}else if(currentPage==="home"){
navigate("users");
$("ma-search").value=value;
loadUsers(value);
}
},350);
});

/* CONTACT DEV */

$("ma-contact-dev")?.addEventListener("click",()=>{
notify("Contact details have not been configured yet.");
});

/* INITIALIZE */

async function initialize(){
await Promise.all([
loadOverview(),
loadSettings()
]);
}

initialize();

})();
