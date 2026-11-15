import { Global, Module } from '@nestjs/common';
import { NatsService } from './nats.service';
import { ClientsModule, Transport } from '@nestjs/microservices';

@Module({
  imports: [
    ClientsModule.register([
      {
        name: 'NATS',
        transport: Transport.NATS,
        options: {
          servers: [process.env.NATS_URL || 'nats://host.docker.internal:4222'],
        },
      },
    ]),
  ],
  providers: [NatsService],
  exports: [NatsService],
})

export class NatsModule {}
