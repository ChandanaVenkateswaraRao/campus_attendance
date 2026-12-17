import 'dart:convert';
import 'dart:math';

import 'package:crypto/crypto.dart';
import 'package:flutter/foundation.dart';
import 'package:local_auth/local_auth.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Manages optional App Lock configuration, biometric prompts, and
/// salted app-password fallback for wardens.
class AppLockService {
  static const _enabledKey = 'app_lock_enabled';
  static const _biometricKey = 'app_lock_use_biometric';
  static const _passwordHashKey = 'app_lock_password_hash';
  static const _passwordSaltKey = 'app_lock_password_salt';

  final LocalAuthentication _localAuth;

  AppLockService({LocalAuthentication? localAuth})
      : _localAuth = localAuth ?? LocalAuthentication();

  Future<bool> isLockEnabled() async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getBool(_enabledKey) ?? false;
  }

  Future<void> setLockEnabled(bool enabled) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_enabledKey, enabled);
  }

  Future<bool> isBiometricPreferred() async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getBool(_biometricKey) ?? true;
  }

  Future<void> setBiometricPreferred(bool preferred) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_biometricKey, preferred);
  }

  Future<bool> hasAppPassword() async {
    final prefs = await SharedPreferences.getInstance();
    final hash = prefs.getString(_passwordHashKey);
    return hash != null && hash.isNotEmpty;
  }

  /// Returns true when the device supports biometrics and has at least one
  /// enrolled biometric (e.g., fingerprint or face).
  Future<bool> canUseBiometrics() async {
    try {
      final isSupported = await _localAuth.isDeviceSupported();
      final canCheck = await _localAuth.canCheckBiometrics;
      if (!isSupported || !canCheck) return false;
      final available = await _localAuth.getAvailableBiometrics();
      return available.isNotEmpty;
    } catch (e) {
      debugPrint('Biometric availability check failed: $e');
      return false;
    }
  }

  /// Saves a salted SHA-256 hash of the warden's app password.
  Future<void> setAppPassword(String password) async {
    final salt = _generateSalt();
    final hash = _hashPassword(password, salt);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_passwordSaltKey, salt);
    await prefs.setString(_passwordHashKey, hash);
  }

  Future<bool> verifyAppPassword(String password) async {
    final prefs = await SharedPreferences.getInstance();
    final salt = prefs.getString(_passwordSaltKey);
    final storedHash = prefs.getString(_passwordHashKey);
    if (salt == null || storedHash == null) return false;
    return _hashPassword(password, salt) == storedHash;
  }

  Future<bool> authenticateWithBiometrics({
    String reason = 'Verify your identity to unlock Hostel Attendance',
  }) async {
    try {
      final available = await canUseBiometrics();
      if (!available) return false;
      return await _localAuth.authenticate(
        localizedReason: reason,
        biometricOnly: true,
        persistAcrossBackgrounding: true,
      );
    } catch (e) {
      debugPrint('Biometric authentication failed: $e');
      return false;
    }
  }

  Future<void> clearAppLock() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_enabledKey);
    await prefs.remove(_biometricKey);
    await prefs.remove(_passwordHashKey);
    await prefs.remove(_passwordSaltKey);
  }

  String _generateSalt() {
    final random = Random.secure();
    final bytes = List<int>.generate(16, (_) => random.nextInt(256));
    return base64UrlEncode(bytes);
  }

  String _hashPassword(String password, String salt) {
    final bytes = utf8.encode('$salt:$password');
    return sha256.convert(bytes).toString();
  }
}
