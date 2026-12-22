import { NextFunction, Request, Response } from 'express';
import { createAndAllocateLead, listActiveServices } from '../services/leadService';
import { allocateLeadTransactionally } from '../services/allocationService';
import {
  getDashboardSummary,
  getPendingLeads,
  getProviderLeads,
  getProvidersOverview,
} from '../services/dashboardService';
import { sendSuccess } from '../utils/apiResponse';
import { ALLOCATION_STATUSES } from '@prowider/database';

export async function getServicesController(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const services = await listActiveServices();
    sendSuccess(
      res,
      200,
      'Services retrieved',
      services.map((s) => ({
        id: String(s._id),
        code: s.code,
        name: s.name,
        description: s.description ?? '',
        isActive: s.isActive,
      }))
    );
  } catch (err) {
    next(err);
  }
}

export async function createLeadController(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const result = await createAndAllocateLead(req.body);
    const message =
      result.allocationStatus === ALLOCATION_STATUSES.ALLOCATED
        ? 'Enquiry submitted and assigned to three service providers.'
        : 'Enquiry saved successfully and queued for allocation.';

    sendSuccess(res, 201, message, result);
  } catch (err) {
    next(err);
  }
}

export async function getDashboardSummaryController(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const summary = await getDashboardSummary();
    sendSuccess(res, 200, 'Dashboard summary retrieved', summary);
  } catch (err) {
    next(err);
  }
}

export async function getProvidersController(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { search, serviceId } = req.query as { search?: string; serviceId?: string };
    const providers = await getProvidersOverview({ search, serviceId });
    sendSuccess(res, 200, 'Providers retrieved', providers);
  } catch (err) {
    next(err);
  }
}

export async function getProviderLeadsController(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { id } = req.params as { id: string };
    const { page, limit, search, serviceId } = req.query as unknown as {
      page: number;
      limit: number;
      search?: string;
      serviceId?: string;
    };
    const data = await getProviderLeads(id, { page, limit, search, serviceId });
    sendSuccess(res, 200, 'Provider leads retrieved', data);
  } catch (err) {
    next(err);
  }
}

export async function getPendingLeadsController(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { page, limit } = req.query as unknown as { page: number; limit: number };
    const data = await getPendingLeads({ page, limit });
    sendSuccess(res, 200, 'Pending leads retrieved', data);
  } catch (err) {
    next(err);
  }
}

export async function retryLeadAllocationController(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { id } = req.params as { id: string };
    const outcome = await allocateLeadTransactionally(id);
    const message =
      outcome.allocationStatus === ALLOCATION_STATUSES.ALLOCATED
        ? outcome.alreadyAllocated
          ? 'Lead was already allocated.'
          : 'Pending lead successfully allocated.'
        : `Lead remains pending (${outcome.pendingReason}).`;

    sendSuccess(res, 200, message, outcome);
  } catch (err) {
    next(err);
  }
}
