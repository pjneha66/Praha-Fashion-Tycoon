export const TYPES = {
  Casual: { cost: 22, price: 62, demand: 15, color: '#a6c2a2' },
  Streetwear: { cost: 32, price: 95, demand: 12, color: '#df8a68' },
  Formal: { cost: 46, price: 145, demand: 9, color: '#46717a' },
  Couture: { cost: 78, price: 230, demand: 6, color: '#bb82a1' }
};
export const SEASONS = ['Spring','Summer','Autumn','Winter'];
export const TRENDS = ['Casual','Streetwear','Formal','Couture'];
export const money = n => '$' + Math.round(n).toLocaleString('en-US');
export function newGame() {
  return { version:1, day:1, cash:8000, fame:8, store:1, staff:2, campaign:0, runwayDay:0, products:[], totalRevenue:0,totalSold:0, history:[], nextId:1, log:['Welcome to Praha Atelier! Design your first collection, produce stock, then open for business.'] };
}
export function season(s) { return SEASONS[Math.floor((s.day-1)/14)%4]; }
export function trend(s) { return TRENDS[Math.floor((s.day-1)/7)%4]; }
const clamp = (v,a,b) => Math.max(a,Math.min(b,v));
const fail = error => ({ok:false,error});
function note(s,msg) { s.log.unshift(msg); s.log=s.log.slice(0,12); }
export function apply(state, action) {
  const s = structuredClone(state);
  const p = s.products.find(p=>p.id===action.id);
  const pay = cost => { if(s.cash<cost) return false; s.cash-=cost; return true; };
  switch(action.type) {
    case 'design': {
      const type=TYPES[action.category]; const name=String(action.name||'').trim().slice(0,32);
      if(!type||!name||s.products.length>=24) return fail('Choose a collection name and category (maximum 24 collections).');
      if(![1,2,3].includes(action.quality)) return fail('Invalid fabric quality.');
      const fee=180*action.quality;
      if(!pay(fee)) return fail('Not enough cash to create a collection.');
      s.products.push({id:s.nextId++,name,category:action.category,quality:action.quality,color:/^#[0-9a-f]{6}$/i.test(action.color)?action.color:type.color,price:Math.round(type.price*(1+(action.quality-1)*.25)),stock:0,sold:0});
      note(s,'Designed '+name+' for '+money(fee)+'.'); break;
    }
    case 'produce': {
      const quantity=action.quantity;
      if(!p||!Number.isInteger(quantity)||quantity<1||quantity>200||p.stock+quantity>500) return fail('Choose 1–200 units, up to 500 in stock.');
      const cost=quantity*unitCost(p);
      if(!pay(cost)) return fail('Not enough cash for production.');
      p.stock+=quantity; note(s,'Produced '+quantity+' × '+p.name+' for '+money(cost)+'.'); break;
    }
    case 'price':
      if(!p||!Number.isInteger(action.price)||action.price<1||action.price>1500) return fail('Choose a price between $1 and $1,500.');
      p.price=action.price; break;
    case 'hire':
      if(s.staff>=16) return fail('Maximum team size reached.');
      if(!pay(350)) return fail('Not enough cash to hire.');
      s.staff++; note(s,'Hired a new team member.'); break;
    case 'campaign':
      if(s.campaign>0) return fail('A campaign is already active.');
      if(!pay(650)) return fail('Not enough cash for marketing.');
      s.campaign=5; note(s,'Social campaign launched for 5 days.'); break;
    case 'runway':
      if(s.products.filter(p=>p.stock>0).length<2) return fail('You need two stocked collections for a runway show.');
      if(s.runwayDay && s.day-s.runwayDay<7) return fail('Runway shows have a 7-day cooldown.');
      if(!pay(1200)) return fail('Not enough cash for the runway show.');
      s.runwayDay=s.day; s.fame=clamp(s.fame+15,0,100); note(s,'Runway show earned 15 reputation points!'); break;
    case 'expand':
      if(s.store>=5) return fail('Your flagship network is fully expanded.');
      if(s.fame<s.store*12) return fail('Earn '+s.store*12+' reputation first.');
      if(!pay(s.store*3500)) return fail('Not enough cash to expand.');
      s.store++; note(s,'Expanded to '+s.store+' boutiques.'); break;
    case 'day': {
      let revenue=0, sold=0, remaining=s.staff*13+s.store*12;
      const expenses=70*s.store+35*s.staff;
      for(const p of s.products) {
        const t=TYPES[p.category], target=t.price*(1+(p.quality-1)*.25);
        const fit=clamp(target/p.price,.05,1.6);
        const demand=t.demand*s.store*(1+s.fame/100)*(s.campaign?1.45:1)*(trend(s)===p.category?1.4:1)*fit*fit*(.8+.15*p.quality);
        const count=Math.min(p.stock,Math.floor(demand),remaining);
        remaining-=count;p.stock-=count;p.sold+=count;sold+=count;revenue+=count*p.price;
      }
      s.cash+=revenue-expenses;s.totalRevenue+=revenue;s.totalSold+=sold;
      if(sold>0) s.fame=clamp(s.fame+Math.min(3,Math.max(1,Math.floor(sold/12))),0,100);
      if(s.campaign) s.campaign--;
      s.history.push({day:s.day,revenue,expenses,sold,cash:s.cash});
      s.history=s.history.slice(-30);
      note(s,'Day '+s.day+': '+sold+' garments sold · '+money(revenue)+' revenue · '+money(revenue-expenses)+' operating cash flow.');
      s.day++; break;
    }
    default: return fail('Unknown action.');
  }
  return {ok:true,state:s};
}
export function unitCost(p) { return Math.round(TYPES[p.category].cost*(1+(p.quality-1)*.45)); }
export function validSave(s) {
  return s?.version===1 && Number.isInteger(s.day) && s.day>0 && Number.isFinite(s.cash) && Number.isInteger(s.store) && s.store>=1 && s.store<=5 && Number.isInteger(s.staff) && s.staff>=2 && s.staff<=16 && Number.isFinite(s.fame) && Array.isArray(s.history) && Array.isArray(s.log) && Array.isArray(s.products) && s.products.every(p=>TYPES[p.category]&&[1,2,3].includes(p.quality)&&Number.isInteger(p.stock)&&p.stock>=0&&Number.isFinite(p.price)&&p.price>0);
}
