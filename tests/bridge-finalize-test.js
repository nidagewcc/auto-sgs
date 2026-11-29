'use strict';
const fs=require('fs'),path=require('path'),os=require('os'),assert=require('assert'),{spawnSync}=require('child_process');
const {createFixture}=require('./bridge-fixture');
const {validate}=require('../tools/bridge-package');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'sgs-finalize-'));
const fixture=path.join(root,'fixture'); createFixture(fixture);
const manifest=JSON.parse(fs.readFileSync(path.join(fixture,'manifest.json'))), recipe=JSON.parse(fs.readFileSync(path.join(fixture,'recipe.json')));
const asset='assets/emu-ld-960x540/fixture.png';
recipe.scenes[0].elements[2].bindings['emu-ld-960x540'].template={asset:'fixture.png'};
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aWQAAAAASUVORK5CYII=';
const base={format:'sgs-workbench/engineer-package',formatVersion:1,manifest,recipe,assets:{[asset]:png}};
let n=0;
function run(x,expected){const input=path.join(root,'input'+n+'.json'),out=path.join(root,'out'+n++);fs.writeFileSync(input,JSON.stringify(x));const r=spawnSync(process.execPath,['tools/bridge.js','finalize','--package',input,'--out',out],{encoding:'utf8'});assert.strictEqual(r.status,expected,r.stderr);return out;}
const out=run(base,0), checked=validate(out);assert(checked.manifest.files.some(f=>f.path==='recipe.json'));assert(!checked.manifest.files.some(f=>f.path==='manifest.json'));assert(checked.manifest.files.every(f=>/^[a-f0-9]{64}$/.test(f.sha256)));
function clone(){return JSON.parse(JSON.stringify(base));}
let x=clone();x.format='bad';run(x,2);x=clone();x.manifest.packageId='wrong';run(x,2);x=clone();x.assets={'assets/emu-ld-960x540/../escape.png':png};run(x,3);x=clone();x.assets={[asset]:'data:image/png;base64,bad'};run(x,1);x=clone();x.recipe.scenes[0].consumes.jadeOrPay=true;run(x,3);x=clone();x.recipe.scenes[0].elements[0].bindings['emu-ld-960x540'].x=960;run(x,3);x=clone();x.assets={};run(x,3);
x=clone();x.assets={[asset]:'data:image/png;base64,'+Buffer.from('89504e470d0a1a0a0000000d494844520000000100000001','hex').toString('base64')};run(x,1);
x=clone();x.assets={'/absolute.png':png};run(x,3);x=clone();x.assets={'assets\\emu-ld-960x540\\fixture.png':png};run(x,3);
const nonempty=path.join(root,'nonempty');fs.mkdirSync(nonempty);fs.writeFileSync(path.join(nonempty,'keep'),'original');const input=path.join(root,'nonempty-input.json');fs.writeFileSync(input,JSON.stringify(base));const denied=spawnSync(process.execPath,['tools/bridge.js','finalize','--package',input,'--out',nonempty],{encoding:'utf8'});assert.equal(denied.status,2,denied.stderr);assert.equal(fs.readFileSync(path.join(nonempty,'keep'),'utf8'),'original');
console.log('PASS finalize CLI 物化、校验与错误码');
