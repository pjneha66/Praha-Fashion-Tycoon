import './style.css';
import {mountScene} from './scene.js';
import {newGame,apply,validSave,TYPES,season,trend,money,unitCost} from './sim.js';
const key='praha-fashion-tycoon-v1';
function load(){try{const s=JSON.parse(localStorage.getItem(key));if(validSave(s))return s}catch{}return newGame()}
let s=load(),tab='collections';
const app=document.querySelector('#app');
app.innerHTML='<header><div class="brand"><span class="mark">P</span><div><strong>PRAHA</strong><small>FASHION TYCOON</small></div></div><div id="stats"></div><button id="next" class="primary">Open for day &nbsp; →</button></header><main><section class="studio"><div class="studio-title"><div><span class="eyebrow">YOUR FASHION HOUSE</span><h1>Praha Atelier</h1><p id="season"></p></div><button id="camera" class="quiet">Reset view</button></div><div id="viewport"></div><div class="studio-footer"><span>Drag to rotate · Scroll / pinch to zoom</span><span id="scene-status"></span></div></section><aside><nav id="nav"><button data-tab="collections">Collections</button><button data-tab="business">Business</button><button data-tab="reports">Reports</button></nav><div id="panel"></div><div id="notice" role="status"></div></aside></main><footer><span>PR A H A &nbsp; / &nbsp; Atelier edition</span><button id="reset" class="quiet">New game</button></footer>';
const $=q=>document.querySelector(q);
let view;
try{view=mountScene($('#viewport'))}catch(e){$('#viewport').innerHTML='<div class="fallback">3D rendering unavailable on this device. You can still manage your fashion house.</div>';console.warn(e)}
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function save(){try{localStorage.setItem(key,JSON.stringify(s))}catch{$('#notice').textContent='Local save is unavailable.'}}
function dispatch(action){const result=apply(s,action);if(!result.ok){$('#notice').textContent=result.error;return} s=result.state;$('#notice').textContent='';save();render();view?.update(s)}
function render(){
 $('#stats').innerHTML=[['CASH',money(s.cash)],['REPUTATION',s.fame+'/100'],['DAY',s.day]].map(([a,b])=>'<div><small>'+a+'</small><strong>'+b+'</strong></div>').join('');
 $('#season').textContent=season(s)+' season · Trending: '+trend(s);
 $('#scene-status').textContent=s.store+' boutique'+(s.store===1?'':'s')+' · '+s.staff+' staff · '+s.products.reduce((n,p)=>n+p.stock,0)+' units';
 $('#nav').querySelectorAll('button').forEach(b=>{b.classList.toggle('active',b.dataset.tab===tab);b.setAttribute('aria-pressed',String(b.dataset.tab===tab))});
 if(tab==='collections')collections();if(tab==='business')business();if(tab==='reports')reports();
}
function collections(){
 $('#panel').innerHTML='<div class="panel-heading"><h2>Design studio</h2><p>Create a collection and stock your boutique.</p></div><form id="design"><label>Collection name<input name="name" required maxlength="32" placeholder="e.g. Linen Edit"></label><div class="fields"><label>Category<select name="category">'+Object.keys(TYPES).map(t=>'<option>'+t+'</option>').join('')+'</select></label><label>Fabric<select name="quality"><option value="1">Standard</option><option value="2">Premium</option><option value="3">Luxury</option></select></label><label>Colour<input name="color" type="color" value="#a6c2a2"></label></div><button class="primary" type="submit">Create collection · <span id="design-cost">$180</span></button></form><div class="section-label">YOUR COLLECTIONS <span>'+s.products.length+'</span></div><div class="products">'+(s.products.length?s.products.map(p=>'<article class="product"><div class="product-top"><i style="--swatch:'+esc(p.color)+'"></i><div><h3>'+esc(p.name)+'</h3><p>'+esc(p.category)+' · '+['','Standard','Premium','Luxury'][p.quality]+'</p></div><strong>'+p.stock+' in stock</strong></div><div class="product-meta"><span>Cost '+money(unitCost(p))+' / unit</span><span>'+p.sold+' sold</span></div><form data-produce="'+p.id+'" class="inline"><input aria-label="Quantity" name="quantity" type="number" min="1" max="200" value="20" required><button type="submit">Produce</button></form><form data-price="'+p.id+'" class="inline"><label>Retail price $<input name="price" type="number" value="'+p.price+'" min="1" max="1500" required></label><button type="submit">Set price</button></form></article>').join(''):'<div class="empty">Your first collection starts here. Choose a style, fabric and colour above.</div>')+'</div>';
 const form=$('#design');form.elements.quality.onchange=()=>$('#design-cost').textContent=money(180*Number(form.elements.quality.value));form.elements.category.onchange=()=>form.elements.color.value=TYPES[form.elements.category.value].color;
 form.onsubmit=e=>{e.preventDefault();const d=new FormData(form);dispatch({type:'design',name:d.get('name'),category:d.get('category'),quality:Number(d.get('quality')),color:d.get('color')})};
 document.querySelectorAll('[data-produce]').forEach(f=>f.onsubmit=e=>{e.preventDefault();dispatch({type:'produce',id:Number(f.dataset.produce),quantity:Number(f.elements.quantity.value)})});
 document.querySelectorAll('[data-price]').forEach(f=>f.onsubmit=e=>{e.preventDefault();dispatch({type:'price',id:Number(f.dataset.price),price:Number(f.elements.price.value)})});
}
function business(){
 const items=[['hire','Team','Increase sales capacity. $35 daily wages per employee.',money(350),s.staff+' / 16 employees'],['campaign','Social campaign','Boost demand for five days.',money(650),s.campaign?s.campaign+' days remaining':'Inactive'],['runway','Runway show','Two stocked collections required. Earn 15 reputation.','$1,200',s.runwayDay&&s.day-s.runwayDay<7?'Available in '+(7-s.day+s.runwayDay)+' days':'Ready'],['expand','New boutique','Increase market reach and shop capacity.',money(s.store*3500),s.store===5?'Maximum size':'Requires '+s.store*12+' reputation']];
 $('#panel').innerHTML='<div class="panel-heading"><h2>Grow your brand</h2><p>Invest in people, visibility and retail.</p></div>'+items.map(([id,title,desc,cost,status])=>'<article class="investment"><div><h3>'+title+'</h3><p>'+desc+'</p><small>'+status+'</small></div><button data-action="'+id+'">'+cost+'</button></article>').join('')+'<div class="summary">Daily operating costs <b>'+money(70*s.store+35*s.staff)+'</b></div>';
 document.querySelectorAll('[data-action]').forEach(b=>b.onclick=()=>dispatch({type:b.dataset.action}));
}
function reports(){const h=s.history.slice(-7),max=Math.max(1,...h.map(x=>x.revenue));$('#panel').innerHTML='<div class="panel-heading"><h2>Business overview</h2><p>Track your atelier’s performance.</p></div><div class="report-grid"><div><small>LIFETIME SALES</small><b>'+money(s.totalRevenue)+'</b></div><div><small>GARMENTS SOLD</small><b>'+s.totalSold+'</b></div></div><h3>Revenue · last 7 days</h3><div class="chart">'+(h.length?h.map(x=>'<div><span>'+money(x.revenue)+'</span><i style="height:'+Math.max(2,x.revenue/max*100)+'%"></i><small>D'+x.day+'</small></div>').join(''):'<p>Open for business to see daily revenue.</p>')+'</div><h3>Activity</h3><ul class="activity">'+s.log.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>'}
$('#nav').onclick=e=>{const b=e.target.closest('[data-tab]');if(b){tab=b.dataset.tab;$('#notice').textContent='';render()}};
$('#next').onclick=()=>dispatch({type:'day'});$('#camera').onclick=()=>view?.reset();
$('#reset').onclick=()=>{if(confirm('Start again? This replaces your saved game.')){s=newGame();tab='collections';save();render();view?.update(s)}};
render();view?.update(s);
