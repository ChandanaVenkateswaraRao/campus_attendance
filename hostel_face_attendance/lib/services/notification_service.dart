import 'package:flutter/foundation.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:timezone/data/latest_all.dart' as tz_data;
import 'package:timezone/timezone.dart' as tz;

/// Schedules and manages the daily 8:30 PM attendance reminder notification
/// for hostel wardens.
class NotificationService {
  static const int attendanceReminderId = 830;
  static const String _enabledKey = 'attendance_reminder_enabled';
  static const String _channelId = 'attendance_reminders';
  static const String _channelName = 'Attendance Reminders';
  static const String _channelDescription =
      'Daily reminders to start taking hostel attendance';

  static final NotificationService _instance = NotificationService._internal();
  factory NotificationService() => _instance;
  NotificationService._internal();

  final FlutterLocalNotificationsPlugin _plugin =
      FlutterLocalNotificationsPlugin();
  bool _initialized = false;

  Future<void> init() async {
    if (_initialized) return;

    tz_data.initializeTimeZones();

    const androidSettings = AndroidInitializationSettings(
      '@mipmap/ic_launcher',
    );
    const darwinSettings = DarwinInitializationSettings(
      requestAlertPermission: true,
      requestBadgePermission: true,
      requestSoundPermission: true,
    );
    const settings = InitializationSettings(
      android: androidSettings,
      iOS: darwinSettings,
      macOS: darwinSettings,
    );

    await _plugin.initialize(settings);

    final androidPlugin = _plugin.resolvePlatformSpecificImplementation<
        AndroidFlutterLocalNotificationsPlugin>();
    if (androidPlugin != null) {
      await androidPlugin.requestNotificationsPermission();
      await androidPlugin.requestExactAlarmsPermission();
    }

    _initialized = true;
  }

  Future<bool> isReminderEnabled() async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getBool(_enabledKey) ?? true;
  }

  Future<void> setReminderEnabled(bool enabled) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_enabledKey, enabled);
    if (enabled) {
      await scheduleDailyAttendanceReminder();
    } else {
      await cancelAttendanceReminder();
    }
  }

  /// Computes the next local DateTime for [hour]:[minute] (default 20:30 / 8:30 PM)
  /// and converts it to a TZDateTime in UTC so it fires accurately in any timezone.
  static tz.TZDateTime nextScheduledInstance({
    int hour = 20,
    int minute = 30,
    DateTime? now,
  }) {
    final current = now ?? DateTime.now();
    var target = DateTime(
      current.year,
      current.month,
      current.day,
      hour,
      minute,
    );
    if (!target.isAfter(current)) {
      target = target.add(const Duration(days: 1));
    }
    return tz.TZDateTime.from(target, tz.UTC);
  }

  /// Schedules a daily notification at 8:30 PM reminding the warden to start
  /// taking attendance.
  Future<void> scheduleDailyAttendanceReminder({
    int hour = 20,
    int minute = 30,
  }) async {
    await init();
    if (!await isReminderEnabled()) return;

    const androidDetails = AndroidNotificationDetails(
      _channelId,
      _channelName,
      channelDescription: _channelDescription,
      importance: Importance.high,
      priority: Priority.high,
    );
    const darwinDetails = DarwinNotificationDetails();
    const details = NotificationDetails(
      android: androidDetails,
      iOS: darwinDetails,
      macOS: darwinDetails,
    );

    final scheduledDate = nextScheduledInstance(hour: hour, minute: minute);

    try {
      await _plugin.zonedSchedule(
        attendanceReminderId,
        'Start Taking Attendance',
        'It is 8:30 PM. Please start taking hostel room attendance.',
        scheduledDate,
        details,
        uiLocalNotificationDateInterpretation:
            UILocalNotificationDateInterpretation.absoluteTime,
        androidScheduleMode: AndroidScheduleMode.exactAllowWhileIdle,
        matchDateTimeComponents: DateTimeComponents.time,
      );
    } catch (e) {
      debugPrint('Exact alarm failed, falling back to inexact schedule: $e');
      await _plugin.zonedSchedule(
        attendanceReminderId,
        'Start Taking Attendance',
        'It is 8:30 PM. Please start taking hostel room attendance.',
        scheduledDate,
        details,
        uiLocalNotificationDateInterpretation:
            UILocalNotificationDateInterpretation.absoluteTime,
        androidScheduleMode: AndroidScheduleMode.inexactAllowWhileIdle,
        matchDateTimeComponents: DateTimeComponents.time,
      );
    }
  }

  Future<void> cancelAttendanceReminder() async {
    await init();
    await _plugin.cancel(attendanceReminderId);
  }
}
