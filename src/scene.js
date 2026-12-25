import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
export function mountScene(host) {
  const scene=new THREE.Scene();scene.background=new THREE.Color('#e8e3db');
  const renderer=new THREE.WebGLRenderer({antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.outputColorSpace=THREE.SRGBColorSpace;host.append(renderer.domElement);
  const cam=new THREE.PerspectiveCamera(42,1,.1,100);cam.position.set(13,12,16);
  const controls=new OrbitControls(cam,renderer.domElement);controls.target.set(0,1,0);controls.enableDamping=true;controls.minDistance=9;controls.maxDistance=30;controls.maxPolarAngle=Math.PI*.48;
  scene.add(new THREE.HemisphereLight(0xfff6e9,0x877b72,2.1));
  const sun=new THREE.DirectionalLight(0xfff0dc,3);sun.position.set(-7,12,8);sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);Object.assign(sun.shadow.camera,{left:-12,right:12,top:12,bottom:-12});sun.shadow.bias=-.0005;scene.add(sun);
  const root=new THREE.Group();scene.add(root);const dynamic=new THREE.Group();root.add(dynamic);
  const materials=new Map();
  function mat(color,metal=0){const key=color+':'+metal;if(!materials.has(key))materials.set(key,new THREE.MeshStandardMaterial({color,metalness:metal,roughness:.65}));return materials.get(key)}
  function mesh(g,c,p,x,y,z,metal=0){const m=new THREE.Mesh(g,mat(c,metal));m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;p.add(m);return m}
  function box(p,c,x,y,z,w,h,d){return mesh(new THREE.BoxGeometry(w,h,d),c,p,x,y,z)}
  function cyl(p,c,x,y,z,r1,r2,h){return mesh(new THREE.CylinderGeometry(r1,r2,h,18),c,p,x,y,z)}
  function ball(p,c,x,y,z,r){return mesh(new THREE.SphereGeometry(r,16,12),c,p,x,y,z)}
  const gold='#af9468',wood='#ac8b70',cream='#f8f2e9',black='#363431';
  box(root,'#d9cbb6',0,-.25,0,12,.5,10);
  for(let x=-5.5;x<6;x++)for(let z=-4.5;z<5;z++)box(root,((Math.floor(x+6)+Math.floor(z+5))%2)?'#eee4d5':'#e6d9c7',x,.015,z,.985,.03,.985);
  box(root,cream,0,1.8,-4.9,12,3.6,.2);box(root,'#d0bbaa',-5.9,1.8,0,.2,3.6,10);
  box(root,wood,0,.16,-4.72,11.8,.3,.12);
  for(let x=-5.2;x<=5.2;x+=2.6){box(root,'#c3ad97',x,1.8,-4.74,.05,3.2,.035)}
  // Wall sign created locally as a texture.
  const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=256;const ctx=canvas.getContext('2d');ctx.fillStyle='#f8f2e9';ctx.fillRect(0,0,1024,256);ctx.fillStyle='#40382f';ctx.textAlign='center';ctx.font='92px Georgia';ctx.fillText('P R A H A',512,130);ctx.font='27px sans-serif';ctx.fillText('A T E L I E R',512,190);
  const sign=new THREE.Mesh(new THREE.PlaneGeometry(4.1,1.025),new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(canvas)}));sign.position.set(0,2.78,-4.77);root.add(sign);
  // Cash desk, shelving and studio.
  box(root,wood,3.7,.6,-2.9,2.8,1.2,1.1);box(root,cream,3.7,1.23,-2.9,2.95,.13,1.25);box(root,black,3.9,1.48,-3.1,.65,.42,.13);
  box(root,wood,-4.9,.8,2.6,1.35,1.6,2.5);
  for(let y=.35;y<=1.55;y+=.4){box(root,cream,-4.12,y,2.6,.85,.09,2.3);for(let j=0;j<3;j++)box(root,['#d4a2a4','#759190','#bea78f'][j],-3.98,y+.1,1.97+j*.6,.56,.12,.44)}
  function plant(x,z){cyl(root,'#bb9073',x,.32,z,.38,.28,.64);for(let j=0;j<7;j++){let a=j*2.4;const leaf=ball(root,'#678064',x+Math.cos(a)*.24,.85+j%3*.15,z+Math.sin(a)*.24,.23);leaf.scale.set(.65,1.5,.55);leaf.rotation.z=Math.sin(a)*.7}}
  plant(5.15,4);plant(-5,-3.9);
  function rack(x,z,color,count){const p=new THREE.Group();p.position.set(x,0,z);dynamic.add(p);box(p,wood,0,.08,0,2.5,.14,.8);for(const a of [-1.05,1.05])cyl(p,gold,a,.95,0,.035,.035,1.8);box(p,gold,0,1.86,0,2.23,.055,.055);for(let i=0;i<count;i++){const k=-.84+i*(1.68/Math.max(count-1,1));const garment=mesh(new THREE.CylinderGeometry(.15,.24,.64,4),color,p,k,1.35,0);garment.rotation.y=Math.PI/4;box(p,color,k,1.54,0,.39,.2,.16);cyl(p,gold,k,1.72,0,.025,.025,.19)}}
  function mannequin(x,z,color,category){const p=new THREE.Group();p.position.set(x,0,z);dynamic.add(p);cyl(p,'#e1d4c2',0,.09,0,.42,.42,.18);cyl(p,gold,0,.53,0,.045,.045,.85);ball(p,'#bda892',0,2.25,0,.2);cyl(p,'#bda892',0,2.02,0,.09,.1,.25);const dress=category==='Formal'||category==='Couture';cyl(p,color,0,1.73,0,.27,.19,.48);cyl(p,color,0,dress?1.22:1.32,0,.19,dress?.44:.24,dress?.8:.36);if(!dress){for(const x of [-.12,.12])box(p,'#424647',x,.88,0,.2,.59,.23)}for(const x of [-.31,.31]){const arm=cyl(p,color,x,1.62,0,.085,.065,.43);arm.rotation.z=x>0?.25:-.25}}
  const shoppers=[];for(let i=0;i<8;i++){const p=new THREE.Group();root.add(p);const c=['#486668','#b08067','#63738a','#9c6b7a'][i%4];ball(p,'#a77e62',0,1.58,0,.17);cyl(p,c,0,1.14,0,.22,.17,.6);for(const x of [-.09,.09])box(p,'#3e4043',x,.46,0,.14,.72,.18);for(const x of [-.23,.23])cyl(p,c,x,1.1,0,.07,.06,.44);shoppers.push(p)}
  function clear(){for(const child of [...dynamic.children]){child.traverse(o=>{if(o.isMesh)o.geometry.dispose()});dynamic.remove(child)}}
  function update(s){clear();const slots=[[-3.2,-1.6],[.1,-1.6],[-2,2.3],[1.8,2.3]];const items=s.products.length?s.products.slice(0,4):[{color:'#8faaa0',category:'Casual',stock:0},{color:'#c29281',category:'Formal',stock:0}];items.forEach((p,i)=>{const [x,z]=slots[i];rack(x,z,p.color,Math.min(7,Math.ceil(p.stock/4)));mannequin(x+1.7,z-.45,p.color,p.category)});for(let i=0;i<shoppers.length;i++)shoppers[i].visible=i< Math.min(8,Math.floor(s.products.reduce((n,p)=>n+p.stock,0)/10)+Math.floor(s.fame/20));}
  new ResizeObserver(()=>{const w=host.clientWidth,h=host.clientHeight;if(!w||!h)return;renderer.setSize(w,h,false);cam.aspect=w/h;cam.updateProjectionMatrix()}).observe(host);
  const clock=new THREE.Clock();renderer.setAnimationLoop(()=>{const t=clock.getElapsedTime();shoppers.forEach((p,i)=>{const a=t*.22+i*2.1;p.position.set(Math.sin(a)*2.4,0,Math.cos(a)*3.8);p.rotation.y=Math.atan2(Math.cos(a)*2.4,-Math.sin(a)*3.8)});controls.update();renderer.render(scene,cam)});
  return {update,reset(){cam.position.set(13,12,16);controls.target.set(0,1,0);controls.update()}};
}
