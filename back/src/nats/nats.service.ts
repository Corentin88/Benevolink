import { Inject, Injectable } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { firstValueFrom } from 'rxjs'; // observable

@Injectable()
export class NatsService {
  constructor(@Inject('NATS') private client: ClientProxy) {}

  emit(pattern: string, data: any) {
    this.client.emit(pattern, data);
  }
}