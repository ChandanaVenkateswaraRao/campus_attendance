import 'package:flutter/material.dart';
import 'package:isar/isar.dart';
import '../models/models.dart';
import 'face_capture_screen.dart';

class StudentListScreen extends StatefulWidget {
  final Isar isar;
  final Room room;

  const StudentListScreen({super.key, required this.isar, required this.room});

  @override
  State<StudentListScreen> createState() => _StudentListScreenState();
}

class _StudentListScreenState extends State<StudentListScreen> {
  List<Student> _students = [];

  @override
  void initState() {
    super.initState();
    _loadStudents();
  }

  Future<void> _loadStudents() async {
    final students = await widget.isar.students
        .filter()
        .room((q) => q.idEqualTo(widget.room.id))
        .findAll();

    for (var s in students) {
      await s.faceEmbeddings.load();
    }

    setState(() {
      _students = students;
    });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.grey.shade100,
      appBar: AppBar(
        title: Text('Room ${widget.room.name} Students'),
        backgroundColor: Colors.transparent,
        elevation: 0,
        centerTitle: true,
      ),
      body: _students.isEmpty
          ? Center(
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Icon(
                    Icons.group_off_outlined,
                    size: 64,
                    color: Colors.grey.shade400,
                  ),
                  const SizedBox(height: 16),
                  Text(
                    'No students in this room.\nAdd students from the Admin Dashboard.',
                    textAlign: TextAlign.center,
                    style: TextStyle(color: Colors.grey.shade600, fontSize: 16),
                  ),
                ],
              ),
            )
          : ListView.builder(
              padding: const EdgeInsets.all(16),
              itemCount: _students.length,
              itemBuilder: (context, index) {
                final student = _students[index];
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
                      backgroundColor: student.faceEmbeddings.isEmpty
                          ? Colors.orange.withOpacity(0.1)
                          : Colors.teal.withOpacity(0.1),
                      child: Icon(
                        student.faceEmbeddings.isEmpty
                            ? Icons.camera_alt
                            : Icons.person,
                        color: student.faceEmbeddings.isEmpty
                            ? Colors.orange
                            : Colors.teal,
                      ),
                    ),
                    title: Text(
                      student.name,
                      style: const TextStyle(
                        fontWeight: FontWeight.bold,
                        fontSize: 18,
                      ),
                    ),
                    subtitle: Text('ID: ${student.studentId}'),
                    trailing: const Icon(Icons.chevron_right_rounded),
                    onTap: () {
                      Navigator.push(
                        context,
                        MaterialPageRoute(
                          builder: (context) => FaceCaptureScreen(
                            isar: widget.isar,
                            student: student,
                          ),
                        ),
                      ).then((_) => _loadStudents());
                    },
                  ),
                );
              },
            ),
    );
  }
}
