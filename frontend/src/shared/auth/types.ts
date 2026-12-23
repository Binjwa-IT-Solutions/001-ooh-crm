export const ROLE_LABELS: Record<string, string> = {
  admin: 'Administrator',
  manager: 'General Manager',
  sales_manager: 'Sales Manager',
  sales_team_lead: 'Team Lead',
  ops_manager: 'Operations Manager',
  marketing_manager: 'Marketing Manager',
  sales_agent: 'Sales Executive',
  senior_sales_executive: 'Senior Sales Executive',
  ops: 'Operations Executive',
  marketing_executive: 'Marketing Executive',
  finance: 'Finance',
  hr: 'HR',
  employee: 'Employee',
};

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: string;
  status: 'Active' | 'Inactive';
  permissions: string[];
  lastLoginAt: string | null;
  phone?: string;
  designation?: string;
  gender?: 'Male' | 'Female' | null;
  isProfileComplete?: boolean;
  /** Show the skippable "complete your profile" prompt. */
  needsSelfProfile?: boolean;
  employeeId?: string | null;
}

/** Returned by POST /api/auth/login — step 1 of the two-step sign-in. */
export interface LoginChallenge {
  challengeId: string;
  email: string;
  expiresAt: string;
  method: 'email' | 'totp';
  emailFallbackRequiresEnrollment?: boolean;
  delivery?: 'console' | 'email';
  resendAvailableInSeconds: number;
  /** Development only. The backend omits this when NODE_ENV=production. */
  devOtp?: string;
}

export interface LoginChallengeResponse {
  message: string;
  devMode: boolean;
  challenge: LoginChallenge;
}

export interface LoginLocation {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
}

export interface AdminApprovalRequiredResponse {
  message: string;
  requiresAdminApproval: true;
  approvalRequestId: string;
  pollToken: string;
  expiresAt: string;
}

/** AuthSessionResponse only when the backend runs with MFA_DISABLED (development). */
export type LoginStartResponse =
  | LoginChallengeResponse
  | AdminApprovalRequiredResponse
  | AuthSessionResponse;

export interface LoginApprovalStatusResponse {
  status: 'pending' | 'approved' | 'denied' | 'expired';
  expiresAt?: string;
  challenge?: LoginChallenge;
}

export interface MfaEnrollmentRequiredResponse {
  message: string;
  requiresMfaEnrollment: true;
  enrollmentToken: string;
  email: string;
  secret: string;
  otpauthUrl: string;
}

export type LoginVerificationResponse = AuthSessionResponse | MfaEnrollmentRequiredResponse;

export interface AuthSessionResponse {
  message: string;
  user: AuthUser;
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresIn: string;
}
