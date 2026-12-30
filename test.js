// Exercise the simulator in Node with a small scanline rasterizer for the RGB camera.
const fs = require("node:fs"),
  vm = require("node:vm");
const pixels = new Uint8ClampedArray(640 * 360 * 4);
const colors = new Uint32Array(pixels.buffer);
let path;
const rgbMock = {
  beginPath() {
    path = [];
  },
  lineTo(x, y) {
    path.push([x, y]);
  },
  fill() {
    const col = this.fillStyle;
    if (!path.length) return;
    if (col.length > 7) return;
    const val = col === "white" ? 0xffffff : parseInt(col.slice(1), 16);
    const ys = path.map((p) => p[1]);
    for (
      let y = Math.max(0, Math.ceil(Math.min(...ys)));
      y < Math.min(360, Math.max(...ys));
      y++
    ) {
      const xs = [];
      path.forEach(([a, b], i) => {
        const [c, d] = path[(i + 1) % path.length];
        if (b > y !== d > y) xs.push(a + ((c - a) * (y - b)) / (d - b));
      });
      xs.sort((a, b) => a - b);
      const packed = (val >> 16) | (val & 0xff00) | ((val & 255) << 16);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const left = Math.max(0, Math.ceil(xs[k])),
          right = Math.min(640, Math.ceil(xs[k + 1]));
        if (left < right) colors.fill(packed, y * 640 + left, y * 640 + right);
      }
    }
  },
  fillRect(x, y, w, h) {
    if (w === 640 && typeof this.fillStyle !== "string") pixels.fill(0);
  },
  drawImage() {},
  fillText() {},
  createRadialGradient() {
    return { addColorStop() {} };
  },
  createLinearGradient() {
    return { addColorStop() {} };
  },
  getImageData() {
    return { data: pixels };
  },
  canvas: { width: 640, height: 360 },
};
const code =
  fs.readFileSync("urban.js", "utf8") +
  "\n" +
  fs.readFileSync("lane.js", "utf8") +
  "\n" +
  fs.readFileSync("rover.js", "utf8") +
  "\n" +
  fs.readFileSync("lab.js", "utf8").split("// Browser controls")[0];
vm.runInNewContext(
  code +
    `
settings={light:0,radius:28,line:16,sign:true,obstacle:false,layers:48,range:45,noise:0};
draw=()=>{};
reset();
if(roverCheck){
  const vertices=roverFaces().flatMap(f=>f.points);
  for(const axis of [0,1]){
    const coordinates=vertices.map(v=>v[axis]);
    if(Math.abs((max(...coordinates)-min(...coordinates))*modelCm-30)>1e-8)throw Error("footprint");
  }
  const block={x:1.2,z:0,w:.1,d:.1,y:0,h:1};
  if(contact(car,block)||!contact({...car,a:PI/4},block))throw Error("rotation");
  if(contact(car,{...block,x:0,z:1.2}))throw Error("body too long");
  settings.seed=42;settings.urban=true;settings.light=1;reset();
  for(const x of [-.3,0,.3]){
    car.x=x;
    const previous=prior;
    tick();
    save(pixels,points,diagnostics,previous);
  }
  console.log("Rover footprint, contact and steering checks passed");
}else if(verify){
  pause=()=>{};
  settings.urban=true;settings.light=1;settings.seed=42;settings.traffic=false;
  reset();
  const scene=JSON.stringify(boxes);
  tick();
  // The camera still draws lane angles when the Map or Tune panel hides telemetry.
  updateInspector(snapshot(), {cv:{}});
  const sample=JSON.stringify(points),estimate=JSON.stringify(diagnostics);
  const old=points.slice(),image=pixels.slice();
  settings.seed=27;reset();
  if(estimate!==JSON.stringify(observe(image,old)))throw Error("map leaked into observation");
  settings.seed=42;reset();
  if(scene!==JSON.stringify(boxes))throw Error("scene changed on restart");
  tick();
  if(sample!==JSON.stringify(points))throw Error("scan changed on restart");
  let held=0;
  for(let i=1;i<370;i++){
    tick();
    if(action==="Holding")held++;
    if(impact||gap<4)throw Error("unexpected block "+car.z);
  }
  if(held!==20||car.z<course.tunnel+16)throw Error("clear route "+held+" "+car.z);
  console.log("Clear street, two-second stop, tunnel, replay and isolation checks passed");
  settings.obstacle=true;settings.sign=false;
  reset();
  for(let i=0;i<165;i++)tick();
  if(car.v>.01||impact||gap<3.7||gap>4.5)throw Error("static blocker "+gap);
  console.log("Parked car held at",gap);
  const stopped=points;
  tick();
  if(points!==stopped)throw Error("stationary scan not reused");
  settings.layers=16;
  tick();
  if(points===stopped || points.length>=stopped.length)throw Error("layer switch");
  if(packet().size!==12+pixels.byteLength+20*points.length)throw Error("packet size");
  settings.noise=1;
  const noiseless=points;
  tick();
  if(points===noiseless)throw Error("noise was cached");
  settings.noise=0;settings.traffic=true;settings.obstacle=false;
  tuning.cruise=0;tuning.memory=0;
  reset();
  car.z=line-6;
  tick();
  const waiting=points;
  tick();
  if(points===waiting || car.v!==0)throw Error("moving pedestrian or zero speed");
  reset();
  tuning.cruise=15;tuning.waitTime=.5;
  for(let i=0;i<8;i++)tick();
  if(car.v!==1||historyScans.length)throw Error("speed or history");
  car.v=0;
  for(let i=0;i<5;i++){
    advance([0,100,3,1,0,0,0,0,1,0]);
    if(action!=="Holding")throw Error("short hold");
  }
  if(hold!==0||!ignore)throw Error("hold did not end");
  console.log("Live tuning, packet size and stationary scan invalidation passed");
}else
if(evaluate){
  settings.urban=true;settings.traffic=true;settings.light=1;
  if(!seeds.length)throw Error("Supply at least one seed");
  for(const seed of seeds){
    settings.seed=seed;reset();
    for(const card of boxes.filter(b=>["stop","parking","crosswalk","tunnel"].includes(b.type))){
      for(const depth of [11,14,17,20]){
        const v=view(rgb,0,card.z-depth,1.45,0,0,340);
        v.landscape();
        sample(pixels,referenceBoxes(v));
      }
    }
  }
}else if(urban){
  pause=()=>{};
  settings.urban=true;settings.traffic=true;settings.light=1;
  if(!seeds.length)throw Error("Supply at least one seed");
  for(const seed of seeds){
    settings.seed=seed;
    reset();
    const route=Array.from({length:Math.ceil(course.length*4)},(_,i)=>track(i/4,2));
    const halts=new Set();
    let sum=0,peak=0,lost=0,i=0;
    for(;i<2400;i++){
      const before=prior;tick();
      if(impact)throw Error("collision "+seed+" at "+car.z);
      if(!diagnostics[3])lost++;
      if(i===65||i===195||i===325)save(pixels,points,diagnostics,before);
      if(!car.v){
        for(const actor of course.actors)
          if(actor.z>car.z&&actor.z-car.z<7)halts.add(actor.type);
      }
      let e=Infinity;
      for(const [x,z] of route)e=min(e,(x-car.x)**2+(z-car.z)**2);
      peak=max(peak,Math.sqrt(e));sum+=e;
      if(e>1.44)throw Error("off lane "+seed+" at "+i+" x "+car.x+" z "+car.z);
      if(car.a< -6.1 && car.z>=0&&abs(car.x)<1)break;
    }
    console.log({seed,frames:i+1,peak,rms:Math.sqrt(sum/(i+1)),halts,lost});
    if(i===2400||halts.size!==3)throw Error("incomplete "+seed+" at "+car.z);
  }
}else if(!seeds.length){
let halted=false,sum=0,peak=0;
for(let i=0;i<800;i++){
 const previous=prior; tick();
 const error=hypot(car.x+R+2,max(0,abs(car.z)-32))-R-2;sum+=error*error;peak=max(peak,abs(error));
 if(i%50===20)save(pixels,points,diagnostics,previous);
 if(i%50===0)console.log(i,car.x.toFixed(2),car.z.toFixed(2),action);
 if(!car.v&&i>10){
 if(action!=='Holding')throw Error(action+' '+i);
 halted=true;
 if(car.z>14||car.z<10)throw Error('wrong stop position');
 }
 if(abs(hypot(car.x+R+2,max(0,abs(car.z)-32))-R-2)>1.2)throw Error('lane departure '+i);
}
console.log({peak,rms:Math.sqrt(sum/800)});if(!halted||car.a>-6.2)throw Error('lap incomplete');
settings.obstacle=true;settings.sign=false;reset();
for(let i=0;i<120;i++){const previous=prior;tick();if(i===60)save(pixels,points,diagnostics,previous)}
if(car.v>.05||car.z>24||car.z<20)throw Error('obstacle '+car.z);
}else{
function validateCourse(seed){
 settings.seed=seed;reset();
 const route=[];
 for(let i=0;i<course.length;i+=1)route.push(track(i,2));
 const distance=(p,q)=>hypot(p[0]-q[0],p[1]-q[1]);
 if(distance(track(0,2),track(course.length,2))>1e-6)throw Error('open loop '+seed);
 for(let i=0;i<route.length;i++){
   if(i&&distance(route[i-1],route[i])>1.3)throw Error('gap '+seed);
   if(i%4)continue;
   if(!roadPaint(...track(i,0)))throw Error('missing paint '+seed+' '+i);
   for(let j=i+20;j<route.length+i-20;j+=4){
     if(distance(route[i],route[j%route.length])<11)throw Error('overlap '+seed);
   }
 }
 return route;
}
const sample=validateCourse(42);
const scene=JSON.stringify(boxes);
settings.noise=5;scan();const snapshot=JSON.stringify(points);
if(JSON.stringify(validateCourse(42))!==JSON.stringify(sample)||JSON.stringify(boxes)!==scene)throw Error("unstable layout");
scan();if(snapshot!==JSON.stringify(points))throw Error("unstable scan");
settings.noise=0;
if(JSON.stringify(validateCourse(43))===JSON.stringify(sample))throw Error("identical seeds");
for(let seed=1;seed<=100;seed++)validateCourse(seed);
console.log("100 layout checks passed");
for(const seed of seeds){
 const route=validateCourse(seed);
 let peak=0,sum=0,stopped=false,frames=0;
 for(;frames<1800;){
   tick();frames++;
   let err=Infinity;
   for(let j=0;j<route.length;j++){
     const a=route[j],b=route[(j+1)%route.length];
     const dx=b[0]-a[0],dz=b[1]-a[1],x=car.x-a[0],z=car.z-a[1];
     const t=clamp((x*dx+z*dz)/(dx*dx+dz*dz||1),0,1);
     err=min(err,hypot(x-dx*t,z-dz*t));
   }
   peak=max(peak,err);sum+=err*err;
   if(action==="Holding")stopped=true;
   if(err>1.2)throw Error("lane departure "+seed+" frame "+frames+" "+err);
   if(car.a< -6.1&&car.z>=0&&abs(car.x)<1)break;
 }
 if(frames===1800||!stopped)throw Error("incomplete "+seed+" "+action);
 console.log({seed,frames,peak,rms:Math.sqrt(sum/frames)});
}

}
`,
  {
    verify: process.argv.includes("--verify"),
    roverCheck: process.argv.includes("--rover"),
    evaluate: process.argv.includes("--evaluate"),
    sample: (pixels, labels) =>
      console.log(
        JSON.stringify({
          labels,
          rgba: Buffer.from(pixels).toString("base64"),
        }),
      ),
    urban: process.argv.includes("--urban"),
    seeds: process.argv
      .slice(2)
      .filter((v) => !v.startsWith("--"))
      .map(Number),
    pixels,
    console,
    document: {
      createElement: () => ({
        getContext: () => ({
          createImageData: (w, h) => ({
            data: new Uint8ClampedArray(w * h * 4),
          }),
          putImageData() {},
          beginPath() {},
          lineTo() {},
          fill() {},
          fillRect() {},
        }),
      }),
      getElementById: (id) => ({
        hidden: id === "inspect",
        getContext: () =>
          id === "scope"
            ? {
                drawImage() {},
                beginPath() {},
                lineTo() {},
                stroke() {},
                arc() {},
                fill() {},
                fillText() {},
                strokeRect() {},
                fillRect() {},
              }
            : rgbMock,
      }),
    },
    location: { protocol: "file:" },
    Blob,
    save: (pixels, points, expected, previous) => {
      if (process.env.LANE_SAMPLES)
        fs.appendFileSync(process.env.LANE_SAMPLES, pixels);
      const frame = Buffer.concat([
        Buffer.alloc(12),
        Buffer.from(pixels),
        Buffer.from(new Float32Array(points.flat()).buffer),
      ]);
      if (fs.existsSync("brain.so")) {
        const dir = fs.mkdtempSync("/tmp/drive-");
        try {
          fs.writeFileSync(dir + "/frame", frame);
          require("node:child_process").execFileSync(
            "python",
            [
              "-B",
              "-c",
              'import sys,server,json; actual=server.observe(open(sys.argv[1],"rb").read(),float(sys.argv[3])); assert all(abs(a-b)<1e-4 for a,b in zip(actual,json.loads(sys.argv[2]))), actual',
              dir + "/frame",
              JSON.stringify(expected),
              String(previous),
            ],
            { stdio: "inherit" },
          );
        } finally {
          fs.rmSync(dir, { recursive: true });
        }
      }
    },
  },
);
