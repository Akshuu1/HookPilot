import { afterEach, describe, expect, it, vi } from 'vitest';
import { recomputeEventStatus } from '../services/delivery-status.service.js';
import { EventModel } from '../models/Event.js';
import { DeliveryModel } from '../models/Delivery.js';

vi.mock('../config/redis.js', () => ({
  getRedisClient: () => ({ status: 'end' }),
}));

describe('recomputeEventStatus', () => {
  afterEach(() => vi.restoreAllMocks());

  it('saves the attempt total across destinations even when the status is unchanged', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const event = { _id: 'e1', status: 'pending', attemptCount: 0, save };
    vi.spyOn(EventModel, 'findById').mockResolvedValue(event);
    vi.spyOn(DeliveryModel, 'find').mockResolvedValue([
      { status: 'delivered', attemptCount: 1 },
      { status: 'failed', attemptCount: 2 },
    ]);

    await recomputeEventStatus('e1', { endpointMode: 'forward' });

    expect(event.status).toBe('pending');
    expect(event.attemptCount).toBe(3);
    expect(save).toHaveBeenCalledOnce();
  });
});
