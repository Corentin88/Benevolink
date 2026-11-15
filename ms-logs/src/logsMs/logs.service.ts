import { Model } from 'mongoose';
import { Injectable, Inject } from '@nestjs/common';

export interface LogPayload {
  ms: string;
  module: string;
  action: string;
  type: string;
  path?: string;
  status: 'success' | 'error';
  userId?: number;
  correlationId?: string;
  duration?: number;
  error?: {
    message: string | string[];
    code?: string;
    stack?: string;
  };
  metadata?: object;
}

interface LogDocument extends LogPayload {
  created_at: Date;
  ttl: Date;
}

@Injectable()
export class LogsService {
  constructor(@Inject('LOGS_MODEL') private logsModel: Model<LogDocument>) {}

  async logAction(payload: LogPayload): Promise<void> {
    try {
      await new this.logsModel({
        ...payload,
        created_at: new Date(),
        ttl: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      }).save();
    } catch (e) {
      console.error('[LogsService] save failed:', e);
    }
  }

  async findAll() {
    return this.logsModel.find().exec();
  }
}
