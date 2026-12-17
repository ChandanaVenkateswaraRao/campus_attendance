# Tasks

## 1. Global Scan UI and Screen Skeleton

- [x] 1.1 Add a "Start Global Scan" button to `lib/ui/room_list_screen.dart` at the top of the room list. Verify the button is visible and tapable.
- [x] 1.2 Create `lib/ui/global_attendance_screen.dart` by copying the structure of `AttendanceScreen` but removing the `Room` dependency. Verify it builds without syntax errors.
- [x] 1.3 Wire the "Start Global Scan" button to navigate to `GlobalAttendanceScreen`. Verify navigation works.

## 2. ML Integration and Data Loading

- [x] 2.1 Update `GlobalAttendanceScreen` to load ALL students (`isar.students.where().findAll()`) instead of filtering by room. Verify it successfully loads the global list on mount.
- [x] 2.2 Update `GlobalAttendanceScreen` to display the recognized student's room name alongside their name in the bottom sheet. Verify room names display correctly on recognition.

## 3. Additive Persistence Logic

- [x] 3.1 Implement a `_saveAttendance` method in `GlobalAttendanceScreen` that groups recognized students by their `room.value?.id`. Verify grouping logic correctly handles students from multiple rooms.
- [x] 3.2 Update `_saveAttendance` to fetch or create today's `AttendanceRecord` for each unique room. Verify it creates new records for rooms that lack one today.
- [x] 3.3 Update `_saveAttendance` to append the grouped students to the `presentStudents` of each room's record and trigger `SyncService.backupToCloud`. Verify Isar correctly persists the additive changes and auto-sync is called.
