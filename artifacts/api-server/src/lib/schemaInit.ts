/**
 * Auto-initialize database schema when a new connection is activated.
 * PostgreSQL: runs CREATE TABLE IF NOT EXISTS for every table (idempotent).
 * Firebase:   Firestore collections are created on first write — just verify connectivity.
 */
import type pg from "pg";

// ─── PostgreSQL DDL ───────────────────────────────────────────────────────────
const PG_DDL = `
CREATE TABLE IF NOT EXISTS classes (
  id        SERIAL PRIMARY KEY,
  name      TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE TABLE IF NOT EXISTS sections (
  id         SERIAL PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE TABLE IF NOT EXISTS students (
  id            TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  name          TEXT NOT NULL,
  father_name   TEXT NOT NULL DEFAULT '',
  mother_name   TEXT NOT NULL DEFAULT '',
  mobile_number TEXT NOT NULL DEFAULT '',
  class         TEXT NOT NULL,
  section       TEXT,
  admission_no  TEXT,
  roll_number   TEXT NOT NULL,
  date_of_birth TEXT NOT NULL DEFAULT '',
  address       TEXT,
  photo         TEXT,
  gender        TEXT,
  caste         TEXT,
  annual_fee    INTEGER,
  discount_type TEXT,
  discount_value INTEGER,
  status        TEXT NOT NULL DEFAULT 'active',
  created_at    TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- Idempotent column additions for databases created before sections/admission_no/status/gender/caste were added
ALTER TABLE students ADD COLUMN IF NOT EXISTS section TEXT;
ALTER TABLE students ADD COLUMN IF NOT EXISTS admission_no TEXT;
ALTER TABLE students ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active';
ALTER TABLE students ADD COLUMN IF NOT EXISTS gender TEXT;
ALTER TABLE students ADD COLUMN IF NOT EXISTS caste TEXT;

CREATE TABLE IF NOT EXISTS alumni (
  id             TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id     TEXT NOT NULL,
  student_name   TEXT NOT NULL,
  class          TEXT NOT NULL,
  section        TEXT,
  graduation_year TEXT NOT NULL,
  name           TEXT NOT NULL,
  father_name    TEXT NOT NULL DEFAULT '',
  mobile_number  TEXT NOT NULL DEFAULT '',
  batch          TEXT NOT NULL,
  pass_out_class TEXT NOT NULL,
  roll_number    TEXT NOT NULL DEFAULT '',
  admission_no   TEXT,
  date_of_birth  TEXT NOT NULL DEFAULT '',
  address        TEXT,
  photo          TEXT,
  achievements   TEXT,
  current_status TEXT,
  created_at     TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- Alumni imports use the student identity as their natural key. These
-- additions keep older databases compatible with the current import model.
ALTER TABLE alumni ADD COLUMN IF NOT EXISTS student_id TEXT;
ALTER TABLE alumni ADD COLUMN IF NOT EXISTS student_name TEXT;
ALTER TABLE alumni ADD COLUMN IF NOT EXISTS class TEXT;
ALTER TABLE alumni ADD COLUMN IF NOT EXISTS section TEXT;
ALTER TABLE alumni ADD COLUMN IF NOT EXISTS graduation_year TEXT;
UPDATE alumni
SET
  student_id = COALESCE(NULLIF(student_id, ''), 'legacy-' || id),
  student_name = COALESCE(NULLIF(student_name, ''), name),
  class = COALESCE(NULLIF(class, ''), pass_out_class),
  graduation_year = COALESCE(NULLIF(graduation_year, ''), batch)
WHERE student_id IS NULL
   OR student_name IS NULL
   OR class IS NULL
   OR graduation_year IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS alumni_student_id_unique ON alumni (student_id);

CREATE TABLE IF NOT EXISTS teachers (
  id            TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  name          TEXT NOT NULL,
  subject       TEXT NOT NULL DEFAULT '',
  mobile_number TEXT NOT NULL DEFAULT '',
  salary        INTEGER NOT NULL DEFAULT 0,
  username      TEXT NOT NULL UNIQUE,
  password      TEXT NOT NULL DEFAULT '',
  join_date     TEXT NOT NULL DEFAULT '',
  photo         TEXT,
  permissions   JSONB NOT NULL DEFAULT '{}',
  created_at    TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE TABLE IF NOT EXISTS app_settings (
  key         TEXT PRIMARY KEY,
  value       JSONB NOT NULL,
  updated_at  TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- Older databases created app_settings without updated_at. Keep the
-- idempotent bootstrap compatible with those databases because the current
-- Drizzle queries select this column on every settings lookup.
ALTER TABLE app_settings
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
UPDATE app_settings
SET updated_at = NOW()
WHERE updated_at IS NULL;
ALTER TABLE app_settings
  ALTER COLUMN updated_at SET DEFAULT NOW();
ALTER TABLE app_settings
  ALTER COLUMN updated_at SET NOT NULL;

CREATE TABLE IF NOT EXISTS subjects (
  id         TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  name       TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE TABLE IF NOT EXISTS attendance_records (
  id           TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id   TEXT NOT NULL,
  student_name TEXT NOT NULL,
  class        TEXT NOT NULL,
  date         TEXT NOT NULL,
  status       TEXT NOT NULL,
  taken_by     TEXT NOT NULL,
  created_at   TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE TABLE IF NOT EXISTS inactivation_requests (
  id                TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id        TEXT NOT NULL,
  student_name      TEXT NOT NULL DEFAULT '',
  student_class     TEXT NOT NULL DEFAULT '',
  teacher_id        TEXT NOT NULL,
  teacher_name      TEXT NOT NULL DEFAULT '',
  reason            TEXT NOT NULL,
  document_base64   TEXT,
  document_name     TEXT,
  document_mime_type TEXT,
  status            TEXT NOT NULL DEFAULT 'pending',
  admin_note        TEXT,
  created_at        TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  reviewed_at       TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS exams (
  id               TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  name             TEXT NOT NULL,
  class            TEXT NOT NULL,
  subjects         JSONB NOT NULL DEFAULT '[]',
  subject_schedule JSONB,
  date             TEXT NOT NULL DEFAULT '',
  max_marks        INTEGER NOT NULL DEFAULT 100,
  created_at       TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE TABLE IF NOT EXISTS exam_results (
  id           TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id      TEXT NOT NULL,
  student_id   TEXT NOT NULL,
  student_name TEXT NOT NULL,
  class        TEXT NOT NULL,
  roll_number  TEXT NOT NULL,
  marks        JSONB NOT NULL DEFAULT '{}',
  created_at   TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  UNIQUE (exam_id, student_id)
);

CREATE TABLE IF NOT EXISTS fee_types (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT NOT NULL,
  amount      INTEGER NOT NULL DEFAULT 0,
  description TEXT NOT NULL DEFAULT '',
  category    TEXT,
  created_at  TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE TABLE IF NOT EXISTS fee_records (
  id              TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id      TEXT NOT NULL,
  student_name    TEXT NOT NULL DEFAULT '',
  class           TEXT NOT NULL DEFAULT '',
  amount          INTEGER NOT NULL,
  date            TEXT NOT NULL DEFAULT '',
  description     TEXT NOT NULL DEFAULT '',
  fee_type_id     TEXT,
  fee_type_name   TEXT,
  collected_by    TEXT NOT NULL DEFAULT '',
  receipt_number  TEXT,
  payment_method  TEXT,
  fee_category    TEXT,
  discount_applied INTEGER,
  created_at      TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE TABLE IF NOT EXISTS salary_records (
  id            TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id    TEXT NOT NULL,
  teacher_name  TEXT NOT NULL DEFAULT '',
  month         TEXT NOT NULL,
  year          INTEGER NOT NULL,
  amount        INTEGER NOT NULL DEFAULT 0,
  status        TEXT NOT NULL DEFAULT 'pending',
  paid_date     TEXT,
  receipt_number TEXT,
  created_at    TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE TABLE IF NOT EXISTS teacher_attendance_records (
  id                         TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id                 TEXT NOT NULL,
  teacher_name               TEXT NOT NULL DEFAULT '',
  date                       TEXT NOT NULL,
  status                     TEXT NOT NULL DEFAULT 'present',
  check_in_at                TIMESTAMPTZ,
  check_out_at               TIMESTAMPTZ,
  check_out_method           TEXT,
  check_in_latitude          DOUBLE PRECISION,
  check_in_longitude         DOUBLE PRECISION,
  check_out_latitude         DOUBLE PRECISION,
  check_out_longitude        DOUBLE PRECISION,
  auto_checkout_enabled     BOOLEAN NOT NULL DEFAULT FALSE,
  last_school_at             TIMESTAMPTZ,
  last_school_latitude       DOUBLE PRECISION,
  last_school_longitude      DOUBLE PRECISION,
  distance_from_school       DOUBLE PRECISION,
  face_verified              TEXT NOT NULL DEFAULT 'false',
  face_verification_method   TEXT,
  note                       TEXT,
  created_at                 TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  UNIQUE (teacher_id, date)
);

ALTER TABLE teacher_attendance_records ADD COLUMN IF NOT EXISTS check_out_method TEXT;
ALTER TABLE teacher_attendance_records ADD COLUMN IF NOT EXISTS auto_checkout_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE teacher_attendance_records ADD COLUMN IF NOT EXISTS last_school_at TIMESTAMPTZ;
ALTER TABLE teacher_attendance_records ADD COLUMN IF NOT EXISTS last_school_latitude DOUBLE PRECISION;
ALTER TABLE teacher_attendance_records ADD COLUMN IF NOT EXISTS last_school_longitude DOUBLE PRECISION;

CREATE TABLE IF NOT EXISTS teacher_leave_applications (
  id           TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id   TEXT NOT NULL,
  teacher_name TEXT NOT NULL DEFAULT '',
  start_date   TEXT NOT NULL,
  end_date     TEXT NOT NULL,
  reason       TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'pending',
  admin_note   TEXT,
  reviewed_at  TIMESTAMPTZ,
  created_at   TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE TABLE IF NOT EXISTS teacher_holidays (
  id         TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  date       TEXT NOT NULL UNIQUE,
  name       TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE TABLE IF NOT EXISTS expenses (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  description TEXT NOT NULL,
  amount      INTEGER NOT NULL,
  date        TEXT NOT NULL DEFAULT '',
  category    TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE TABLE IF NOT EXISTS promotion_records (
  id           TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id   TEXT NOT NULL,
  student_name TEXT NOT NULL DEFAULT '',
  from_class   TEXT NOT NULL,
  to_class     TEXT NOT NULL,
  promoted_by  TEXT NOT NULL DEFAULT '',
  promoted_at  TEXT NOT NULL DEFAULT '',
  created_at   TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- Idempotent: add class_subjects column to exams if missing
ALTER TABLE exams ADD COLUMN IF NOT EXISTS class_subjects JSONB;

CREATE TABLE IF NOT EXISTS mark_submissions (
  id           TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id      TEXT NOT NULL,
  class        TEXT NOT NULL,
  subject      TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'draft',
  teacher_id   TEXT,
  teacher_name TEXT,
  submitted_at TIMESTAMPTZ,
  locked_by    TEXT,
  locked_at    TIMESTAMPTZ,
  created_at   TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  UNIQUE (exam_id, class, subject)
);

CREATE TABLE IF NOT EXISTS mark_audit_log (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id     TEXT NOT NULL,
  class       TEXT NOT NULL,
  subject     TEXT NOT NULL,
  action      TEXT NOT NULL,
  actor_id    TEXT NOT NULL,
  actor_name  TEXT NOT NULL,
  actor_role  TEXT NOT NULL,
  notes       TEXT,
  created_at  TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- Performance indexes for fast per-student Student Panel lookups
CREATE INDEX IF NOT EXISTS idx_attendance_records_student_id ON attendance_records (student_id);
CREATE INDEX IF NOT EXISTS idx_fee_records_student_id ON fee_records (student_id);
CREATE INDEX IF NOT EXISTS idx_exam_results_student_id ON exam_results (student_id);
CREATE INDEX IF NOT EXISTS idx_exam_results_exam_id ON exam_results (exam_id);
CREATE INDEX IF NOT EXISTS idx_students_class_lower ON students (LOWER(class));
CREATE INDEX IF NOT EXISTS idx_students_admission_no_lower ON students (LOWER(admission_no));

-- Date, status, and lookup indexes to prevent full-table scans on reports & polling
CREATE INDEX IF NOT EXISTS idx_attendance_records_date ON attendance_records (date);
CREATE INDEX IF NOT EXISTS idx_attendance_records_class_date ON attendance_records (class, date);
CREATE INDEX IF NOT EXISTS idx_attendance_records_student_date ON attendance_records (student_id, date DESC);
CREATE INDEX IF NOT EXISTS idx_fee_records_date ON fee_records (date);
CREATE INDEX IF NOT EXISTS idx_fee_records_receipt_lower ON fee_records (LOWER(receipt_number));
CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses (date);
CREATE INDEX IF NOT EXISTS idx_teacher_attendance_date ON teacher_attendance_records (date);
CREATE INDEX IF NOT EXISTS idx_inactivation_requests_status ON inactivation_requests (status);
CREATE INDEX IF NOT EXISTS idx_teachers_username_lower ON teachers (LOWER(username));

-- Non-destructive updated_at columns for incremental sync (?since=...)
ALTER TABLE students ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL;
ALTER TABLE teachers ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL;
ALTER TABLE attendance_records ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL;
ALTER TABLE inactivation_requests ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL;
ALTER TABLE exams ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL;
ALTER TABLE exam_results ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL;
ALTER TABLE fee_types ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL;
ALTER TABLE fee_records ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL;
ALTER TABLE salary_records ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL;
ALTER TABLE teacher_attendance_records ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL;
ALTER TABLE teacher_leave_applications ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL;
ALTER TABLE teacher_holidays ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL;
ALTER TABLE promotion_records ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL;
ALTER TABLE mark_submissions ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL;
ALTER TABLE alumni ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL;

CREATE OR REPLACE FUNCTION touch_updated_at() RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'students', 'teachers', 'attendance_records', 'inactivation_requests',
    'exams', 'exam_results', 'fee_types', 'fee_records', 'salary_records',
    'teacher_attendance_records', 'teacher_leave_applications', 'teacher_holidays',
    'expenses', 'promotion_records', 'mark_submissions', 'alumni'
  ] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_trigger WHERE tgname = 'trg_' || tbl || '_updated_at'
    ) THEN
      EXECUTE format(
        'CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION touch_updated_at()',
        tbl, tbl
      );
    END IF;
  END LOOP;
END $$;

CREATE INDEX IF NOT EXISTS idx_students_updated_at ON students (updated_at);
CREATE INDEX IF NOT EXISTS idx_attendance_records_updated_at ON attendance_records (updated_at);
CREATE INDEX IF NOT EXISTS idx_fee_records_updated_at ON fee_records (updated_at);
CREATE INDEX IF NOT EXISTS idx_exam_results_updated_at ON exam_results (updated_at);
CREATE INDEX IF NOT EXISTS idx_teacher_attendance_updated_at ON teacher_attendance_records (updated_at);
`;

export async function initPostgresSchema(pool: pg.Pool): Promise<void> {
  await pool.query(PG_DDL);
}

export async function initFirebaseSchema(
  db: FirebaseFirestore.Firestore,
): Promise<void> {
  // Firestore creates collections automatically on first write.
  // Just verify connectivity by doing a lightweight read.
  await db.collection("_health").limit(1).get();
}
