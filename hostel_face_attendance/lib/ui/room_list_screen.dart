import 'package:flutter/material.dart';
import 'package:isar/isar.dart';
import '../models/models.dart';
import '../services/sync_service.dart';
import 'student_list_screen.dart';
import 'attendance_screen.dart';

class RoomListScreen extends StatefulWidget {
  final Isar isar;
  final bool isAttendanceMode;

  const RoomListScreen({
    super.key,
    required this.isar,
    required this.isAttendanceMode,
  });

  @override
  State<RoomListScreen> createState() => _RoomListScreenState();
}

class _RoomListScreenState extends State<RoomListScreen> {
  List<Room> _rooms = [];
  Map<int, String> _roomStats = {};
  bool _isRefreshing = false;

  @override
  void initState() {
    super.initState();
    _loadRooms();
  }

  Future<void> _loadRooms() async {
    final rooms = await widget.isar.rooms.where().findAll();

    Map<int, String> stats = {};
    if (widget.isAttendanceMode) {
      final today = DateTime.now();
      final startOfDay = DateTime(today.year, today.month, today.day);
      final endOfDay = DateTime(
        today.year,
        today.month,
        today.day,
        23,
        59,
        59,
        999,
      );

      for (var room in rooms) {
        final record = await widget.isar.attendanceRecords
            .filter()
            .room((q) => q.idEqualTo(room.id))
            .timestampBetween(startOfDay, endOfDay)
            .findFirst();

        if (record != null) {
          await record.presentStudents.load();
          final presentCount = record.presentStudents.length;
          final totalStudents = await widget.isar.students
              .filter()
              .room((q) => q.idEqualTo(room.id))
              .count();
          final absentCount = totalStudents - presentCount;
          stats[room.id] = 'Present: $presentCount | Absent: $absentCount';
        }
      }
    }

    if (mounted) {
      setState(() {
        _rooms = rooms;
        _roomStats = stats;
      });
    }
  }

  Future<void> _refreshFromCloud() async {
    if (_isRefreshing) return;
    setState(() => _isRefreshing = true);
    try {
      await SyncService(widget.isar).restoreFromCloud();
      await _loadRooms();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Rooms & students synced from server'),
            backgroundColor: Colors.green,
          ),
        );
      }
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Could not sync from server. Showing offline data.'),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _isRefreshing = false);
    }
  }

  void _onRoomTapped(Room room) {
    if (widget.isAttendanceMode) {
      Navigator.push(
        context,
        MaterialPageRoute(
          builder: (context) => AttendanceScreen(isar: widget.isar, room: room),
        ),
      ).then((_) => _loadRooms());
    } else {
      Navigator.push(
        context,
        MaterialPageRoute(
          builder: (context) =>
              StudentListScreen(isar: widget.isar, room: room),
        ),
      ).then((_) => _loadRooms());
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.grey.shade100,
      appBar: AppBar(
        title: Text(
          widget.isAttendanceMode ? 'Select Room to Scan' : 'Face Registration',
        ),
        backgroundColor: Colors.transparent,
        elevation: 0,
        centerTitle: true,
        actions: [
          IconButton(
            icon: _isRefreshing
                ? const SizedBox(
                    width: 20,
                    height: 20,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : const Icon(Icons.refresh_rounded),
            tooltip: 'Sync rooms from Admin Dashboard',
            onPressed: _isRefreshing ? null : _refreshFromCloud,
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _refreshFromCloud,
        child: _rooms.isEmpty
            ? ListView(
                children: [
                  SizedBox(
                    height: MediaQuery.of(context).size.height * 0.65,
                    child: Center(
                      child: Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 32),
                        child: Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            Icon(
                              Icons.meeting_room_outlined,
                              size: 64,
                              color: Colors.grey.shade400,
                            ),
                            const SizedBox(height: 16),
                            Text(
                              'No rooms found',
                              style: TextStyle(
                                color: Colors.grey.shade700,
                                fontSize: 18,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            const SizedBox(height: 8),
                            Text(
                              'Add rooms and students from the Central Admin Dashboard, then pull down to refresh.',
                              textAlign: TextAlign.center,
                              style: TextStyle(
                                color: Colors.grey.shade500,
                                fontSize: 14,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ],
              )
            : ListView.builder(
                padding: const EdgeInsets.all(16),
                itemCount: _rooms.length,
                itemBuilder: (context, index) {
                  final room = _rooms[index];
                  return Card(
                    margin: const EdgeInsets.only(bottom: 12),
                    elevation: 0,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(16),
                    ),
                    child: ListTile(
                      contentPadding: const EdgeInsets.symmetric(
                        horizontal: 20,
                        vertical: 8,
                      ),
                      leading: CircleAvatar(
                        backgroundColor: Colors.blueAccent.withValues(alpha: 0.1),
                        child: const Icon(
                          Icons.meeting_room,
                          color: Colors.blueAccent,
                        ),
                      ),
                      title: Text(
                        'Room ${room.name}',
                        style: const TextStyle(
                          fontWeight: FontWeight.bold,
                          fontSize: 18,
                        ),
                      ),
                      subtitle:
                          widget.isAttendanceMode &&
                                  _roomStats.containsKey(room.id)
                              ? Text(
                                  _roomStats[room.id]!,
                                  style: TextStyle(
                                    color: Colors.green.shade700,
                                    fontWeight: FontWeight.bold,
                                  ),
                                )
                              : null,
                      trailing: const Icon(Icons.chevron_right_rounded),
                      onTap: () => _onRoomTapped(room),
                    ),
                  );
                },
              ),
      ),
    );
  }
}
