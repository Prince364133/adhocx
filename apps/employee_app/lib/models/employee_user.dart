/// Represents an authenticated corporate employee commuter.
class EmployeeUser {
  final String id;
  final String employeeId;
  final String fullName;
  final String organization;
  final String office;
  final String email;
  final String phone;
  final bool? isTransportEligible;
  final bool mustChangePassword;
  final String? profilePhotoUrl;
  final DateTime? createdAt;

  const EmployeeUser({
    required this.id,
    required this.employeeId,
    required this.fullName,
    required this.organization,
    required this.office,
    required this.email,
    required this.phone,
    this.isTransportEligible,
    this.mustChangePassword = false,
    this.profilePhotoUrl,
    this.createdAt,
  });

  factory EmployeeUser.fromJson(Map<String, dynamic> json) {
    return EmployeeUser(
      id: json['id'] as String? ?? '',
      employeeId: json['employeeId'] as String? ?? '',
      fullName: json['fullName'] as String? ?? '',
      organization: json['organization'] as String? ?? '',
      office: json['office'] as String? ?? '',
      email: json['email'] as String? ?? '',
      phone: json['phone'] as String? ?? '',
      isTransportEligible: json['isTransportEligible'] as bool?,
      mustChangePassword: json['mustChangePassword'] as bool? ?? false,
      profilePhotoUrl: json['profilePhotoUrl'] as String?,
      createdAt: json['createdAt'] == null
          ? null
          : DateTime.tryParse(json['createdAt'].toString()),
    );
  }

  Map<String, dynamic> toJson() {
    return {
      'id': id,
      'employeeId': employeeId,
      'fullName': fullName,
      'organization': organization,
      'office': office,
      'email': email,
      'phone': phone,
      if (isTransportEligible != null)
        'isTransportEligible': isTransportEligible,
      'mustChangePassword': mustChangePassword,
      'profilePhotoUrl': profilePhotoUrl,
      if (createdAt != null) 'createdAt': createdAt!.toIso8601String(),
    };
  }

  EmployeeUser copyWith({
    String? id,
    String? employeeId,
    String? fullName,
    String? organization,
    String? office,
    String? email,
    String? phone,
    bool? isTransportEligible,
    bool? mustChangePassword,
    String? profilePhotoUrl,
    DateTime? createdAt,
  }) {
    return EmployeeUser(
      id: id ?? this.id,
      employeeId: employeeId ?? this.employeeId,
      fullName: fullName ?? this.fullName,
      organization: organization ?? this.organization,
      office: office ?? this.office,
      email: email ?? this.email,
      phone: phone ?? this.phone,
      isTransportEligible: isTransportEligible ?? this.isTransportEligible,
      mustChangePassword: mustChangePassword ?? this.mustChangePassword,
      profilePhotoUrl: profilePhotoUrl ?? this.profilePhotoUrl,
      createdAt: createdAt ?? this.createdAt,
    );
  }
}
