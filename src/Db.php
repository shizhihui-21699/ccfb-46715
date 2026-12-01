<?php
declare(strict_types=1);

/**
 * SQLite 连接与启动引导：建库、建表、首次播种。
 */
final class Db
{
    private static ?PDO $pdo = null;

    public static function conn(): PDO
    {
        if (self::$pdo instanceof PDO) {
            return self::$pdo;
        }

        $dataDir = dirname(__DIR__) . '/data';
        if (!is_dir($dataDir)) {
            mkdir($dataDir, 0775, true);
        }
        $dbFile = $dataDir . '/cocktail.sqlite';

        $pdo = new PDO('sqlite:' . $dbFile);
        $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        $pdo->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
        $pdo->exec('PRAGMA foreign_keys = ON');

        $schema = file_get_contents(dirname(__DIR__) . '/src/schema.sql');
        $pdo->exec($schema);

        // 首次启动播种
        $count = (int) $pdo->query('SELECT COUNT(*) FROM ingredients')->fetchColumn();
        if ($count === 0) {
            Seed::run($pdo);
        }

        self::$pdo = $pdo;
        return $pdo;
    }
}
