const mongoose = require('mongoose');

const Schema = mongoose.Schema;

const Admin = new Schema({
  username: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true,
    maxlength: 80
  },
  passwordHash: {
    type: String,
    required: true
  }
});

module.exports = mongoose.model('Admin', Admin);
