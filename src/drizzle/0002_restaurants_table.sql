DROP TABLE IF EXISTS entry_details;
--> statement-breakpoint
DROP TABLE IF EXISTS entries;
--> statement-breakpoint
CREATE TABLE restaurants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT '',
  district TEXT NOT NULL DEFAULT '',
  cuisine TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'want',
  priority INTEGER NOT NULL DEFAULT 2,
  rating INTEGER NOT NULL DEFAULT 0,
  price_per_person INTEGER,
  address TEXT NOT NULL DEFAULT '',
  signature TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '',
  visited_date TEXT NOT NULL DEFAULT '',
  revisit INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
