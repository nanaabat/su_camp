const mongoose = require('mongoose');
const { GENDERS, EDUCATIONS } = require('../lib/constants');

const Schema = mongoose.Schema;

const User = new Schema({
  name: {
    type: String,
    required: [true, 'Name is required'],
    trim: true,
    maxlength: 80
  },
  age: {
    type: Number,
    required: true,
    min: 1,
    max: 120
  },
  gender: {
    type: String,
    required: true,
    enum: GENDERS
  },
  education: {
    type: String,
    enum: EDUCATIONS,
    default: 'none'
  },
  hobbies: [
    {
      type: String
    }
  ],
  house: {
    type: Schema.Types.ObjectId,
    ref: 'House',
    default: null
  },
  assignment: {
    score: Number,
    age: Number,
    education: Number,
    hobbies: Number
  },
  sample: {
    type: Boolean,
    default: false
  }
});

module.exports = mongoose.model('User', User);
