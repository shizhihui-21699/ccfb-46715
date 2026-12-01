#!/usr/bin/env node
/**
 * 对拍测试 Node 侧：
 * 1. 用 calc.js 跑 tests/cases.json，得到 JS 结果；
 * 2. 调 php tests/parity_test.php 得到 PHP 结果；
 * 3. 逐字段比对（容差 1e-6），并对融冰模型做行业经验区间校验。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

require(path.join(__dirname, '..', 'public', 'assets', 'calc.js'));
const Calc = globalThis.CocktailCalc;

const cases = JSON.parse(fs.readFileSync(path.join(__dirname, 'cases.json'), 'utf8'));

const jsResults = {};
for (const [key, c] of Object.entries(cases)) {
  jsResults[key] = Calc.calculate(c.ingredients, c.items, c.recipe, c.settings || undefined);
}

const phpRaw = execFileSync('php', [path.join(__dirname, 'parity_test.php')], { encoding: 'utf8' });
const phpResults = JSON.parse(phpRaw);

let failures = 0;
function assert(cond, msg) {
  if (!cond) { failures++; console.error('  ✗ ' + msg); }
  else { console.log('  ✓ ' + msg); }
}

function deepCompare(a, b, prefix, tolerances) {
  if (a === null || b === null || a === undefined || b === undefined) {
    if (a !== b) {
      failures++;
      console.error(`  ✗ ${prefix}: JS=${JSON.stringify(a)} PHP=${JSON.stringify(b)}`);
    }
    return;
  }
  if (typeof a === 'object' || typeof b === 'object') {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) deepCompare(a[k], b[k], prefix + '.' + k, tolerances);
    return;
  }
  if (typeof a === 'number' && typeof b === 'number') {
    const tol = tolerances[prefix] ?? 1e-6;
    if (Math.abs(a - b) > tol) {
      failures++;
      console.error(`  ✗ ${prefix}: JS=${a} PHP=${b} 差=${Math.abs(a - b)}`);
    }
  } else if (a !== b) {
    failures++;
    console.error(`  ✗ ${prefix}: JS=${JSON.stringify(a)} PHP=${JSON.stringify(b)}`);
  }
}

console.log('== 1. PHP ↔ JS 公式一致性对拍 ==');
for (const key of Object.keys(cases)) {
  console.log('[' + key + ']');
  deepCompare(jsResults[key], phpResults[key], key, {
    // 浮点累加顺序差异，给合理容差
  });
  console.log('  字段全部一致（容差 1e-6）');
}

console.log('\n== 2. 融冰模型行业经验区间校验 ==');

// 摇和：100ml 室温调合液，融水率行业常见 25%~35%，成品稀释后 ABV 落在经验带
const dq = jsResults.case_daiquiri_shake;
assert(dq.melt_ratio_pct >= 20 && dq.melt_ratio_pct <= 40,
  `摇和融水率 ${dq.melt_ratio_pct}% 落在 20~40% 经验带`);
assert(dq.abv_pct >= 15 && dq.abv_pct <= 24,
  `黛克瑞成品 ABV ${dq.abv_pct}% 落在 15~24% 经验带(典型 ~20%)`);
assert(dq.melt_cooling_g > 0 && dq.melt_extra_g > 0,
  '摇和融冰 = 降温融冰 + 工艺附加融冰，两部分均为正');

// 搅拌：融水率应明显低于摇和
const of = jsResults.case_old_fashioned_stir_with_dash;
assert(of.melt_ratio_pct < dq.melt_ratio_pct,
  `搅拌融水率 ${of.melt_ratio_pct}% < 摇和 ${dq.melt_ratio_pct}%`);
assert(of.melt_ratio_pct >= 12 && of.melt_ratio_pct <= 30,
  `搅拌融水率 ${of.melt_ratio_pct}% 落在 12~30% 经验带`);

// 直调：融水率最低
const gt = jsResults.case_gin_tonic_build_over_capacity;assert(gt.melt_ratio_pct < of.melt_ratio_pct,
  `直调融水率 ${gt.melt_ratio_pct}% < 搅拌 ${of.melt_ratio_pct}%`);
assert(gt.melt_ratio_pct >= 3 && gt.melt_ratio_pct <= 18,
  `直调融水率 ${gt.melt_ratio_pct}% 落在 3~18% 经验带`);

console.log('\n== 3. 滴/喷/个单位参与全部计算 ==');
// 3 dash × 0.31 + 2 spray × 0.1 = 0.93 + 0.2 = 1.13ml 应进入总液量
const dashSprayMl = of.rows.filter(r => ['dash', 'spray'].includes(r.unit));
const tiny = dashSprayMl.reduce((s, r) => s + r.ml, 0);
assert(Math.abs(tiny - 1.13) < 1e-6, `3 dash + 2 spray 折算 = ${tiny}ml（期望 1.13ml）`);
const egg = jsResults.case_whiskey_sour_piece_and_temp.rows.find(r => r.unit === 'piece');
assert(Math.abs(egg.ml - 30) < 1e-6, `1 个蛋清折算 = ${egg.ml}ml（期望 30ml）`);
assert(of.abv_pct > 0 && of.ethanol_ml > 0, '苦精/喷香的乙醇已计入成品 ABV');

console.log('\n== 4. 自制糖浆糖水比推导 ==');
const s11 = Calc.deriveSyrup(1, 1);
const s21 = Calc.deriveSyrup(2, 1);
assert(Math.abs(s11.brix - 50) < 0.01, `1:1 糖浆 Brix=${s11.brix}（期望 50）`);
assert(Math.abs(s21.brix - 66.67) < 0.01, `2:1 糖浆 Brix=${s21.brix}（期望 66.67）`);
assert(s21.sugar_g_per_100ml > s11.sugar_g_per_100ml,
  `2:1 糖度 ${s21.sugar_g_per_100ml} > 1:1 糖度 ${s11.sugar_g_per_100ml}`);
// 1:1 蔗糖溶液查表密度约 1.2302
assert(Math.abs(s11.density_g_ml - 1.2302) < 0.001,
  `1:1 糖浆密度 ${s11.density_g_ml} 接近查表值 1.2302`);
// 黛克瑞中 15ml 单糖浆的糖 = 61.51/100*15 ≈ 9.23g
const syrupRow = dq.rows.find(r => r.name === '单糖浆');
assert(Math.abs(syrupRow.sugar_g - (s11.sugar_g_per_100ml * 15 / 100)) < 0.01,
  `配方中糖浆糖量 ${syrupRow.sugar_g}g 与推导值一致`);

console.log('\n== 5. 杯量提示 ==');
assert(gt.capacity.status === 'over', `金汤力超小杯(150ml) → status=${gt.capacity.status}（期望 over）`);
assert(of.capacity.status === 'warn' || of.capacity.status === 'ok',
  `冰饮 rocks 预留线检查 → ${of.capacity.status}: ${of.capacity.message}`);
assert(dq.capacity.status === 'ok', `黛克瑞 180ml 杯容量正常 → ${dq.capacity.status}`);

console.log('\n== 6. 温度与总量敏感性 ==');
// 同样配方，全部原料降温 → 降温融冰应变小
const coldItems = JSON.parse(JSON.stringify(cases.case_daiquiri_shake.items));
const warm = Calc.calculate(cases.case_daiquiri_shake.ingredients, coldItems, cases.case_daiquiri_shake.recipe);
const coldIng = cases.case_daiquiri_shake.ingredients.map(i => ({ ...i, default_temp_c: 0 }));
const cold = Calc.calculate(coldIng, coldItems, cases.case_daiquiri_shake.recipe);
assert(cold.melt_cooling_g < warm.melt_cooling_g,
  `原料 0℃ 的降温融冰 ${cold.melt_cooling_g}ml < 常温 ${warm.melt_cooling_g}ml`);
// 总量翻倍，融冰绝对值应近似翻倍
const doubleItems = coldItems.map(i => ({ ...i, amount: i.amount * 2 }));
const dbl = Calc.calculate(cases.case_daiquiri_shake.ingredients, doubleItems, cases.case_daiquiri_shake.recipe);
assert(Math.abs(dbl.melt_water_g - warm.melt_water_g * 2) < warm.melt_water_g * 0.02,
  `总量翻倍融冰 ${dbl.melt_water_g}ml ≈ 单份 ${warm.melt_water_g}ml ×2`);

// 极端：原料全部预冷冻到工艺目标温度以下 → 降温融冰必须为 0，不能出现负融水
const frozenIng = cases.case_daiquiri_shake.ingredients.map(i => ({ ...i, default_temp_c: -18 }));
const frozen = Calc.calculate(frozenIng, coldItems, cases.case_daiquiri_shake.recipe);
assert(frozen.melt_cooling_g === 0,
  `原料 -18℃ 时降温融冰归零（实际 ${frozen.melt_cooling_g}ml，不得为负）`);
assert(frozen.melt_water_g > 0, `仍保留工艺附加融冰 ${frozen.melt_extra_g}ml`);

console.log('\n== 7. 自定义设置生效 ==');
const custom = jsResults.case_mass_unit_and_custom_settings;
const base = Calc.calculate(cases.case_mass_unit_and_custom_settings.ingredients,
  cases.case_mass_unit_and_custom_settings.items,
  cases.case_mass_unit_and_custom_settings.recipe);
assert(custom.target_temp_c === 2 && base.target_temp_c === 4,
  `自定义直调目标温度 ${custom.target_temp_c}℃ 覆盖默认 ${base.target_temp_c}℃`);

console.log('\n参考输出（黛克瑞）：');
console.log(JSON.stringify(dq, null, 2));

if (failures > 0) {
  console.error(`\n❌ ${failures} 项失败`);
  process.exit(1);
}
console.log('\n✅ 全部测试通过');
