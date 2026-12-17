import 'package:flutter/material.dart';
import 'package:camera/camera.dart';
import 'package:isar/isar.dart';
import 'dart:ui';
import 'dart:async';
import '../services/camera_service.dart';
import '../services/object_tracker.dart';
import '../models/models.dart';
import '../services/ml_isolate_worker.dart';
import '../services/sync_service.dart';
import 'face_painter.dart';
import 'widgets/camera_zoom_control.dart';
import 'dart:math' as math;

class GlobalAttendanceScreen extends StatefulWidget {
  final Isar isar;

  const GlobalAttendanceScreen({super.key, required this.isar});

  @override
  State<GlobalAttendanceScreen> createState() => _GlobalAttendanceScreenState();
}

class _GlobalAttendanceScreenState extends State<GlobalAttendanceScreen> {
  final CameraService _cameraService = CameraService();
  final ObjectTracker _tracker = ObjectTracker();
  final MlWorker _mlWorker = MlWorker();

  bool _isInitializing = true;
  List<FaceWithEmbedding> _faces = [];
  Map<Rect, String> _recognizedNames = {};
  Size? _imageSize;
  List<Student> _expectedStudents = [];
  final Map<int, bool> _attendanceStatus =
      {}; // maps student.id to present boolean
  final Map<int, List<FaceEmbedding>> _studentEmbeddings = {};
  final Map<int, double> _studentMaxSimilarity = {};
  double _zoomLevel = 1.0;
  
  Student? _lastRecognizedStudent;
  Timer? _toastTimer;
  @override
  void initState() {
    super.initState();
    _loadAllData();
  }

  Future<void> _loadAllData() async {
    // Fetch all students globally
    _expectedStudents = await widget.isar.students.where().findAll();

    for (var student in _expectedStudents) {
      await student.room.load();
      _attendanceStatus[student.id] = false;
      // Fetch embeddings for student
      final embeddings = await widget.isar.faceEmbeddings
          .filter()
          .student((q) => q.idEqualTo(student.id))
          .findAll();
      _studentEmbeddings[student.id] = embeddings;
    }

    await _initCamera();
  }

  void _processFrame(CameraImage image) async {
    final faces = await _mlWorker.processImage(
      image,
      _cameraService.sensorOrientation,
    );

    Map<Rect, String> newRecognizedNames = {};

    if (faces.isNotEmpty && _expectedStudents.isNotEmpty) {
      for (var face in faces) {
        if (face.embedding != null && face.embedding!.isNotEmpty) {
          // Find matching student
          for (var student in _expectedStudents) {
            final savedEmbeddings = _studentEmbeddings[student.id] ?? [];
            for (var saved in savedEmbeddings) {
              if (saved.vector.length != face.embedding!.length) continue;

              double similarity = _cosineSimilarity(
                face.embedding!,
                saved.vector,
              );

              if (similarity > 0.80) {
                // Threshold
                newRecognizedNames[face.face.boundingBox] = student.name;
              }

              // Update UI max similarity
              if (mounted) {
                setState(() {
                  final currentMax = _studentMaxSimilarity[student.id] ?? 0.0;
                  if (similarity > currentMax) {
                    _studentMaxSimilarity[student.id] = similarity;
                  }
                  if (similarity > 0.85) {
                    // Threshold
                    if (_attendanceStatus[student.id] != true) {
                      _attendanceStatus[student.id] = true;
                      _lastRecognizedStudent = student;
                      _toastTimer?.cancel();
                      _toastTimer = Timer(const Duration(seconds: 3), () {
                        if (mounted) {
                          setState(() {
                            _lastRecognizedStudent = null;
                          });
                        }
                      });
                      _autoSaveStudent(student);
                    }
                  }
                });
              }
            }
          }
        }
      }

      if (mounted) {
        setState(() {
          _faces = faces;
          _recognizedNames = newRecognizedNames;
          _imageSize = Size(image.width.toDouble(), image.height.toDouble());
        });
      }
    } else {
      if (mounted) {
        setState(() {
          _faces = [];
          _recognizedNames = {};
        });
      }
    }
  }

  Future<void> _initCamera() async {
    await _mlWorker.init();
    await _cameraService.initialize();
    if (mounted) {
      setState(() {
        _isInitializing = false;
      });
      _cameraService.startImageStream(_processFrame);
    }
  }


  Future<void> _autoSaveStudent(Student student) async {
    final roomId = student.room.value?.id;
    if (roomId == null) return;

    final today = DateTime.now();
    final startOfDay = DateTime(today.year, today.month, today.day);
    final endOfDay = DateTime(today.year, today.month, today.day, 23, 59, 59, 999);

    await widget.isar.writeTxn(() async {
      final room = await widget.isar.rooms.get(roomId);
      if (room == null) return;

      var record = await widget.isar.attendanceRecords
          .filter()
          .room((q) => q.idEqualTo(roomId))
          .timestampBetween(startOfDay, endOfDay)
          .findFirst();

      if (record == null) {
        record = AttendanceRecord();
        record.timestamp = DateTime.now();
        record.room.value = room;
      } else {
        await record.presentStudents.load();
      }

      if (!record.presentStudents.any((s) => s.id == student.id)) {
        record.isSynced = false;
        await widget.isar.attendanceRecords.put(record);
        await record.room.save();

        record.presentStudents.add(student);
        await record.presentStudents.save();
      }
    });

    try {
      await SyncService(widget.isar).syncPendingRecords();
    } catch (_) {}
  }

  double _cosineSimilarity(List<double> v1, List<double> v2) {
    if (v1.length != v2.length) return 0.0;
    double dotProduct = 0.0, normA = 0.0, normB = 0.0;
    for (int i = 0; i < v1.length; i++) {
      dotProduct += v1[i] * v2[i];
      normA += v1[i] * v1[i];
      normB += v2[i] * v2[i];
    }
    if (normA == 0.0 || normB == 0.0) return 0.0;
    return dotProduct / (math.sqrt(normA) * math.sqrt(normB));
  }

  void dispose() {
    _cameraService.stopImageStream();
    _mlWorker.stop();
    _cameraService.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (_isInitializing || _cameraService.controller == null) {
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    }

    return Scaffold(
      extendBodyBehindAppBar: true,
      appBar: AppBar(
        title: const Text(
          'Global Scan',
          style: TextStyle(
            fontWeight: FontWeight.bold,
            color: Colors.white,
          ),
        ),
        backgroundColor: Colors.black.withOpacity(0.3),
        elevation: 0,
        centerTitle: true,
        iconTheme: const IconThemeData(color: Colors.white),
        actions: [
          IconButton(
            icon: const Icon(Icons.flip_camera_ios, color: Colors.white),
            onPressed: () async {
              setState(() => _isInitializing = true);
              await _cameraService.switchCamera(_processFrame);
              if (mounted) setState(() => _isInitializing = false);
            },
          ),
        ],
      ),
      body: Stack(
        children: [
          // The camera feed and bounding boxes
          SizedBox.expand(
            child: FittedBox(
              fit: BoxFit.cover,
              child: SizedBox(
                width:
                    _cameraService.controller!.value.previewSize?.height ??
                    1080,
                height:
                    _cameraService.controller!.value.previewSize?.width ?? 1920,
                child: Stack(
                  children: [
                    SizedBox.expand(
                      child: CameraPreview(_cameraService.controller!),
                    ),
                    if (_faces.isNotEmpty && _imageSize != null)
                      SizedBox.expand(
                        child: CustomPaint(
                          painter: FacePainter(
                            faces: _faces.map((e) => e.face).toList(),
                            recognizedNames: _recognizedNames,
                            imageSize: _imageSize!,
                            isFrontCamera: _cameraService.isFrontCamera,
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            ),
          ),

          // Camera Switch and Flashlight Buttons
          Positioned(
            top:
                AppBar().preferredSize.height +
                MediaQuery.of(context).padding.top +
                10,
            right: 16,
            child: Column(
              children: [
                Container(
                  decoration: BoxDecoration(
                    color: Colors.black.withOpacity(0.5),
                    shape: BoxShape.circle,
                  ),
                  child: IconButton(
                    icon: const Icon(
                      Icons.cameraswitch,
                      color: Colors.white,
                      size: 28,
                    ),
                    onPressed: () async {
                      await _cameraService.switchCamera(_processFrame);
                      setState(() {});
                    },
                  ),
                ),
              ],
            ),
          ),

          // Zoom Bar
          Positioned(
            bottom: 100,
            left: 0,
            right: 0,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 40.0),
              child: CameraZoomControl(
                currentZoom: _zoomLevel,
                minZoom: 1.0,
                maxZoom: 5.0,
                onZoomChanged: (newZoom) {
                  setState(() => _zoomLevel = newZoom);
                  _cameraService.setZoom(newZoom);
                },
              ),
            ),
          ),

          // Toast Notification
          if (_lastRecognizedStudent != null)
            Positioned(
              top: AppBar().preferredSize.height + MediaQuery.of(context).padding.top + 20,
              left: 20,
              right: 20,
              child: Card(
                color: Colors.green.shade600,
                elevation: 8,
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
                  child: Row(
                    children: [
                      const Icon(Icons.check_circle, color: Colors.white, size: 32),
                      const SizedBox(width: 16),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Text('Recognized!', style: TextStyle(color: Colors.white70, fontSize: 12)),
                            Text(
                              _lastRecognizedStudent!.name,
                              style: const TextStyle(color: Colors.white, fontSize: 18, fontWeight: FontWeight.bold),
                            ),
                            Text(
                              'Reg: ${_lastRecognizedStudent!.studentId} | Room: ${_lastRecognizedStudent!.room.value?.name ?? "None"}',
                              style: const TextStyle(color: Colors.white, fontSize: 14),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}




