import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { EventModel } from '../models/Event.js';

describe('worker Event model', () => {
  it('accepts an event without an idempotency key, as the API stores it', () => {
    const event = new EventModel({
      workspaceId: new Types.ObjectId(),
      endpointId: new Types.ObjectId(),
      method: 'POST',
      bodySize: 0,
      sourceIp: '127.0.0.1',
      idempotencyKey: null,
    });

    expect(event.validateSync()).toBeUndefined();
  });
});
