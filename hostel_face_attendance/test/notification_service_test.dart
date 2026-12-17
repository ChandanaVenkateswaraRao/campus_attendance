import 'package:flutter_test/flutter_test.dart';
import 'package:hostel_face_attendance/services/notification_service.dart';
import 'package:timezone/data/latest_all.dart' as tz_data;

void main() {
  setUpAll(() {
    tz_data.initializeTimeZones();
  });

  group('NotificationService.nextScheduledInstance', () {
    test('schedules today at 8:30 PM when current time is before 8:30 PM', () {
      final now = DateTime(2026, 12, 17, 15, 0);
      final scheduled = NotificationService.nextScheduledInstance(now: now);
      final expectedUtc = DateTime(2026, 12, 17, 20, 30).toUtc();

      expect(scheduled.toUtc(), equals(expectedUtc));
    });

    test('schedules tomorrow at 8:30 PM when current time is after 8:30 PM', () {
      final now = DateTime(2026, 12, 17, 21, 0);
      final scheduled = NotificationService.nextScheduledInstance(now: now);
      final expectedUtc = DateTime(2026, 12, 18, 20, 30).toUtc();

      expect(scheduled.toUtc(), equals(expectedUtc));
    });
  });
}
