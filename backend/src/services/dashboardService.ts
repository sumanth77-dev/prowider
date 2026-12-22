import {
  ALLOCATION_STATUSES,
  AllocationStateModel,
  LeadAssignmentModel,
  LeadModel,
  NOTIFICATION_STATUSES,
  NotificationModel,
  ProviderModel,
  ServiceModel,
  Types,
} from '@prowider/database';
import { AppError } from '../utils/errors';

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function getDashboardSummary(options: { demoOnly?: boolean } = {}) {
  const leadMatch = options.demoOnly ? [{ $match: { isDemo: true } }] : [];
  const demoLeadIds = options.demoOnly
    ? await LeadModel.find({ isDemo: true }).distinct('_id')
    : null;
  const failedNotifFilter = demoLeadIds
    ? { status: NOTIFICATION_STATUSES.FAILED, leadId: { $in: demoLeadIds } }
    : { status: NOTIFICATION_STATUSES.FAILED };

  const [leadCounts, activeProvidersCount, failedNotificationsCount, services, states] =
    await Promise.all([
      LeadModel.aggregate<{ _id: string; count: number }>([
        ...leadMatch,
        { $group: { _id: '$allocationStatus', count: { $sum: 1 } } },
      ]),
      ProviderModel.countDocuments({ isActive: true }),
      NotificationModel.countDocuments(failedNotifFilter),
      ServiceModel.find({ isActive: true }).select('_id code name').sort({ code: 1 }).lean(),
      AllocationStateModel.find().select('serviceId rotationCursor lastAssignedProviderCodes updatedAt').lean(),
    ]);

  let totalAllocated = 0;
  let totalPending = 0;
  for (const row of leadCounts) {
    if (row._id === ALLOCATION_STATUSES.ALLOCATED) {
      totalAllocated = row.count;
    } else if (row._id === ALLOCATION_STATUSES.PENDING_ALLOCATION) {
      totalPending = row.count;
    }
  }

  const stateByServiceId = new Map(states.map((s) => [String(s.serviceId), s]));

  return {
    totalEnquiries: totalAllocated + totalPending,
    totalAllocated,
    totalPending,
    activeProviders: activeProvidersCount,
    failedNotifications: failedNotificationsCount,
    rotationStates: services.map((service) => {
      const state = stateByServiceId.get(String(service._id));
      return {
        serviceId: String(service._id),
        serviceCode: service.code,
        serviceName: service.name,
        rotationCursor: state?.rotationCursor ?? 0,
        lastAssignedProviderCodes: state?.lastAssignedProviderCodes ?? [],
        updatedAt: state?.updatedAt ?? null,
      };
    }),
  };
}

export async function getProvidersOverview(filters: {
  search?: string;
  serviceId?: string;
  demoOnly?: boolean;
}) {
  const providerQuery: Record<string, unknown> = {};

  if (filters.serviceId) {
    providerQuery.offeredServices = new Types.ObjectId(filters.serviceId);
  }

  if (filters.search && filters.search.trim().length > 0) {
    const regex = new RegExp(escapeRegex(filters.search.trim()), 'i');
    providerQuery.$or = [{ name: regex }, { code: regex }, { email: regex }];
  }

  const providers = await ProviderModel.find(providerQuery)
    .populate<{ offeredServices: Array<{ _id: Types.ObjectId; code: string; name: string }> }>(
      'offeredServices',
      '_id code name'
    )
    .sort({ code: 1 })
    .lean();

  if (providers.length === 0) {
    return [];
  }

  const providerIds = providers.map((p) => p._id);

  // Single aggregation to avoid N+1 queries for lifetime and current-period counts
  const lifetimeCounts = await LeadAssignmentModel.aggregate<{
    _id: Types.ObjectId;
    count: number;
  }>([
    { $match: { providerId: { $in: providerIds } } },
    ...(filters.demoOnly
      ? [
          {
            $lookup: {
              from: 'leads',
              localField: 'leadId',
              foreignField: '_id',
              as: 'lead',
            },
          },
          { $unwind: '$lead' },
          { $match: { 'lead.isDemo': true } },
        ]
      : []),
    { $group: { _id: '$providerId', count: { $sum: 1 } } },
  ]);

  const lifetimeByProvider = new Map(
    lifetimeCounts.map((row) => [String(row._id), row.count])
  );

  // Current period lead counts computed accurately via facet/match per provider period
  const periodFacetBranches = providers.map((provider) => ({
    providerId: provider._id,
    start: provider.currentSubscriptionPeriod.start,
    end: provider.currentSubscriptionPeriod.end,
  }));

  const periodMatchOr = periodFacetBranches.map((p) => ({
    providerId: p.providerId,
    assignedAt: { $gte: p.start, $lte: p.end },
  }));

  const currentPeriodCounts = await LeadAssignmentModel.aggregate<{
    _id: Types.ObjectId;
    count: number;
  }>([
    { $match: { $or: periodMatchOr } },
    ...(filters.demoOnly
      ? [
          {
            $lookup: {
              from: 'leads',
              localField: 'leadId',
              foreignField: '_id',
              as: 'lead',
            },
          },
          { $unwind: '$lead' },
          { $match: { 'lead.isDemo': true } },
        ]
      : []),
    { $group: { _id: '$providerId', count: { $sum: 1 } } },
  ]);

  const periodCountByProvider = new Map(
    currentPeriodCounts.map((row) => [String(row._id), row.count])
  );

  return providers.map((provider) => {
    const idStr = String(provider._id);
    const totalLeadsReceived = lifetimeByProvider.get(idStr) ?? 0;
    const currentPeriodLeads = periodCountByProvider.get(idStr) ?? 0;
    const usedQuota = Math.max(0, provider.monthlyQuotaLimit - provider.remainingQuota);
    const quotaUtilizationPercent =
      provider.monthlyQuotaLimit > 0
        ? Math.min(100, Math.round((usedQuota / provider.monthlyQuotaLimit) * 100))
        : 100;

    return {
      id: idStr,
      code: provider.code,
      name: provider.name,
      email: provider.email,
      isActive: provider.isActive,
      offeredServices: provider.offeredServices.map((s) => ({
        id: String(s._id),
        code: s.code,
        name: s.name,
      })),
      monthlyQuotaLimit: provider.monthlyQuotaLimit,
      remainingQuota: provider.remainingQuota,
      usedQuota,
      quotaUtilizationPercent,
      totalLeadsReceived,
      currentPeriodLeads,
      subscriptionStatus: provider.subscriptionStatus,
      currentSubscriptionPeriod: provider.currentSubscriptionPeriod,
    };
  });
}

export async function getProviderLeads(
  providerId: string,
  options: {
    page: number;
    limit: number;
    search?: string;
    serviceId?: string;
    demoOnly?: boolean;
  }
) {
  const providerExists = await ProviderModel.exists({ _id: providerId });
  if (!providerExists) {
    throw new AppError(404, 'PROVIDER_NOT_FOUND', 'Provider not found');
  }

  const page = Math.max(1, options.page);
  const limit = Math.min(50, Math.max(1, options.limit));
  const skip = (page - 1) * limit;

  const matchStage: Record<string, unknown> = {
    providerId: new Types.ObjectId(providerId),
  };

  if (options.serviceId) {
    matchStage.serviceId = new Types.ObjectId(options.serviceId);
  }

  const pipeline: any[] = [
    { $match: matchStage },
    {
      $lookup: {
        from: 'leads',
        localField: 'leadId',
        foreignField: '_id',
        as: 'lead',
      },
    },
    { $unwind: '$lead' },
    ...(options.demoOnly ? [{ $match: { 'lead.isDemo': true } }] : []),
    {
      $lookup: {
        from: 'services',
        localField: 'serviceId',
        foreignField: '_id',
        as: 'service',
      },
    },
    { $unwind: '$service' },
  ];

  if (options.search && options.search.trim().length > 0) {
    const regex = new RegExp(escapeRegex(options.search.trim()), 'i');
    pipeline.push({
      $match: {
        $or: [
          { 'lead.customerName': regex },
          { 'lead.normalizedMobile': regex },
          { 'lead.city': regex },
          { 'lead.referenceId': regex },
          { 'lead.description': regex },
        ],
      },
    });
  }

  pipeline.push(
    { $sort: { assignedAt: -1 } },
    {
      $facet: {
        items: [
          { $skip: skip },
          { $limit: limit },
          {
            $project: {
              _id: 1,
              assignmentType: 1,
              assignedAt: 1,
              leadId: '$lead._id',
              referenceId: '$lead.referenceId',
              customerName: '$lead.customerName',
              mobileNumber: '$lead.normalizedMobile',
              city: '$lead.city',
              description: '$lead.description',
              serviceId: '$service._id',
              serviceCode: '$service.code',
              serviceName: '$service.name',
            },
          },
        ],
        totalCount: [{ $count: 'count' }],
      },
    }
  );

  const [result] = await LeadAssignmentModel.aggregate(pipeline);
  const items = (result?.items ?? []).map((item: any) => ({
    assignmentId: String(item._id),
    leadId: String(item.leadId),
    referenceId: item.referenceId,
    customerName: item.customerName,
    mobileNumber: item.mobileNumber,
    city: item.city,
    description: item.description,
    serviceId: String(item.serviceId),
    serviceCode: item.serviceCode,
    serviceName: item.serviceName,
    assignmentType: item.assignmentType,
    assignedAt: item.assignedAt,
  }));

  const total = result?.totalCount?.[0]?.count ?? 0;

  return {
    items,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function getPendingLeads(options: {
  page: number;
  limit: number;
  demoOnly?: boolean;
}) {
  const page = Math.max(1, options.page);
  const limit = Math.min(50, Math.max(1, options.limit));
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = {
    allocationStatus: ALLOCATION_STATUSES.PENDING_ALLOCATION,
    ...(options.demoOnly ? { isDemo: true } : {}),
  };

  const [items, total] = await Promise.all([
    LeadModel.find(filter)
      .populate<{ serviceId: { _id: Types.ObjectId; code: string; name: string } }>(
        'serviceId',
        '_id code name'
      )
      .select('_id referenceId customerName normalizedMobile city description serviceId allocationStatus pendingReason createdAt updatedAt')
      .sort({ createdAt: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    LeadModel.countDocuments(filter),
  ]);

  return {
    items: items.map((lead) => ({
      id: String(lead._id),
      referenceId: lead.referenceId,
      customerName: lead.customerName,
      mobileNumber: lead.normalizedMobile,
      city: lead.city,
      description: lead.description,
      serviceId: String(lead.serviceId._id),
      serviceCode: lead.serviceId.code,
      serviceName: lead.serviceId.name,
      allocationStatus: lead.allocationStatus,
      pendingReason: lead.pendingReason,
      createdAt: lead.createdAt,
      updatedAt: lead.updatedAt,
    })),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}
