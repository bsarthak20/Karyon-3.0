import mongoose from 'mongoose';

export default async function globalTeardown() {
  const uri = process.env.KARYON_E2E_MONGODB_URI;
  if (!uri) return;

  const parsed = new URL(uri); 
  const databaseName = parsed.pathname.slice(1);
  if (!['127.0.0.1:27018', 'localhost:27018'].includes(parsed.host) ||
      !databaseName.startsWith('karyon_e2e_')) {
    throw new Error('Refusing to remove a database outside the isolated local E2E namespace.');
  }

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  try {
    await mongoose.connection.dropDatabase();
  } finally {
    await mongoose.disconnect();
  }
}
