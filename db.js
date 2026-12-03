const mongoose = require('mongoose');

mongoose.set('strictQuery', true);

let errorLoggerAttached = false;

function attachErrorLogger() {
  if (errorLoggerAttached) return;
  errorLoggerAttached = true;
  // The previous listener was registered on "disconnected" a second time, so
  // connection errors were never reported. Do not print the error object:
  // driver errors can echo the connection string.
  mongoose.connection.on('error', () => {
    console.error('MongoDB connection error');
  });
}

async function connect(uri) {
  attachErrorLogger();
  if (!uri) {
    throw new Error('MONGODB_URI is not set');
  }
  if (mongoose.connection.readyState === 1) return mongoose.connection;
  await mongoose.connect(uri);
  return mongoose.connection;
}

async function disconnect() {
  if (mongoose.connection.readyState === 0) return;
  await mongoose.disconnect();
}

module.exports = { connect, disconnect };
