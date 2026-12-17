import {createRequire} from 'node:module';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
const game=resolve('.'), require=createRequire(join(game,'package.json'));
const dir=mkdtempSync(join(tmpdir(),'badminton-flight-'));
try {
  execFileSync(join(game,'node_modules/.bin/tsc'),['--ignoreConfig','--skipLibCheck','--target','es2022','--module','commonjs','--rootDir','src','--outDir',dir,'src/sim/trajectory.ts'],{cwd:game,stdio:'inherit'});
  const {predictFlight}=require(join(dir,'sim/trajectory.js'));
  const round=x=>x==null?null:Number(x.toFixed(4));
  for (const [name,y,z,vy,vz] of [['clear',5.8,2.6,-30,30],['smash',4,2.7,-100,-10],['net',3,.5,-15,1]]) {
    const run=side=>predictFlight({x:0,y:y*side,z},{x:0,y:vy*side,z:vz},false);
    const a=run(1), b=run(-1);
    if (!a.landing || !b.landing || ![a.flightTime,a.apexZ,a.landing.y,b.landing.y].every(Number.isFinite) ||
        Math.abs(a.landing.y+b.landing.y)>1e-6 || a.hitNet!==b.hitNet || a.hitNet!==(name==='net'))
      throw Error('Unexpected flight '+JSON.stringify({name,a,b}));
    console.log(JSON.stringify({name,seconds:round(a.flightTime),apex_m:round(a.apexZ),clearance_m:round(a.netClearance),landing_y_m:round(a.landing.y),hitNet:a.hitNet}));
  }
} finally {rmSync(dir,{recursive:true,force:true})}
