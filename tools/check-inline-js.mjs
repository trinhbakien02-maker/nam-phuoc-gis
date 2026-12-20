#!/usr/bin/env node
import fs from "node:fs";
import vm from "node:vm";
const html = fs.readFileSync("index.html", "utf8");
const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
let checked = 0;
for (const [, attrs, source] of scripts) {
  if (/\bsrc\s*=/.test(attrs) || !source.trim()) continue;
  new vm.Script(source, { filename: "index.html:inline-script-" + (++checked) });
}
if (!checked) throw new Error("No inline JavaScript blocks found in index.html");
console.log("Inline JavaScript syntax OK (" + checked + " block(s)).");
