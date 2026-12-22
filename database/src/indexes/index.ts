import {
  AdminUserModel,
  AllocationStateModel,
  EvaluationTokenModel,
  LeadAssignmentModel,
  LeadModel,
  MigrationModel,
  NotificationModel,
  PaymentEventModel,
  PaymentModel,
  ProviderModel,
  ServiceModel,
  SubscriptionModel,
} from '../models';

export async function ensureIndexes(): Promise<void> {
  await Promise.all([
    ServiceModel.syncIndexes(),
    ProviderModel.syncIndexes(),
    LeadModel.syncIndexes(),
    LeadAssignmentModel.syncIndexes(),
    AllocationStateModel.syncIndexes(),
    SubscriptionModel.syncIndexes(),
    PaymentModel.syncIndexes(),
    PaymentEventModel.syncIndexes(),
    NotificationModel.syncIndexes(),
    AdminUserModel.syncIndexes(),
    MigrationModel.syncIndexes(),
    EvaluationTokenModel.syncIndexes(),
  ]);
}
