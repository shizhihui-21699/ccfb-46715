<?php
declare(strict_types=1);

/**
 * CocktailCalc —— 服务端鸡尾酒计算引擎
 *
 * 公式与 public/assets/calc.js 严格一一对应；
 * tests/parity_test.php 用同一批用例对比两端输出，防止公式漂移。
 */
final class CocktailCalc
{
    /** 蔗糖水溶液 20℃ 密度表 Brix => g/ml */
    private const SUCROSE_TABLE = [
        [0, 0.9982], [5, 1.0197], [10, 1.0400], [15, 1.0610],
        [20, 1.0810], [25, 1.1036], [30, 1.1270], [35, 1.1513],
        [40, 1.1764], [45, 1.2028], [50, 1.2302], [55, 1.2586],
        [60, 1.2864], [65, 1.3171], [70, 1.3472], [75, 1.3790],
        [80, 1.4100],
    ];

    public const CATEGORY_DEFAULT_DENSITY = [
        'spirit'  => 0.95,
        'liqueur' => 1.04,
        'wine'    => 0.99,
        'beer'    => 1.01,
        'juice'   => 1.04,
        'syrup'   => 1.25,
        'bitters' => 0.98,
        'dairy'   => 1.03,
        'mixer'   => 1.0,
        'solid'   => 1.0,
        'other'   => 1.0,
    ];

    public static function defaultSettings(): array
    {
        return [
            'units' => [
                'dash_ml'  => 0.31,
                'spray_ml' => 0.1,
                'piece_ml' => 30,
            ],
            'physics' => [
                'c_ethanol' => 2.44,
                'c_water'   => 4.18,
                'l_fusion'  => 334,
            ],
            'techniques' => [
                'shake' => ['target_temp' => -3, 'extra_melt' => 0.18],
                'stir'  => ['target_temp' => 0,  'extra_melt' => 0.10],
                'build' => ['target_temp' => 4,  'extra_melt' => 0.05],
            ],
            'glass' => [
                'warn_ratio'       => 0.9,
                'full_ratio'       => 1.0,
                'rocks_warn_ratio' => 0.75,
            ],
            'ice_temp_c' => -2,
        ];
    }

    public static function sucroseDensity(float $brix): float
    {
        $table = self::SUCROSE_TABLE;
        if ($brix <= 0) {
            return $table[0][1];
        }
        if ($brix >= 80) {
            return $table[count($table) - 1][1];
        }
        for ($i = 0; $i < count($table) - 1; $i++) {
            [$b0, $d0] = $table[$i];
            [$b1, $d1] = $table[$i + 1];
            if ($brix >= $b0 && $brix <= $b1) {
                return $d0 + ($d1 - $d0) * (($brix - $b0) / ($b1 - $b0));
            }
        }
        return 1.0;
    }

    /**
     * 自制糖浆：糖水质量比 => Brix / 密度 / 糖含量
     * @return array{brix:float,density_g_ml:float,sugar_g_per_100ml:float}
     */
    public static function deriveSyrup(float $sugarParts, float $waterParts): array
    {
        $totalMass = $sugarParts + $waterParts;
        $brix = ($sugarParts / $totalMass) * 100;
        $density = self::sucroseDensity($brix);
        $sugarPer100 = ($brix / 100) * $density * 100;
        return [
            'brix' => self::round($brix, 2),
            'density_g_ml' => self::round($density, 4),
            'sugar_g_per_100ml' => self::round($sugarPer100, 2),
        ];
    }

    /**
     * 计算整份配方
     *
     * @param array $ingredients 原料档案（以 id 为键的关联数组更佳；内部自行索引）
     * @param array $items       配方行 [{ingredient_id, amount, unit, temp_override?}]
     * @param array $recipe      {technique, glass_capacity_ml?, on_rocks?}
     * @param array $settings    可选覆盖设置
     */
    public static function calculate(array $ingredients, array $items, array $recipe, ?array $settings = null): array
    {
        $cfg = self::mergeSettings(self::defaultSettings(), $settings ?? []);

        $ingById = [];
        foreach ($ingredients as $ing) {
            $ingById[(int) $ing['id']] = $ing;
        }

        $rows = [];
        $totalVolume = 0.0;
        $totalMass = 0.0;
        $ethanolVolume = 0.0;
        $sugarTotal = 0.0;
        $acidTotal = 0.0;
        $heatCapacityMass = 0.0;
        $heatContent = 0.0;

        foreach ($items as $item) {
            $id = (int) ($item['ingredient_id'] ?? 0);
            if (!isset($ingById[$id])) {
                continue;
            }
            $ing = $ingById[$id];

            $ml = self::toMl($item, $cfg);
            $density = self::resolveDensity($ing);
            $mass = self::unitIsMass($item['unit'] ?? 'ml') ? (float) $item['amount'] : $ml * $density;

            $sugarPer100 = self::resolveSugar($ing);
            $acidPer100 = (float) ($ing['acid_g_per_100ml'] ?? 0);
            $abv = (float) ($ing['abv'] ?? 0);

            $etohVol = $ml * $abv;
            $sugar = ($sugarPer100 ?? 0.0) * $ml / 100;
            $acid = $acidPer100 * $ml / 100;

            $hasOverride = array_key_exists('temp_override', $item)
                && $item['temp_override'] !== null && $item['temp_override'] !== '';
            $temp = $hasOverride
                ? (float) $item['temp_override']
                : (float) ($ing['default_temp_c'] ?? 20);

            $cMix = $cfg['physics']['c_ethanol'] * $abv + $cfg['physics']['c_water'] * (1 - $abv);
            $mc = $mass * $cMix;

            $totalVolume += $ml;
            $totalMass += $mass;
            $ethanolVolume += $etohVol;
            $sugarTotal += $sugar;
            $acidTotal += $acid;
            $heatCapacityMass += $mc;
            $heatContent += $mc * $temp;

            $rows[] = [
                'ingredient_id' => $id,
                'name' => $ing['name'],
                'unit' => $item['unit'] ?? 'ml',
                'amount' => (float) $item['amount'],
                'ml' => self::round($ml, 2),
                'mass_g' => self::round($mass, 2),
                'abv' => $abv,
                'sugar_g' => self::round($sugar, 3),
                'acid_g' => self::round($acid, 3),
                'temp_c' => $temp,
            ];
        }

        if ($totalVolume <= 0) {
            return self::emptyResult($recipe);
        }

        $initialTemp = $heatContent / $heatCapacityMass;

        $technique = $recipe['technique'] ?? 'build';
        $tech = $cfg['techniques'][$technique] ?? $cfg['techniques']['build'];
        $targetTemp = (float) $tech['target_temp'];
        // 原料已低于目标温度（如预冷冻烈酒）时无降温需求，降温融冰归零
        $deltaT = max(0.0, $initialTemp - $targetTemp);
        $cAvg = $heatCapacityMass / $totalMass;
        $coolingMelt = max(0.0, ($totalMass * $cAvg * $deltaT) / $cfg['physics']['l_fusion']);
        $extraMelt = $totalVolume * (float) $tech['extra_melt'];
        $meltWater = $coolingMelt + $extraMelt;

        $finalVolume = $totalVolume + $meltWater;
        $abvFinal = $ethanolVolume / $finalVolume;
        $sugarPer100Final = $sugarTotal / $finalVolume * 100;
        $acidPer100Final = $acidTotal / $finalVolume * 100;
        $brixApprox = $sugarTotal / $finalVolume * 100;

        $capacity = (float) ($recipe['glass_capacity_ml'] ?? 0);
        $onRocks = !empty($recipe['on_rocks']);

        return [
            'technique' => $technique,
            'initial_temp_c' => self::round($initialTemp, 1),
            'target_temp_c' => $targetTemp,
            'total_volume_ml' => self::round($totalVolume, 1),
            'total_mass_g' => self::round($totalMass, 1),
            'melt_water_g' => self::round($meltWater, 1),
            'melt_cooling_g' => self::round($coolingMelt, 1),
            'melt_extra_g' => self::round($extraMelt, 1),
            'melt_ratio_pct' => self::round($meltWater / $finalVolume * 100, 1),
            'final_volume_ml' => self::round($finalVolume, 1),
            'abv_pct' => self::round($abvFinal * 100, 2),
            'ethanol_ml' => self::round($ethanolVolume, 2),
            'sugar_total_g' => self::round($sugarTotal, 2),
            'sugar_g_per_100ml' => self::round($sugarPer100Final, 2),
            'brix_approx' => self::round($brixApprox, 2),
            'acid_total_g' => self::round($acidTotal, 2),
            'acid_g_per_100ml' => self::round($acidPer100Final, 2),
            'capacity' => self::checkCapacity($finalVolume, $capacity, $onRocks, $cfg),
            'rows' => $rows,
        ];
    }

    private static function toMl(array $item, array $cfg): float
    {
        $amount = (float) $item['amount'];
        switch ($item['unit'] ?? 'ml') {
            case 'dash':  return $amount * $cfg['units']['dash_ml'];
            case 'spray': return $amount * $cfg['units']['spray_ml'];
            case 'piece': return $amount * $cfg['units']['piece_ml'];
            case 'g':     return $amount; // 固体体积当量按密度 1 处理
            case 'ml':
            default:      return $amount;
        }
    }

    private static function unitIsMass(string $unit): bool
    {
        return $unit === 'g';
    }

    private static function resolveDensity(array $ing): float
    {
        if (!empty($ing['density_g_ml']) && (float) $ing['density_g_ml'] > 0) {
            return (float) $ing['density_g_ml'];
        }
        if (!empty($ing['is_syrup']) && !empty($ing['syrup_ratio_sugar']) && !empty($ing['syrup_ratio_water'])) {
            return self::deriveSyrup((float) $ing['syrup_ratio_sugar'], (float) $ing['syrup_ratio_water'])['density_g_ml'];
        }
        return self::CATEGORY_DEFAULT_DENSITY[$ing['category'] ?? 'other'] ?? 1.0;
    }

    private static function resolveSugar(array $ing): float
    {
        if (array_key_exists('sugar_g_per_100ml', $ing) && $ing['sugar_g_per_100ml'] !== null) {
            return (float) $ing['sugar_g_per_100ml'];
        }
        if (!empty($ing['is_syrup']) && !empty($ing['syrup_ratio_sugar']) && !empty($ing['syrup_ratio_water'])) {
            return self::deriveSyrup((float) $ing['syrup_ratio_sugar'], (float) $ing['syrup_ratio_water'])['sugar_g_per_100ml'];
        }
        return 0.0;
    }

    private static function checkCapacity(float $finalVolume, float $capacity, bool $onRocks, array $cfg): array
    {
        if ($capacity <= 0) {
            return ['status' => 'unknown', 'message' => '未指定杯具，无法检查杯量'];
        }
        $warnLine = $onRocks
            ? $capacity * $cfg['glass']['rocks_warn_ratio']
            : $capacity * $cfg['glass']['warn_ratio'];

        if ($finalVolume > $capacity * $cfg['glass']['full_ratio']) {
            return [
                'status' => 'over',
                'message' => '超杯！成品 ' . self::round($finalVolume, 0) . 'ml 已超过杯容 ' . $capacity . 'ml',
            ];
        }
        if ($finalVolume >= $warnLine) {
            return $onRocks
                ? [
                    'status' => 'warn',
                    'message' => '接近满杯：成品 ' . self::round($finalVolume, 0) . 'ml，已超冰饮预留线('
                        . ($cfg['glass']['rocks_warn_ratio'] * 100) . '% 杯容)，注意冰块空间',
                ]
                : [
                    'status' => 'warn',
                    'message' => '接近满杯：成品 ' . self::round($finalVolume, 0)
                        . 'ml 已达杯容 ' . $capacity . 'ml 的 90% 以上',
                ];
        }
        return ['status' => 'ok', 'message' => '杯量正常：成品 ' . self::round($finalVolume, 0) . 'ml / 杯容 ' . $capacity . 'ml'];
    }

    private static function emptyResult(array $recipe): array
    {
        return [
            'technique' => $recipe['technique'] ?? 'build',
            'initial_temp_c' => 0, 'target_temp_c' => 0,
            'total_volume_ml' => 0, 'total_mass_g' => 0,
            'melt_water_g' => 0, 'melt_cooling_g' => 0, 'melt_extra_g' => 0, 'melt_ratio_pct' => 0,
            'final_volume_ml' => 0, 'abv_pct' => 0, 'ethanol_ml' => 0,
            'sugar_total_g' => 0, 'sugar_g_per_100ml' => 0, 'brix_approx' => 0,
            'acid_total_g' => 0, 'acid_g_per_100ml' => 0,
            'capacity' => ['status' => 'unknown', 'message' => '请先添加原料'],
            'rows' => [],
        ];
    }

    /** 公开的设置合并（API 层读取后台设置时使用） */
    public static function mergeSettingsPublic(array $base, array $override): array
    {
        return self::mergeSettings($base, $override);
    }

    private static function mergeSettings(array $base, array $override): array
    {
        foreach ($override as $k => $v) {
            if (is_array($v) && isset($base[$k]) && is_array($base[$k])) {
                $base[$k] = self::mergeSettings($base[$k], $v);
            } else {
                $base[$k] = $v;
            }
        }
        return $base;
    }

    private static function round(float $v, int $digits): float
    {
        return round($v, $digits);
    }
}
