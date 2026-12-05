import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const dir = mkdtempSync(join(tmpdir(), "edge-route-undo-")),
  bin = join(dir, "node_modules/.bin");
const tool = resolve("scripts/route-undo.mjs"),
  record = pathToFileURL(resolve("scripts/route-journal.mjs")).href;
const file = join(dir, "records.json"),
  get = () => JSON.parse(readFileSync(file, "utf8")),
  put = (rows) => writeFileSync(file, JSON.stringify(rows));
try {
  mkdirSync(bin, { recursive: true });
  writeFileSync(
    join(bin, "cf"),
    `#!/usr/bin/env node
const fs=require('node:fs'),args=process.argv.slice(2),file='records.json',rows=JSON.parse(fs.readFileSync(file,'utf8'));
if(args.includes('--dry-run'))console.log('{}');
else if(args[0]==='zones')console.log(JSON.stringify([{id:'zone',name:'example.test'}]));
else if(args.slice(0,3).join(' ')==='dns records list')console.log(JSON.stringify(rows));
else if(args.slice(0,3).join(' ')==='dns records update'){
 const i=rows.findIndex(r=>r.id===args[3]);if(i<0)process.exit(1);
 rows[i]={id:rows[i].id,...JSON.parse(args[args.indexOf('--body')+1])};fs.writeFileSync(file,JSON.stringify(rows));console.log('{}');
}else if(args.slice(0,3).join(' ')==='dns records delete'){
 fs.writeFileSync(file,JSON.stringify(rows.filter(r=>r.id!==args[3])));console.log('{}');
}else process.exit(2);
`,
    { mode: 0o700 },
  );
  const initial = [
    { id: "existing", type: "TXT", name: "example.test", content: "prior", ttl: 300 },
  ];
  put(initial);
  const change = [
    { ...initial[0], content: "current" },
    {
      id: "created",
      type: "MX",
      name: "example.test",
      content: "mx.example.test",
      priority: 12,
      ttl: 60,
    },
  ];
  const scope = {
    kind: "dns",
    zone: "zone",
    zoneName: "example.test",
    domain: "example.test",
    types: ["TXT", "MX"],
    names: ["example.test"],
  };
  const script =
    "import {recorded} from " +
    JSON.stringify(record) +
    ";import fs from 'node:fs';recorded(" +
    JSON.stringify(scope) +
    ",()=>fs.writeFileSync('records.json'," +
    JSON.stringify(JSON.stringify(change)) +
    "));";
  const journal = execFileSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: dir,
    encoding: "utf8",
  })
    .trim()
    .slice("Routing journal ".length);
  const run = (mode) =>
    spawnSync(process.execPath, [tool, mode, journal], { cwd: dir, encoding: "utf8" });
  assert.equal(run("--check").status, 0);
  assert.deepEqual(get(), change);
  put([{ ...change[0], ttl: 900 }, change[1]]);
  assert.match(run("--apply").stderr, /Live record changed/);
  assert.equal(get().length, 2);
  put(change);
  assert.equal(run("--apply").status, 0);
  assert.deepEqual(get(), initial);
  assert.match(run("--apply").stdout, /0 changes restored/);
  console.log(
    "PASS · operator journal preview, drift rejection before writes, verified DNS restoration and repeat undo",
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
