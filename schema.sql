-- 배포 때 BAZE 가 이 파일을 D1 에 적용한다. 바꿀 때는 기존 표를 지우지 말고 더하기만 한다.
CREATE TABLE IF NOT EXISTS rate_limit (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);

-- 팀원. role: leader(팀장) / member. part: 운동치료실·통증물리실·작업치료실·관리
CREATE TABLE IF NOT EXISTS members (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  part TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  pin_hash TEXT NOT NULL,
  must_change INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  member_id INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

-- 일일 보고. kind: start(업무 시작 전) / end(업무 마감). data 는 JSON.
CREATE TABLE IF NOT EXISTS reports (
  work_date TEXT NOT NULL,
  member_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  data TEXT NOT NULL,
  submitted_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  edited_by TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (work_date, member_id, kind)
);
CREATE INDEX IF NOT EXISTS reports_member ON reports (member_id, work_date);

-- 팀장이 넣는 근태 점수
CREATE TABLE IF NOT EXISTS attendance (
  work_date TEXT NOT NULL,
  member_id INTEGER NOT NULL,
  score REAL NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (work_date, member_id)
);

-- 현황판 맨 아래의 추가 항목(설정 boardItems)에 팀장이 넣는 값. 값 × 점수 배율을 총 평가 점수에 더한다.
CREATE TABLE IF NOT EXISTS board_scores (
  work_date TEXT NOT NULL,
  member_id INTEGER NOT NULL,
  item_id TEXT NOT NULL,
  value REAL NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (work_date, member_id, item_id)
);

-- 팀장 권한 위임. end_date 가 비면 영구 위임.
CREATE TABLE IF NOT EXISTS delegations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  revoked_at TEXT
);

-- 관리자 설정(추가 보고 항목, 치료항목 수가, 평가 점수). value 는 JSON.
CREATE TABLE IF NOT EXISTS app_config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 팀장 지시사항. 현황판에서 보내고, 받은 사람이 시작 전 보고 화면에서 회신한다.
CREATE TABLE IF NOT EXISTS instructions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  work_date TEXT NOT NULL,
  member_id INTEGER NOT NULL,
  text TEXT NOT NULL,
  sent_by TEXT NOT NULL DEFAULT '',
  sent_at TEXT NOT NULL,
  reply TEXT NOT NULL DEFAULT '',
  reply_at TEXT,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS instructions_day ON instructions (work_date, member_id);

-- 휴가. 시작일~종료일(하루면 같은 날). 휴가인 날은 보고를 안 내도 점수에 반영하지 않는다.
CREATE TABLE IF NOT EXISTS leaves (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  edited_by TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS leaves_member ON leaves (member_id, start_date);

-- 개인 설정(묶음 1~5, 메뉴 순서와 색 등). value 는 JSON.
CREATE TABLE IF NOT EXISTS member_prefs (
  member_id INTEGER PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 팀장일지. 팀장만 보고 쓴다. item 은 설정(journalItems)의 항목 id, item_name 은 항목이 지워져도 보이도록 남기는 이름.
-- repeat: '' / week / month / year. 반복이면 work_date 부터 repeat_until(비면 계속)까지 되풀이해 보인다.
CREATE TABLE IF NOT EXISTS journal (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  work_date TEXT NOT NULL,
  item TEXT NOT NULL,
  item_name TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL DEFAULT '',
  repeat TEXT NOT NULL DEFAULT '',
  repeat_until TEXT,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS journal_day ON journal (work_date);

-- 팀장일지 화면에서 끌어서 정한 순서. 일지 id 마다 한 줄, 작은 값이 먼저 보인다.
CREATE TABLE IF NOT EXISTS journal_order (
  entry_id INTEGER PRIMARY KEY,
  sort INTEGER NOT NULL
);

-- 팀장일지의 시각(HH:MM). 적은 것만 있다. 시각이 있는 일지는 시간순으로 맨 앞에 보인다.
CREATE TABLE IF NOT EXISTS journal_time (
  entry_id INTEGER PRIMARY KEY,
  time TEXT NOT NULL
);

-- 일지를 실행했다고 체크한 날. 반복 일지는 날마다 따로 체크한다.
CREATE TABLE IF NOT EXISTS journal_done (
  entry_id INTEGER NOT NULL,
  day TEXT NOT NULL,
  PRIMARY KEY (entry_id, day)
);

-- 월별 중점사항. month 는 YYYY-MM. yearly 가 1이면 해마다 같은 달에 다시 보인다.
CREATE TABLE IF NOT EXISTS goals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  month TEXT NOT NULL,
  text TEXT NOT NULL,
  yearly INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS goals_month ON goals (month);

-- 중점사항을 그 달에 실행했는지(done), 다음 달로 넘겼는지(carried). period 는 보고 있는 달(YYYY-MM).
CREATE TABLE IF NOT EXISTS goal_state (
  goal_id INTEGER NOT NULL,
  period TEXT NOT NULL,
  state TEXT NOT NULL,
  PRIMARY KEY (goal_id, period)
);

-- 중점사항을 끌어서 정한 순서. 작은 값이 먼저 보인다.
CREATE TABLE IF NOT EXISTS goal_order (
  goal_id INTEGER PRIMARY KEY,
  sort INTEGER NOT NULL
);

-- 반차. 하루에 하나. half: am(오전) / pm(오후). 넣고 뺄 때 그날 시작 전 보고의 반휴 표시도 같이 바뀐다.
CREATE TABLE IF NOT EXISTS half_leaves (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL,
  day TEXT NOT NULL,
  half TEXT NOT NULL,
  edited_by TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  UNIQUE (member_id, day)
);
CREATE INDEX IF NOT EXISTS half_leaves_day ON half_leaves (day);

-- 휴가 달력의 행사. member_id 는 넣은 사람.
CREATE TABLE IF NOT EXISTS team_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  text TEXT NOT NULL,
  edited_by TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS team_events_day ON team_events (start_date, end_date);

-- 본인이 일일 보고로 낸 시작 전 보고의 사본. 「이전 제출 스케줄 불러오기」는 이것만 읽는다.
-- locked: 다른 사람이 그 보고를 고친 뒤인가(1이면 본인이 일일 보고에서 다시 낼 때까지 사본을 바꾸지 않는다).
CREATE TABLE IF NOT EXISTS own_starts (
  member_id INTEGER NOT NULL,
  work_date TEXT NOT NULL,
  data TEXT NOT NULL,
  saved_at TEXT NOT NULL,
  locked INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (member_id, work_date)
);

-- 휴가 달력의 메모. shared 0 은 쓴 사람만, 1 은 모두가 본다.
CREATE TABLE IF NOT EXISTS leave_memos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  text TEXT NOT NULL,
  shared INTEGER NOT NULL DEFAULT 0,
  edited_by TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS leave_memos_range ON leave_memos (start_date, end_date);

-- 부도율관리: 환자마다 적어 둔 전화번호와 주시 여부. key 는 띄어쓰기를 뺀 이름.
CREATE TABLE IF NOT EXISTS noshow_patients (
  key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  watch TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

-- 엑셀로 넣은 부도 기록(보고에 없는 것만). 보고에서 나오는 부도는 저장하지 않고 볼 때마다 센다.
CREATE TABLE IF NOT EXISTS noshow_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  day TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT '',
  times INTEGER NOT NULL DEFAULT 1,
  part TEXT NOT NULL DEFAULT '',
  staff TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS noshow_records_day ON noshow_records (day);

-- 보낸 문자. dedupe 는 자동 문자가 같은 날 두 번 나가지 않게 막는 값(손으로 보낸 것은 NULL).
CREATE TABLE IF NOT EXISTS sms_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  text TEXT NOT NULL,
  kind TEXT NOT NULL,
  status TEXT NOT NULL,
  error TEXT NOT NULL DEFAULT '',
  dedupe TEXT UNIQUE,
  sent_by TEXT NOT NULL DEFAULT '',
  sent_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sms_log_key ON sms_log (key, sent_at);

-- 토요근무. 한 사람이 하루에 한 번.
CREATE TABLE IF NOT EXISTS saturday_duty (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  day TEXT NOT NULL,
  member_id INTEGER NOT NULL,
  edited_by TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  UNIQUE (day, member_id)
);

-- 마감 보고의 기타 활동을 팀장이 확인한 것. state 는 ok(수락) 또는 no(반영 안 함), basis 는 그때의 내용. 내용이 바뀌면 다시 확인한다.
CREATE TABLE IF NOT EXISTS activity_marks (
  work_date TEXT NOT NULL,
  member_id INTEGER NOT NULL,
  points REAL NOT NULL,
  state TEXT NOT NULL,
  basis TEXT NOT NULL,
  decided_by TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (work_date, member_id)
);

-- 팀원이 마지막으로 확인한 권한(JSON 목록). 지금 권한과 다르면 그 팀원에게 알린다.
CREATE TABLE IF NOT EXISTS seen_access (
  member_id INTEGER PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 휴가 달력의 생일. cal 은 solar(양력) / lunar(음력), month·day 는 그 달력의 월일. yearly 가 1이면 해마다, 0이면 year 한 해만 보인다. member_id 는 넣은 사람.
CREATE TABLE IF NOT EXISTS team_birthdays (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  cal TEXT NOT NULL DEFAULT 'solar',
  month INTEGER NOT NULL,
  day INTEGER NOT NULL,
  yearly INTEGER NOT NULL DEFAULT 1,
  year INTEGER NOT NULL,
  edited_by TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

-- 「나만보기」로 넣은 생일. 여기에 있는 생일은 넣은 사람에게만 보인다(팀장에게도 보내지 않는다).
CREATE TABLE IF NOT EXISTS private_birthdays (
  birthday_id INTEGER PRIMARY KEY
);

-- 아직 내지 않은 시작 전 보고에서 고른 장비(JSON 목록). 전체스케줄의 장비사용에 미리 보이고, 보고를 내면 지운다.
CREATE TABLE IF NOT EXISTS equip_drafts (
  work_date TEXT NOT NULL,
  member_id INTEGER NOT NULL,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (work_date, member_id)
);

-- 시작 전 보고에서 「고정」한 환자. 그 요일(dow, 0 = 일요일)마다 그 사람의 스케줄에 저절로 들어간다. tx 는 JSON 목록.
CREATE TABLE IF NOT EXISTS fixed_patients (
  member_id INTEGER NOT NULL,
  dow INTEGER NOT NULL,
  time TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT '',
  tx TEXT NOT NULL DEFAULT '[]',
  equip TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (member_id, dow, time, name)
);

-- 대체휴가. kind 는 earn(발생) / use(소요), minutes 는 분. 잔여는 발생 합계에서 소요 합계를 뺀 것이고 0보다 작을 수 있다. 본인과 팀장, 설정에서 권한을 받은 사람만 본다.
CREATE TABLE IF NOT EXISTS comp_time (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL,
  day TEXT NOT NULL,
  kind TEXT NOT NULL,
  minutes INTEGER NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  edited_by TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS comp_time_member ON comp_time (member_id, day);

-- 직무관리. kind 는 main(주업무) / sub(보조업무). 본인만 고치고, 팀장은 모두의 것을 본다.
CREATE TABLE IF NOT EXISTS job_duties (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  text TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS job_duties_member ON job_duties (member_id);

-- 오늘할일. 본인에게만 보낸다(팀장에게도 보내지 않는다). repeat 이 비면 day 하루, 아니면 day 부터 반복한다.
-- week: rule 은 요일(0 일요일~6), month: 날짜(1~31), monthw: 몇째 × 10 + 요일(다섯째는 그달 마지막).
CREATE TABLE IF NOT EXISTS todos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL,
  text TEXT NOT NULL,
  day TEXT NOT NULL,
  repeat TEXT NOT NULL DEFAULT '',
  rule INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS todos_member ON todos (member_id, day);

-- 오늘할일의 날짜마다 상태: done(함), moved(반복하는 일을 그날만 다른 날로 넘김).
CREATE TABLE IF NOT EXISTS todo_state (
  todo_id INTEGER NOT NULL,
  day TEXT NOT NULL,
  state TEXT NOT NULL,
  PRIMARY KEY (todo_id, day)
);

-- 통계의 「외부데이터」: 올린 엑셀 시트 하나가 한 줄. data 는 이름 칸과 숫자 칸만 남긴 표(JSON, src/lib/ext.ts 의 Table).
-- applied 는 총평에 반영할지(NULL 아직 고르지 않음, 1 예, 0 아니오).
CREATE TABLE IF NOT EXISTS ext_data (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  data TEXT NOT NULL,
  applied INTEGER,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- 전체스케줄의 「이전 스케줄 불러오기」. 그 사람이 마지막에 낸 스케줄을 옮겨 둔 것으로, 보고·통계·점수에는 쓰지 않는다.
-- from_date 부터 다음 줄 앞까지 날마다 보인다. data 가 NULL 이면 그날부터 없다(본인이 시작 전 보고를 냈거나 지움). src_date 는 옮겨 온 보고의 날짜.
CREATE TABLE IF NOT EXISTS loaded_starts (
  member_id INTEGER NOT NULL,
  from_date TEXT NOT NULL,
  data TEXT,
  src_date TEXT NOT NULL DEFAULT '',
  edited_by TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (member_id, from_date)
);
