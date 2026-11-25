import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
const require=createRequire(import.meta.url),cache=new Map();
function load(name){
 if(cache.has(name))return cache.get(name);
 const mod={exports:{}};cache.set(name,mod.exports);
 const source=ts.transpileModule(readFileSync(new URL('../lib/'+name+'.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('require','module','exports',source)(p=>p.startsWith('./')?load(p.slice(2)):require(p),mod,mod.exports);return mod.exports;
}
const {importCustomsCsv,customsCsvTotal}=load('customs-csv');
const template=readFileSync(new URL('../public/templates/customs-items.csv',import.meta.url),'utf8');
const items=importCustomsCsv(template);
assert.equal(items.length,2);assert.equal(items[0].fields.description,'TEST Cotton fabric, woven');assert.equal(customsCsvTotal(items),'3500');
const head='description,hs_code,quantity,unit,invoice_fob';
const exact=importCustomsCsv('\uFEFF'+head+'\r\n"Goods, with ""quotes""",0101.21.00,1,PCS,0.000001\r\n"Multi\nline",01012100,1,PCS,0.000009');
assert.equal(exact[0].fields.hsCode,'01012100');assert.equal(exact[0].fields.description,'Goods, with "quotes"');assert.equal(exact[1].fields.description,'Multi\nline');assert.equal(customsCsvTotal(exact),'0.00001');
for(const [csv,pattern]of [
 ['',/header/],['description\nGoods',/Include description/],
 [head+',hsCode\nGoods,01012100,1,PCS,10,01012100',/Duplicate/],
 [head+',badColumn\nGoods,01012100,1,PCS,10,x',/Unknown column/],
 [head+'\nGoods,01012100,1,PCS',/column count/],
 [head+'\nGoods,123,1,PCS,10',/HS code/],
 [head+'\nGoods,01012100,0,PCS,10',/quantity/],
 [head+'\nGoods,01012100,1,PCS,-10',/nonnegative/],
 [head+'\nGoods,01012100,1,PCS,0.0000001',/6 decimal/],
 [head+'\nGoods,01012100,=1+1,PCS,10',/nonnegative/],
 [head+'\n"unclosed,01012100,1,PCS,10',/unclosed/],
 [head+'\n,01012100,1,PCS,10',/complete/],
 [head+'\n'+('x'.repeat(2001))+',01012100,1,PCS,10',/Invalid/],
 ['x'.repeat(512*1024+1),/512 KiB/],
])assert.throws(()=>importCustomsCsv(csv),pattern);
assert.throws(()=>importCustomsCsv(template,499),/500/);
assert.equal(importCustomsCsv(template,498).length,2);
assert.throws(()=>importCustomsCsv(template.replace('400,380','400,450')),/net mass/);
assert.equal(items[0].documents.length,0);
console.log('PASS: goods CSV template, quoted/newline text, HS leading zeroes, exact totals, aliases, validation errors and combined item limits.');
