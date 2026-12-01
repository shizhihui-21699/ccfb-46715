<?php
declare(strict_types=1);

/**
 * 首次启动播种：原料档案 / 杯具 / 经典配方。
 * 糖度、酸度为行业常用经验值；自制糖浆只存糖水比，糖度由引擎推导。
 */
final class Seed
{
    public static function run(PDO $pdo): void
    {
        $ingredients = self::ingredients();
        $ins = $pdo->prepare(
            'INSERT INTO ingredients
             (name, category, abv, sugar_g_per_100ml, acid_g_per_100ml, density_g_ml, default_temp_c,
              is_syrup, syrup_ratio_sugar, syrup_ratio_water, notes)
             VALUES (:name, :category, :abv, :sugar, :acid, :density, :temp,
                     :is_syrup, :sugar_ratio, :water_ratio, :notes)'
        );
        foreach ($ingredients as $ing) {
            $ins->execute($ing);
        }

        $glasses = self::glasses();
        $gins = $pdo->prepare('INSERT INTO glasses (name, capacity_ml, notes) VALUES (?, ?, ?)');
        foreach ($glasses as $g) {
            $gins->execute($g);
        }

        $recipes = self::recipes();
        $rins = $pdo->prepare(
            'INSERT INTO recipes (name, technique, glass_id, description) VALUES (:name, :tech, :glass, :desc)'
        );
        $iins = $pdo->prepare(
            'INSERT INTO recipe_items (recipe_id, ingredient_id, amount, unit, sort_order)
             VALUES (:rid, :iid, :amount, :unit, :sort)'
        );

        $ingName = [];
        foreach ($pdo->query('SELECT id, name FROM ingredients') as $row) {
            $ingName[$row['name']] = (int) $row['id'];
        }
        $glassName = [];
        foreach ($pdo->query('SELECT id, name FROM glasses') as $row) {
            $glassName[$row['name']] = (int) $row['id'];
        }

        foreach ($recipes as $r) {
            $rins->execute([
                ':name' => $r['name'],
                ':tech' => $r['technique'],
                ':glass' => $glassName[$r['glass']],
                ':desc' => $r['description'],
            ]);
            $rid = (int) $pdo->lastInsertId();
            $sort = 0;
            foreach ($r['items'] as $item) {
                $iins->execute([
                    ':rid' => $rid,
                    ':iid' => $ingName[$item[0]],
                    ':amount' => $item[1],
                    ':unit' => $item[2],
                    ':sort' => $sort++,
                ]);
            }
        }
    }

    private static function ingredients(): array
    {
        // 字段顺序与 INSERT 占位符一致
        return [
            // —— 烈酒 ——
            self::ing('伦敦干金酒', 'spirit', 0.40, 0, 0, 0.95, 20),
            self::ing('白朗姆酒', 'spirit', 0.40, 0, 0, 0.95, 20),
            self::ing('黑朗姆酒', 'spirit', 0.40, 0, 0, 0.95, 20),
            self::ing('龙舌兰 blanco', 'spirit', 0.40, 0, 0, 0.95, 20),
            self::ing('波本威士忌', 'spirit', 0.45, 0, 0, 0.95, 20),
            self::ing('黑麦威士忌', 'spirit', 0.45, 0, 0, 0.95, 20),
            self::ing('伏特加', 'spirit', 0.40, 0, 0, 0.95, 20),
            self::ing('干邑白兰地', 'spirit', 0.40, 0, 0, 0.95, 20),
            // —— 力娇酒 ——
            self::ing('橙味力娇酒(君度/三秒)', 'liqueur', 0.40, 25.0, 0, 1.04, 20, '糖度约 25g/100ml'),
            self::ing('红石榴糖浆(商品化)', 'syrup', 0, 50.0, 0.3, 1.23, 20, '含糖约 50%'),
            self::ing('马拉斯奇诺力娇酒', 'liqueur', 0.32, 35.0, 0, 1.09, 20),
            self::ing('查特绿香甜酒', 'liqueur', 0.55, 25.0, 0, 1.04, 20),
            // —— 葡萄酒/味美思 ——
            self::ing('干味美思', 'wine', 0.18, 4.0, 0.3, 0.99, 6, '开封后冷藏'),
            self::ing('甜味美思', 'wine', 0.16, 12.0, 0.3, 1.02, 6, '开封后冷藏'),
            // —— 苦精/喷香 ——
            self::ing('安高天娜苦精', 'bitters', 0.447, 2.0, 0, 0.98, 20, '按 dash 计；单滴约 0.3ml'),
            self::ing('佩肖苦精', 'bitters', 0.35, 3.0, 0, 0.98, 20),
            self::ing('橙味苦精', 'bitters', 0.40, 1.0, 0, 0.98, 20),
            self::ing('艾碧斯(喷香用)', 'spirit', 0.68, 0, 0, 0.92, 20, '常用于 rinse，按 spray 计'),
            // —— 果汁 ——
            self::ing('青柠汁(鲜榨)', 'juice', 0, 1.5, 6.0, 1.03, 4, '柠檬酸当量约 6g/100ml'),
            self::ing('柠檬汁(鲜榨)', 'juice', 0, 2.0, 5.0, 1.03, 4),
            self::ing('西柚汁', 'juice', 0, 7.0, 2.0, 1.04, 4),
            self::ing('蔓越莓汁', 'juice', 0, 11.0, 1.8, 1.05, 4),
            self::ing('菠萝汁', 'juice', 0, 12.0, 0.8, 1.05, 4),
            self::ing('橙汁(鲜榨)', 'juice', 0, 9.0, 1.2, 1.04, 4),
            self::ing('番茄汁', 'juice', 0, 3.0, 0.5, 1.03, 4),
            // —— 自制糖浆（只存比例，糖度推导） ——
            self::syrup('单糖浆(1:1)', 1, 1),
            self::syrup('浓糖浆(2:1)', 2, 1, '常用风味糖浆，保存期更长'),
            self::syrup('德梅拉拉糖浆(1:1)', 1, 1, '红糖版单糖浆'),
            // —— 其他 ——
            self::ing('蜂蜜', 'syrup', 0, 80.0, 0, 1.42, 20),
            self::ing('蛋清', 'dairy', 0, 0, 0, 1.03, 4, '按 piece 计，1 个约 30ml'),
            self::ing('淡奶油', 'dairy', 0, 3.0, 0, 1.0, 4),
            self::ing('全脂牛奶', 'dairy', 0, 4.8, 0, 1.03, 4),
            self::ing('汤力水', 'mixer', 0, 8.0, 0, 1.03, 4, '含糖版约 8g/100ml'),
            self::ing('苏打水', 'mixer', 0, 0, 0, 1.0, 4),
            self::ing('可乐', 'mixer', 0, 10.6, 0, 1.03, 4),
            self::ing('姜汁啤酒', 'mixer', 0.005, 10.0, 0, 1.03, 4),
            self::ing('安格仕苦味剂喷雾', 'bitters', 0.447, 2.0, 0, 0.98, 20, '示例喷香原料'),
            self::ing('粗盐', 'solid', 0, 0, 0, 1.0, 20, '按 g 计，不贡献体积口径'),
        ];
    }

    private static function ing(
        string $name, string $cat, float $abv, ?float $sugar, float $acid,
        float $density, float $temp, string $notes = ''
    ): array {
        return [
            ':name' => $name, ':category' => $cat, ':abv' => $abv, ':sugar' => $sugar,
            ':acid' => $acid, ':density' => $density, ':temp' => $temp,
            ':is_syrup' => 0, ':sugar_ratio' => null, ':water_ratio' => null, ':notes' => $notes,
        ];
    }

    private static function syrup(string $name, float $sugarParts, float $waterParts, string $notes = ''): array
    {
        return [
            ':name' => $name, ':category' => 'syrup', ':abv' => 0, ':sugar' => null,
            ':acid' => 0, ':density' => null, ':temp' => 20,
            ':is_syrup' => 1, ':sugar_ratio' => $sugarParts, ':water_ratio' => $waterParts, ':notes' => $notes,
        ];
    }

    private static function glasses(): array
    {
        return [
            ['马天尼杯', 180, '鸡尾酒杯 coupe/martini'],
            ['古典杯', 300, 'rocks/old fashioned，常载大冰块'],
            ['高球杯', 350, 'highball'],
            ['柯林杯', 400, 'collins，加高款'],
            ['碟形香槟杯', 180, 'coupe'],
            ['飓风杯', 440, 'hurricane'],
        ];
    }

    private static function recipes(): array
    {
        return [
            [
                'name' => '马天尼(干)', 'technique' => 'stir', 'glass' => '马天尼杯',
                'description' => '经典搅拌款，金酒与干味美思 6:1',
                'items' => [
                    ['伦敦干金酒', 60, 'ml'],
                    ['干味美思', 10, 'ml'],
                    ['橙味苦精', 1, 'dash'],
                ],
            ],
            [
                'name' => '古典鸡尾酒', 'technique' => 'stir', 'glass' => '古典杯',
                'description' => '波本 + 糖 + 苦精，大冰块搅拌',
                'items' => [
                    ['波本威士忌', 60, 'ml'],
                    ['单糖浆(1:1)', 7.5, 'ml'],
                    ['安高天娜苦精', 2, 'dash'],
                    ['佩肖苦精', 1, 'dash'],
                ],
            ],
            [
                'name' => '黛克瑞', 'technique' => 'shake', 'glass' => '马天尼杯',
                'description' => '白朗姆、青柠、单糖浆的摇和基准款',
                'items' => [
                    ['白朗姆酒', 60, 'ml'],
                    ['青柠汁(鲜榨)', 22.5, 'ml'],
                    ['单糖浆(1:1)', 15, 'ml'],
                ],
            ],
            [
                'name' => '威士忌酸', 'technique' => 'shake', 'glass' => '古典杯',
                'description' => '含蛋清摇和，演示按个计量与温度加权',
                'items' => [
                    ['波本威士忌', 60, 'ml'],
                    ['柠檬汁(鲜榨)', 30, 'ml'],
                    ['单糖浆(1:1)', 22.5, 'ml'],
                    ['蛋清', 1, 'piece'],
                    ['安高天娜苦精', 2, 'dash'],
                ],
            ],
            [
                'name' => '金汤力', 'technique' => 'build', 'glass' => '高球杯',
                'description' => '直调代表，冰块直接进杯、融冰最少',
                'items' => [
                    ['伦敦干金酒', 45, 'ml'],
                    ['汤力水', 120, 'ml'],
                    ['青柠汁(鲜榨)', 7.5, 'ml'],
                ],
            ],
            [
                'name' => '曼哈顿', 'technique' => 'stir', 'glass' => '马天尼杯',
                'description' => '黑麦 + 甜味美思 + 苦精',
                'items' => [
                    ['黑麦威士忌', 60, 'ml'],
                    ['甜味美思', 30, 'ml'],
                    ['安高天娜苦精', 2, 'dash'],
                ],
            ],
        ];
    }
}
