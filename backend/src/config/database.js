import mongoose from 'mongoose';

export async function connectDatabase(uri) {
  mongoose.connection.on('disconnected', () => console.error('MongoDB connection was lost.'));
  mongoose.connection.on('error', () => console.error('MongoDB connection error.'));
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  } catch {
    throw new Error('MongoDB connection failed. Check the Atlas URI, network access, and database credentials.');
  }
  console.log('MongoDB connected.');
}

export async function disconnectDatabase() {
  await mongoose.disconnect();
}
