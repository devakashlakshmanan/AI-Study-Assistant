const dns = require('dns');
const mongoose = require('mongoose');

async function connectMongo(mongoUri) {
  if (!mongoUri) {
    throw new Error('MONGO_URI is required to connect to MongoDB Atlas.');
  }
  try {
    await mongoose.connect(mongoUri);
  } catch (err) {
    if (
      mongoUri.startsWith('mongodb+srv://') &&
      err &&
      /querySrv|ECONNREFUSED|ENOTFOUND/i.test(err.message)
    ) {
      dns.setServers(['8.8.8.8', '1.1.1.1']);
      await mongoose.connect(mongoUri);
    } else {
      throw err;
    }
  }
  return mongoose.connection;
}

async function disconnectMongo() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

function getMongoStatus() {
  switch (mongoose.connection.readyState) {
    case 1:
      return 'connected';
    case 2:
      return 'connecting';
    case 3:
      return 'disconnecting';
    default:
      return 'disconnected';
  }
}

function isValidObjectId(id) {
  return mongoose.Types.ObjectId.isValid(id) && String(new mongoose.Types.ObjectId(id)) === String(id);
}

module.exports = {
  connectMongo,
  disconnectMongo,
  getMongoStatus,
  isValidObjectId,
};
