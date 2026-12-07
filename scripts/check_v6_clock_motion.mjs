import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { build } from "../frontend/node_modules/esbuild/lib/main.js";
import { chromium } from "../frontend/node_modules/playwright/index.mjs";

// Bundle the application's actual clock, Three.js and GLTFLoader. No API, identity
// or persisted world is involved in this isolated ten-second renderer measurement.
const bundle = await build({
  stdin: {
    resolveDir: path.resolve("frontend"),
    contents: `
import {SimulationClock} from "./src/world/clock.ts";
import * as T from "three";
import {GLTFLoader} from "three/addons/loaders/GLTFLoader.js";
import {clone} from "three/addons/utils/SkeletonUtils.js";
async function run(){
 const gl=new T.WebGLRenderer({antialias:false});gl.setSize(640,160);gl.setScissorTest(true);
 document.body.append(gl.domElement);
 const asset=await new GLTFLoader().loadAsync("/resident.glb");
 const clip=asset.animations.find(c=>c.name==="walk");
 const camera=new T.PerspectiveCamera(35,1,.1,10);camera.position.set(.5,1.1,3.6);camera.lookAt(0,.8,0);
 const views=[1,10,30,60].map((rate)=>{
   const world=new T.Scene(), model=clone(asset.scene);world.add(model,new T.HemisphereLight(0xffffff,0xbbaa99,2));
   const mixer=new T.AnimationMixer(model);mixer.clipAction(clip).play();
   const leg=model.getObjectByName("LowerLegL"), foot=model.getObjectByName("FootL");
   const clock=new SimulationClock();clock.sync(new Date(0).toISOString(),rate,true);
   return {rate,world,mixer,clock,leg,foot,initial:leg.quaternion.clone(),startFoot:foot.getWorldPosition(new T.Vector3()),maxAngle:0,maxFoot:0};
 });
 function draw(){views.forEach((v,i)=>{gl.setViewport(i*160,0,160,160);gl.setScissor(i*160,0,160,160);gl.render(v.world,camera);});}
 draw();
 return new Promise((resolve,reject)=>{let start,previous,frames=0,maxWallDelta=0;
 function frame(ms){try{
  if(start===undefined){start=ms;previous=ms;}
  const wallDelta=(ms-previous)/1000;previous=ms;maxWallDelta=Math.max(maxWallDelta,wallDelta);
  frames++;
  for(const v of views){
   const delta=v.clock.seconds(wallDelta);
   for(let left=delta;left>0.000001;left-=1/30)v.mixer.update(Math.min(left,1/30));
   v.maxAngle=Math.max(v.maxAngle,v.leg.quaternion.angleTo(v.initial));
   v.maxFoot=Math.max(v.maxFoot,v.foot.getWorldPosition(new T.Vector3()).distanceTo(v.startFoot));
  }
  draw();
  const elapsed=(ms-start)/1000;
  if(elapsed<10){requestAnimationFrame(frame);return}
  resolve({elapsed,frames,maxWallDelta,results:views.map(v=>({rate:v.rate,mixerTime:v.mixer.time,maxJointRadians:v.maxAngle,maxFootMeters:v.maxFoot,finite:v.leg.matrixWorld.elements.every(Number.isFinite)}))});
 }catch(e){reject(e)}} requestAnimationFrame(frame)});
}
run().then(r=>window.measurement=r).catch(e=>window.failure=String(e));
`,
  },
  bundle: true,
  format: "esm",
  write: false,
  logLevel: "silent",
});
const glb = fs.readFileSync("frontend/public/assets/resident-0.glb");
const server = http.createServer((req, res) => {
  if (req.url === "/module.js")
    return res
      .writeHead(200, { "Content-Type": "text/javascript" })
      .end(bundle.outputFiles[0].contents);
  if (req.url === "/resident.glb")
    return res.writeHead(200, { "Content-Type": "model/gltf-binary" }).end(glb);
  res
    .writeHead(200, { "Content-Type": "text/html" })
    .end(
      '<!doctype html><body><script type="module" src="/module.js"></script></body>',
    );
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
let browser;
try {
  browser = await chromium.launch({
    channel: "msedge",
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage();
  await page.goto("http://127.0.0.1:" + server.address().port);
  await page.waitForFunction(
    () => window.measurement || window.failure,
    undefined,
    { timeout: 45000 },
  );
  const result = await page.evaluate(
    () => window.measurement || window.failure,
  );
  assert.equal(typeof result, "object", String(result));
  for (const v of result.results) {
    assert(
      v.finite && v.maxFootMeters > 0.1 && v.maxJointRadians > 0.1,
      JSON.stringify(v),
    );
    assert(
      Math.abs(v.mixerTime - result.elapsed * v.rate) < 0.015,
      JSON.stringify(v),
    );
  }
  console.log(JSON.stringify(result, null, 2));
} finally {
  await browser?.close();
  server.closeAllConnections();
  server.close();
}
