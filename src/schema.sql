-- 鸡尾酒配方库 SQLite 结构
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS ingredients (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  name                 TEXT    NOT NULL UNIQUE,
  category             TEXT    NOT NULL DEFAULT 'other',
  -- spirit 烈酒 / liqueur 力娇酒 / wine 葡萄酒(含味美思) / beer 啤酒气泡酒 /
  -- juice 果汁 / syrup 糖浆 / bitters 苦精 / dairy 奶制品 / mixer 软饮 /
  -- solid 固体 / other 其他
  abv                  REAL    NOT NULL DEFAULT 0,          -- 体积酒精度 0~1
  sugar_g_per_100ml    REAL,                                -- 蔗糖当量 g/100ml；自制糖浆为空(由糖水比推导)
  acid_g_per_100ml     REAL    NOT NULL DEFAULT 0,          -- 柠檬酸当量 g/100ml
  density_g_ml         REAL,                                -- g/ml；为空时引擎按类别取默认值
  default_temp_c       REAL    NOT NULL DEFAULT 20,         -- 常用储存温度
  is_syrup             INTEGER NOT NULL DEFAULT 0,
  syrup_ratio_sugar    REAL,                                -- 自制糖浆糖水比(质量)，如 1:1
  syrup_ratio_water    REAL,
  notes                TEXT    NOT NULL DEFAULT '',
  created_at           TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS glasses (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT    NOT NULL UNIQUE,
  capacity_ml   REAL    NOT NULL,
  notes         TEXT    NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS recipes (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT    NOT NULL UNIQUE,
  technique     TEXT    NOT NULL DEFAULT 'shake',           -- shake 摇和 / stir 搅拌 / build 直调
  glass_id      INTEGER REFERENCES glasses(id),
  description   TEXT    NOT NULL DEFAULT '',
  created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS recipe_items (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  recipe_id      INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  ingredient_id  INTEGER NOT NULL REFERENCES ingredients(id),
  amount         REAL    NOT NULL,
  unit           TEXT    NOT NULL DEFAULT 'ml',             -- ml / g / dash / spray / piece
  temp_override  REAL,                                      -- 该行原料温度覆盖值，空取原料默认温度
  sort_order     INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS settings (
  key    TEXT PRIMARY KEY,
  value  TEXT NOT NULL                                     -- JSON 标量或对象
);
