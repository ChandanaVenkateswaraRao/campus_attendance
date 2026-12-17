import 'package:flutter/material.dart';
import '../services/app_lock_service.dart';

/// Optional App Lock settings screen where wardens can enable/disable App Lock,
/// toggle fingerprint/biometrics (when supported), or set/change their app password.
class AppLockSettingsScreen extends StatefulWidget {
  final AppLockService? appLockService;

  const AppLockSettingsScreen({super.key, this.appLockService});

  @override
  State<AppLockSettingsScreen> createState() => _AppLockSettingsScreenState();
}

class _AppLockSettingsScreenState extends State<AppLockSettingsScreen> {
  late final AppLockService _lockService;
  bool _isLoading = true;
  bool _isLockEnabled = false;
  bool _useBiometric = true;
  bool _biometricSupported = false;
  bool _hasPassword = false;

  @override
  void initState() {
    super.initState();
    _lockService = widget.appLockService ?? AppLockService();
    _loadState();
  }

  Future<void> _loadState() async {
    final enabled = await _lockService.isLockEnabled();
    final preferBio = await _lockService.isBiometricPreferred();
    final canBio = await _lockService.canUseBiometrics();
    final hasPwd = await _lockService.hasAppPassword();

    if (!mounted) return;
    setState(() {
      _isLockEnabled = enabled;
      _useBiometric = preferBio;
      _biometricSupported = canBio;
      _hasPassword = hasPwd;
      _isLoading = false;
    });
  }

  Future<bool> _showSetPasswordDialog({required String title}) async {
    final saved = await showDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (ctx) => _SetPasswordDialog(
        title: title,
        lockService: _lockService,
      ),
    );
    return saved == true;
  }

  Future<bool> _verifyIdentityBeforeChange() async {
    if (_biometricSupported && _useBiometric) {
      final bioOk = await _lockService.authenticateWithBiometrics(
        reason: 'Verify your identity to update App Lock settings',
      );
      if (bioOk) return true;
    }

    if (!mounted) return false;
    final verified = await showDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (ctx) => _VerifyPasswordDialog(lockService: _lockService),
    );
    return verified == true;
  }

  Future<void> _toggleAppLock(bool enable) async {
    if (enable) {
      if (!_hasPassword) {
        final created = await _showSetPasswordDialog(
          title: 'Create App Password',
        );
        if (!created) return;
      }
      await _lockService.setLockEnabled(true);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('App Lock enabled'),
            backgroundColor: Colors.green,
          ),
        );
      }
    } else {
      final verified = await _verifyIdentityBeforeChange();
      if (!verified) return;
      await _lockService.setLockEnabled(false);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('App Lock disabled')),
        );
      }
    }
    await _loadState();
  }

  Future<void> _toggleBiometric(bool value) async {
    if (value) {
      final ok = await _lockService.authenticateWithBiometrics(
        reason: 'Confirm your fingerprint to enable biometric unlock',
      );
      if (!ok) return;
    }
    await _lockService.setBiometricPreferred(value);
    await _loadState();
  }

  Future<void> _changePassword() async {
    if (_hasPassword) {
      final verified = await _verifyIdentityBeforeChange();
      if (!verified) return;
    }
    final updated = await _showSetPasswordDialog(
      title: _hasPassword ? 'Change App Password' : 'Create App Password',
    );
    if (updated && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('App password updated'),
          backgroundColor: Colors.green,
        ),
      );
      await _loadState();
    }
  }

  @override
  Widget build(BuildContext context) {
    final primaryColor = Theme.of(context).colorScheme.primary;
    final biometricActive = _biometricSupported && _useBiometric;

    return Scaffold(
      backgroundColor: Colors.grey.shade100,
      appBar: AppBar(
        title: const Text(
          'App Lock',
          style: TextStyle(fontWeight: FontWeight.bold),
        ),
        backgroundColor: primaryColor,
        foregroundColor: Colors.white,
        elevation: 0,
        centerTitle: true,
      ),
      body: _isLoading
          ? const Center(child: CircularProgressIndicator())
          : ListView(
              padding: const EdgeInsets.all(20),
              children: [
                // Status Banner Card
                Container(
                  padding: const EdgeInsets.all(20),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(16),
                    border: Border.all(color: Colors.grey.shade200),
                  ),
                  child: Row(
                    children: [
                      Container(
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: (_isLockEnabled ? Colors.green : Colors.grey)
                              .withValues(alpha: 0.12),
                          borderRadius: BorderRadius.circular(14),
                        ),
                        child: Icon(
                          _isLockEnabled
                              ? Icons.verified_user_rounded
                              : Icons.lock_open_rounded,
                          size: 30,
                          color: _isLockEnabled
                              ? Colors.green.shade700
                              : Colors.grey.shade600,
                        ),
                      ),
                      const SizedBox(width: 16),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                const Text(
                                  'Protection Status',
                                  style: TextStyle(
                                    fontSize: 16,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                                const SizedBox(width: 8),
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 8,
                                    vertical: 3,
                                  ),
                                  decoration: BoxDecoration(
                                    color: (_isLockEnabled
                                            ? Colors.green
                                            : Colors.grey)
                                        .withValues(alpha: 0.15),
                                    borderRadius: BorderRadius.circular(20),
                                  ),
                                  child: Text(
                                    _isLockEnabled ? 'ACTIVE' : 'OFF',
                                    style: TextStyle(
                                      fontSize: 11,
                                      fontWeight: FontWeight.bold,
                                      color: _isLockEnabled
                                          ? Colors.green.shade800
                                          : Colors.grey.shade700,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 4),
                            Text(
                              !_isLockEnabled
                                  ? 'App Lock is optional. Turn it on to protect attendance & leave records.'
                                  : biometricActive
                                      ? 'Protected with Fingerprint & App Password fallback.'
                                      : 'Protected with App Password.',
                              style: TextStyle(
                                fontSize: 13,
                                color: Colors.grey.shade600,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 16),

                // Master Toggle Card
                Container(
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(16),
                    border: Border.all(color: Colors.grey.shade200),
                  ),
                  child: SwitchListTile(
                    contentPadding: const EdgeInsets.symmetric(
                      horizontal: 20,
                      vertical: 6,
                    ),
                    secondary: Icon(Icons.security_rounded, color: primaryColor),
                    title: const Text(
                      'Enable App Lock',
                      style: TextStyle(fontWeight: FontWeight.bold),
                    ),
                    subtitle: const Text(
                      'Require unlock on app launch & resume',
                    ),
                    value: _isLockEnabled,
                    onChanged: _toggleAppLock,
                  ),
                ),
                const SizedBox(height: 16),

                // Unlock Methods Card
                Padding(
                  padding: const EdgeInsets.only(left: 4, bottom: 8),
                  child: Text(
                    'UNLOCK METHODS',
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.bold,
                      letterSpacing: 0.8,
                      color: Colors.grey.shade600,
                    ),
                  ),
                ),
                Container(
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(16),
                    border: Border.all(color: Colors.grey.shade200),
                  ),
                  child: Column(
                    children: [
                      SwitchListTile(
                        contentPadding: const EdgeInsets.symmetric(
                          horizontal: 20,
                          vertical: 6,
                        ),
                        secondary: Icon(
                          Icons.fingerprint_rounded,
                          color: _biometricSupported
                              ? primaryColor
                              : Colors.grey.shade400,
                        ),
                        title: const Text(
                          'Fingerprint / Biometrics',
                          style: TextStyle(fontWeight: FontWeight.w600),
                        ),
                        subtitle: Text(
                          _biometricSupported
                              ? 'Use device fingerprint with app password fallback'
                              : 'Not available on this device — app password will be used',
                          style: TextStyle(
                            fontSize: 13,
                            color: Colors.grey.shade600,
                          ),
                        ),
                        value: _biometricSupported && _useBiometric,
                        onChanged: (_isLockEnabled && _biometricSupported)
                            ? _toggleBiometric
                            : null,
                      ),
                      const Divider(height: 1, indent: 16, endIndent: 16),
                      ListTile(
                        contentPadding: const EdgeInsets.symmetric(
                          horizontal: 20,
                          vertical: 6,
                        ),
                        leading: Icon(Icons.password_rounded, color: primaryColor),
                        title: Text(
                          _hasPassword
                              ? 'Change App Password'
                              : 'Set App Password',
                          style: const TextStyle(fontWeight: FontWeight.w600),
                        ),
                        subtitle: Text(
                          _hasPassword
                              ? 'Update your fallback / primary app password'
                              : 'Create a password (min 4 characters)',
                          style: TextStyle(
                            fontSize: 13,
                            color: Colors.grey.shade600,
                          ),
                        ),
                        trailing: const Icon(Icons.chevron_right_rounded),
                        onTap: _changePassword,
                      ),
                    ],
                  ),
                ),
              ],
            ),
    );
  }
}

class _SetPasswordDialog extends StatefulWidget {
  final String title;
  final AppLockService lockService;

  const _SetPasswordDialog({
    required this.title,
    required this.lockService,
  });

  @override
  State<_SetPasswordDialog> createState() => _SetPasswordDialogState();
}

class _SetPasswordDialogState extends State<_SetPasswordDialog> {
  final _passController = TextEditingController();
  final _confirmController = TextEditingController();
  bool _obscurePass = true;
  bool _obscureConfirm = true;
  bool _isSaving = false;
  String? _error;

  @override
  void dispose() {
    _passController.dispose();
    _confirmController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final pwd = _passController.text;
    final confirm = _confirmController.text;

    if (pwd.length < 4) {
      setState(() => _error = 'Password must be at least 4 characters');
      return;
    }
    if (pwd != confirm) {
      setState(() => _error = 'Passwords do not match');
      return;
    }

    setState(() {
      _isSaving = true;
      _error = null;
    });

    await widget.lockService.setAppPassword(pwd);
    if (mounted) {
      Navigator.pop(context, true);
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      title: Text(
        widget.title,
        style: const TextStyle(fontWeight: FontWeight.bold),
      ),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          TextField(
            controller: _passController,
            obscureText: _obscurePass,
            autofocus: true,
            decoration: InputDecoration(
              labelText: 'App Password (min 4 characters)',
              prefixIcon: const Icon(Icons.lock_outline_rounded),
              suffixIcon: IconButton(
                icon: Icon(
                  _obscurePass
                      ? Icons.visibility_outlined
                      : Icons.visibility_off_outlined,
                ),
                onPressed: () => setState(() => _obscurePass = !_obscurePass),
              ),
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(12),
              ),
            ),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _confirmController,
            obscureText: _obscureConfirm,
            onSubmitted: (_) => _isSaving ? null : _submit(),
            decoration: InputDecoration(
              labelText: 'Confirm Password',
              errorText: _error,
              prefixIcon: const Icon(Icons.lock_reset_rounded),
              suffixIcon: IconButton(
                icon: Icon(
                  _obscureConfirm
                      ? Icons.visibility_outlined
                      : Icons.visibility_off_outlined,
                ),
                onPressed: () =>
                    setState(() => _obscureConfirm = !_obscureConfirm),
              ),
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(12),
              ),
            ),
          ),
        ],
      ),
      actions: [
        TextButton(
          onPressed: _isSaving ? null : () => Navigator.pop(context, false),
          child: const Text('Cancel'),
        ),
        ElevatedButton(
          onPressed: _isSaving ? null : _submit,
          child: _isSaving
              ? const SizedBox(
                  width: 16,
                  height: 16,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : const Text('Save'),
        ),
      ],
    );
  }
}

class _VerifyPasswordDialog extends StatefulWidget {
  final AppLockService lockService;

  const _VerifyPasswordDialog({required this.lockService});

  @override
  State<_VerifyPasswordDialog> createState() => _VerifyPasswordDialogState();
}

class _VerifyPasswordDialogState extends State<_VerifyPasswordDialog> {
  final _passController = TextEditingController();
  bool _obscure = true;
  bool _isVerifying = false;
  String? _error;

  @override
  void dispose() {
    _passController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    setState(() {
      _isVerifying = true;
      _error = null;
    });

    final ok = await widget.lockService.verifyAppPassword(_passController.text);
    if (!mounted) return;

    if (ok) {
      Navigator.pop(context, true);
    } else {
      setState(() {
        _isVerifying = false;
        _error = 'Incorrect password';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      title: const Text(
        'Verify App Password',
        style: TextStyle(fontWeight: FontWeight.bold),
      ),
      content: TextField(
        controller: _passController,
        obscureText: _obscure,
        autofocus: true,
        onSubmitted: (_) => _isVerifying ? null : _submit(),
        decoration: InputDecoration(
          labelText: 'Current App Password',
          errorText: _error,
          prefixIcon: const Icon(Icons.password_rounded),
          suffixIcon: IconButton(
            icon: Icon(
              _obscure
                  ? Icons.visibility_outlined
                  : Icons.visibility_off_outlined,
            ),
            onPressed: () => setState(() => _obscure = !_obscure),
          ),
          border: OutlineInputBorder(
            borderRadius: BorderRadius.circular(12),
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: _isVerifying ? null : () => Navigator.pop(context, false),
          child: const Text('Cancel'),
        ),
        ElevatedButton(
          onPressed: _isVerifying ? null : _submit,
          child: const Text('Verify'),
        ),
      ],
    );
  }
}
