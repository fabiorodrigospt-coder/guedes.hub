'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('cloud.js','utf8');
const account={id:'11111111-1111-4111-8111-111111111111'};
const valid={data:{user:account,session:{user:account}},error:null};
const profile={usuario_id:account.id,nome:'Teste',perfil:'administrador',ativo:true,revisao_acesso:1};
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
const tick=()=>new Promise(r=>setImmediate(r));
function harness({response=valid,profileResult={data:profile,error:null},profileWait}={}){
 const boot=deferred(),nodes=new Map(),storage=new Map(),calls={signIn:0,aliases:0,profiles:0};let change;
 const node=()=>({hidden:false,disabled:false,textContent:'',value:'',append(){},replaceChildren(){},removeAttribute(){},close(){}});
 const $=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);};
 const localStorage={get length(){return storage.size;},getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k),key:i=>[...storage.keys()][i]};
 const client={auth:{getUser:()=>boot.promise,onAuthStateChange:fn=>{change=fn;},signInWithPassword:async()=>{calls.signIn++;return response;},setSession:async()=>response,signOut:async()=>{change('SIGNED_OUT',null);return {error:null};}},functions:{invoke:async()=>{calls.aliases++;return {data:{access_token:'test',refresh_token:'test'},error:null};}},from:table=>{
  const result=async()=>{if(table==='gh_perfis'){calls.profiles++;if(profileWait)await profileWait.promise;return profileResult;}return {data:[],error:null};};
  const query={select:()=>query,eq:()=>query,order:()=>query,single:result,range:result,then:(resolve,reject)=>result().then(resolve,reject)};return query;
 }};
 const window={supabase:{createClient:()=>client},location:{search:'',hash:'',pathname:'/',origin:'http://test'},dispatchEvent(){},addEventListener(){}};
 const context=vm.createContext({window,document:{getElementById:$,createElement:node,addEventListener(){}},sessionStorage:localStorage,localStorage,crypto:require('node:crypto').webcrypto,navigator:{onLine:true},URLSearchParams,CustomEvent:class{},Event:class{},setInterval(){},setTimeout(){},clearTimeout(){},console});
 $('email').value='teste@example.test';$('password').value='test-password';
 vm.runInContext(source,context);
 return {$,window,calls,boot,storage,change:(...args)=>change(...args),submit:()=> $('loginForm').onsubmit({preventDefault(){}})};
}
async function ready(h){for(let i=0;i<50&&h.$('enter').disabled;i++)await tick();assert.equal(h.$('enter').disabled,false,'O bloqueio temporário deve terminar');}
(async()=>{
 // Regressão: antes da correção, o login manual concorria com getUser/initialize.
 const h=harness();assert.equal(h.$('enter').disabled,true);await h.submit();assert.equal(h.calls.signIn,0);h.boot.resolve(valid);await ready(h);assert.equal(h.window.GHCloud.ready,true);assert.equal(h.$('login').hidden,true);assert.equal(h.$('loginError').textContent,'');assert.equal(h.calls.signIn,0);
 // Login normal, incluindo nome de acesso, após restauração sem sessão.
 for(const alias of [false,true]){const n=harness();n.boot.resolve({data:{user:null},error:null});await ready(n);if(alias)n.$('email').value='GuedesG1';await n.submit();assert.equal(n.window.GHCloud.ready,true);assert.equal(n.calls.signIn,alias?0:1);assert.equal(n.calls.aliases,alias?1:0);}
 // Resposta da autenticação sem usuário ou sessão deve falhar de forma explícita.
 for(const response of [{data:{user:null,session:null},error:null},{data:null,error:null},{data:{user:account,session:null},error:null}]){const n=harness({response});n.boot.resolve({data:{user:null},error:null});await ready(n);await n.submit();assert.match(n.$('loginError').textContent,/confirmar a sessão/);assert.equal(n.calls.profiles,0);assert.equal(n.window.GHCloud.ready,false);}
 // Perfil inexistente não dá acesso nem produz TypeError.
 const p=harness({profileResult:{data:null,error:null}});p.boot.resolve({data:{user:null},error:null});await ready(p);await p.submit();assert.match(p.$('loginError').textContent,/perfil autorizado/);assert.equal(p.window.GHCloud.ready,false);
 // Logout durante consulta não pode reabrir a área de trabalho nem apagar pendências persistidas.
 const wait=deferred(),s=harness({profileWait:wait});s.storage.set('gh-online-pendentes-v1:preservar','[{"id":"pendente"}]');s.boot.resolve(valid);await tick();assert.equal(s.calls.profiles,1);s.change('SIGNED_OUT',null);wait.resolve();await ready(s);assert.equal(s.window.GHCloud.ready,false);assert.equal(s.$('workspace').hidden,true);assert.equal(s.storage.get('gh-online-pendentes-v1:preservar'),'[{"id":"pendente"}]');assert.doesNotMatch(s.$('loginError').textContent,/properties of null/);
 console.log('PASS: restauração exclusiva, login por e-mail/nome, sessão nula, perfil nulo e logout concorrente com preservação local.');
})().catch(e=>{console.error(e);process.exitCode=1;});
