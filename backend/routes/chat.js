import express from 'express';
import authMiddleware from '../middleware/auth.js';
import axios from 'axios';
import Chunk from '../models/Chunk.js';
import ChatHistory from '../models/ChatHistory.js';  // Import new model
import dotenv from 'dotenv';
dotenv.config();

const router = express.Router();

const AZURE_OPENAI_API_KEY = process.env.AZURE_OPENAI_API_KEY;
const AZURE_OPENAI_ENDPOINT = process.env.AZURE_OPENAI_ENDPOINT;

router.post('/', authMiddleware, async (req, res) => {
  try {
    const userId = req.user.id;
    const { documentId, question } = req.body;

    if (!documentId || !question) {
      return res.status(400).json({ message: 'documentId and question are required' });
    }

    // Load all chunks for this user and document
    const chunks = await Chunk.find({ userId, documentId }).sort('chunkIndex');

    if (!chunks.length) {
      return res.status(404).json({ message: 'No chunks found for this document' });
    }

    // Simple relevance: filter chunks containing any question word (improve as needed)
    const questionWords = question.toLowerCase().split(/\W+/);
    const relevantChunks = chunks.filter(chunk =>
      questionWords.some(word => chunk.text.toLowerCase().includes(word))
    );

    // If no relevant chunks found, fallback to all chunks
    const textToSend = (relevantChunks.length ? relevantChunks : chunks)
      .map(c => c.text)
      .join('\n\n');

    const messages = [
      {
        role: 'system',
        content: 'You are a helpful assistant that answers questions based on the provided document text.'
      },
      {
        role: 'user',
        content: `Document text:\n${textToSend}\n\nQuestion: ${question}`
      }
    ];

    const response = await axios.post(
      AZURE_OPENAI_ENDPOINT,
      {
        messages,
        max_tokens: 1000,
        temperature: 0.2
      },
      {
        headers: {
          'Content-Type': 'application/json',
          'api-key': AZURE_OPENAI_API_KEY
        }
      }
    );

    const answer = response.data.choices?.[0]?.message?.content || 'No answer from AI';

    // Save chat history
    let chatHistory = await ChatHistory.findOne({ userId, documentId });
    if (!chatHistory) {
      chatHistory = new ChatHistory({ userId, documentId, messages: [] });
    }
    chatHistory.messages.push({ question, answer });
    await chatHistory.save();

    return res.json({ answer });
  } catch (err) {
    console.error('Chat error:', err.response?.data || err.message || err);
    return res.status(500).json({ message: 'Server error during chat' });
  }
});

// New endpoint to get chat history for a document
router.get('/:documentId/history', authMiddleware, async (req, res) => {
  try {
    const userId = req.user.id;
    const { documentId } = req.params;

    const chatHistory = await ChatHistory.findOne({ userId, documentId });
    if (!chatHistory) {
      return res.json({ messages: [] });
    }

    return res.json({ messages: chatHistory.messages });
  } catch (err) {
    console.error('Error fetching chat history:', err);
    return res.status(500).json({ message: 'Server error' });
  }
});

export default router;
