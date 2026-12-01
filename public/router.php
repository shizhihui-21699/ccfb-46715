<?php
/**
 * PHP 内置服务器路由（仅本地开发用）：
 * 静态资源直接返回，其余交给 api.php / index.php。
 * 生产环境请用 Nginx/Apache + PHP-FPM。
 */
$uri = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
$file = __DIR__ . $uri;

if ($uri !== '/' && preg_match('#\.(css|js|png|jpg|jpeg|gif|svg|ico|map)$#', $uri) && is_file($file)) {
    return false; // 让内置服务器直接输出静态文件
}

if (str_starts_with($uri, '/api.php')) {
    require __DIR__ . '/api.php';
    return true;
}

require __DIR__ . '/index.php';
