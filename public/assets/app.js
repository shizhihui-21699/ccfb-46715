/**
 * app.js —— 配方库前端交互（原生 JS）
 * 实时计算走本地 CocktailCalc（calc.js），保存时服务端用同一公式复算。
 */
(function () {
  'use strict';

  var state = {
    ingredients: [],
    glasses: [],
    recipes: [],
    settings: CocktailCalc.defaultSettings(),
    editingRows: [],      // 配方编辑器中的行
    editingRecipeId: null,
    editingIngId: null,
    editingGlassId: null
  };

  var UNITS = [
    ['ml', 'ml 毫升'],
    ['g', 'g 克'],
    ['dash', 'dash 滴'],
    ['spray', 'spray 喷'],
    ['piece', 'piece 个']
  ];
  var TECH_NAMES = { shake: '摇和', stir: '搅拌', build: '直调' };

  /* ------------------------------ 工具 ------------------------------ */

  function $(sel) { return document.querySelector(sel); }
  function $all(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function api(action, opts) {
    opts = opts || {};
    var url = 'api.php?action=' + encodeURIComponent(action) + (opts.query || '');
    var fetchOpts = opts.method === 'POST'
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(opts.body || {}) }
      : {};
    return fetch(url, fetchOpts).then(function (r) {
      return r.json().then(function (j) {
        if (!r.ok || j.error) throw new Error(j.error || ('HTTP ' + r.status));
        return j.data;
      });
    });
  }

  var toastTimer = null;
  function toast(msg, isError) {
    var el = $('#toast');
    el.textContent = msg;
    el.className = 'toast' + (isError ? ' error' : '');
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 2800);
  }

  function ingById(id) {
    for (var i = 0; i < state.ingredients.length; i++) {
      if (state.ingredients[i].id === Number(id)) return state.ingredients[i];
    }
    return null;
  }
  function glassById(id) {
    for (var i = 0; i < state.glasses.length; i++) {
      if (state.glasses[i].id === Number(id)) return state.glasses[i];
    }
    return null;
  }

  /* ------------------------------ 启动 ------------------------------ */

  function init() {
    bindTabs();
    bindRecipeEditor();
    bindIngredientForm();
    bindGlassForm();
    bindSettingsForm();

    Promise.all([
      api('ingredients.list'),
      api('glasses.list'),
      api('recipes.list'),
      api('settings.get')
    ]).then(function (res) {
      state.ingredients = res[0];
      state.glasses = res[1];
      state.recipes = res[2];
      state.settings = res[3];
      renderAll();
      addRecipeRow(); // 默认一行
      recalcLive();
      fillSettingsForm();
    }).catch(function (e) { toast('初始化失败：' + e.message, true); });
  }

  function renderAll() {
    renderIngredientOptions();
    renderGlassOptions();
    renderIngredientTable();
    renderGlassTable();
    renderRecipeTable();
    renderRecipeRows();
  }

  function bindTabs() {
    $all('.tab').forEach(function (btn) {
      btn.addEventListener('click', function () {
        $all('.tab').forEach(function (b) { b.classList.toggle('active', b === btn); });
        $all('.tab-panel').forEach(function (p) {
          p.classList.toggle('active', p.id === 'tab-' + btn.dataset.tab);
        });
      });
    });
  }

  /* ------------------------------ 配方编辑器 ------------------------------ */

  function bindRecipeEditor() {
    $('#btn-add-row').addEventListener('click', function () { addRecipeRow(); recalcLive(); });
    $('#btn-new-recipe').addEventListener('click', resetRecipeForm);
    $('#recipe-form').addEventListener('submit', saveRecipe);
    $('#btn-delete-recipe').addEventListener('click', deleteRecipe);

    ['recipe-name', 'recipe-technique', 'recipe-glass', 'recipe-on-rocks'].forEach(function (id) {
      $('#' + id).addEventListener('input', recalcLive);
      $('#' + id).addEventListener('change', recalcLive);
    });
  }

  function addRecipeRow(preset) {
    preset = preset || {};
    state.editingRows.push({
      ingredient_id: preset.ingredient_id || (state.ingredients[0] && state.ingredients[0].id) || '',
      amount: preset.amount != null ? preset.amount : 30,
      unit: preset.unit || 'ml',
      temp_override: preset.temp_override != null ? preset.temp_override : ''
    });
    renderRecipeRows();
  }

  function renderIngredientOptions() {
    var html = state.ingredients.map(function (ing) {
      return '<option value="' + ing.id + '">' + esc(ing.name) + '</option>';
    }).join('');
    $all('select.ing-select').forEach(function (sel) {
      var cur = sel.value;
      sel.innerHTML = html;
      if (cur) sel.value = cur;
    });
  }

  function renderGlassOptions() {
    var sel = $('#recipe-glass');
    var cur = sel.value;
    sel.innerHTML = '<option value="">— 不指定 —</option>' + state.glasses.map(function (g) {
      return '<option value="' + g.id + '">' + esc(g.name) + ' (' + g.capacity_ml + 'ml)</option>';
    }).join('');
    if (cur) sel.value = cur;
  }

  function renderRecipeRows() {
    var box = $('#recipe-rows');
    var ingOptions = state.ingredients.map(function (ing) {
      return '<option value="' + ing.id + '">' + esc(ing.name) + '</option>';
    }).join('');
    var unitOptions = UNITS.map(function (u) {
      return '<option value="' + u[0] + '">' + u[1] + '</option>';
    }).join('');

    box.innerHTML = state.editingRows.map(function (row, idx) {
      return '<div class="row" data-idx="' + idx + '">'
        + '<label>原料<select class="ing-select" data-f="ingredient_id">' + ingOptions + '</select></label>'
        + '<label>用量<input type="number" class="row-amount" min="0" step="0.1" data-f="amount" value="' + row.amount + '"></label>'
        + '<label>单位<select data-f="unit">' + unitOptions + '</select></label>'
        + '<label class="row-temp">温度℃(空=默认)<input type="number" step="0.5" data-f="temp_override" value="' + (row.temp_override === '' ? '' : row.temp_override) + '"></label>'
        + '<button type="button" class="row-remove" title="删除该行">✕</button>'
        + '</div>';
    }).join('');

    $all('#recipe-rows .row').forEach(function (rowEl) {
      var idx = Number(rowEl.dataset.idx);
      rowEl.querySelectorAll('[data-f]').forEach(function (input) {
        var f = input.dataset.f;
        if (state.editingRows[idx][f] !== '' && state.editingRows[idx][f] != null) {
          input.value = state.editingRows[idx][f];
        }
        input.addEventListener('input', function () {
          var val = input.type === 'number' ? Number(input.value) : input.value;
          if (f === 'temp_override') val = input.value === '' ? '' : Number(input.value);
          state.editingRows[idx][f] = val;
          recalcLive();
        });
      });
      rowEl.querySelector('.row-remove').addEventListener('click', function () {
        state.editingRows.splice(idx, 1);
        renderRecipeRows();
        recalcLive();
      });
    });
  }

  function currentRecipePayload() {
    return {
      id: $('#recipe-id').value || null,
      name: $('#recipe-name').value.trim(),
      technique: $('#recipe-technique').value,
      glass_id: $('#recipe-glass').value || null,
      on_rocks: $('#recipe-on-rocks').checked,
      description: $('#recipe-desc').value,
      items: state.editingRows.filter(function (r) { return r.ingredient_id && Number(r.amount) > 0; })
    };
  }

  function recalcLive() {
    var payload = currentRecipePayload();
    var glass = payload.glass_id ? glassById(payload.glass_id) : null;
    var result = CocktailCalc.calculate(
      state.ingredients,
      payload.items,
      {
        technique: payload.technique,
        glass_capacity_ml: glass ? glass.capacity_ml : 0,
        on_rocks: payload.on_rocks
      },
      state.settings
    );
    renderLiveResult(result);
  }

  function renderLiveResult(r) {
    var capClass = r.capacity.status === 'over' ? 'over' : r.capacity.status === 'warn' ? 'warn'
      : r.capacity.status === 'ok' ? 'ok' : 'unknown';
    var html = ''
      + '<div class="metric-grid">'
      + metric('成品酒精度', r.abv_pct, '% ABV')
      + metric('成品杯量', r.final_volume_ml, 'ml')
      + metric('糖度', r.sugar_g_per_100ml, 'g/100ml')
      + metric('近似白利度', r.brix_approx, '°Bx')
      + metric('酸度', r.acid_g_per_100ml, 'g/100ml')
      + metric('总糖量', r.sugar_total_g, 'g')
      + '</div>'
      + '<div class="metric wide"><div class="k">融冰水（' + TECH_NAMES[r.technique] + ' · 目标 ' + r.target_temp_c + '℃）</div>'
      + '<div class="v">' + r.melt_water_g + ' <span class="u">ml · 占成品 ' + r.melt_ratio_pct + '%</span></div>'
      + '<div class="melt-detail">降温融冰 <b>' + r.melt_cooling_g + 'ml</b>'
      + '（混合液初始 ' + r.initial_temp_c + '℃ → 目标 ' + r.target_temp_c + '℃ 的热平衡）'
      + ' + 工艺附加融冰 <b>' + r.melt_extra_g + 'ml</b>（摇和/搅拌动作带入）</div></div>'
      + '<div class="cap-msg ' + capClass + '">' + esc(r.capacity.message) + '</div>';

    if (r.rows.length) {
      html += '<details open><summary class="muted" style="cursor:pointer">逐行折算明细</summary>'
        + '<div class="table-wrap"><table class="row-breakdown"><thead><tr>'
        + '<th>原料</th><th>原用量</th><th>折算 ml</th><th>质量 g</th><th>温度℃</th><th>糖 g</th><th>酸 g</th>'
        + '</tr></thead><tbody>'
        + r.rows.map(function (row) {
          return '<tr><td>' + esc(row.name) + '</td><td>' + row.amount + ' ' + esc(row.unit) + '</td>'
            + '<td>' + row.ml + '</td><td>' + row.mass_g + '</td><td>' + row.temp_c + '</td>'
            + '<td>' + row.sugar_g + '</td><td>' + row.acid_g + '</td></tr>';
        }).join('')
        + '</tbody></table></div></details>';
    }
    $('#live-result').innerHTML = html;
  }

  function metric(k, v, u) {
    return '<div class="metric"><div class="k">' + k + '</div>'
      + '<div class="v">' + v + ' <span class="u">' + u + '</span></div></div>';
  }

  function saveRecipe(e) {
    e.preventDefault();
    var payload = currentRecipePayload();
    if (!payload.name) { toast('请填写配方名称', true); return; }
    if (!payload.items.length) { toast('请至少添加一行有效原料', true); return; }

    // 先服务端复算，校验通过再保存
    api('recipe.calc', { method: 'POST', body: payload }).then(function (calc) {
      if (calc.capacity.status === 'over') {
        if (!window.confirm(calc.capacity.message + '\n\n仍要保存该配方吗？')) return;
      }
      return api('recipe.save', { method: 'POST', body: payload }).then(function (saved) {
        toast('已保存：' + saved.name);
        return api('recipes.list');
      }).then(function (list) {
        state.recipes = list;
        renderRecipeTable();
        loadRecipeIntoEditor(payload.id || state.recipes[state.recipes.length - 1].id);
      });
    }).catch(function (err) { toast(err.message, true); });
  }

  function deleteRecipe() {
    var id = state.editingRecipeId;
    if (!id || !window.confirm('确认删除该配方？')) return;
    api('recipe.delete', { method: 'POST', body: { id: id } }).then(function () {
      toast('已删除');
      resetRecipeForm();
      return api('recipes.list');
    }).then(function (list) {
      state.recipes = list;
      renderRecipeTable();
    }).catch(function (e) { toast(e.message, true); });
  }

  function resetRecipeForm() {
    state.editingRecipeId = null;
    $('#recipe-id').value = '';
    $('#recipe-name').value = '';
    $('#recipe-technique').value = 'shake';
    $('#recipe-glass').value = '';
    $('#recipe-on-rocks').checked = false;
    $('#recipe-desc').value = '';
    $('#recipe-form-title').textContent = '新建配方';
    $('#btn-delete-recipe').classList.add('hidden');
    state.editingRows = [];
    addRecipeRow();
    recalcLive();
  }

  function loadRecipeIntoEditor(id) {
    return api('recipe.get' + '', { query: '&id=' + id }).then(function (recipe) {
      state.editingRecipeId = recipe.id;
      $('#recipe-id').value = recipe.id;
      $('#recipe-name').value = recipe.name;
      $('#recipe-technique').value = recipe.technique;
      $('#recipe-glass').value = recipe.glass_id || '';
      $('#recipe-on-rocks').checked = false;
      $('#recipe-desc').value = recipe.description || '';
      $('#recipe-form-title').textContent = '编辑配方：' + recipe.name;
      $('#btn-delete-recipe').classList.remove('hidden');
      state.editingRows = recipe.items.map(function (it) {
        return {
          ingredient_id: it.ingredient_id,
          amount: it.amount,
          unit: it.unit,
          temp_override: it.temp_override == null ? '' : it.temp_override
        };
      });
      renderRecipeRows();
      recalcLive();
    });
  }

  function renderRecipeTable() {
    var tbody = $('#recipe-table tbody');
    if (!state.recipes.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="muted">暂无配方</td></tr>';
      return;
    }
    // 列表展示用前端引擎批量算（服务端已在保存时复算过，这里仅展示）
    tbody.innerHTML = state.recipes.map(function (r) {
      var items = (r._items) || [];
      var abv = r._abv != null ? r._abv : '—';
      return '<tr>'
        + '<td>' + esc(r.name) + '</td>'
        + '<td>' + (TECH_NAMES[r.technique] || r.technique) + '</td>'
        + '<td>' + esc(r.glass_name || '—') + '</td>'
        + '<td>' + (r.item_count != null ? r.item_count : '') + '</td>'
        + '<td>' + (abv === '—' ? '—' : abv + '%') + '</td>'
        + '<td><button class="btn" data-edit-recipe="' + r.id + '">编辑</button></td>'
        + '</tr>';
    }).join('');

    $all('[data-edit-recipe]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        loadRecipeIntoEditor(Number(btn.dataset.editRecipe)).catch(function (e) { toast(e.message, true); });
      });
    });

    // 异步补全每个配方的实时指标（一次批量请求）
    refreshRecipeMetrics();
  }

  function refreshRecipeMetrics() {
    Promise.all(state.recipes.map(function (r) {
      return api('recipe.get', { query: '&id=' + r.id }).then(function (detail) {
        var glass = detail.glass_id ? glassById(detail.glass_id) : null;
        var calc = CocktailCalc.calculate(
          state.ingredients,
          detail.items,
          {
            technique: detail.technique,
            glass_capacity_ml: glass ? glass.capacity_ml : 0,
            on_rocks: false
          },
          state.settings
        );
        r._abv = calc.abv_pct;
        r.item_count = detail.items.length;
      }).catch(function () { /* 单行失败不阻塞 */ });
    })).then(function () {
      var rows = $all('#recipe-table tbody tr');
      state.recipes.forEach(function (r, i) {
        if (rows[i] && r._abv != null) {
          rows[i].children[3].textContent = r.item_count;
          rows[i].children[4].textContent = r._abv + '%';
        }
      });
    });
  }

  /* ------------------------------ 原料库 ------------------------------ */

  function bindIngredientForm() {
    $('#btn-new-ingredient').addEventListener('click', resetIngredientForm);
    $('#ingredient-form').addEventListener('submit', saveIngredient);
    $('#btn-delete-ingredient').addEventListener('click', deleteIngredient);
    $('#ing-is-syrup').addEventListener('change', toggleSyrupBox);
    ['ing-syrup-sugar', 'ing-syrup-water'].forEach(function (id) {
      $('#' + id).addEventListener('input', renderSyrupPreview);
    });
  }

  function toggleSyrupBox() {
    var isSyrup = $('#ing-is-syrup').checked;
    $('#syrup-ratio-box').hidden = !isSyrup;
    $('#syrup-preview').hidden = !isSyrup;
    $('#ing-sugar').disabled = isSyrup;
    if (isSyrup) renderSyrupPreview();
  }

  function renderSyrupPreview() {
    var s = Number($('#ing-syrup-sugar').value) || 0;
    var w = Number($('#ing-syrup-water').value) || 0;
    if (s <= 0 || w <= 0) { $('#syrup-preview').textContent = '请输入有效的糖水比'; return; }
    var d = CocktailCalc.deriveSyrup(s, w);
    $('#syrup-preview').hidden = false;
    $('#syrup-preview').innerHTML = '推导结果：白利度 <b>' + d.brix + '°Bx</b>'
      + ' · 密度 <b>' + d.density_g_ml + ' g/ml</b>'
      + ' · 糖度 <b>' + d.sugar_g_per_100ml + ' g/100ml</b>';
  }

  function saveIngredient(e) {
    e.preventDefault();
    var isSyrup = $('#ing-is-syrup').checked;
    var body = {
      id: $('#ing-id').value || null,
      name: $('#ing-name').value.trim(),
      category: $('#ing-category').value,
      abv: Number($('#ing-abv').value) / 100,
      sugar_g_per_100ml: isSyrup ? null : ($('#ing-sugar').value === '' ? 0 : Number($('#ing-sugar').value)),
      acid_g_per_100ml: Number($('#ing-acid').value) || 0,
      density_g_ml: $('#ing-density').value === '' ? null : Number($('#ing-density').value),
      default_temp_c: Number($('#ing-temp').value) || 20,
      is_syrup: isSyrup ? 1 : 0,
      syrup_ratio_sugar: Number($('#ing-syrup-sugar').value) || 1,
      syrup_ratio_water: Number($('#ing-syrup-water').value) || 1,
      notes: $('#ing-notes').value
    };
    api('ingredient.save', { method: 'POST', body: body }).then(function () {
      toast('原料已保存');
      return reloadIngredients();
    }).then(resetIngredientForm)
      .catch(function (err) { toast(err.message, true); });
  }

  function deleteIngredient() {
    var id = state.editingIngId;
    if (!id || !window.confirm('确认删除该原料？')) return;
    api('ingredient.delete', { method: 'POST', body: { id: id } }).then(function () {
      toast('已删除');
      resetIngredientForm();
      return reloadIngredients();
    }).catch(function (e) { toast(e.message, true); });
  }

  function reloadIngredients() {
    return api('ingredients.list').then(function (list) {
      state.ingredients = list;
      renderIngredientTable();
      renderIngredientOptions();
    });
  }

  function resetIngredientForm() {
    state.editingIngId = null;
    $('#ing-id').value = '';
    $('#ing-name').value = '';
    $('#ing-category').value = 'spirit';
    $('#ing-abv').value = 0;
    $('#ing-sugar').value = '';
    $('#ing-sugar').disabled = false;
    $('#ing-acid').value = 0;
    $('#ing-density').value = '';
    $('#ing-temp').value = 20;
    $('#ing-is-syrup').checked = false;
    $('#ing-syrup-sugar').value = 1;
    $('#ing-syrup-water').value = 1;
    $('#ing-notes').value = '';
    $('#syrup-ratio-box').hidden = true;
    $('#syrup-preview').hidden = true;
    $('#ing-form-title').textContent = '新建原料';
    $('#btn-delete-ingredient').classList.add('hidden');
  }

  function loadIngredientIntoForm(ing) {
    state.editingIngId = ing.id;
    $('#ing-id').value = ing.id;
    $('#ing-name').value = ing.name;
    $('#ing-category').value = ing.category;
    $('#ing-abv').value = Math.round((ing.abv || 0) * 1000) / 10;
    $('#ing-sugar').value = ing.sugar_g_per_100ml == null ? '' : ing.sugar_g_per_100ml;
    $('#ing-acid').value = ing.acid_g_per_100ml || 0;
    $('#ing-density').value = ing.density_g_ml || '';
    $('#ing-temp').value = ing.default_temp_c;
    $('#ing-is-syrup').checked = !!ing.is_syrup;
    $('#ing-syrup-sugar').value = ing.syrup_ratio_sugar || 1;
    $('#ing-syrup-water').value = ing.syrup_ratio_water || 1;
    $('#ing-notes').value = ing.notes || '';
    $('#ing-form-title').textContent = '编辑原料：' + ing.name;
    $('#btn-delete-ingredient').classList.remove('hidden');
    toggleSyrupBox();
  }

  function renderIngredientTable() {
    $('#ing-count').textContent = state.ingredients.length;
    var catNames = {
      spirit: '烈酒', liqueur: '力娇酒', wine: '葡萄酒', beer: '啤酒',
      juice: '果汁', syrup: '糖浆', bitters: '苦精', dairy: '奶制品',
      mixer: '软饮', solid: '固体', other: '其他'
    };
    $('#ingredient-table tbody').innerHTML = state.ingredients.map(function (ing) {
      var sugar = ing.is_syrup
        ? CocktailCalc.deriveSyrup(ing.syrup_ratio_sugar, ing.syrup_ratio_water).sugar_g_per_100ml + ' (推导)'
        : (ing.sugar_g_per_100ml == null ? '—' : ing.sugar_g_per_100ml);
      return '<tr>'
        + '<td>' + esc(ing.name) + (ing.is_syrup ? ' <span class="muted">[' + ing.syrup_ratio_sugar + ':' + ing.syrup_ratio_water + ']</span>' : '') + '</td>'
        + '<td>' + (catNames[ing.category] || ing.category) + '</td>'
        + '<td>' + ((ing.abv || 0) * 100).toFixed(1) + '%</td>'
        + '<td>' + sugar + '</td>'
        + '<td>' + (ing.acid_g_per_100ml || 0) + '</td>'
        + '<td>' + (ing.density_g_ml || (CocktailCalc.CATEGORY_DEFAULT_DENSITY[ing.category] || 1) + ' 默认') + '</td>'
        + '<td>' + ing.default_temp_c + '℃</td>'
        + '<td><button class="btn" data-edit-ing="' + ing.id + '">编辑</button></td>'
        + '</tr>';
    }).join('');

    $all('[data-edit-ing]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var ing = ingById(btn.dataset.editIng);
        if (ing) loadIngredientIntoForm(ing);
      });
    });
  }

  /* ------------------------------ 杯具 ------------------------------ */

  function bindGlassForm() {
    $('#glass-form').addEventListener('submit', saveGlass);
    $('#btn-delete-glass').addEventListener('click', deleteGlass);
  }

  function saveGlass(e) {
    e.preventDefault();
    var body = {
      id: $('#glass-id').value || null,
      name: $('#glass-name').value.trim(),
      capacity_ml: Number($('#glass-capacity').value),
      notes: $('#glass-notes').value
    };
    api('glass.save', { method: 'POST', body: body }).then(function () {
      toast('杯具已保存');
      resetGlassForm();
      return api('glasses.list');
    }).then(function (list) {
      state.glasses = list;
      renderGlassTable();
      renderGlassOptions();
    }).catch(function (err) { toast(err.message, true); });
  }

  function deleteGlass() {
    var id = state.editingGlassId;
    if (!id || !window.confirm('确认删除该杯具？')) return;
    api('glass.delete', { method: 'POST', body: { id: id } }).then(function () {
      toast('已删除');
      resetGlassForm();
      return api('glasses.list');
    }).then(function (list) {
      state.glasses = list;
      renderGlassTable();
      renderGlassOptions();
    }).catch(function (e) { toast(e.message, true); });
  }

  function resetGlassForm() {
    state.editingGlassId = null;
    $('#glass-id').value = '';
    $('#glass-name').value = '';
    $('#glass-capacity').value = '';
    $('#glass-notes').value = '';
    $('#btn-delete-glass').classList.add('hidden');
  }

  function renderGlassTable() {
    $('#glass-table tbody').innerHTML = state.glasses.map(function (g) {
      return '<tr><td>' + esc(g.name) + '</td><td>' + g.capacity_ml + '</td><td>' + esc(g.notes || '') + '</td>'
        + '<td><button class="btn" data-edit-glass="' + g.id + '">编辑</button></td></tr>';
    }).join('');
    $all('[data-edit-glass]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var g = glassById(btn.dataset.editGlass);
        if (!g) return;
        state.editingGlassId = g.id;
        $('#glass-id').value = g.id;
        $('#glass-name').value = g.name;
        $('#glass-capacity').value = g.capacity_ml;
        $('#glass-notes').value = g.notes || '';
        $('#btn-delete-glass').classList.remove('hidden');
      });
    });
  }

  /* ------------------------------ 设置 ------------------------------ */

  function bindSettingsForm() {
    $('#settings-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var s = state.settings;
      s.units.dash_ml = Number($('#set-dash').value);
      s.units.spray_ml = Number($('#set-spray').value);
      s.units.piece_ml = Number($('#set-piece').value);
      s.physics.c_ethanol = Number($('#set-c-etoh').value);
      s.physics.c_water = Number($('#set-c-water').value);
      s.physics.l_fusion = Number($('#set-lfusion').value);
      s.glass.warn_ratio = Number($('#set-warn').value);
      s.glass.full_ratio = Number($('#set-full').value);
      s.glass.rocks_warn_ratio = Number($('#set-rocks').value);
      $all('[data-tech]').forEach(function (input) {
        var tech = input.dataset.tech;
        var key = input.dataset.key;
        s.techniques[tech][key] = Number(input.value);
      });

      api('settings.save', { method: 'POST', body: { settings: s } }).then(function (saved) {
        state.settings = saved;
        $('#settings-saved').hidden = false;
        setTimeout(function () { $('#settings-saved').hidden = true; }, 2000);
        recalcLive();
        renderRecipeTable();
      }).catch(function (err) { toast(err.message, true); });
    });
  }

  function fillSettingsForm() {
    var s = state.settings;
    $('#set-dash').value = s.units.dash_ml;
    $('#set-spray').value = s.units.spray_ml;
    $('#set-piece').value = s.units.piece_ml;
    $('#set-c-etoh').value = s.physics.c_ethanol;
    $('#set-c-water').value = s.physics.c_water;
    $('#set-lfusion').value = s.physics.l_fusion;
    $('#set-warn').value = s.glass.warn_ratio;
    $('#set-full').value = s.glass.full_ratio;
    $('#set-rocks').value = s.glass.rocks_warn_ratio;

    var box = $('#technique-settings');
    box.innerHTML = ['shake', 'stir', 'build'].map(function (tech) {
      var t = s.techniques[tech];
      return '<div class="grid-3" style="margin-bottom:8px">'
        + '<label>' + TECH_NAMES[tech] + ' 目标温度 (℃)'
        + '<input type="number" step="0.5" data-tech="' + tech + '" data-key="target_temp" value="' + t.target_temp + '"></label>'
        + '<label>' + TECH_NAMES[tech] + ' 附加融冰比例 (占调合液)'
        + '<input type="number" step="0.01" min="0" max="0.6" data-tech="' + tech + '" data-key="extra_melt" value="' + t.extra_melt + '"></label>'
        + '</div>';
    }).join('');
  }

  document.addEventListener('DOMContentLoaded', init);
})();
