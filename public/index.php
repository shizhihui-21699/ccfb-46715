<?php
require __DIR__ . '/../src/Db.php';
require __DIR__ . '/../src/Seed.php';
Db::conn(); // 首次访问自动建库播种
?>
<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>鸡尾酒配方库 · 实时计算</title>
<link rel="stylesheet" href="assets/style.css">
</head>
<body>
<header class="topbar">
  <h1>鸡尾酒配方库</h1>
  <nav class="tabs">
    <button class="tab active" data-tab="recipes">配方</button>
    <button class="tab" data-tab="ingredients">原料库</button>
    <button class="tab" data-tab="glasses">杯具</button>
    <button class="tab" data-tab="settings">计算设置</button>
  </nav>
</header>

<main>
  <!-- ==================== 配方 ==================== -->
  <section id="tab-recipes" class="tab-panel active">
    <div class="layout-2col">
      <div class="card">
        <div class="card-head">
          <h2 id="recipe-form-title">新建配方</h2>
          <button class="btn ghost" id="btn-new-recipe">清空新建</button>
        </div>
        <form id="recipe-form">
          <input type="hidden" id="recipe-id">
          <div class="grid-2">
            <label>配方名称
              <input type="text" id="recipe-name" required placeholder="如：内格罗尼">
            </label>
            <label>出品工艺
              <select id="recipe-technique">
                <option value="shake">摇和 Shake</option>
                <option value="stir">搅拌 Stir</option>
                <option value="build">直调 Build</option>
              </select>
            </label>
          </div>
          <div class="grid-2">
            <label>载杯
              <select id="recipe-glass"><option value="">—</option></select>
            </label>
            <label class="check-line">
              <input type="checkbox" id="recipe-on-rocks"> 冰饮(rocks，预留冰块空间)
            </label>
          </div>
          <label>备注
            <textarea id="recipe-desc" rows="2" placeholder="做法说明、装饰等"></textarea>
          </label>

          <div class="items-head">
            <h3>原料行</h3>
            <button type="button" class="btn small" id="btn-add-row">+ 添加原料</button>
          </div>
          <div id="recipe-rows" class="rows"></div>

          <div class="form-actions">
            <button type="submit" class="btn primary">保存配方</button>
            <button type="button" class="btn danger hidden" id="btn-delete-recipe">删除</button>
          </div>
        </form>
      </div>

      <div class="card result-card">
        <h2>实时计算</h2>
        <div id="live-result" class="live-result">
          <p class="muted">添加原料后开始计算…</p>
        </div>
      </div>
    </div>

    <div class="card">
      <h2>已存配方</h2>
      <div class="table-wrap">
        <table id="recipe-table">
          <thead><tr>
            <th>名称</th><th>工艺</th><th>载杯</th><th>原料数</th><th>成品酒精度</th><th>操作</th>
          </tr></thead>
          <tbody></tbody>
        </table>
      </div>
    </div>
  </section>

  <!-- ==================== 原料库 ==================== -->
  <section id="tab-ingredients" class="tab-panel">
    <div class="card">
      <div class="card-head">
        <h2 id="ing-form-title">新建原料</h2>
        <button class="btn ghost" id="btn-new-ingredient">清空新建</button>
      </div>
      <form id="ingredient-form">
        <input type="hidden" id="ing-id">
        <div class="grid-3">
          <label>名称<input type="text" id="ing-name" required></label>
          <label>类别
            <select id="ing-category">
              <option value="spirit">烈酒</option>
              <option value="liqueur">力娇酒</option>
              <option value="wine">葡萄酒/味美思</option>
              <option value="beer">啤酒/气泡酒</option>
              <option value="juice">果汁</option>
              <option value="syrup">糖浆</option>
              <option value="bitters">苦精</option>
              <option value="dairy">奶制品</option>
              <option value="mixer">软饮/调饮</option>
              <option value="solid">固体</option>
              <option value="other">其他</option>
            </select>
          </label>
          <label>酒精度 ABV(%)
            <input type="number" id="ing-abv" min="0" max="100" step="0.1" value="0">
          </label>
        </div>
        <div class="grid-3">
          <label>糖度 (g/100ml)
            <input type="number" id="ing-sugar" min="0" step="0.1">
          </label>
          <label>酸度 (g/100ml，柠檬酸当量)
            <input type="number" id="ing-acid" min="0" step="0.1" value="0">
          </label>
          <label>密度 (g/ml，留空按类别默认)
            <input type="number" id="ing-density" min="0.5" max="2" step="0.001" placeholder="自动">
          </label>
        </div>
        <div class="grid-3">
          <label>常用储存温度 (℃)
            <input type="number" id="ing-temp" step="0.5" value="20">
          </label>
          <label class="check-line">
            <input type="checkbox" id="ing-is-syrup"> 自制糖浆(按糖水比推导糖度)
          </label>
          <div class="grid-2" id="syrup-ratio-box" hidden>
            <label>糖(质量份)
              <input type="number" id="ing-syrup-sugar" min="0.1" step="0.1" value="1">
            </label>
            <label>水(质量份)
              <input type="number" id="ing-syrup-water" min="0.1" step="0.1" value="1">
            </label>
          </div>
        </div>
        <div id="syrup-preview" class="syrup-preview" hidden></div>
        <label>备注<input type="text" id="ing-notes"></label>
        <div class="form-actions">
          <button type="submit" class="btn primary">保存原料</button>
          <button type="button" class="btn danger hidden" id="btn-delete-ingredient">删除</button>
        </div>
      </form>
    </div>

    <div class="card">
      <h2>原料档案 (<span id="ing-count">0</span>)</h2>
      <div class="table-wrap">
        <table id="ingredient-table">
          <thead><tr>
            <th>名称</th><th>类别</th><th>ABV</th><th>糖 g/100ml</th><th>酸度</th>
            <th>密度</th><th>默认温度</th><th>操作</th>
          </tr></thead>
          <tbody></tbody>
        </table>
      </div>
    </div>
  </section>

  <!-- ==================== 杯具 ==================== -->
  <section id="tab-glasses" class="tab-panel">
    <div class="card">
      <h2>新建杯具</h2>
      <form id="glass-form" class="grid-3">
        <input type="hidden" id="glass-id">
        <label>名称<input type="text" id="glass-name" required placeholder="如：岩石杯"></label>
        <label>容量 (ml)<input type="number" id="glass-capacity" min="1" step="5" required></label>
        <label>备注<input type="text" id="glass-notes"></label>
        <div class="form-actions" style="align-items:end">
          <button class="btn primary" type="submit">保存</button>
          <button class="btn danger hidden" type="button" id="btn-delete-glass">删除</button>
        </div>
      </form>
    </div>
    <div class="card">
      <h2>杯具清单</h2>
      <div class="table-wrap">
        <table id="glass-table">
          <thead><tr><th>名称</th><th>容量 ml</th><th>备注</th><th>操作</th></tr></thead>
          <tbody></tbody>
        </table>
      </div>
    </div>
  </section>

  <!-- ==================== 设置 ==================== -->
  <section id="tab-settings" class="tab-panel">
    <div class="card">
      <h2>计算参数（行业经验值，可调）</h2>
      <p class="muted">改完点保存，前后端计算同时生效。悬停字段查看含义。</p>
      <form id="settings-form">
        <h3>单位换算</h3>
        <div class="grid-3">
          <label title="1 dash 苦精的体积，行业常用 1/8 tsp ≈ 0.31ml">1 dash (滴) =
            <input type="number" id="set-dash" step="0.01" min="0.05"></label>
          <label title="喷香一次的体积，艾碧斯 rinse 等">1 spray (喷) =
            <input type="number" id="set-spray" step="0.01" min="0.01"></label>
          <label title="蛋清等按个计的原料，1 个折算体积">1 piece (个) =
            <input type="number" id="set-piece" step="1" min="1"></label>
        </div>
        <h3>物理常数</h3>
        <div class="grid-3">
          <label title="乙醇比热容 J/(g·℃)">乙醇比热容
            <input type="number" id="set-c-etoh" step="0.01"></label>
          <label title="水/糖水溶液近似比热容 J/(g·℃)">水相比热容
            <input type="number" id="set-c-water" step="0.01"></label>
          <label title="冰熔化潜热 J/g，334 为行业建模常用值(含冰温回升修正)">冰熔化潜热
            <input type="number" id="set-lfusion" step="1"></label>
        </div>
        <h3>工艺经验参数</h3>
        <div id="technique-settings"></div>
        <h3>杯量提示线</h3>
        <div class="grid-3">
          <label>普通杯提示线 (占杯容)
            <input type="number" id="set-warn" step="0.01" min="0.5" max="1"></label>
          <label>超杯线
            <input type="number" id="set-full" step="0.01" min="0.5" max="1.2"></label>
          <label>冰饮预留线 (rocks)
            <input type="number" id="set-rocks" step="0.01" min="0.5" max="1"></label>
        </div>
        <div class="form-actions">
          <button class="btn primary" type="submit">保存设置</button>
          <span id="settings-saved" class="ok-msg" hidden>已保存 ✓</span>
        </div>
      </form>
    </div>
  </section>
</main>

<div id="toast" class="toast" hidden></div>

<script src="assets/calc.js"></script>
<script src="assets/app.js"></script>
</body>
</html>
