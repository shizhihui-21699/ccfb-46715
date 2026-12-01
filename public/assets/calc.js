/**
 * calc.js —— 鸡尾酒配方实时计算引擎（原生 JavaScript，无任何依赖）
 *
 * 设计要点：
 * 1. 所有原料先归一化成 ml / g，滴(dash)、喷(spray)、个(piece)通过 settings 换算成 ml；
 * 2. 融冰 = 降温融冰(热平衡) + 工艺附加融冰(摇和/搅拌/直调经验系数)，
 *    因此天然随原料初始温度和配方总量变化；
 * 3. 自制糖浆按糖水质量比推导白利度(Brix)，再查蔗糖溶液密度表插值得到密度与糖含量；
 * 4. 本文件公式与 src/CocktailCalc.php 一一对应，由 tests/parity_test 保证两端结果一致。
 */
(function (global) {
  'use strict';

  /* ------------------------------------------------------------------ *
   * 蔗糖水溶液 20℃ 密度表（NIST/ICUMSA 常用工程数据，Brix → g/ml）
   * ------------------------------------------------------------------ */
  var SUCROSE_TABLE = [
    [0, 0.9982], [5, 1.0197], [10, 1.0400], [15, 1.0610],
    [20, 1.0810], [25, 1.1036], [30, 1.1270], [35, 1.1513],
    [40, 1.1764], [45, 1.2028], [50, 1.2302], [55, 1.2586],
    [60, 1.2864], [65, 1.3171], [70, 1.3472], [75, 1.3790],
    [80, 1.4100]
  ];

  /** 线性插值查蔗糖密度 */
  function sucroseDensity(brix) {
    if (brix <= 0) return SUCROSE_TABLE[0][1];
    if (brix >= 80) return SUCROSE_TABLE[SUCROSE_TABLE.length - 1][1];
    for (var i = 0; i < SUCROSE_TABLE.length - 1; i++) {
      var b0 = SUCROSE_TABLE[i][0], b1 = SUCROSE_TABLE[i + 1][0];
      if (brix >= b0 && brix <= b1) {
        var d0 = SUCROSE_TABLE[i][1], d1 = SUCROSE_TABLE[i + 1][1];
        return d0 + (d1 - d0) * ((brix - b0) / (b1 - b0));
      }
    }
    return 1;
  }

  /**
   * 自制糖浆：按糖水质量比推导糖度参数
   * @param sugarParts 糖的质量份数（如 1、2）
   * @param waterParts 水的质量份数（如 1）
   * @returns {{brix:number, density_g_ml:number, sugar_g_per_100ml:number}}
   */
  function deriveSyrup(sugarParts, waterParts) {
    var totalMass = sugarParts + waterParts;
    var brix = (sugarParts / totalMass) * 100;
    var density = sucroseDensity(brix);
    // 每 100ml 溶液中的糖质量 = Brix(质量百分数) × 密度 × 100
    var sugarPer100 = (brix / 100) * density * 100;
    return {
      brix: round(brix, 2),
      density_g_ml: round(density, 4),
      sugar_g_per_100ml: round(sugarPer100, 2)
    };
  }

  /** 各类别原料缺省密度 g/ml（精确密度可在原料档案中单独维护） */
  var CATEGORY_DEFAULT_DENSITY = {
    spirit: 0.95,
    liqueur: 1.04,
    wine: 0.99,
    beer: 1.01,
    juice: 1.04,
    syrup: 1.25,
    bitters: 0.98,
    dairy: 1.03,
    mixer: 1.0,
    solid: 1.0,
    other: 1.0
  };

  /** 默认全局参数（后台「计算设置」可覆盖） */
  function defaultSettings() {
    return {
      units: {
        dash_ml: 0.31,       // 1 dash ≈ 1/8 tsp ≈ 0.31ml（行业常用：Angostura 单滴约 0.3ml）
        spray_ml: 0.1,       // 1 spray 喷香（absinthe rinse 等）
        piece_ml: 30         // 1 个（蛋清等），按 30ml 计
      },
      physics: {
        c_ethanol: 2.44,     // 乙醇比热容 J/(g·℃)
        c_water: 4.18,       // 水/糖水溶液近似比热容 J/(g·℃)
        l_fusion: 334        // 冰熔化潜热 J/g（已隐含冰温回升的修正，行业建模常用值）
      },
      // 工艺参数：target_temp 出品目标温度；extra_melt 附加融冰占调合液体积的比例
      techniques: {
        shake: { target_temp: -3, extra_melt: 0.18 }, // 摇和：冰接触充分、附加融冰最大
        stir:  { target_temp: 0,  extra_melt: 0.10 }, // 搅拌
        build: { target_temp: 4,  extra_melt: 0.05 }  // 直调/兑和
      },
      glass: {
        warn_ratio: 0.9,      // 成品 ≥ 杯容 90% 提示接近满杯
        full_ratio: 1.0,      // ≥100% 超杯
        rocks_warn_ratio: 0.75 // 冰饮(rocks 杯)预留冰块空间的提示线
      },
      ice_temp_c: -2          // 吧台冰块常用温度
    };
  }

  function round(v, digits) {
    var f = Math.pow(10, digits || 0);
    return Math.round(v * f) / f;
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  /**
   * 计算一整份配方
   * @param ingredients 原料档案数组（含 id/category/abv/sugar_g_per_100ml/acid/density/default_temp_c/name，
   *                    自制糖浆可只给 syrup_ratio_sugar/syrup_ratio_water，糖度自动推导）
   * @param items       配方行 [{ingredient_id, amount, unit, temp_override?}]
   * @param recipe      {technique, glass_capacity_ml?, on_rocks?}
   * @param settings    可选，覆盖 defaultSettings()
   */
  function calculate(ingredients, items, recipe, settings) {
    var cfg = mergeSettings(defaultSettings(), settings || {});
    var ingById = {};
    ingredients.forEach(function (ing) { ingById[ing.id] = ing; });

    var rows = [];
    var totalVolume = 0;        // 调合液总体积 ml（固体按 ml 当量计，用于浓度口径）
    var totalMass = 0;          // 总质量 g
    var ethanolVolume = 0;      // 纯乙醇体积 ml
    var ethanolMass = 0;        // 纯乙醇质量 g
    var sugarTotal = 0;         // 蔗糖总质量 g
    var acidTotal = 0;          // 柠檬酸当量总质量 g
    var heatCapacityMass = 0;   // Σ m·c
    var heatContent = 0;        // Σ m·c·T

    items.forEach(function (item) {
      var ing = ingById[item.ingredient_id];
      if (!ing) return;

      // 1) 用量归一化到 ml
      var ml = toMl(item, cfg);
      var density = resolveDensity(ing);
      var mass = unitMass(item.unit) ? item.amount : ml * density;

      // 2) 自制糖浆推导糖度
      var sugarPer100 = resolveSugar(ing);
      var acidPer100 = ing.acid_g_per_100ml || 0;

      var abv = ing.abv || 0;
      var etohVol = ml * abv;
      var etohM = etohVol * 0.789;

      var sugar = (sugarPer100 || 0) * ml / 100;
      var acid = acidPer100 * ml / 100;

      var temp = (item.temp_override !== null && item.temp_override !== undefined && item.temp_override !== '')
        ? Number(item.temp_override)
        : (ing.default_temp_c !== null && ing.default_temp_c !== undefined ? ing.default_temp_c : 20);

      // 体积加权平均比热容（乙醇部分 2.44，其余按水相 4.18）
      var cMix = cfg.physics.c_ethanol * abv + cfg.physics.c_water * (1 - abv);
      var mc = mass * cMix;

      totalVolume += ml;
      totalMass += mass;
      ethanolVolume += etohVol;
      ethanolMass += etohM;
      sugarTotal += sugar;
      acidTotal += acid;
      heatCapacityMass += mc;
      heatContent += mc * temp;

      rows.push({
        ingredient_id: ing.id,
        name: ing.name,
        unit: item.unit,
        amount: item.amount,
        ml: round(ml, 2),
        mass_g: round(mass, 2),
        abv: abv,
        sugar_g: round(sugar, 3),
        acid_g: round(acid, 3),
        temp_c: temp
      });
    });

    if (totalVolume <= 0) {
      return emptyResult(cfg, recipe);
    }

    // 3) 调合液初始温度（质量-热容加权平均）
    var initialTemp = heatContent / heatCapacityMass;

    // 4) 融冰计算（热平衡 + 工艺经验附加融冰）
    var tech = cfg.techniques[recipe.technique] || cfg.techniques.build;
    var targetTemp = tech.target_temp;
    // 原料已低于目标温度（如预冷冻烈酒）时无降温需求，降温融冰归零
    var deltaT = Math.max(0, initialTemp - targetTemp);
    var cAvg = heatCapacityMass / totalMass;                       // 调合液平均比热容
    var coolingMelt = Math.max(0, (totalMass * cAvg * deltaT) / cfg.physics.l_fusion);
    var extraMelt = totalVolume * tech.extra_melt;
    var meltWater = coolingMelt + extraMelt;

    // 5) 成品指标
    var finalVolume = totalVolume + meltWater;                     // 融水密度 1g/ml
    var abvFinal = ethanolVolume / finalVolume;
    var sugarPer100Final = sugarTotal / finalVolume * 100;
    var acidPer100Final = acidTotal / finalVolume * 100;
    var brixApprox = sugarTotal / finalVolume * 100;               // 低糖度下 ≈ g/100ml，即近似白利度

    // 6) 杯容检查
    var capacity = recipe.glass_capacity_ml || 0;
    var capacityCheck = checkCapacity(finalVolume, capacity, !!recipe.on_rocks, cfg);

    return {
      technique: recipe.technique,
      initial_temp_c: round(initialTemp, 1),
      target_temp_c: targetTemp,
      total_volume_ml: round(totalVolume, 1),
      total_mass_g: round(totalMass, 1),
      melt_water_g: round(meltWater, 1),
      melt_cooling_g: round(coolingMelt, 1),
      melt_extra_g: round(extraMelt, 1),
      melt_ratio_pct: round(meltWater / finalVolume * 100, 1),
      final_volume_ml: round(finalVolume, 1),
      abv_pct: round(abvFinal * 100, 2),
      ethanol_ml: round(ethanolVolume, 2),
      sugar_total_g: round(sugarTotal, 2),
      sugar_g_per_100ml: round(sugarPer100Final, 2),
      brix_approx: round(brixApprox, 2),
      acid_total_g: round(acidTotal, 2),
      acid_g_per_100ml: round(acidPer100Final, 2),
      capacity: capacityCheck,
      rows: rows
    };
  }

  /* ------------------------------ 内部工具 ------------------------------ */

  function toMl(item, cfg) {
    switch (item.unit) {
      case 'dash':   return item.amount * cfg.units.dash_ml;
      case 'spray':  return item.amount * cfg.units.spray_ml;
      case 'piece':  return item.amount * cfg.units.piece_ml;
      case 'g':      return item.amount / 1; // 固体按质量进，体积当量按密度=1 处理（浓度口径一致）
      case 'ml':
      default:       return item.amount;
    }
  }

  function unitMass(unit) {
    return unit === 'g';
  }

  function resolveDensity(ing) {
    if (ing.density_g_ml !== null && ing.density_g_ml !== undefined && ing.density_g_ml > 0) {
      return ing.density_g_ml;
    }
    if (ing.is_syrup && ing.syrup_ratio_sugar && ing.syrup_ratio_water) {
      return deriveSyrup(ing.syrup_ratio_sugar, ing.syrup_ratio_water).density_g_ml;
    }
    return CATEGORY_DEFAULT_DENSITY[ing.category] || 1;
  }

  function resolveSugar(ing) {
    if (ing.sugar_g_per_100ml !== null && ing.sugar_g_per_100ml !== undefined) {
      return ing.sugar_g_per_100ml;
    }
    if (ing.is_syrup && ing.syrup_ratio_sugar && ing.syrup_ratio_water) {
      return deriveSyrup(ing.syrup_ratio_sugar, ing.syrup_ratio_water).sugar_g_per_100ml;
    }
    return 0;
  }

  function checkCapacity(finalVolume, capacity, onRocks, cfg) {
    if (!capacity || capacity <= 0) {
      return { status: 'unknown', message: '未指定杯具，无法检查杯量' };
    }
    var warnLine = onRocks ? capacity * cfg.glass.rocks_warn_ratio : capacity * cfg.glass.warn_ratio;
    if (finalVolume > capacity * cfg.glass.full_ratio) {
      return {
        status: 'over',
        message: '超杯！成品 ' + round(finalVolume, 0) + 'ml 已超过杯容 ' + capacity + 'ml'
      };
    }
    if (finalVolume >= warnLine) {
      return onRocks
        ? { status: 'warn', message: '接近满杯：成品 ' + round(finalVolume, 0) + 'ml，已超冰饮预留线(' + cfg.glass.rocks_warn_ratio * 100 + '% 杯容)，注意冰块空间' }
        : { status: 'warn', message: '接近满杯：成品 ' + round(finalVolume, 0) + 'ml 已达杯容 ' + capacity + 'ml 的 90% 以上' };
    }
    return { status: 'ok', message: '杯量正常：成品 ' + round(finalVolume, 0) + 'ml / 杯容 ' + capacity + 'ml' };
  }

  function emptyResult(cfg, recipe) {
    return {
      technique: recipe.technique || 'build',
      initial_temp_c: 0, target_temp_c: 0,
      total_volume_ml: 0, total_mass_g: 0,
      melt_water_g: 0, melt_cooling_g: 0, melt_extra_g: 0, melt_ratio_pct: 0,
      final_volume_ml: 0, abv_pct: 0, ethanol_ml: 0,
      sugar_total_g: 0, sugar_g_per_100ml: 0, brix_approx: 0,
      acid_total_g: 0, acid_g_per_100ml: 0,
      capacity: { status: 'unknown', message: '请先添加原料' },
      rows: []
    };
  }

  function mergeSettings(base, override) {
    var out = JSON.parse(JSON.stringify(base));
    Object.keys(override || {}).forEach(function (k1) {
      if (override[k1] !== null && typeof override[k1] === 'object' && !Array.isArray(override[k1])) {
        Object.keys(override[k1]).forEach(function (k2) {
          if (override[k1][k2] !== null && typeof override[k1][k2] === 'object' && !Array.isArray(override[k1][k2])) {
            Object.keys(override[k1][k2]).forEach(function (k3) {
              out[k1][k2][k3] = override[k1][k2][k3];
            });
          } else {
            out[k1][k2] = override[k1][k2];
          }
        });
      } else {
        out[k1] = override[k1];
      }
    });
    return out;
  }

  global.CocktailCalc = {
    calculate: calculate,
    deriveSyrup: deriveSyrup,
    sucroseDensity: sucroseDensity,
    defaultSettings: defaultSettings,
    CATEGORY_DEFAULT_DENSITY: CATEGORY_DEFAULT_DENSITY
  };
})(typeof window !== 'undefined' ? window : globalThis);
