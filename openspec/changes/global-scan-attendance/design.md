# Design

## Context

Wardens need a way to scan faces globally without filtering by room first. See proposal.md for motivation. The existing ML logic in `MlWorker` handles facial recognition, but currently `AttendanceScreen` scopes its database query to a single room's students.

## Goals / Non-Goals

**Goals:**
- Implement a global `GlobalAttendanceScreen` UI.
- Update `MlWorker` or provide a new isolate configuration to load and match against all students globally.
- Persist recognized students to their respective rooms additively.

**Non-Goals:**
- Changing the existing `AttendanceScreen` per-room flow.
- Modifying the ML model or underlying similarity threshold.

## Decisions

**Decision 1: UI Placement**
- Place a full-width "Start Global Scan" button at the top of the `RoomListScreen` (Dashboard).
- *Alternative:* Floating action button. *Rationale:* A large button at the top is more discoverable for a primary new feature.

**Decision 2: ML Worker Data Loading**
- Create a `GlobalAttendanceScreen` that fetches all students (`isar.students.where().findAll()`).
- Pass all expected students and embeddings to the existing `MlWorker`. The existing `_findMatchingStudent` logic iterates through the provided `_expectedStudents`, so giving it all students will work without modifying the isolate logic itself.

**Decision 3: Additive Saving Strategy**
- On save, group recognized students by their `room.value?.id`.
- For each unique room ID, query the `AttendanceRecord` for today.
- If missing, create it.
- Add recognized students to `presentStudents`. Since it's an `IsarLinks` set, adding duplicates is safe and ignored by Isar. Do not touch absent logic, as absent students are dynamically calculated at runtime based on `Room` totals minus `presentStudents`.

## Risks / Trade-offs

- **Performance Risk:** Matching against all students in the database might slow down the ML isolate loop if the database is extremely large (e.g., thousands of students).
  - *Mitigation:* The hostel size is typically a few hundred students at most. The `cosineSimilarity` calculation is extremely fast and can easily handle ~500 vectors per frame at 30fps.
