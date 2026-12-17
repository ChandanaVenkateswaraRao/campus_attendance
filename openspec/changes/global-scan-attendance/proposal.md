# Proposal

## Why

Wardens currently have to manually switch between different rooms to take attendance, which breaks the flow when walking down a hallway scanning students who are moving around. A Global Scan feature is needed to allow wardens to keep the camera open and dynamically map recognized faces to their respective rooms without manually switching contexts.

## What Changes

- Add a "Start Global Scan" action to the main dashboard.
- Introduce a new `GlobalAttendanceScreen` that operates similarly to `AttendanceScreen` but matches faces against all known students across all rooms.
- On saving, the system will group recognized students by room, locate or create today's `AttendanceRecord` for each room, and append the recognized students.

## Capabilities

### New Capabilities
- `attendance/global-scan`: Allows wardens to take attendance for all students simultaneously across all rooms.

### Modified Capabilities

- None

## Impact

- Modifies the dashboard UI to include the new scan mode.
- Introduces new logic to batch and route attendance updates to multiple `AttendanceRecord`s simultaneously.
- Does not change the core ML logic or existing per-room functionality.
