import mongoose from 'mongoose';

const ChatMessageSchema = new mongoose.Schema({
  question: { type: String, required: true },
  answer: { type: String, required: true },
  createdAt: { type: Date, default: Date.now }
});

const ChatHistorySchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  documentId: { type: mongoose.Schema.Types.ObjectId, required: true },
  messages: { type: [ChatMessageSchema], default: [] }
});

const ChatHistory = mongoose.model('ChatHistory', ChatHistorySchema);

export default ChatHistory;
