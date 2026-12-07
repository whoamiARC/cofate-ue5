/** Render fixed-camera facial controls with the real Three.js skin/morph pipeline. */
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "../frontend/node_modules/playwright/index.mjs";
const root = process.cwd();
const file = path.resolve(
  process.argv[2] || "frontend/public/assets/resident-0.glb",
);
const output = path.resolve(process.argv[3] || ".local/v3-face-comparison.png");
const three = path.join(root, "frontend/node_modules/three");
const labels = [
  "中性",
  "向左看",
  "向右看",
  "眨眼",
  "向上看",
  "向下看",
  "皱眉",
  "惊讶",
];
const html = `<!DOCTYPE html><meta charset=utf-8><style>*{box-sizing:border-box}body{margin:0;background:#192423;color:#ddd;font:16px sans-serif}main{display:grid;grid-template-columns:repeat(4,320px)}figure{margin:0;position:relative}span{position:absolute;left:15px;bottom:10px;padding:2px 8px;background:#172321}</style>
<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>
<main></main><script type="module">
import * as T from 'three';import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});renderer.setSize(320,256);renderer.setClearColor(0x465553);
const {scene,animations}=await new GLTFLoader().loadAsync('/resident.glb');
const m=new T.AnimationMixer(scene);m.clipAction(animations.find(c=>c.name==='idle')).play();m.update(.22);
const world=new T.Scene();world.add(scene);world.add(new T.HemisphereLight(0xfafaff,0xc9b7a4,1.55));const sun=new T.DirectionalLight(0xffe1be,2.1);sun.position.set(-2,4,5);world.add(sun)
const head=scene.getObjectByName('Head');const target=head.getWorldPosition(new T.Vector3()).add(new T.Vector3(0,.078,0));
const cam=new T.OrthographicCamera(-.155,.155,.124,-.124,.01,8);cam.position.copy(target).add(new T.Vector3(.07,0,2));cam.lookAt(target)
const controls=[{}, {LookLeft:1},{LookRight:1},{Blink:1},{LookUp:1},{LookDown:1},{Frown:.90},{Surprise:.95,JawOpen:.42}]
const diffs=[];let initial;const transforms=[]
for(let i=0;i<controls.length;i++) {
 scene.traverse(o=>{if(o.morphTargetDictionary)for(const [k,j] of Object.entries(o.morphTargetDictionary))o.morphTargetInfluences[j]=controls[i][k]||0})
 renderer.render(world,cam);transforms.push(head.matrixWorld.toArray())
 const cv=document.createElement('canvas');cv.width=320;cv.height=256;const ctx=cv.getContext('2d');ctx.drawImage(renderer.domElement,0,0);const img=ctx.getImageData(0,0,320,256).data;
 if(i===0)initial=new Uint8ClampedArray(img);else {let changed=0;for(let k=0;k<img.length;k+=4){if(Math.abs(initial[k]-img[k])+Math.abs(initial[k+1]-img[k+1])+Math.abs(initial[k+2]-img[k+2])>12)changed++}diffs.push(changed)}
 const fig=document.createElement('figure');fig.appendChild(cv);const label=document.createElement('span');label.textContent=${JSON.stringify(labels)}[i];fig.appendChild(label);document.querySelector('main').appendChild(fig)
}
window.result={diffs,fixedHead:transforms.every(a=>JSON.stringify(a)===JSON.stringify(transforms[0]))};
</script>`;
const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/") {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end(html);
    return;
  }
  let source;
  if (url.pathname === "/resident.glb") source = file;
  else if (url.pathname.startsWith("/three/")) {
    source = path.resolve(three, "." + url.pathname.slice("/three".length));
    if (!source.startsWith(three + path.sep) || !source.endsWith(".js")) {
      res.writeHead(404).end();
      return;
    }
  }
  if (!source || !fs.existsSync(source)) {
    res.writeHead(404).end();
    return;
  }
  res.setHeader(
    "Content-Type",
    source.endsWith(".js") ? "text/javascript" : "model/gltf-binary",
  );
  fs.createReadStream(source).pipe(res);
});
server.listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
let browser;
try {
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage({
    viewport: { width: 1280, height: 512 },
  });
  page.on("pageerror", console.error);
  await page.goto("http://127.0.0.1:" + server.address().port);
  await page.waitForFunction(() => window.result);
  const result = await page.evaluate(() => window.result);
  assert(result.fixedHead);
  assert(
    result.diffs.every((n) => n >= 12),
    JSON.stringify(result),
  );
  fs.mkdirSync(path.dirname(output), { recursive: true });
  await page.screenshot({ path: output });
  console.log(
    "Fixed head; changed pixel counts for left/right/blink/up/down/frown/surprise:",
    result.diffs,
  );
} finally {
  await browser?.close();
  server.close();
}
