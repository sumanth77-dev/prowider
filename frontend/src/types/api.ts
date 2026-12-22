export interface ApiResponse<T> {
  success: boolean;
  message: string;
  data: T;
  error?: {
    code: string;
    details?: Array<{ field: string; message: string }> | Record<string, unknown>;
  };
}

export interface ServiceItem {
  id: string;
  code: 'SERVICE_1' | 'SERVICE_2' | 'SERVICE_3';
  name: string;
  description: string;
  isActive: boolean;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: 'ADMIN' | 'EVALUATOR';
  isDemo?: boolean;
}

export interface AssignedProviderRef {
  id: string;
  code: string;
  name: string;
  assignmentType: 'MANDATORY' | 'ROTATION';
}

export interface CreateLeadResponse {
  id: string;
  referenceId: string;
  serviceId: string;
  serviceName: string;
  allocationStatus: 'ALLOCATED' | 'PENDING_ALLOCATION';
  pendingReason: string | null;
  assignedProviderCount: number;
  assignedProviders: AssignedProviderRef[];
  createdAt: string;
}

export interface RotationStateSummary {
  serviceId: string;
  serviceCode: string;
  serviceName: string;
  rotationCursor: number;
  lastAssignedProviderCodes: string[];
  updatedAt: string | null;
}

export interface DashboardSummary {
  totalEnquiries: number;
  totalAllocated: number;
  totalPending: number;
  activeProviders: number;
  failedNotifications: number;
  rotationStates: RotationStateSummary[];
}

export interface ProviderOverview {
  id: string;
  code: string;
  name: string;
  email: string;
  isActive: boolean;
  offeredServices: Array<{ id: string; code: string; name: string }>;
  monthlyQuotaLimit: number;
  remainingQuota: number;
  usedQuota: number;
  quotaUtilizationPercent: number;
  totalLeadsReceived: number;
  currentPeriodLeads: number;
  subscriptionStatus: 'ACTIVE' | 'INACTIVE' | 'EXPIRED' | 'PENDING_PAYMENT';
  currentSubscriptionPeriod: {
    start: string;
    end: string;
  };
}

export interface ProviderLeadItem {
  assignmentId: string;
  leadId: string;
  referenceId: string;
  customerName: string;
  mobileNumber: string;
  city: string;
  description: string;
  serviceId: string;
  serviceCode: string;
  serviceName: string;
  assignmentType: 'MANDATORY' | 'ROTATION';
  assignedAt: string;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PaginatedResponse<T> {
  items: T[];
  pagination: PaginationMeta;
}

export interface PendingLeadItem {
  id: string;
  referenceId: string;
  customerName: string;
  mobileNumber: string;
  city: string;
  description: string;
  serviceId: string;
  serviceCode: string;
  serviceName: string;
  allocationStatus: 'PENDING_ALLOCATION';
  pendingReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FailedNotificationItem {
  id: string;
  leadAssignmentId: string;
  leadId: string;
  leadReferenceId: string;
  providerId: string;
  providerCode: string;
  providerName: string;
  recipientEmail: string;
  subject: string;
  status: 'FAILED' | 'PENDING' | 'PROCESSING' | 'SENT';
  attemptCount: number;
  maxAttempts: number;
  lastError: string | null;
  nextRetryAt: string;
  simulateFailure: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TestGenerateLeadsResult {
  serviceCode: string;
  serviceName: string;
  totalOperations: number;
  successful: number;
  pending: number;
  duplicates: number;
  failed: number;
  executionTimeMs: number;
  results: Array<{
    index: number;
    outcome: 'ALLOCATED' | 'PENDING_ALLOCATION' | 'DUPLICATE' | 'FAILED';
    referenceId?: string;
    assignedProviders?: string[];
    reason?: string;
  }>;
}
