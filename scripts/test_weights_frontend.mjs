import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'
const source = fs.readFileSync(new URL('../src/utils/weight.ts', import.meta.url), 'utf8')
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
const { weightKg, formatWeight, kgView } = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))
for (const [raw, expected] of [['500 KG', 500], ['5 Quintal', 500], ['2 MT', 2000], ['1000kg', 1000], ['500 Gram', .5], ['.35 Qnt', 35], ['3 Qntl.', 300], ['10 Tonn', 10000], ['0 KG', 0], ['1,200 kg', 1200], ['1 Metric Ton', 1000]]) assert.equal(weightKg(raw), expected)
for (const raw of [500, 0, '4-5 Quintal', '500 Litre', '3 MT/season', 'NILL', '300 KG - ARHAR DAL', 'NaN', '-5 KG', '1,2 KG', '500 tan', '50Q.']) assert.equal(weightKg(raw), null)
assert.equal(weightKg(5, 'Quintal'), 500)
assert.equal(weightKg('5 KG', 'MT'), null)
assert.equal(formatWeight('500 Gram'), '0.5 KG')
const original = { produceQuantity: '5', produceQuantityUnit: 'Quintal' }
assert.equal(kgView(original).produceQuantity, '500 KG')
assert.equal(original.produceQuantity, '5')
console.log('Frontend weight conversion, formatting, and source preservation checks passed')
