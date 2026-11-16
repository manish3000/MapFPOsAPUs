import assert from "node:assert/strict";
﻿import fs from 'node:fs'; import ts from 'typescript'; import * as XLSX from 'xlsx';
const uri=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
const compile=s=>ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const markers=await import(uri(compile(fs.readFileSync('src/data/markers.ts','utf8'))));
let s=fs.readFileSync('src/admin/csvParser.ts','utf8').replace(/^import .* from .*\r?\n/gm,'');
s='const XLSX=globalThis._xlsx;const resolveMarkerCoordinates=()=>({lat:21,lng:82});const extractPincode=()=>undefined;const matchDistrictName=(a,b)=>a===b;const ALL_DISTRICTS=globalThis._districts;\n'+s;
globalThis._xlsx=XLSX;globalThis._districts=markers.ALL_DISTRICTS;
const m=await import(uri(compile(s)));
for(const f of ['cleaned_FPO_data.csv','src/data/FPO_Details_District_Wise.csv']){
 const {headers,rows}=m.parseCSV(fs.readFileSync(f,'utf8'));const mappings=m.autoMapColumns(headers,'fpo');const result=m.processUploadData(rows,mappings,'fpo',[],[]);const errors={};for(const r of result)for(const e of r.errors.filter(e=>e.severity==='error'))errors[e.field]=(errors[e.field]||0)+1;
 console.log(f,JSON.stringify({raw:rows.length,selected:result.filter(r=>r.selected).length,records:m.rowsToFPORecords(result).length,errors,unmapped:mappings.filter(x=>!x.targetField).map(x=>x.sourceColumn)}));
}

const raw = m.parseCSV(fs.readFileSync('cleaned_FPO_data.csv','utf8'));
const preview = m.processUploadData(raw.rows,m.autoMapColumns(raw.headers,'fpo'),'fpo',[],[]);
const records = m.rowsToFPORecords(preview);
assert.equal(records.length,229);
assert.equal(new Set(records.map(r=>r.fpoName)).size,227);
assert.equal(new Set(records.map(r=>m.fpoImportKey(r))).size,229);
assert(records.every(r=>r.importSourceData));
const file = new File([fs.readFileSync('DOC-20261110-WA0065.xlsx')], 'DOC-20261110-WA0065.xlsx');
const excel = await m.parseFile(file);
const excelPreview = m.processUploadData(excel.rows,m.autoMapColumns(excel.headers,'fpo'),'fpo',[],[]);
const excelRecords = m.rowsToFPORecords(excelPreview);
assert.equal(excelRecords.length,229);
const existing = records.map((r,i)=>({...r,id:String(i)}));
assert.equal(m.detectDuplicatesFPO(records,existing).filter(r=>r.isDuplicate).length,229);
assert.equal(m.detectDuplicatesFPO([{fpoName:'Shared',district:'A',block:'X',registrationNumber:'N/A',sNo:'1'},{fpoName:'Shared',district:'B',block:'X',registrationNumber:'N/A',sNo:'2'}],[]).filter(r=>r.isDuplicate).length,0);
const headers=Array.from(new Set(records.flatMap(record=>Object.keys(record))));
const esc=v=>'"'+String(v && typeof v==='object' ? JSON.stringify(v) : v??'').replace(/"/g,'""')+'"';
const csv=[headers.map(k=>k.replace(/[A-Z]/g,c=>'_'+c.toLowerCase())).join(','),...records.map(record=>headers.map(h=>esc(Array.isArray(record[h])?record[h].join(';'):record[h])).join(','))].join('\n');
fs.writeFileSync('normalized_fpo_output/dashboard_fpo_import.csv',csv);
console.log('PASS: CSV 229 / Excel 229; 227 unique names; all source identities preserved; re-import matching passed.');
const rawImportRows=raw.rows.map(row=>Object.fromEntries(m.autoMapColumns(raw.headers,'fpo').filter(x=>x.targetField).map(x=>[x.targetField,row[raw.headers.indexOf(x.sourceColumn)]])));
const importHeaders=[...new Set(rawImportRows.flatMap(Object.keys)),'importSourceData'];
const csvQuote=v=>'"'+String(v??'').replaceAll('"','""')+'"';
const payload=[importHeaders.map(h=>h.replace(/[A-Z]/g,c=>'_'+c.toLowerCase())).join(','),...rawImportRows.map(row=>importHeaders.map(h=>csvQuote(h==='importSourceData'?JSON.stringify(row):row[h])).join(','))].join('\n');
fs.writeFileSync('normalized_fpo_output/dashboard_fpo_import.csv',payload);
