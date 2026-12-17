import 'package:flutter_test/flutter_test.dart';
import 'package:hostel_face_attendance/services/app_lock_service.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  group('AppLockService', () {
    setUp(() {
      SharedPreferences.setMockInitialValues({});
    });

    test('is disabled by default (optional)', () async {
      final service = AppLockService();
      expect(await service.isLockEnabled(), isFalse);
      expect(await service.hasAppPassword(), isFalse);
    });

    test('stores and verifies salted app password', () async {
      final service = AppLockService();
      await service.setAppPassword('1234');

      expect(await service.hasAppPassword(), isTrue);
      expect(await service.verifyAppPassword('1234'), isTrue);
      expect(await service.verifyAppPassword('wrong'), isFalse);
    });

    test('toggles lock and clears all settings on logout', () async {
      final service = AppLockService();
      await service.setAppPassword('abcd');
      await service.setLockEnabled(true);
      await service.setBiometricPreferred(false);

      expect(await service.isLockEnabled(), isTrue);
      expect(await service.isBiometricPreferred(), isFalse);

      await service.clearAppLock();

      expect(await service.isLockEnabled(), isFalse);
      expect(await service.hasAppPassword(), isFalse);
    });
  });
}
