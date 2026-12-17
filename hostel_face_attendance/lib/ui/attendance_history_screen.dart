import 'package:flutter/material.dart';
import 'package:isar/isar.dart';
import 'package:url_launcher/url_launcher.dart';

import '../models/models.dart';
import '../services/sync_service.dart';

enum StudentFilter { all, present, absent }

class _HistoryData {
  final Map<String, dynamic> record;
  final List<Student> present;
  final List<Student> absent;
  final DateTime timestamp;
  _HistoryData(this.record, this.present, this.absent, this.timestamp);
}

class AttendanceHistoryScreen extends StatefulWidget {
  final Isar isar;
  const AttendanceHistoryScreen({super.key, required this.isar});

  @override
  State<AttendanceHistoryScreen> createState() =>
      _AttendanceHistoryScreenState();
}

class _AttendanceHistoryScreenState extends State<AttendanceHistoryScreen> {
  List<_HistoryData> _historyData = [];
  List<dynamic> _allLeaves = [];
  bool _isLoading = true;
  bool _isOffline = false;
  DateTime _selectedDate = DateTime.now();
  StudentFilter _filter = StudentFilter.all;

  @override
  void initState() {
    super.initState();
    _loadRecords();
  }

  Future<void> _loadRecords() async {
    setState(() {
      _isLoading = true;
      _isOffline = false;
    });

    try {
      final syncService = SyncService(widget.isar);
      final records = await syncService.fetchAttendanceHistory(_selectedDate);
      try {
        _allLeaves = await syncService.fetchLeaves();
      } catch (_) {
        _allLeaves = [];
      }

      final Map<String, Map<String, dynamic>> latestRecords = {};
      for (var r in records) {
        final roomName = (r['room_name'] as String?) ?? 'Unknown';
        final presentList = (r['present_students'] as List<dynamic>?) ?? [];
        // Skip broken empty 'Unknown' records created before room link loading was fixed
        if (roomName == 'Unknown' && presentList.isEmpty) {
          continue;
        }
        if (!latestRecords.containsKey(roomName)) {
          latestRecords[roomName] = r;
        }
      }

      List<_HistoryData> data = [];
      for (var record in latestRecords.values) {
        var roomName = (record['room_name'] as String?) ?? 'Unknown';
        final presentStudentsList =
            (record['present_students'] as List<dynamic>?) ?? [];

        Room? room;
        if (roomName != 'Unknown') {
          room = await widget.isar.rooms
              .filter()
              .nameEqualTo(roomName)
              .findFirst();
        }

        // If room couldn't be matched by name (e.g. 'Unknown'), infer from a present student
        if (room == null && presentStudentsList.isNotEmpty) {
          for (var p in presentStudentsList) {
            final regNo = p['studentId']?.toString();
            final pId = (p['id'] as num?)?.toInt();
            Student? matchedStudent;
            if (regNo != null && regNo.isNotEmpty) {
              matchedStudent = await widget.isar.students
                  .filter()
                  .studentIdEqualTo(regNo)
                  .findFirst();
            }
            matchedStudent ??= pId != null
                ? await widget.isar.students.get(pId)
                : null;
            if (matchedStudent != null) {
              await matchedStudent.room.load();
              if (matchedStudent.room.value != null) {
                room = matchedStudent.room.value;
                roomName = room!.name;
                break;
              }
            }
          }
        }

        List<Student> allStudents = [];
        if (room != null) {
          allStudents = await widget.isar.students
              .filter()
              .room((q) => q.idEqualTo(room!.id))
              .findAll();
        }

        final presentIds = presentStudentsList
            .where((s) => s['id'] != null)
            .map((s) => (s['id'] as num).toInt())
            .toSet();
        final presentRegIds = presentStudentsList
            .where((s) => s['studentId'] != null)
            .map((s) => s['studentId'].toString())
            .toSet();

        final present = <Student>[];
        final absent = <Student>[];
        if (allStudents.isNotEmpty) {
          for (var s in allStudents) {
            if (presentIds.contains(s.id) ||
                presentRegIds.contains(s.studentId)) {
              present.add(s);
            } else {
              absent.add(s);
            }
          }
        } else {
          // Fallback if room isn't on this device: still show recorded present students
          for (var s in presentStudentsList) {
            present.add(
              Student()
                ..id = (s['id'] as num?)?.toInt() ?? Isar.autoIncrement
                ..name = (s['name'] as String?) ?? 'Unknown Student'
                ..studentId = (s['studentId'] as String?) ?? '',
            );
          }
        }

        final normalizedRecord = Map<String, dynamic>.from(record);
        normalizedRecord['room_name'] = roomName;

        data.add(
          _HistoryData(
            normalizedRecord,
            present,
            absent,
            DateTime.parse(record['timestamp']),
          ),
        );
      }

      if (mounted) {
        setState(() {
          _historyData = data;
          _isOffline = false;
          _isLoading = false;
        });
      }
    } catch (_) {
      if (mounted) {
        setState(() {
          _historyData = [];
          _allLeaves = [];
          _isOffline = true;
          _isLoading = false;
        });
      }
    }
  }

  Widget _buildStudentRow(Student s, bool isPresent, DateTime recordDate) {
    String? absentStatus;
    Color? statusColor;

    if (!isPresent) {
      final recordDateStr =
          '${recordDate.year}-${recordDate.month.toString().padLeft(2, '0')}-${recordDate.day.toString().padLeft(2, '0')}';
      final yesterday = recordDate.subtract(const Duration(days: 1));
      final yesterdayStr =
          '${yesterday.year}-${yesterday.month.toString().padLeft(2, '0')}-${yesterday.day.toString().padLeft(2, '0')}';

      absentStatus = 'Unauthorized leave';
      statusColor = Colors.red;

      final studentLeaves = _allLeaves
          .where(
            (l) =>
                l['status'] == 'APPROVED' &&
                l['register_number'] == s.studentId,
          )
          .toList();

      for (var l in studentLeaves) {
        final fromDate = l['from_date']?.toString().split('T').first;
        final toDate = l['to_date']?.toString().split('T').first;
        if (fromDate != null && toDate != null) {
          if (recordDateStr.compareTo(fromDate) >= 0 &&
              recordDateStr.compareTo(toDate) <= 0) {
            absentStatus = 'On leave';
            statusColor = Colors.orange;
            break;
          } else if (yesterdayStr.compareTo(fromDate) >= 0 &&
              yesterdayStr.compareTo(toDate) <= 0) {
            absentStatus = 'Leave expired yesterday';
            statusColor = Colors.redAccent;
          }
        }
      }
    }

    bool canShowContact = !isPresent && absentStatus != 'On leave';

    return InkWell(
      onLongPress: canShowContact
          ? () => _showContactOptions(context, s)
          : null,
      borderRadius: BorderRadius.circular(8),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 6.0, horizontal: 4.0),
        child: Row(
          children: [
            CircleAvatar(
              radius: 12,
              backgroundColor: isPresent
                  ? Colors.teal.shade50
                  : Colors.red.shade50,
              child: Icon(
                isPresent ? Icons.check : Icons.close,
                size: 14,
                color: isPresent ? Colors.teal.shade400 : Colors.red.shade400,
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    s.name,
                    style: TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w500,
                      color: isPresent ? Colors.black87 : Colors.grey.shade600,
                    ),
                  ),
                  if (!isPresent && absentStatus != null)
                    Text(
                      absentStatus,
                      style: TextStyle(
                        fontSize: 12,
                        color: statusColor,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                ],
              ),
            ),
            Text(
              s.studentId,
              style: TextStyle(
                fontSize: 14,
                color: Colors.grey.shade500,
                fontFamily: 'monospace',
              ),
            ),
          ],
        ),
      ),
    );
  }

  void _openEditModal(_HistoryData data) {
    final allStudents = [...data.present, ...data.absent];
    final selectedStudentIds = data.present.map((s) => s.id).toSet();
    bool isSaving = false;

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (ctx) {
        return StatefulBuilder(
          builder: (BuildContext context, StateSetter setModalState) {
            return Padding(
              padding: EdgeInsets.only(
                bottom: MediaQuery.of(ctx).viewInsets.bottom,
              ),
              child: Container(
                padding: const EdgeInsets.all(24),
                constraints: BoxConstraints(
                  maxHeight: MediaQuery.of(ctx).size.height * 0.7,
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'Edit Attendance',
                      style: TextStyle(
                        fontSize: 20,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                    const SizedBox(height: 16),
                    Expanded(
                      child: ListView.builder(
                        itemCount: allStudents.length,
                        itemBuilder: (context, index) {
                          final s = allStudents[index];
                          final isPresent = selectedStudentIds.contains(s.id);
                          return CheckboxListTile(
                            title: Text(s.name),
                            subtitle: Text(s.studentId),
                            value: isPresent,
                            onChanged: (bool? val) {
                              setModalState(() {
                                if (val == true) {
                                  selectedStudentIds.add(s.id);
                                } else {
                                  selectedStudentIds.remove(s.id);
                                }
                              });
                            },
                          );
                        },
                      ),
                    ),
                    const SizedBox(height: 16),
                    if (isSaving)
                      const Center(child: CircularProgressIndicator())
                    else
                      ElevatedButton(
                        style: ElevatedButton.styleFrom(
                          minimumSize: const Size(double.infinity, 50),
                        ),
                            onPressed: () async {
                          setModalState(() => isSaving = true);
                          try {
                            final presentStudentsList = allStudents
                                .where((s) => selectedStudentIds.contains(s.id))
                                .map(
                                  (s) => {
                                    'id': s.id,
                                    'name': s.name,
                                    'studentId': s.studentId,
                                  },
                                )
                                .toList();

                            // Import sync_service.dart and call update
                            final syncService = SyncService(widget.isar);
                            await syncService.updateAttendanceRecord(
                              data.record['id'] as int,
                              presentStudentsList,
                            );

                            if (ctx.mounted) {
                              Navigator.pop(ctx);
                              ScaffoldMessenger.of(context).showSnackBar(
                                const SnackBar(
                                  content: Text(
                                    'Attendance updated successfully!',
                                  ),
                                ),
                              );
                              _loadRecords(); // Refresh the list
                            }
                          } catch (_) {
                            if (ctx.mounted) {
                              ScaffoldMessenger.of(context).showSnackBar(
                                const SnackBar(
                                  content: Text(
                                    'Failed to update attendance. Please check your internet connection.',
                                  ),
                                ),
                              );
                            }
                            setModalState(() => isSaving = false);
                          }
                        },
                        child: const Text('Save Changes'),
                      ),
                  ],
                ),
              ),
            );
          },
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.grey.shade100,
      appBar: AppBar(
        title: const Text(
          'Attendance History',
          style: TextStyle(fontWeight: FontWeight.bold),
        ),
        backgroundColor: Colors.white,
        elevation: 0,
        foregroundColor: Colors.black,
      ),
      body: Column(
        children: [
          // Date selection header
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
            color: Colors.white,
            child: Column(
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text(
                      'Date: ${_selectedDate.year}-${_selectedDate.month.toString().padLeft(2, '0')}-${_selectedDate.day.toString().padLeft(2, '0')}',
                      style: const TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                    TextButton.icon(
                      onPressed: () async {
                        final date = await showDatePicker(
                          context: context,
                          initialDate: _selectedDate,
                          firstDate: DateTime(2020),
                          lastDate: DateTime.now(),
                        );
                        if (date != null) {
                          setState(() => _selectedDate = date);
                          _loadRecords();
                        }
                      },
                      icon: const Icon(Icons.calendar_month),
                      label: const Text('Change'),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                SizedBox(
                  width: double.infinity,
                  child: SegmentedButton<StudentFilter>(
                    segments: const [
                      ButtonSegment(
                        value: StudentFilter.all,
                        label: Text('All'),
                      ),
                      ButtonSegment(
                        value: StudentFilter.present,
                        label: Text('Present'),
                      ),
                      ButtonSegment(
                        value: StudentFilter.absent,
                        label: Text('Absent'),
                      ),
                    ],
                    selected: {_filter},
                    onSelectionChanged: (Set<StudentFilter> newSelection) {
                      setState(() {
                        _filter = newSelection.first;
                      });
                    },
                  ),
                ),
                const SizedBox(height: 4),
              ],
            ),
          ),
          Expanded(
            child: _isLoading
                ? const Center(child: CircularProgressIndicator())
                : _isOffline
                ? Center(
                    child: Padding(
                      padding: const EdgeInsets.all(24.0),
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Icon(
                            Icons.wifi_off_rounded,
                            size: 64,
                            color: Colors.grey.shade400,
                          ),
                          const SizedBox(height: 16),
                          Text(
                            'No internet connection.\nConnect to the internet to view attendance history.',
                            textAlign: TextAlign.center,
                            style: TextStyle(
                              color: Colors.grey.shade600,
                              fontSize: 16,
                            ),
                          ),
                          const SizedBox(height: 16),
                          OutlinedButton.icon(
                            onPressed: _loadRecords,
                            icon: const Icon(Icons.refresh),
                            label: const Text('Retry'),
                          ),
                        ],
                      ),
                    ),
                  )
                : _historyData.isEmpty
                ? Center(
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Icon(
                          Icons.history_outlined,
                          size: 64,
                          color: Colors.grey.shade400,
                        ),
                        const SizedBox(height: 16),
                        Text(
                          'No attendance records for this date.',
                          style: TextStyle(
                            color: Colors.grey.shade600,
                            fontSize: 16,
                          ),
                        ),
                      ],
                    ),
                  )
                : ListView.builder(
                    padding: const EdgeInsets.all(16),
                    itemCount: _historyData.length,
                    itemBuilder: (context, index) {
                      final data = _historyData[index];
                      final record = data.record;
                      final roomName =
                          record['room_name'] as String? ?? 'Unknown Room';
                      final presentCount = data.present.length;
                      final absentCount = data.absent.length;

                      List<Widget> studentWidgets = [];
                      if (_filter == StudentFilter.all ||
                          _filter == StudentFilter.present) {
                        for (var s in data.present) {
                          studentWidgets.add(
                            _buildStudentRow(s, true, data.timestamp),
                          );
                        }
                      }
                      if (_filter == StudentFilter.all ||
                          _filter == StudentFilter.absent) {
                        for (var s in data.absent) {
                          studentWidgets.add(
                            _buildStudentRow(s, false, data.timestamp),
                          );
                        }
                      }

                      return Card(
                        margin: const EdgeInsets.only(bottom: 12),
                        elevation: 0,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(12),
                          side: BorderSide(color: Colors.grey.shade300),
                        ),
                        child: Theme(
                          data: Theme.of(
                            context,
                          ).copyWith(dividerColor: Colors.transparent),
                          child: ExpansionTile(
                            tilePadding: const EdgeInsets.symmetric(
                              horizontal: 20,
                              vertical: 8,
                            ),
                            title: Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Text(
                                  'Room $roomName',
                                  style: const TextStyle(
                                    fontSize: 18,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                                Text(
                                  '${data.timestamp.hour.toString().padLeft(2, '0')}:${data.timestamp.minute.toString().padLeft(2, '0')}',
                                  style: TextStyle(
                                    color: Colors.grey.shade600,
                                    fontWeight: FontWeight.w500,
                                    fontSize: 14,
                                  ),
                                ),
                              ],
                            ),
                            subtitle: Padding(
                              padding: const EdgeInsets.only(top: 8.0),
                              child: Row(
                                children: [
                                  Icon(
                                    Icons.check_circle,
                                    color: Colors.green.shade600,
                                    size: 16,
                                  ),
                                  const SizedBox(width: 4),
                                  Text(
                                    '$presentCount Present',
                                    style: TextStyle(
                                      color: Colors.grey.shade700,
                                      fontSize: 13,
                                    ),
                                  ),
                                  const SizedBox(width: 16),
                                  Icon(
                                    Icons.cancel,
                                    color: Colors.red.shade600,
                                    size: 16,
                                  ),
                                  const SizedBox(width: 4),
                                  Text(
                                    '$absentCount Absent',
                                    style: TextStyle(
                                      color: Colors.grey.shade700,
                                      fontSize: 13,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            trailing: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                IconButton(
                                  icon: Icon(
                                    Icons.edit,
                                    color: Theme.of(
                                      context,
                                    ).colorScheme.primary,
                                  ),
                                  onPressed: () => _openEditModal(data),
                                ),
                                const Icon(Icons.expand_more),
                              ],
                            ),
                            children: [
                              if (studentWidgets.isNotEmpty)
                                Padding(
                                  padding: const EdgeInsets.fromLTRB(
                                    20,
                                    0,
                                    20,
                                    20,
                                  ),
                                  child: Column(
                                    children: [
                                      const Divider(height: 1),
                                      const SizedBox(height: 12),
                                      ...studentWidgets,
                                    ],
                                  ),
                                ),
                            ],
                          ),
                        ),
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }

  void _showContactOptions(BuildContext context, Student student) {
    showModalBottomSheet(
      context: context,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (ctx) {
        return SafeArea(
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 16.0),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 24.0,
                    vertical: 8.0,
                  ),
                  child: Text(
                    'Contact ${student.name}',
                    style: const TextStyle(
                      fontSize: 18,
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                ),
                const Divider(),
                if (student.phoneNumber != null &&
                    student.phoneNumber!.isNotEmpty)
                  ListTile(
                    leading: const Icon(Icons.person, color: Colors.blue),
                    title: const Text('Student Phone'),
                    subtitle: Text(student.phoneNumber!),
                    onTap: () {
                      Navigator.pop(ctx);
                      _launchDialer(student.phoneNumber!);
                    },
                  ),
                if (student.fatherPhoneNumber != null &&
                    student.fatherPhoneNumber!.isNotEmpty)
                  ListTile(
                    leading: const Icon(
                      Icons.escalator_warning,
                      color: Colors.green,
                    ),
                    title: const Text('Father Phone'),
                    subtitle: Text(student.fatherPhoneNumber!),
                    onTap: () {
                      Navigator.pop(ctx);
                      _launchDialer(student.fatherPhoneNumber!);
                    },
                  ),
                if (student.motherPhoneNumber != null &&
                    student.motherPhoneNumber!.isNotEmpty)
                  ListTile(
                    leading: const Icon(
                      Icons.escalator_warning,
                      color: Colors.orange,
                    ),
                    title: const Text('Mother Phone'),
                    subtitle: Text(student.motherPhoneNumber!),
                    onTap: () {
                      Navigator.pop(ctx);
                      _launchDialer(student.motherPhoneNumber!);
                    },
                  ),
                if ((student.phoneNumber == null ||
                        student.phoneNumber!.isEmpty) &&
                    (student.fatherPhoneNumber == null ||
                        student.fatherPhoneNumber!.isEmpty) &&
                    (student.motherPhoneNumber == null ||
                        student.motherPhoneNumber!.isEmpty))
                  const Padding(
                    padding: EdgeInsets.all(24.0),
                    child: Text(
                      'No contact information available.',
                      style: TextStyle(color: Colors.grey),
                    ),
                  ),
              ],
            ),
          ),
        );
      },
    );
  }

  Future<void> _launchDialer(String number) async {
    final Uri url = Uri(scheme: 'tel', path: number);
    if (await canLaunchUrl(url)) {
      await launchUrl(url);
    } else {
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(const SnackBar(content: Text('Could not open dialer.')));
      }
    }
  }
}
