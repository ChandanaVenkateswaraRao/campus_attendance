import 'package:flutter/material.dart';
import '../services/app_lock_service.dart';

/// Full-screen lock gate that prompts for fingerprint/biometrics when available
/// and always supports unlocking with the warden's normal app password.
class AppLockScreen extends StatefulWidget {
  final VoidCallback onUnlocked;
  final AppLockService? appLockService;

  const AppLockScreen({
    super.key,
    required this.onUnlocked,
    this.appLockService,
  });

  @override
  State<AppLockScreen> createState() => _AppLockScreenState();
}

class _AppLockScreenState extends State<AppLockScreen> {
  late final AppLockService _lockService;
  final _passwordController = TextEditingController();
  bool _biometricAvailable = false;
  bool _isCheckingBiometric = false;
  bool _obscurePassword = true;
  String? _errorText;

  @override
  void initState() {
    super.initState();
    _lockService = widget.appLockService ?? AppLockService();
    _initLockOptions();
  }

  @override
  void dispose() {
    _passwordController.dispose();
    super.dispose();
  }

  Future<void> _initLockOptions() async {
    final canBiometric = await _lockService.canUseBiometrics();
    final preferBiometric = await _lockService.isBiometricPreferred();
    if (!mounted) return;
    setState(() {
      _biometricAvailable = canBiometric && preferBiometric;
    });

    if (_biometricAvailable) {
      await _promptBiometrics();
    }
  }

  Future<void> _promptBiometrics() async {
    if (_isCheckingBiometric) return;
    setState(() {
      _isCheckingBiometric = true;
      _errorText = null;
    });

    final ok = await _lockService.authenticateWithBiometrics();
    if (!mounted) return;

    setState(() {
      _isCheckingBiometric = false;
    });

    if (ok) {
      widget.onUnlocked();
    }
  }

  Future<void> _unlockWithPassword() async {
    final entered = _passwordController.text;
    if (entered.isEmpty) {
      setState(() => _errorText = 'Please enter your app password');
      return;
    }

    final ok = await _lockService.verifyAppPassword(entered);
    if (!mounted) return;

    if (ok) {
      _passwordController.clear();
      widget.onUnlocked();
    } else {
      setState(() => _errorText = 'Incorrect app password');
    }
  }

  @override
  Widget build(BuildContext context) {
    final primaryColor = Theme.of(context).colorScheme.primary;

    return PopScope(
      canPop: false,
      child: Scaffold(
        backgroundColor: Colors.grey.shade50,
        body: SafeArea(
          child: Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(24.0),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 400),
                child: Container(
                  padding: const EdgeInsets.all(24.0),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(16),
                    border: Border.all(color: Colors.grey.shade200),
                    boxShadow: [
                      BoxShadow(
                        color: Colors.black.withValues(alpha: 0.04),
                        blurRadius: 12,
                        offset: const Offset(0, 4),
                      ),
                    ],
                  ),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      CircleAvatar(
                        radius: 32,
                        backgroundColor: primaryColor.withValues(alpha: 0.1),
                        child: Icon(
                          Icons.lock_outline_rounded,
                          size: 32,
                          color: primaryColor,
                        ),
                      ),
                      const SizedBox(height: 16),
                      const Text(
                        'App Locked',
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          fontSize: 22,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        _biometricAvailable
                            ? 'Use your fingerprint or enter your app password to continue.'
                            : 'Enter your app password to continue.',
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          fontSize: 14,
                          color: Colors.grey.shade600,
                        ),
                      ),
                      const SizedBox(height: 24),
                      TextField(
                        controller: _passwordController,
                        obscureText: _obscurePassword,
                        onSubmitted: (_) => _unlockWithPassword(),
                        decoration: InputDecoration(
                          labelText: 'App Password',
                          errorText: _errorText,
                          prefixIcon: const Icon(Icons.password_rounded),
                          suffixIcon: IconButton(
                            icon: Icon(
                              _obscurePassword
                                  ? Icons.visibility_outlined
                                  : Icons.visibility_off_outlined,
                            ),
                            onPressed: () {
                              setState(() {
                                _obscurePassword = !_obscurePassword;
                              });
                            },
                          ),
                          border: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(12),
                          ),
                        ),
                      ),
                      const SizedBox(height: 16),
                      ElevatedButton(
                        onPressed: _unlockWithPassword,
                        style: ElevatedButton.styleFrom(
                          backgroundColor: primaryColor,
                          foregroundColor: Colors.white,
                          padding: const EdgeInsets.symmetric(vertical: 14),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(12),
                          ),
                        ),
                        child: const Text(
                          'Unlock',
                          style: TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                      ),
                      if (_biometricAvailable) ...[
                        const SizedBox(height: 12),
                        OutlinedButton.icon(
                          onPressed:
                              _isCheckingBiometric ? null : _promptBiometrics,
                          icon: const Icon(Icons.fingerprint_rounded),
                          label: Text(
                            _isCheckingBiometric
                                ? 'Waiting for fingerprint...'
                                : 'Use Fingerprint',
                          ),
                          style: OutlinedButton.styleFrom(
                            padding: const EdgeInsets.symmetric(vertical: 14),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(12),
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
