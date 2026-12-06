
(function(){
"use strict";

if(window.MerrytaskActivationV1)return;

const root=document.getElementById("merrytask-activation");
if(!root)return;

const API="https://merytsk-grace.vercel.app";
const ACCOUNT_KEY="merrytask_demo_account_v1";
const ACTIVATION_PREFIX="merrytask_activation_v1_";
const REGISTRATION_KEY="merrytask_pending_registration_v1";
const SESSION_KEY="merrytask_session_token_v1";
const ACTIVE_PACKAGE_KEY="merrytask_active_package_v1";

const dashboard=document.getElementById("merrytask-dashboard");
const packageStage=root.querySelector(".mta-package-stage");
const paymentStage=root.querySelector(".mta-payment-stage");

const PACKAGES=[
{id:"creator",name:"Creator",subtitle:"Premium Package",price:20500,badge:"TOP PACKAGE",benefits:["Instant Withdrawal","Unlimited Tasks","3Million Reward Box","Weekly Bonus ₦50,000"]},
{id:"master",name:"Master",subtitle:"Advanced Package",price:15500,badge:"POPULAR",benefits:["Instant Withdrawal","More Tasks","1Million Reward Box","Weekly Bonus ₦30,000"]},
{id:"director",name:"Director",subtitle:"Professional Package",price:10500,badge:"",benefits:["Tasks","600k Reward Box","Weekly Bonus ₦10,000"]},
{id:"novice",name:"Novice",subtitle:"Starter Package",price:5500,badge:"",benefits:["Limited tasks","No Reward Box","Weekly Bonus ₦3,000"]},
{id:"trial",name:"Trial",subtitle:"Entry Package",price:3500,badge:"",benefits:["1 Task","No Reward Box","You can Upgrade","No Weekly Bonus"]}
];

let selectedPackage=null;
let pending=false;
let creatingPayment=false;
let verifying=false;
let pollTimer=null;
let feesLoaded=false;
let backendCheckPromise=null;
let backendConfirmedInactive=false;

function readJSON(key){
try{
const v=JSON.parse(localStorage.getItem(key)||"{}");
return v&&typeof v==="object"?v:{};
}catch(_){
return {};
}
}

function getAccount(){
return readJSON(ACCOUNT_KEY);
}

function getRegistration(){
return readJSON(REGISTRATION_KEY);
}

function getEmail(){
return String(getAccount().email||"").trim().toLowerCase();
}

function getToken(){
const raw=localStorage.getItem(SESSION_KEY)||"";
if(!raw)return "";

try{
const parsed=JSON.parse(raw);
if(typeof parsed==="string")return parsed;
if(parsed&&typeof parsed.token==="string")return parsed.token;
}catch(_){}

return raw.trim();
}

function activationKey(){
const id=getEmail().replace(/[^a-z0-9]/g,"_");
return id?ACTIVATION_PREFIX+id:"";
}

function getActivation(){
const key=activationKey();
return key?readJSON(key):{};
}

function saveActivation(state){
const key=activationKey();
if(!key)return false;

try{
localStorage.setItem(key,JSON.stringify(state));
return true;
}catch(error){
console.error("Merrytask activation storage error:",error);
return false;
}
}

function money(value){
return "₦"+Number(value).toLocaleString("en-NG");
}

function getPackage(id){
return PACKAGES.find(x=>x.id===String(id||"").toLowerCase());
}

function setMessage(value){
const el=root.querySelector("#mta-wait-message");
if(el)el.textContent=value||"";
}

function setButton(label,disabled){
const button=root.querySelector("#mta-paid-btn");
if(button){
button.textContent=label;
button.disabled=!!disabled;
}
}

function stopPolling(){
if(pollTimer){
clearInterval(pollTimer);
pollTimer=null;
}
}

/* GLOBAL ACTIVATION GATE */

function installGateStyles(){
if(document.getElementById("mta-global-gate-styles"))return;

const style=document.createElement("style");
style.id="mta-global-gate-styles";

style.textContent=`
#merrytask-activation.mta-gate-active{
position:fixed!important;
inset:0!important;
z-index:2147483000!important;
width:100%!important;
height:100%!important;
max-width:none!important;
max-height:none!important;
overflow:auto!important;
display:block!important;
visibility:visible!important;
opacity:1!important;
pointer-events:auto!important;
background:#080808!important;
}

#merrytask-activation.mta-gate-active[hidden]{
display:block!important;
}

body.mta-activation-locked{
overflow:hidden!important;
}

#merrytask-activation.mta-gate-active .mta-shell{
max-height:100vh;
overflow-y:auto;
}
`;

document.head.appendChild(style);
}

function notifyGate(locked){
window.dispatchEvent(new CustomEvent("merrytask:activation-lock",{
detail:{locked:!!locked}
}));
}

function showActivationContent(){
installGateStyles();

root.hidden=false;
root.classList.add("mta-gate-active");
root.setAttribute("aria-hidden","false");

document.body.classList.add("mta-activation-locked");

syncTheme();
notifyGate(true);
}

function showNormalDashboardContent(){
root.classList.remove("mta-gate-active");
root.hidden=true;
root.setAttribute("aria-hidden","true");

document.body.classList.remove("mta-activation-locked");

notifyGate(false);
}

/* BACKEND ACTIVATION FEES */

async function loadActivationFees(){
try{
const response=await fetch(API+"/api/admin-settings",{
method:"GET",
headers:{"Accept":"application/json"},
cache:"no-store"
});

const data=await response.json().catch(()=>({}));

if(!response.ok||!data.success){
throw new Error(data.message||"Unable to load activation fees.");
}

const fees=data.settings&&data.settings.activationFees;

if(!fees||typeof fees!=="object"){
throw new Error("Activation fee settings are missing.");
}

let updated=0;

PACKAGES.forEach(item=>{
const amount=Number(fees[item.id]);

if(Number.isFinite(amount)&&amount>0){
item.price=amount;
updated++;
}
});

if(!updated){
throw new Error("No valid activation fees were returned.");
}

feesLoaded=true;
renderPackages();

if(selectedPackage&&!getActivation().payment){
selectedPackage=getPackage(selectedPackage.id);
}

return true;

}catch(error){
console.error("Merrytask activation fee loading error:",error);
return false;
}
}

/* PACKAGE SYNCHRONIZATION */

function syncEarnPackage(state){
const id=String(state&&state.packageId||"").toLowerCase().trim();

if(!["creator","master","director","novice","trial"].includes(id)){
localStorage.removeItem(ACTIVE_PACKAGE_KEY);
return;
}

localStorage.setItem(ACTIVE_PACKAGE_KEY,id);

window.dispatchEvent(new CustomEvent("merrytask:package-updated",{
detail:{
packageId:id,
packageName:state.packageName||getPackage(id)?.name||id
}
}));
}

/* THEME */

function syncTheme(){
const dark=
(dashboard&&dashboard.classList.contains("ld-dark"))||
document.documentElement.getAttribute("data-merrytask-theme")==="dark";

root.classList.toggle("mta-dark",dark);
}

window.addEventListener("liora:theme-changed",syncTheme);
window.addEventListener("merrytask:theme-changed",syncTheme);

/* PACKAGE DISPLAY */

function renderPackages(){
const container=root.querySelector("#mta-packages");
if(!container)return;

container.innerHTML=PACKAGES.map(item=>`
<article class="mta-package">
<div class="mta-package-header">
<div>
<h2>${item.name}</h2>
<span class="mta-package-subtitle">${item.subtitle}</span>
</div>
${item.badge?`<span class="mta-package-badge">${item.badge}</span>`:""}
</div>
<div class="mta-package-divider"></div>
<div class="mta-package-price"><small>₦</small>${item.price.toLocaleString("en-NG")}</div>
<ul class="mta-benefits">
${item.benefits.map(benefit=>`<li><span class="mta-benefit-check">✓</span><span>${benefit}</span></li>`).join("")}
</ul>
<button type="button" class="mta-choose-btn" data-package="${item.id}">CHOOSE PACKAGE</button>
</article>
`).join("");
}

/* PAYMENT DISPLAY */

function showPayment(item){
if(!item)return;

selectedPackage=item;

const state=getActivation();
const payment=state.payment||{};
const amount=Number(state.amount||payment.amount||item.price);

packageStage.hidden=true;
paymentStage.hidden=false;

root.querySelector("#mta-selected-name").textContent=item.name;
root.querySelector("#mta-selected-amount").textContent=money(amount);
root.querySelector("#mta-transfer-amount").textContent=money(amount);
root.querySelector("#mta-account-number").textContent=payment.account_number||"Generating...";
root.querySelector("#mta-account-name").textContent=payment.account_name||"Please wait...";
root.querySelector("#mta-bank-name").textContent=payment.bank_name||"Movantra";
root.querySelector("#mta-payment-status").textContent=
pending?"AWAITING VERIFICATION":"AWAITING PAYMENT";

setButton("I HAVE MADE PAYMENT",creatingPayment||!payment.paymentId);

setMessage(
!payment.paymentId&&!creatingPayment
?"Payment details are not available. Please select your package again."
:pending
?"After making your transfer, tap the button below to verify your payment."
:"Transfer the exact amount to the account details displayed above."
);

const shell=root.querySelector(".mta-shell");
if(shell)shell.scrollTop=0;
}

function showPackages(){
selectedPackage=null;
pending=false;
creatingPayment=false;

paymentStage.hidden=true;
packageStage.hidden=false;

const shell=root.querySelector(".mta-shell");
if(shell)shell.scrollTop=0;
}

/* SAVE BACKEND ACCOUNT */

function saveBackendAccount(user){
const email=String(user.email||"").trim().toLowerCase();

if(!email||email!==getEmail())return false;

const old=getAccount();

const account={
...old,
id:user.id||old.id||"",
firstName:user.firstName||old.firstName||"",
lastName:user.lastName||old.lastName||"",
fullName:user.fullName||user.name||old.fullName||"",
name:user.name||user.fullName||old.name||"",
email,
phone:user.phone||old.phone||"",
username:user.username||old.username||"",
country:user.country||old.country||"",
countryCode:user.countryCode||old.countryCode||"",
status:user.status||"",
activated:user.activated===true||user.status==="active",
packageId:user.packageId||"",
activationAmount:Number(user.activationAmount)||0,
activatedAt:user.activatedAt||null,
referredBy:user.referredBy||old.referredBy||""
};

localStorage.setItem(ACCOUNT_KEY,JSON.stringify(account));

return account;
}

/*
BACKEND RESULT:
active      = backend confirms activation
inactive    = backend confirms no activation
unavailable = backend could not be reached or session invalid
*/

async function restoreActivationFromBackend(){
if(backendCheckPromise)return backendCheckPromise;

const token=getToken();
const email=getEmail();

if(!token||!email)return "unavailable";

backendCheckPromise=(async()=>{
try{
const response=await fetch(API+"/api/balances",{
method:"GET",
headers:{
"Accept":"application/json",
"Authorization":"Bearer "+token
},
cache:"no-store"
});

const data=await response.json().catch(()=>({}));

if(!response.ok||!data.success||!data.user){
if(response.status===401){
console.warn("Merrytask session is invalid or expired.");
}
return "unavailable";
}

const user=data.user;

if(String(user.email||"").trim().toLowerCase()!==email){
console.error("Merrytask account email mismatch.");
return "unavailable";
}

const account=saveBackendAccount(user);
if(!account)return "unavailable";

const activated=user.activated===true||user.status==="active";

if(!activated){
backendConfirmedInactive=true;

const previous=getActivation();

previous.activated=false;
previous.status="inactive";

saveActivation(previous);
localStorage.removeItem(ACTIVE_PACKAGE_KEY);

return "inactive";
}

backendConfirmedInactive=false;

const packageId=String(user.packageId||"").toLowerCase();
const item=getPackage(packageId);
const current=getActivation();

const restored={
...current,
activated:true,
status:"activated",
packageId,
packageName:item?item.name:(current.packageName||packageId),
amount:Number(user.activationAmount)||Number(current.amount)||0,
activatedAt:user.activatedAt||current.activatedAt||new Date().toISOString()
};

saveActivation(restored);
syncEarnPackage(restored);

if(item)selectedPackage=item;

pending=false;
stopPolling();

showNormalDashboardContent();

window.dispatchEvent(new CustomEvent("merrytask:activation-restored",{
detail:{
email,
packageId,
packageName:restored.packageName,
activatedAt:restored.activatedAt
}
}));

window.dispatchEvent(new CustomEvent("merrytask:account-updated",{
detail:account
}));

return "active";

}catch(error){
console.error("Merrytask backend activation restore error:",error);
return "unavailable";

}finally{
backendCheckPromise=null;
}
})();

return backendCheckPromise;
}

/* REFRESH ACTIVATION GATE */

async function refreshGate(){
const email=getEmail();

if(!email){
root.classList.remove("mta-gate-active");
root.hidden=true;
document.body.classList.remove("mta-activation-locked");

selectedPackage=null;
pending=false;

localStorage.removeItem(ACTIVE_PACKAGE_KEY);
notifyGate(false);
return;
}

const token=getToken();

if(token){
const backendStatus=await restoreActivationFromBackend();

if(backendStatus==="active")return;

if(backendStatus==="inactive"){
showActivationContent();

const state=getActivation();

if(state.packageId){
const item=getPackage(state.packageId);
if(item)showPayment(item);
else showPackages();
}else{
showPackages();
}

return;
}
}

/* Use local activation only when the backend could not confirm status. */

if(!backendConfirmedInactive){
const state=getActivation();

if(state.activated===true){
syncEarnPackage(state);
showNormalDashboardContent();
return;
}
}

localStorage.removeItem(ACTIVE_PACKAGE_KEY);

showActivationContent();

const state=getActivation();

if(state.packageId){
const item=getPackage(state.packageId);

if(item){
showPayment(item);
}else{
showPackages();
}
}else{
showPackages();
}
}

/* CREATE PAYMENT */

async function createPayment(item){
if(creatingPayment)return;

if(!feesLoaded){
setMessage("Loading the latest package prices...");
await loadActivationFees();

item=getPackage(item.id);

if(!feesLoaded||!item){
setMessage("Unable to load the latest activation fees. Please try again.");
return;
}
}

const registration=getRegistration();

if(
!registration.registrationId||
!registration.registrationToken||
String(registration.email||"").toLowerCase()!==getEmail()
){
setMessage("Your registration session is missing. Please register again.");
return;
}

creatingPayment=true;
selectedPackage=item;

packageStage.hidden=true;
paymentStage.hidden=false;

root.querySelector("#mta-selected-name").textContent=item.name;
root.querySelector("#mta-selected-amount").textContent=money(item.price);
root.querySelector("#mta-transfer-amount").textContent=money(item.price);
root.querySelector("#mta-account-number").textContent="Generating...";
root.querySelector("#mta-account-name").textContent="Please wait...";
root.querySelector("#mta-bank-name").textContent="Movantra";
root.querySelector("#mta-payment-status").textContent="GENERATING PAYMENT";

setButton("PLEASE WAIT...",true);
setMessage("Generating your dedicated payment account...");

try{
const response=await fetch(API+"/api/create-account",{
method:"POST",
headers:{"Content-Type":"application/json"},
body:JSON.stringify({
registrationId:registration.registrationId,
registrationToken:registration.registrationToken,
packageId:item.id
})
});

const data=await response.json().catch(()=>({}));

if(!response.ok||!data.success){
throw new Error(data.message||"Unable to generate payment details.");
}

const amount=Number(data.amount);

if(!Number.isFinite(amount)||amount<=0){
throw new Error("The backend returned an invalid activation amount.");
}

item.price=amount;

const state=getActivation();

state.packageId=item.id;
state.packageName=item.name;
state.amount=amount;
state.status="pending";

state.payment={
paymentId:data.paymentId,
statusToken:data.statusToken,
reference:data.reference,
amount,
account_number:data.account_number,
account_name:data.account_name,
bank_name:data.bank_name,
expires_at:data.expires_at
};

if(!saveActivation(state)){
throw new Error("Unable to save payment details. Please try again.");
}

pending=false;
creatingPayment=false;
showPayment(item);

}catch(error){
console.error("Merrytask payment creation error:",error);

creatingPayment=false;
setButton("TRY AGAIN",false);
setMessage(error.message||"Unable to generate payment details.");
}
}

/* PACKAGE SELECTION */

root.addEventListener("click",event=>{
const button=event.target.closest("[data-package]");

if(!button||!root.contains(button)||!getEmail())return;

const item=getPackage(button.dataset.package);
if(!item)return;

if(backendConfirmedInactive===false&&getActivation().activated===true){
refreshGate();
return;
}

createPayment(item);
});

/* CHANGE PACKAGE */

const changePackageButton=root.querySelector("#mta-change-package");

if(changePackageButton){
changePackageButton.addEventListener("click",()=>{
const state=getActivation();

if(state.activated===true||verifying||creatingPayment)return;

stopPolling();

delete state.packageId;
delete state.packageName;
delete state.amount;
delete state.status;
delete state.payment;

saveActivation(state);
localStorage.removeItem(ACTIVE_PACKAGE_KEY);

pending=false;
showPackages();
});
}

/* COPY ACCOUNT OR AMOUNT */

root.addEventListener("click",async event=>{
const button=event.target.closest("[data-copy]");

if(!button||!root.contains(button))return;

const state=getActivation();
const payment=state.payment||{};

const value=button.dataset.copy==="account"
?payment.account_number
:selectedPackage
?String(state.amount||payment.amount||selectedPackage.price)
:"";

if(!value)return;

try{
await navigator.clipboard.writeText(value);

const old=button.textContent;
button.textContent="✓";

setTimeout(()=>button.textContent=old,1200);

}catch(_){
setMessage("Unable to copy automatically. Please copy manually.");
}
});

/* APPLY VERIFIED ACTIVATION */

function applyApprovedPayment(detail){
detail=detail||{};

const email=getEmail();
const state=getActivation();

if(!email||state.activated===true)return false;

const detailEmail=String(
detail.user&&detail.user.email||
detail.email||
""
).trim().toLowerCase();

if(detailEmail!==email)return false;

if(detail.packageId&&detail.packageId!==state.packageId)return false;

if(
detail.amount!==undefined&&
Number(detail.amount)!==Number(state.amount)
)return false;

if(detail.token){
localStorage.setItem(SESSION_KEY,JSON.stringify(detail.token));
}

const user=detail.user||{};
const old=getAccount();

const updated={
...old,
id:user.id||old.id||"",
firstName:user.firstName||old.firstName||"",
lastName:user.lastName||old.lastName||"",
fullName:user.fullName||user.name||old.fullName||"",
name:user.name||user.fullName||old.name||"",
email:user.email||email,
phone:user.phone||old.phone||"",
username:user.username||old.username||"",
country:user.country||old.country||"",
countryCode:user.countryCode||old.countryCode||"",
status:"active",
activated:true,
packageId:state.packageId,
activationAmount:Number(detail.amount)||Number(state.amount)||0,
activatedAt:user.activatedAt||new Date().toISOString()
};

localStorage.setItem(ACCOUNT_KEY,JSON.stringify(updated));

state.activated=true;
state.activatedAt=updated.activatedAt;
state.status="activated";

if(!saveActivation(state))return false;

backendConfirmedInactive=false;

syncEarnPackage(state);
stopPolling();

pending=false;
verifying=false;
selectedPackage=null;

showNormalDashboardContent();

window.dispatchEvent(new CustomEvent("merrytask:account-activated",{
detail:{
email,
packageId:state.packageId,
packageName:state.packageName,
amount:state.amount
}
}));

window.dispatchEvent(new CustomEvent("merrytask:account-updated",{
detail:updated
}));

return true;
}

/* VERIFY PAYMENT */

async function verifyPayment(){
if(verifying)return;

const state=getActivation();
const payment=state.payment||{};

if(!payment.paymentId||!payment.statusToken){
setMessage("Payment verification details are missing.");
return;
}

verifying=true;
setButton("VERIFYING PAYMENT...",true);
setMessage("Checking your payment with Movantra. Please wait...");

try{
const response=await fetch(API+"/api/payment-status",{
method:"POST",
headers:{"Content-Type":"application/json"},
body:JSON.stringify({
paymentId:payment.paymentId,
statusToken:payment.statusToken
})
});

const data=await response.json().catch(()=>({}));

if(!response.ok||data.status!==true){
throw new Error(data.message||"Payment verification failed. Try again.");
}

if(data.activated===true&&data.paymentStatus==="approved"){
verifying=false;

applyApprovedPayment({
...data,
email:data.user&&data.user.email,
packageId:state.packageId,
amount:state.amount
});

return;
}

if(["expired","superseded"].includes(data.paymentStatus)){
state.status=data.paymentStatus;
saveActivation(state);

pending=false;
verifying=false;

root.querySelector("#mta-payment-status").textContent=
data.paymentStatus.toUpperCase();

setButton("PAYMENT REQUEST ENDED",true);
setMessage(data.message||"This payment request is no longer active.");

return;
}

pending=true;

setButton("CHECK PAYMENT AGAIN",false);

root.querySelector("#mta-payment-status").textContent="AWAITING PAYMENT";

setMessage("Payment has not been confirmed yet. Once your transfer is received, check again.");

}catch(error){
console.error("Merrytask verification error:",error);

setButton("CHECK PAYMENT AGAIN",false);
setMessage(error.message||"Unable to verify payment. Please try again.");

}finally{
verifying=false;
}
}

/* PAYMENT BUTTON */

const paidButton=root.querySelector("#mta-paid-btn");

if(paidButton){
paidButton.addEventListener("click",()=>{
if(!selectedPackage||creatingPayment||verifying)return;

pending=true;
verifyPayment();
});
}

/* ACCOUNT AND NAVIGATION EVENTS */

[
"merrytask:dashboard-open",
"merrytask:account-updated",
"merrytask:account-created",
"merrytask:login-success",
"merrytask:signup-success",
"merrytask:login",
"merrytask:signup"
].forEach(name=>{
window.addEventListener(name,()=>{
refreshGate();
});
});

window.addEventListener("hashchange",refreshGate);
window.addEventListener("pageshow",refreshGate);
window.addEventListener("merrytask:navigate",refreshGate);
window.addEventListener("liora:navigate",refreshGate);

window.addEventListener("storage",event=>{
if(
event.key===ACCOUNT_KEY||
event.key===SESSION_KEY||
event.key===REGISTRATION_KEY||
(event.key&&event.key.startsWith(ACTIVATION_PREFIX))
){
refreshGate();
}
});

/* PUBLIC API */

window.MerrytaskActivationV1={
refresh:refreshGate,
verify:verifyPayment,
refreshFees:loadActivationFees,

isActivated:()=>{
return getActivation().activated===true&&!backendConfirmedInactive;
},

isLocked:()=>{
return !!getEmail()&&(
backendConfirmedInactive||
getActivation().activated!==true
);
},

getStatus:getActivation,
getPackages:()=>PACKAGES,
applyVerifiedActivation:applyApprovedPayment,
restoreFromBackend:restoreActivationFromBackend
};

/* INITIALIZE */

installGateStyles();
syncTheme();
renderPackages();

refreshGate();

loadActivationFees().then(()=>{
if(root.classList.contains("mta-gate-active")){
refreshGate();
}
});

})();
