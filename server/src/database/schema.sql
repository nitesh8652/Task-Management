-- Every table starts with tm_ so it can share a database with other apps.

CREATE TABLE IF NOT EXISTS tm_users (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(100) NOT NULL,
  role ENUM('admin','employee') NOT NULL DEFAULT 'employee',
  avatar_seed CHAR(16) NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  token_version INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS tm_tasks (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  title VARCHAR(160) NOT NULL,
  description TEXT NOT NULL,
  status ENUM('pending','on_progress','completed') NOT NULL DEFAULT 'pending',
  due_at DATETIME NOT NULL,
  created_by INT UNSIGNED NOT NULL,
  assigned_to INT UNSIGNED NOT NULL,
  assigned_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at DATETIME NULL,
  google_event_id CHAR(32) NOT NULL,
  calendar_synced_at DATETIME NULL,
  INDEX idx_tasks_assignee (assigned_to, status),
  INDEX idx_tasks_creator (created_by),
  FOREIGN KEY (created_by) REFERENCES tm_users(id),
  FOREIGN KEY (assigned_to) REFERENCES tm_users(id)
);

CREATE TABLE IF NOT EXISTS tm_task_notes (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  task_id INT UNSIGNED NOT NULL,
  sender_id INT UNSIGNED NOT NULL,
  recipient_id INT UNSIGNED NOT NULL,
  body TEXT NOT NULL,
  read_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_task_notes_recipient (recipient_id, read_at),
  FOREIGN KEY (task_id) REFERENCES tm_tasks(id) ON DELETE CASCADE,
  FOREIGN KEY (sender_id) REFERENCES tm_users(id),
  FOREIGN KEY (recipient_id) REFERENCES tm_users(id)
);

CREATE TABLE IF NOT EXISTS tm_personal_notes (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  title VARCHAR(160) NOT NULL,
  body TEXT NOT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_personal_notes_user (user_id, updated_at),
  FOREIGN KEY (user_id) REFERENCES tm_users(id)
);

-- The Google account each person connected, if any.
CREATE TABLE IF NOT EXISTS tm_google_connections (
  user_id INT UNSIGNED PRIMARY KEY,
  email VARCHAR(190) NOT NULL,
  refresh_token TEXT NOT NULL,
  connected_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES tm_users(id)
);

-- One row per task: whose calendar holds its event (owner_id), and whether a change
-- is still waiting to be sent to Google (pending).
-- No foreign key to tasks, because the event is removed after its task is.
CREATE TABLE IF NOT EXISTS tm_calendar_sync (
  task_id INT UNSIGNED PRIMARY KEY,
  owner_id INT UNSIGNED NULL,
  event_id CHAR(32) NULL,
  pending BOOLEAN NOT NULL DEFAULT TRUE,
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  attempts INT UNSIGNED NOT NULL DEFAULT 0,
  next_attempt_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_error VARCHAR(500) NULL,
  INDEX idx_calendar_sync_due (pending, next_attempt_at),
  INDEX idx_calendar_sync_owner (owner_id)
);

-- The Gmail account each person connected for the follow-up check. Separate from the calendar,
-- because it may be another account. Only the connection is stored, never any mail.
CREATE TABLE IF NOT EXISTS tm_gmail_connections (
  user_id INT UNSIGNED PRIMARY KEY,
  email VARCHAR(190) NOT NULL,
  refresh_token TEXT NOT NULL,
  connected_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES tm_users(id)
);

-- Comments on the entries of the Chores page. item_ref is "task-5" or, for the CRM, "deal-5", "call-5" or "mandate-5".
CREATE TABLE IF NOT EXISTS tm_chore_comments (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  item_ref VARCHAR(40) NOT NULL,
  author_id INT UNSIGNED NOT NULL,
  body TEXT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_chore_comments_item (item_ref),
  FOREIGN KEY (author_id) REFERENCES tm_users(id)
);

-- CRM entries marked as completed here, because the CRM itself is only read. Each counts for one due date:
-- a new follow-up date in the CRM is new work. item is a copy, so it still shows after the CRM moves on.
CREATE TABLE IF NOT EXISTS tm_chore_completions (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  item_ref VARCHAR(40) NOT NULL,
  due CHAR(10) NOT NULL,
  item JSON NOT NULL,
  completed_by INT UNSIGNED NOT NULL,
  completed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_chore_completions (item_ref, due),
  INDEX idx_chore_completions_date (completed_at),
  FOREIGN KEY (completed_by) REFERENCES tm_users(id)
);

-- Phones that get notifications. token_version is that of the person when the phone registered, so a changed
-- password or a deleted account ends the notifications together with the login.
CREATE TABLE IF NOT EXISTS tm_push_devices (
  token VARCHAR(200) PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  token_version INT UNSIGNED NOT NULL,
  seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_push_devices_user (user_id),
  FOREIGN KEY (user_id) REFERENCES tm_users(id)
);
