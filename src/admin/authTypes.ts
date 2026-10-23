// ── Auth Type Definitions ────────────────────────────────────────────

// Two roles supported: Admin (full permissions) and Viewer (read-only public access)
// Also supports legacy role strings for backward compatibility during transition.
export type AuthRole = "admin" | "viewer" | "super_admin" | "district_officer" | "data_entry"

export interface AuthConfig {
  TESTING_MODE: boolean          // In testing mode: OTP bypassed, direct login, simplified roles
  REQUIRE_OTP: boolean           // false in testing mode; true in production
  MAX_FAILED_ATTEMPTS: number    // 5 attempts before 15-min lockout
  LOCKOUT_DURATION_MINUTES: number
  INACTIVITY_TIMEOUT_MINUTES: number
  ENFORCE_SINGLE_VIEWER_PER_IP: boolean // 1 active viewer per public IP
}

export const AUTH_CONFIG: AuthConfig = {
  TESTING_MODE: true,
  REQUIRE_OTP: false,
  MAX_FAILED_ATTEMPTS: 5,
  LOCKOUT_DURATION_MINUTES: 15,
  INACTIVITY_TIMEOUT_MINUTES: 20,
  ENFORCE_SINGLE_VIEWER_PER_IP: true,
}

export interface AuthUser {
  id: string
  username: string
  email: string
  fullName: string
  role: AuthRole
  district?: string
  active: boolean
  locked: boolean
  lockedUntil?: string       // ISO timestamp
  failedAttempts: number
  passwordHash: string       // SHA-256 hashed
  mustChangePassword: boolean
  lastLogin?: string
  lastActivity?: string
  createdAt: string
  updatedAt: string
}

export interface AuthSession {
  userId: string
  token: string
  refreshToken: string
  expiresAt: string          // ISO timestamp — 30 min
  refreshExpiresAt: string   // ISO timestamp — 7 days
  createdAt: string
  lastActivity: string
  rememberMe: boolean
  ip: string
}

export interface AuthAuditEntry {
  id: string
  timestamp: string
  userId?: string
  username: string
  action: "LOGIN" | "LOGIN_FAILED" | "LOGOUT" | "PASSWORD_CHANGE" | "PASSWORD_RESET_REQUEST" | "PASSWORD_RESET" | "ROLE_CHANGE" | "ACCOUNT_LOCKED" | "ACCOUNT_UNLOCKED" | "OTP_SENT" | "OTP_VERIFIED" | "SESSION_EXPIRED" | "FORCE_LOGOUT" | "IP_LIMIT_BLOCKED" | "IP_LIMIT_TAKEOVER"
  ip: string
  details: string
  success: boolean
}

export interface OTPRecord {
  userId: string
  code: string
  expiresAt: string
  verified: boolean
  attempts: number
}

export interface PasswordStrength {
  score: number     // 0-4
  label: string
  color: string
  feedback: string[]
}

// Role permission definitions
export interface RolePermissions {
  canViewFPOs: boolean
  canEditFPOs: boolean
  canDeleteFPOs: boolean
  canVerifyFPOs: boolean
  canViewAPUs: boolean
  canEditAPUs: boolean
  canDeleteAPUs: boolean
  canVerifyAPUs: boolean
  canBulkUpload: boolean
  canExport: boolean
  canManageUsers: boolean
  canManageSettings: boolean
  canViewAuditLogs: boolean
  canViewOwnDistrictOnly: boolean
  requiresApproval: boolean
}

export const ROLE_LABELS: Record<string, string> = {
  admin: "Admin",
  super_admin: "Admin",
  viewer: "Viewer",
  district_officer: "District Officer",
  data_entry: "Data Entry",
}

export const ROLE_PERMISSIONS: Record<string, RolePermissions> = {
  // Admin role: Full access across all management tools, records, imports, settings, users
  admin: {
    canViewFPOs: true,
    canEditFPOs: true,
    canDeleteFPOs: true,
    canVerifyFPOs: true,
    canViewAPUs: true,
    canEditAPUs: true,
    canDeleteAPUs: true,
    canVerifyAPUs: true,
    canBulkUpload: true,
    canExport: true,
    canManageUsers: true,
    canManageSettings: true,
    canViewAuditLogs: true,
    canViewOwnDistrictOnly: false,
    requiresApproval: false,
  },
  super_admin: {
    canViewFPOs: true,
    canEditFPOs: true,
    canDeleteFPOs: true,
    canVerifyFPOs: true,
    canViewAPUs: true,
    canEditAPUs: true,
    canDeleteAPUs: true,
    canVerifyAPUs: true,
    canBulkUpload: true,
    canExport: true,
    canManageUsers: true,
    canManageSettings: true,
    canViewAuditLogs: true,
    canViewOwnDistrictOnly: false,
    requiresApproval: false,
  },
  // Viewer role: Direct public read-only access without login or account
  viewer: {
    canViewFPOs: true,
    canEditFPOs: false,
    canDeleteFPOs: false,
    canVerifyFPOs: false,
    canViewAPUs: true,
    canEditAPUs: false,
    canDeleteAPUs: false,
    canVerifyAPUs: false,
    canBulkUpload: false,
    canExport: false,
    canManageUsers: false,
    canManageSettings: false,
    canViewAuditLogs: false,
    canViewOwnDistrictOnly: false,
    requiresApproval: false,
  },
  district_officer: {
    canViewFPOs: true, canEditFPOs: true, canDeleteFPOs: false, canVerifyFPOs: false,
    canViewAPUs: true, canEditAPUs: true, canDeleteAPUs: false, canVerifyAPUs: false,
    canBulkUpload: false, canExport: true,
    canManageUsers: false, canManageSettings: false, canViewAuditLogs: false,
    canViewOwnDistrictOnly: true, requiresApproval: false,
  },
  data_entry: {
    canViewFPOs: true, canEditFPOs: true, canDeleteFPOs: false, canVerifyFPOs: false,
    canViewAPUs: true, canEditAPUs: true, canDeleteAPUs: false, canVerifyAPUs: false,
    canBulkUpload: false, canExport: false,
    canManageUsers: false, canManageSettings: false, canViewAuditLogs: false,
    canViewOwnDistrictOnly: false, requiresApproval: true,
  },
}
