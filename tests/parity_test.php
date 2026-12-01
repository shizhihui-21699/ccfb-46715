<?php
declare(strict_types=1);

/**
 * 对拍测试 PHP 侧：输出与 tests/cases.json 同结构的计算结果 JSON。
 * 用法：php tests/parity_test.php
 */
require __DIR__ . '/../src/CocktailCalc.php';

$cases = json_decode(file_get_contents(__DIR__ . '/cases.json'), true);
$out = [];
foreach ($cases as $case) {
    $out[$case['name']] = CocktailCalc::calculate(
        $case['ingredients'],
        $case['items'],
        $case['recipe'],
        $case['settings'] ?? null
    );
}
echo json_encode($out, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
