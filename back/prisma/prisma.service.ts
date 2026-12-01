import { Injectable } from '@nestjs/common';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from '../prisma/generated/prisma/client';
import { TX_DEFAULTS } from './transaction-defaults';

@Injectable()
export class PrismaService extends PrismaClient {
  constructor() {
    const adapter = new PrismaMariaDb(process.env.DATABASE_URL!);
    // C2 : READ COMMITTED, attente de connexion 5 s, transaction 15 s (sauf options explicites)
    super({ adapter, transactionOptions: { ...TX_DEFAULTS } });
  }
}
