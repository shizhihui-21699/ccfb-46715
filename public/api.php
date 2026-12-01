<?php
declare(strict_types=1);

/**
 * 单一入口 JSON API：api.php?action=...
 * 写操作统一 POST(JSON body)，读操作 GET。
 */

require __DIR__ . '/../src/Db.php';
require __DIR__ . '/../src/CocktailCalc.php';
require __DIR__ . '/../src/Seed.php';

header('Content-Type: application/json; charset=utf-8');

try {
    $pdo = Db::conn();
    $action = $_GET['action'] ?? '';
    $method = $_SERVER['REQUEST_METHOD'];
    $body = $method === 'POST' ? readJsonBody() : [];

    switch ($action) {
        /* ------------------------------ 原料 ------------------------------ */
        case 'ingredients.list':
            jsonOk($pdo->query('SELECT * FROM ingredients ORDER BY category, name')->fetchAll());

        case 'ingredient.save':
            jsonOk(saveIngredient($pdo, $body));

        case 'ingredient.delete':
            deleteIngredient($pdo, (int) ($body['id'] ?? 0));
            jsonOk(['ok' => true]);

        case 'syrup.derive':
            $derived = CocktailCalc::deriveSyrup(
                (float) ($body['sugar_parts'] ?? 1),
                (float) ($body['water_parts'] ?? 1)
            );
            jsonOk($derived);

        /* ------------------------------ 杯具 ------------------------------ */
        case 'glasses.list':
            jsonOk($pdo->query('SELECT * FROM glasses ORDER BY capacity_ml')->fetchAll());

        case 'glass.save':
            jsonOk(saveGlass($pdo, $body));

        case 'glass.delete':
            $pdo->prepare('DELETE FROM glasses WHERE id = ?')->execute([(int) ($body['id'] ?? 0)]);
            jsonOk(['ok' => true]);

        /* ------------------------------ 配方 ------------------------------ */
        case 'recipes.list':
            $recipes = $pdo->query(
                'SELECT r.*, g.name AS glass_name, g.capacity_ml
                 FROM recipes r LEFT JOIN glasses g ON g.id = r.glass_id
                 ORDER BY r.name'
            )->fetchAll();
            jsonOk($recipes);

        case 'recipe.get':
            jsonOk(loadRecipe($pdo, (int) ($_GET['id'] ?? 0)));

        case 'recipe.save':
            jsonOk(saveRecipe($pdo, $body));

        case 'recipe.delete':
            $pdo->prepare('DELETE FROM recipes WHERE id = ?')->execute([(int) ($body['id'] ?? 0)]);
            jsonOk(['ok' => true]);

        case 'recipe.calc':
            // 服务端复算（保存前校验 / 防前端篡改）
            jsonOk(calcPayload($pdo, $body));

        /* ------------------------------ 设置 ------------------------------ */
        case 'settings.get':
            jsonOk(getSettings($pdo));

        case 'settings.save':
            saveSettings($pdo, $body['settings'] ?? []);
            jsonOk(getSettings($pdo));

        default:
            http_response_code(404);
            echo json_encode(['error' => '未知 action: ' . $action], JSON_UNESCAPED_UNICODE);
            exit;
    }
} catch (Throwable $e) {
    http_response_code(400);
    echo json_encode(['error' => $e->getMessage()], JSON_UNESCAPED_UNICODE);
}

/* ============================== 业务函数 ============================== */

function readJsonBody(): array
{
    $raw = file_get_contents('php://input');
    if ($raw === '' || $raw === false) {
        return [];
    }
    $data = json_decode($raw, true);
    if (!is_array($data)) {
        throw new InvalidArgumentException('请求体不是合法 JSON');
    }
    return $data;
}

function jsonOk($data): void
{
    echo json_encode(['data' => $data], JSON_UNESCAPED_UNICODE);
    exit;
}

/* ---------- 原料 ---------- */

function saveIngredient(PDO $pdo, array $b): array
{
    $name = trim((string) ($b['name'] ?? ''));
    if ($name === '') {
        throw new InvalidArgumentException('原料名称必填');
    }
    $isSyrup = (int) ($b['is_syrup'] ?? 0);
    $sugar = $isSyrup ? null : (isset($b['sugar_g_per_100ml']) && $b['sugar_g_per_100ml'] !== '' ? (float) $b['sugar_g_per_100ml'] : 0);

    $params = [
        'name' => $name,
        'category' => (string) ($b['category'] ?? 'other'),
        'abv' => (float) ($b['abv'] ?? 0),
        'sugar_g_per_100ml' => $sugar,
        'acid_g_per_100ml' => (float) ($b['acid_g_per_100ml'] ?? 0),
        'density_g_ml' => ($b['density_g_ml'] ?? '') === '' ? null : (float) $b['density_g_ml'],
        'default_temp_c' => (float) ($b['default_temp_c'] ?? 20),
        'is_syrup' => $isSyrup,
        'syrup_ratio_sugar' => $isSyrup ? (float) ($b['syrup_ratio_sugar'] ?? 1) : null,
        'syrup_ratio_water' => $isSyrup ? (float) ($b['syrup_ratio_water'] ?? 1) : null,
        'notes' => (string) ($b['notes'] ?? ''),
    ];

    if (!empty($b['id'])) {
        $sql = 'UPDATE ingredients SET name=:name, category=:category, abv=:abv,
                sugar_g_per_100ml=:sugar_g_per_100ml, acid_g_per_100ml=:acid_g_per_100ml,
                density_g_ml=:density_g_ml, default_temp_c=:default_temp_c,
                is_syrup=:is_syrup, syrup_ratio_sugar=:syrup_ratio_sugar,
                syrup_ratio_water=:syrup_ratio_water, notes=:notes WHERE id=:id';
        $params['id'] = (int) $b['id'];
        $pdo->prepare($sql)->execute($params);
        $id = (int) $b['id'];
    } else {
        $sql = 'INSERT INTO ingredients
                (name, category, abv, sugar_g_per_100ml, acid_g_per_100ml, density_g_ml,
                 default_temp_c, is_syrup, syrup_ratio_sugar, syrup_ratio_water, notes)
                VALUES (:name, :category, :abv, :sugar_g_per_100ml, :acid_g_per_100ml,
                        :density_g_ml, :default_temp_c, :is_syrup, :syrup_ratio_sugar,
                        :syrup_ratio_water, :notes)';
        $pdo->prepare($sql)->execute($params);
        $id = (int) $pdo->lastInsertId();
    }
    return $pdo->query('SELECT * FROM ingredients WHERE id = ' . $id)->fetch();
}

function deleteIngredient(PDO $pdo, int $id): void
{
    $used = (int) $pdo->query('SELECT COUNT(*) FROM recipe_items WHERE ingredient_id = ' . $id)->fetchColumn();
    if ($used > 0) {
        throw new InvalidArgumentException("该原料已被 {$used} 个配方行引用，请先调整配方后再删除");
    }
    $pdo->prepare('DELETE FROM ingredients WHERE id = ?')->execute([$id]);
}

/* ---------- 杯具 ---------- */

function saveGlass(PDO $pdo, array $b): array
{
    $name = trim((string) ($b['name'] ?? ''));
    $capacity = (float) ($b['capacity_ml'] ?? 0);
    if ($name === '' || $capacity <= 0) {
        throw new InvalidArgumentException('杯具名称和容量必填');
    }
    if (!empty($b['id'])) {
        $pdo->prepare('UPDATE glasses SET name=?, capacity_ml=?, notes=? WHERE id=?')
            ->execute([$name, $capacity, (string) ($b['notes'] ?? ''), (int) $b['id']]);
        $id = (int) $b['id'];
    } else {
        $pdo->prepare('INSERT INTO glasses (name, capacity_ml, notes) VALUES (?, ?, ?)')
            ->execute([$name, $capacity, (string) ($b['notes'] ?? '')]);
        $id = (int) $pdo->lastInsertId();
    }
    return $pdo->query('SELECT * FROM glasses WHERE id = ' . $id)->fetch();
}

/* ---------- 配方 ---------- */

function loadRecipe(PDO $pdo, int $id): array
{
    $recipe = $pdo->query('SELECT * FROM recipes WHERE id = ' . $id)->fetch();
    if (!$recipe) {
        throw new InvalidArgumentException('配方不存在');
    }
    $items = $pdo->query(
        'SELECT * FROM recipe_items WHERE recipe_id = ' . $id . ' ORDER BY sort_order, id'
    )->fetchAll();
    $recipe['items'] = $items;
    return $recipe;
}

function saveRecipe(PDO $pdo, array $b): array
{
    $name = trim((string) ($b['name'] ?? ''));
    if ($name === '') {
        throw new InvalidArgumentException('配方名称必填');
    }
    $technique = in_array($b['technique'] ?? '', ['shake', 'stir', 'build'], true)
        ? $b['technique'] : 'shake';
    $items = $b['items'] ?? [];
    if (!is_array($items) || count($items) === 0) {
        throw new InvalidArgumentException('至少需要一行原料');
    }
    foreach ($items as $it) {
        if ((float) ($it['amount'] ?? 0) <= 0) {
            throw new InvalidArgumentException('原料用量必须大于 0');
        }
    }

    $pdo->beginTransaction();
    try {
        $glassId = !empty($b['glass_id']) ? (int) $b['glass_id'] : null;
        if (!empty($b['id'])) {
            $id = (int) $b['id'];
            $pdo->prepare(
                'UPDATE recipes SET name=?, technique=?, glass_id=?, description=?, updated_at=datetime(\'now\') WHERE id=?'
            )->execute([$name, $technique, $glassId, (string) ($b['description'] ?? ''), $id]);
        } else {
            $pdo->prepare(
                'INSERT INTO recipes (name, technique, glass_id, description) VALUES (?, ?, ?, ?)'
            )->execute([$name, $technique, $glassId, (string) ($b['description'] ?? '')]);
            $id = (int) $pdo->lastInsertId();
        }
        $pdo->prepare('DELETE FROM recipe_items WHERE recipe_id = ?')->execute([$id]);

        $ins = $pdo->prepare(
            'INSERT INTO recipe_items (recipe_id, ingredient_id, amount, unit, temp_override, sort_order)
             VALUES (?, ?, ?, ?, ?, ?)'
        );
        $sort = 0;
        foreach ($items as $it) {
            $ins->execute([
                $id,
                (int) $it['ingredient_id'],
                (float) $it['amount'],
                (string) ($it['unit'] ?? 'ml'),
                ($it['temp_override'] ?? '') === '' ? null : (float) $it['temp_override'],
                $sort++,
            ]);
        }
        $pdo->commit();
    } catch (Throwable $e) {
        $pdo->rollBack();
        throw $e;
    }

    return loadRecipe($pdo, $id);
}

/**
 * 服务端复算：body 与 recipe.save 相同结构
 */
function calcPayload(PDO $pdo, array $b): array
{
    $items = $b['items'] ?? [];
    $ids = array_values(array_unique(array_map(fn($it) => (int) ($it['ingredient_id'] ?? 0), $items)));
    if (!$ids) {
        throw new InvalidArgumentException('缺少原料行');
    }
    $in = implode(',', array_map('intval', $ids));
    $ingredients = $pdo->query("SELECT * FROM ingredients WHERE id IN ($in)")->fetchAll();

    $glassId = (int) ($b['glass_id'] ?? 0);
    $capacity = 0.0;
    if ($glassId) {
        $capacity = (float) ($pdo->query('SELECT capacity_ml FROM glasses WHERE id = ' . $glassId)->fetchColumn() ?: 0);
    }

    return CocktailCalc::calculate(
        $ingredients,
        $items,
        [
            'technique' => $b['technique'] ?? 'build',
            'glass_capacity_ml' => $capacity,
            'on_rocks' => !empty($b['on_rocks']),
        ],
        getSettings($pdo)
    );
}

/* ---------- 设置 ---------- */

function getSettings(PDO $pdo): array
{
    $stored = [];
    foreach ($pdo->query('SELECT key, value FROM settings') as $row) {
        $stored[$row['key']] = json_decode($row['value'], true);
    }
    // 以代码内默认值为底，存储值覆盖
    return CocktailCalc::mergeSettingsPublic(CocktailCalc::defaultSettings(), $stored);
}

function saveSettings(PDO $pdo, array $incoming): void
{
    $ins = $pdo->prepare(
        'INSERT INTO settings (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    );
    foreach ($incoming as $key => $value) {
        $ins->execute([$key, json_encode($value, JSON_UNESCAPED_UNICODE)]);
    }
}
