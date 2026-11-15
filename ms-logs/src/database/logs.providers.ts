import { Connection } from 'mongoose';
import { LogsSchema } from '../logsMs/schemas/logs.schema';

export const logsProviders = [
  {
    provide: 'LOGS_MODEL',
    useFactory: (connection: Connection) =>
      connection.model('Logs', LogsSchema),
    inject: ['DATABASE_CONNECTION'],
  },
];
