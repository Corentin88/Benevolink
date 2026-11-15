import { Inject, Injectable } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';

@Injectable()
export class NatsService {
  constructor(@Inject('NATS') private client: ClientProxy) {}

  emit(pattern: string, data: unknown) {
    this.client.emit(pattern, data);
  }
}
