import mongoose from "mongoose";

export const LogsSchema = new mongoose.Schema({
    ms: String,
    module: String,
    action: String,
    type: String,
    path: String,       
    status: { type: String, enum: ['success', 'error'], required: true },
    userId: Number,
    correlationId: String,       
    duration: Number,       
    error: {
        message: mongoose.Schema.Types.Mixed ,
        code: String,   
        stack: String,
    },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    created_at: Date,
    ttl: { type: Date, index: { expires: 0 } },
});