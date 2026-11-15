import * as mongoose from 'mongoose';
import { LogsSchema } from './schemas/logs.schema';

// 'Logs' -> nom du modèle Mongoose
// 'LogsSchema' -> nom de la collection MongoDB
export const LogsModel = mongoose.model('Logs', LogsSchema, 'logs');
