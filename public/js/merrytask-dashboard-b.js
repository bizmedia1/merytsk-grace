
(function(){
"use strict";

const C=window.MerrytaskDashboardCoreV1;
if(!C||C.initialized)return;

C.initialized=true;
const root=C.root;

C.SYNC_INTERVAL=60*60*1000;
C.lastSuccessfulSync=0;
C.syncTimer=null;

/* TASK EARNINGS LEDGER */
C.EARNINGS_API="https://merytsk-grace.vercel.app/api/earnings";
C.EARNINGS_REFRESH_INTERVAL=12*60*1000;
C.EARNINGS_RETRY_DELAY=30000;
C.earningsSyncing=false;
C.earningsRetryTimer=null;
C.earningsRetryPending=false;
C.earningsLastSuccess=0;

C.getEarningsCacheKey=function(){
return "merrytask_server_earnings_total_v1_"+C.getAccountKey();
};

C.getEarningsSyncTimeKey=function(){
return "merrytask_server_earnings_sync_v1_"+C.getAccountKey();
};

C.syncTaskEarnings=async function(options){
options=options||{};

if(C.earningsSyncing)return false;
if(!C.getEmail()||!C.getToken())return false;
if(!C.isActivated())return false;

const now=Date.now();
const syncTimeKey=C.getEarningsSyncTimeKey();
const lastSync=Number(localStorage.getItem(syncTimeKey))||0;

if(!options.force&&now-lastSync<C.EARNINGS_REFRESH_INTERVAL){
return true;
}

C.earningsSyncing=true;

try{
const response=await fetch(C.EARNINGS_API,{
method:"GET",
headers:{
"Authorization":"Bearer "+C.getToken()
},
cache:"no-store"
});

const result=await response.json().catch(()=>({}));

if(!response.ok||!result||result.success!==true){
throw new Error(
result&&result.message||"Could not retrieve task earnings"
);
}

const remoteTotal=Number(result.total);

if(!Number.isFinite(remoteTotal)||remoteTotal<0){
throw new Error("Invalid task earnings total received");
}

const storage=C.getStorage();
const localTaskTotal=C.readNumber(storage.earnings);
const localGeneral=C.readNumber(storage.balance);

/*
Only add the difference not already credited locally.
This preserves referral earnings and prevents double-crediting.
*/
const difference=Math.max(0,remoteTotal-localTaskTotal);

const updatedTaskTotal=Math.max(localTaskTotal,remoteTotal);
const updatedGeneral=localGeneral+difference;

/*
Direct storage writes intentionally avoid changing the existing
referral logic or triggering the old snapshot dirty mechanism.
*/
localStorage.setItem(storage.earnings,String(updatedTaskTotal));
localStorage.setItem(storage.balance,String(updatedGeneral));

localStorage.setItem(
C.getEarningsCacheKey(),
String(remoteTotal)
);

localStorage.setItem(syncTimeKey,String(Date.now()));

C.earningsLastSuccess=Date.now();
C.earningsRetryPending=false;

if(C.earningsRetryTimer){
clearTimeout(C.earningsRetryTimer);
C.earningsRetryTimer=null;
}

C.updateBalanceDisplay();

window.dispatchEvent(new CustomEvent("merrytask:earnings-sync-success",{
detail:{
total:updatedTaskTotal,
serverTotal:remoteTotal,
added:difference
}
}));

return true;

}catch(error){
console.warn("Merrytask task earnings sync pending:",error);

if(!options.retryAttempt&&!C.earningsRetryPending){
C.earningsRetryPending=true;

C.earningsRetryTimer=setTimeout(function(){
C.earningsRetryTimer=null;
C.earningsRetryPending=false;

C.syncTaskEarnings({
force:true,
retryAttempt:true
});

},C.EARNINGS_RETRY_DELAY);
}

return false;

}finally{
C.earningsSyncing=false;
}
};

C.startTaskEarningsSync=function(){
C.syncTaskEarnings();

if(C.earningsSyncTimer){
clearInterval(C.earningsSyncTimer);
}

C.earningsSyncTimer=setInterval(function(){
if(document.hidden)return;

C.syncTaskEarnings();

},30000);
};

C.updateBalanceDisplay=function(){
const storage=C.getStorage();
const balance=root.querySelector("#ld-general-balance");
const raffle=root.querySelector("#ld-raffle-balance");

if(balance)balance.textContent=C.money(C.readNumber(storage.balance));
if(raffle)raffle.textContent=C.money(C.readNumber(storage.raffle));

C.updateDailyDisplay();
};

C.updateDailyDisplay=function(){
const storage=C.getStorage();
const days=C.readArray(storage.loginDays);
const counter=root.querySelector("#ld-checkin-days");

if(counter)counter.textContent=String(days.length).padStart(2,"0");

const button=root.querySelector("#ld-checkin-claim");
const status=root.querySelector("#ld-checkin-status");

if(!button)return;

if(!C.getEmail()||!C.isActivated()){
button.disabled=true;
button.textContent="CLAIM";
if(status)status.textContent="";
return;
}

const claimed=C.readArray(storage.claims).includes(C.nigeriaDate());

button.disabled=claimed;
button.textContent=claimed?"CLAIMED":"CLAIM";

if(status){
status.textContent=claimed
?"Today's ₦800 reward has already been claimed."
:"";
}
};

C.initializeDailyLogin=function(){
if(!C.getEmail()||!C.isActivated())return;

const storage=C.getStorage();
const today=C.nigeriaDate();
const days=C.readArray(storage.loginDays);

if(!days.includes(today)){
days.push(today);
localStorage.setItem(storage.loginDays,JSON.stringify(days));
}

C.updateDailyDisplay();
};

C.claimDailyReward=function(){
if(C.claiming||!C.getEmail()||!C.isActivated())return;

const storage=C.getStorage();
const today=C.nigeriaDate();
const claims=C.readArray(storage.claims);

if(claims.includes(today)){
C.updateDailyDisplay();
return;
}

const button=root.querySelector("#ld-checkin-claim");
const status=root.querySelector("#ld-checkin-status");
if(!button)return;

C.claiming=true;
button.disabled=true;
button.innerHTML='<span class="ld-spinner" aria-label="Processing"></span>';

if(status)status.textContent="Processing your reward...";

setTimeout(function(){
const latest=C.getStorage();
const latestClaims=C.readArray(latest.claims);

if(latestClaims.includes(today)||!C.isActivated()){
C.claiming=false;
C.updateDailyDisplay();
return;
}

const newBalance=C.readNumber(latest.balance)+C.REWARD_AMOUNT;

C.saveNumber(latest.balance,newBalance);
latestClaims.push(today);

localStorage.setItem(latest.claims,JSON.stringify(latestClaims));

C.queueBalanceEvent({
id:"daily-checkin_"+C.getAccountKey()+"_"+today,
dashboardDelta:C.REWARD_AMOUNT
});

C.updateBalanceDisplay();
C.claiming=false;

if(status)status.textContent="₦800 has been added to your wallet!";

const detail={
amount:C.REWARD_AMOUNT,
balance:newBalance,
date:today,
source:"daily-checkin"
};

window.dispatchEvent(new CustomEvent("liora:daily-reward-earned",{detail}));
window.dispatchEvent(new CustomEvent("merrytask:daily-reward-earned",{detail}));

},2000);
};

C.applyTheme=function(theme){
const selected=theme==="dark"?"dark":"light";

root.classList.toggle("ld-dark",selected==="dark");
document.documentElement.setAttribute("data-merrytask-theme",selected);
document.body.setAttribute("data-merrytask-theme",selected);
document.documentElement.setAttribute("data-liora-theme",selected);
document.body.setAttribute("data-liora-theme",selected);

localStorage.setItem(C.THEME_KEY,selected);

window.dispatchEvent(new CustomEvent("liora:theme-changed",{detail:{theme:selected}}));
window.dispatchEvent(new CustomEvent("merrytask:theme-changed",{detail:{theme:selected}}));
};

C.initializeTheme=function(){
C.applyTheme(localStorage.getItem(C.THEME_KEY)==="dark"?"dark":"light");
};

C.OTHER_PAGE_ROUTES=[
"#earn","#withdraw","#loan","#refer","#profile","#me",
"#raffle","#raffle-rewards","#notifications",
"#profile-details","#security","#payout-account"
];

C.normalizeHash=function(value){
return String(value||"").trim().toLowerCase().replace(/\/+$/,"");
};

C.refreshActivationGate=function(){
const activationRoot=document.getElementById("merrytask-activation");
const main=root.querySelector(".ld-main");
const header=root.querySelector(".ld-header");
const footer=document.getElementById("liora-footer-mount");

const active=C.activationState==="active";
const inactive=C.activationState==="inactive";

if(activationRoot){
activationRoot.hidden=!inactive;
activationRoot.setAttribute("aria-hidden",inactive?"false":"true");
activationRoot.style.setProperty("display",inactive?"block":"none","important");
}

if(main){
main.hidden=!active;
main.style.setProperty("display",active?"block":"none","important");
}

if(header)header.hidden=false;
if(footer)footer.hidden=false;

root.hidden=false;
root.removeAttribute("aria-hidden");

document.documentElement.classList.toggle("merrytask-account-locked",inactive);
document.body.classList.toggle("merrytask-account-locked",inactive);

return active;
};

C.syncDashboardRoute=function(event){
let hash=C.normalizeHash(window.location.hash);

if(event&&event.detail&&event.detail.hash){
hash=C.normalizeHash(event.detail.hash);
}

C.refreshActivationGate();

if(C.activationState!=="active"){
root.hidden=false;
root.removeAttribute("aria-hidden");
return;
}

const hidden=C.OTHER_PAGE_ROUTES.includes(hash);
root.hidden=hidden;

if(hidden)root.setAttribute("aria-hidden","true");
else root.removeAttribute("aria-hidden");
};

C.navigate=function(page){
const pages={
home:"#dashboard",
earn:"#earn",
cashout:"#withdraw",
loan:"#loan",
refer:"#refer",
raffle:"#raffle",
raffleRewards:"#raffle-rewards",
notifications:"#notifications",
profile:"#profile"
};

const hash=pages[page];
if(!hash)return;

if(!C.isActivated()){
C.syncDashboardRoute();
return;
}

if(C.normalizeHash(window.location.hash)!==hash){
window.location.hash=hash;
}

const detail={page,hash};

window.dispatchEvent(new CustomEvent("liora:navigate",{detail}));
window.dispatchEvent(new CustomEvent("merrytask:navigate",{detail}));
};

C.createBalanceEventId=function(source){
const random=window.crypto&&typeof window.crypto.randomUUID==="function"
?window.crypto.randomUUID()
:Date.now().toString(36)+"_"+Math.random().toString(36).slice(2);

return [
"dashboard",
C.getAccountKey(),
String(source||"external").replace(/[^a-z0-9_-]/gi,"_"),
Date.now(),
random
].join("_");
};

/* BACKEND SNAPSHOT SYNC */

C.fetchBalances=async function(){
const token=C.getToken();
if(!token||!C.getEmail())return false;

const response=await fetch(C.BALANCE_API,{
method:"GET",
headers:{"Authorization":"Bearer "+token},
cache:"no-store"
});

const result=await response.json().catch(()=>({}));

if(!response.ok||!result||result.success!==true){
throw new Error(result&&result.message||"Could not retrieve balances");
}

if(result.user){
const state=C.getBackendActivation(result.user);
if(state!=="unknown")C.saveActivation(result.user);
}

const remote=C.getBalancePayload(result);
if(remote)C.applyRemoteBalance(remote);

C.refreshActivationGate();
C.syncDashboardRoute();

window.dispatchEvent(new CustomEvent("merrytask:balance-fetch-success",{
detail:{balance:remote||{}}
}));

return true;
};

C.syncBalances=async function(){
if(C.syncing)return false;

const token=C.getToken();
if(!token||!C.getEmail()||!C.isActivated())return false;

C.syncing=true;

const dirtyVersion=localStorage.getItem(C.getDirtyKey());

try{
const snapshot=C.getBalanceSnapshot();

const response=await fetch(C.BALANCE_API,{
method:"POST",
headers:{
"Content-Type":"application/json",
"Authorization":"Bearer "+token
},
body:JSON.stringify({
balance:snapshot,
clientUpdatedAt:dirtyVersion||String(Date.now())
})
});

const result=await response.json().catch(()=>({}));

if(!response.ok||!result||result.success!==true){
throw new Error(result&&result.message||"Balance snapshot sync failed");
}

const remote=C.getBalancePayload(result);
if(remote)C.applyRemoteBalance(remote);

if(dirtyVersion!==null){
C.clearBalanceDirty(dirtyVersion);
}

C.savePendingEvents([]);
C.lastSuccessfulSync=Date.now();

window.dispatchEvent(new CustomEvent("merrytask:balance-sync-success",{
detail:{balance:remote||snapshot}
}));

return true;

}catch(error){
console.warn("Merrytask balance snapshot sync pending:",error);
return false;

}finally{
C.syncing=false;
}
};

/* CORRECTED INITIALIZATION AND FIRST-DEPLOYMENT MIGRATION */

C.initializeBalanceSync=async function(){
if(!C.getEmail()||!C.getToken())return false;
if(C.balanceSyncPromise)return C.balanceSyncPromise;

C.balanceSyncPromise=(async function(){
try{
C.refreshActivationGate();

if(C.isBalanceDirty()){
return await C.syncBalances();
}

const storage=C.getStorage();

const localBeforeFetch={
dashboardBalance:C.readNumber(storage.balance),
earningsBalance:C.readNumber(storage.earnings),
raffleBalance:C.readNumber(storage.raffle),
referralEarnings:C.readNumber(storage.referral)
};

const hadLocalBalance=Object.values(localBeforeFetch).some(value=>value>0);

const fetched=await C.fetchBalances();
if(!fetched)return false;

const remote=C.getBalanceSnapshot();
const remoteIsEmpty=Object.values(remote).every(value=>value===0);

if(remoteIsEmpty&&hadLocalBalance){

localStorage.setItem(storage.balance,String(localBeforeFetch.dashboardBalance));
localStorage.setItem(storage.earnings,String(localBeforeFetch.earningsBalance));
localStorage.setItem(storage.raffle,String(localBeforeFetch.raffleBalance));
localStorage.setItem(storage.referral,String(localBeforeFetch.referralEarnings));

C.markBalanceDirty();
C.updateBalanceDisplay();

return await C.syncBalances();
}

C.updateBalanceDisplay();
C.syncDashboardRoute();

return true;

}catch(error){
console.warn("Merrytask balance initialization failed:",error);
return false;

}finally{
C.balanceSyncPromise=null;
}
})();

return C.balanceSyncPromise;
};

C.startBalanceTimer=function(){
if(C.syncTimer)clearInterval(C.syncTimer);

C.lastSuccessfulSync=Date.now();

C.syncTimer=setInterval(function(){
if(document.hidden)return;

if(Date.now()-C.lastSuccessfulSync>=C.SYNC_INTERVAL){
C.syncBalances().then(function(success){
if(success)C.lastSuccessfulSync=Date.now();
});
}
},30000);
};

C.persistBalanceEvent=function(event){
if(!event||!event.id)return false;
return C.queueBalanceEvent(event);
};

/* Daily login and navigation */

C.initializeDailyLogin();

root.addEventListener("click",function(event){
const target=event.target;
if(!target||typeof target.closest!=="function")return;

const theme=target.closest("[data-theme-toggle]");
if(theme&&root.contains(theme)){
C.applyTheme(root.classList.contains("ld-dark")?"light":"dark");
return;
}

const claim=target.closest("#ld-checkin-claim");
if(claim&&root.contains(claim)){
C.claimDailyReward();
return;
}

const action=target.closest("[data-liora-action]");
if(action&&root.contains(action)){
const map={
earn:"earn",
cashout:"cashout",
"open-raffle":"raffle",
"raffle-rewards":"raffleRewards",
notifications:"notifications",
profile:"profile"
};

if(map[action.getAttribute("data-liora-action")]){
C.navigate(map[action.getAttribute("data-liora-action")]);
}
}
});

[
"hashchange","popstate","pageshow","merrytask:navigate","liora:navigate",
"merrytask:dashboard-open","merrytask:account-created",
"merrytask:login-success","merrytask:activation-approved",
"merrytask:account-activated"
].forEach(function(name){
window.addEventListener(name,function(event){
if(["merrytask:login-success","merrytask:activation-approved",
"merrytask:account-activated","merrytask:dashboard-open"].includes(name)){
C.balanceSyncReady=false;

const account=event&&event.detail&&event.detail.account
?event.detail.account:C.getAccount();

const state=C.getBackendActivation(account);

if(state!=="unknown"){
C.activationState=state;
C.activationVerified=true;
}
}

C.syncDashboardRoute(event);

if(["merrytask:login-success","merrytask:activation-approved",
"merrytask:account-activated","merrytask:dashboard-open"].includes(name)){
C.initializeBalanceSync();
C.syncTaskEarnings({force:true});
}
});
});

window.addEventListener("merrytask:dashboard-open",function(){
C.claiming=false;
C.initializeDailyLogin();
C.updateBalanceDisplay();
C.initializeBalanceSync();
C.syncTaskEarnings();
});

function handleActivationChange(){
C.claiming=false;
C.refreshActivationGate();

if(C.isActivated()){
C.initializeDailyLogin();
C.initializeBalanceSync();
C.syncTaskEarnings({force:true});
}

C.updateBalanceDisplay();
C.syncDashboardRoute();
}

window.addEventListener("merrytask:activation-approved",handleActivationChange);
window.addEventListener("merrytask:account-activated",handleActivationChange);

[
"liora:balance-updated",
"liora:wallet-balance-updated",
"merrytask:balance-updated",
"merrytask:wallet-balance-updated",
"merrytask:balances-updated"
].forEach(name=>{
window.addEventListener(name,C.updateBalanceDisplay);
});

window.addEventListener("storage",function(event){
const storage=C.getStorage();

if([
storage.balance,storage.raffle,storage.earnings,storage.referral,
storage.loginDays,storage.claims,C.ACCOUNT_KEY
].includes(event.key)){
C.updateBalanceDisplay();
}

if(!event.key||event.key===C.getActivationKey()||event.key===C.ACCOUNT_KEY){
handleActivationChange();
}
});

const dashboardAPI={
getBalance:()=>C.readNumber(C.getStorage().balance),
getRaffleBalance:()=>C.readNumber(C.getStorage().raffle),
isActivated:()=>C.isActivated(),

addToBalance:function(amount,source){
amount=Number(amount);

if(!C.getEmail()||!C.isActivated()||!Number.isFinite(amount)||amount===0)return false;

const storage=C.getStorage();
const next=C.readNumber(storage.balance)+amount;

if(next<0)return false;

if(!C.saveNumber(storage.balance,next))return false;

C.updateBalanceDisplay();

const detail={amount,balance:next,source:source||"external"};

window.dispatchEvent(new CustomEvent("liora:balance-updated",{detail}));
window.dispatchEvent(new CustomEvent("merrytask:balance-updated",{detail}));

return true;
},

setRaffleBalance:function(amount){
amount=Number(amount);

if(!C.getEmail()||!C.isActivated()||!Number.isFinite(amount)||amount<0)return false;

const storage=C.getStorage();

if(!C.saveNumber(storage.raffle,amount))return false;

C.updateBalanceDisplay();

window.dispatchEvent(new CustomEvent("merrytask:raffle-balance-updated",{
detail:{balance:amount}
}));

return true;
},

syncBalances:()=>C.syncBalances(),
syncTaskEarnings:()=>C.syncTaskEarnings({force:true}),
getPendingBalanceEvents:()=>C.getPendingEvents().length,
navigate:C.navigate,
applyTheme:C.applyTheme,
getAccount:()=>({...C.getAccount()})
};

window.LioraDashboardV1=dashboardAPI;
window.MerrytaskDashboardV1=dashboardAPI;

C.initializeActivationState();
C.initializeTheme();
C.refreshActivationGate();
C.syncDashboardRoute();
C.initializeDailyLogin();
C.updateBalanceDisplay();
C.initializeBalanceSync();
C.startBalanceTimer();
C.startTaskEarningsSync();

window.addEventListener("online",function(){
if(C.isBalanceDirty())C.syncBalances();
C.syncTaskEarnings({force:true});
});

document.addEventListener("visibilitychange",function(){
if(!document.hidden&&Date.now()-C.lastSuccessfulSync>=C.SYNC_INTERVAL){
C.syncBalances();
}

if(!document.hidden){
C.syncTaskEarnings();
}
});

})();
