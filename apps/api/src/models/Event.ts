import { Schema, model, type Document, type Types } from 'mongoose';
import { EventStatuses, type EventStatus } from '@hookpilot/shared';

export interface IEvent extends Document {
  id: string;
  workspaceId: Types.ObjectId;
  endpointId: Types.ObjectId;
  receivedAt: Date;
  method: string;
  headers: Record<string, string>;
  rawBody: string;
  rawBodyBase64?: string | null;
  bodySize: number;
  contentType?: string | null;
  sourceIp: string;
  signatureValid: boolean;
  idempotencyKey?: string | null;
  status: EventStatus;
  attemptCount: number;
  replayCount: number;
  duplicateCount: number;
  lastDuplicateAt?: Date | null;
  duplicateLog: Array<{
    receivedAt: Date;
    reason: 'idempotency-key' | 'window';
    sourceIp: string;
  }>;
  searchIndex: string;
  lastAttemptAt?: Date | null;
  nextAttemptAt?: Date | null;
  expiresAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const eventSchema = new Schema<IEvent>(
  {
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: 'Workspace',
      required: true,
      index: true,
    },
    endpointId: {
      type: Schema.Types.ObjectId,
      ref: 'Endpoint',
      required: true,
      index: true,
    },
    receivedAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
    method: {
      type: String,
      required: true,
      uppercase: true,
    },
    // Mixed, not Map: header names may contain '.', which Mongoose Maps reject
    headers: {
      type: Schema.Types.Mixed,
      default: {},
    },
    // Not required: an empty body is a valid webhook
    // Set only when the payload is not valid UTF-8
    rawBodyBase64: {
      type: String,
    },
    rawBody: {
      type: String,
      default: '',
    },
    bodySize: {
      type: Number,
      required: true,
      min: 0,
    },
    contentType: {
      type: String,
      default: null,
    },
    sourceIp: {
      type: String,
      required: true,
    },
    signatureValid: {
      type: Boolean,
      required: true,
      default: true,
    },
    idempotencyKey: {
      type: String,
      default: undefined,
    },
    status: {
      type: String,
      enum: EventStatuses,
      default: 'pending',
      index: true,
    },
    attemptCount: {
      type: Number,
      default: 0,
    },
    replayCount: {
      type: Number,
      default: 0,
    },
    duplicateCount: {
      type: Number,
      default: 0,
    },
    lastDuplicateAt: {
      type: Date,
      default: null,
    },
    duplicateLog: {
      type: [
        {
          receivedAt: { type: Date, required: true },
          reason: { type: String, enum: ['idempotency-key', 'window'], required: true },
          sourceIp: { type: String, required: true },
        },
      ],
      default: [],
    },
    searchIndex: {
      type: String,
      default: '',
    },
    lastAttemptAt: {
      type: Date,
      default: null,
    },
    nextAttemptAt: {
      type: Date,
      default: null,
    },
    expiresAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

// Indexes defined in specification:
eventSchema.index({ endpointId: 1, receivedAt: 1 });
eventSchema.index({ endpointId: 1, receivedAt: -1, _id: -1 });
eventSchema.index({ workspaceId: 1, status: 1, receivedAt: -1 });
eventSchema.index(
  { endpointId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } },
);
eventSchema.index({ searchIndex: 'text', rawBody: 'text' });
eventSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const EventModel = model<IEvent>('Event', eventSchema);
