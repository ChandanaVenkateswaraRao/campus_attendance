# Spec Delta

## Purpose

Allows wardens to seamlessly scan student faces across all rooms in a single flow and route the data correctly.

## ADDED Requirements

### Requirement: Global scan matches against all students
The system SHALL attempt to match faces captured in global scan mode against the face embeddings of all known students across all rooms.

#### Scenario: Face matched in global mode
- **WHEN** a face is detected in the global scan camera view
- **THEN** it correctly identifies the student and their assigned room, adding them to the recognized list.

### Requirement: Additive attendance recording
The system SHALL append recognized students to their respective room's daily attendance record, without marking unseen students as absent or overwriting existing present students.

#### Scenario: Multiple sweeps
- **WHEN** the warden saves a global scan session
- **THEN** recognized students are added to their respective room's `AttendanceRecord` for the current day. Any student already marked present from an earlier sweep remains marked present.
