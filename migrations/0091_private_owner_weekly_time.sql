-- S08.04b / A06.1. Separate private analytical work log. Never write
-- cash, expenses, revenue, order accounting or a provider from this data.
CREATE TABLE shop_owner_work_time_versions (
  id TEXT PRIMARY KEY,
  owner_ref TEXT NOT NULL REFERENCES operators(id),
  week_monday TEXT NOT NULL CHECK(length(week_monday)=10 AND date(week_monday) IS NOT NULL AND strftime('%w',week_monday)='1'),
  version INTEGER NOT NULL CHECK(version>=1),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision=1),

  worked_minutes INTEGER NOT NULL CHECK(worked_minutes BETWEEN 0 AND 10080),
  hourly_value_tjs_minor INTEGER CHECK(hourly_value_tjs_minor BETWEEN 0 AND 100000000),
  recorded_at TEXT NOT NULL,
  last_operation_key TEXT NOT NULL,
  UNIQUE(owner_ref,week_monday,version)
);
CREATE TRIGGER shop_owner_work_time_exact_version BEFORE INSERT ON shop_owner_work_time_versions
WHEN NEW.version<>COALESCE((SELECT max(v.version)+1 FROM shop_owner_work_time_versions v
  WHERE v.owner_ref=NEW.owner_ref AND v.week_monday=NEW.week_monday),1)
BEGIN SELECT RAISE(ABORT,'shop_owner_work_time_version_conflict'); END;
CREATE TRIGGER shop_owner_work_time_no_update BEFORE UPDATE ON shop_owner_work_time_versions
BEGIN SELECT RAISE(ABORT,'owner work time is append-only'); END;
CREATE TRIGGER shop_owner_work_time_no_delete BEFORE DELETE ON shop_owner_work_time_versions
BEGIN SELECT RAISE(ABORT,'owner work time is append-only'); END;
