const mongoose = require('mongoose');
const { GENDERS } = require('../lib/constants');
const { canonicalGender } = require('../lib/gender');

const Schema = mongoose.Schema;

const House = new Schema({
  name: {
    type: String,
    required: true,
    trim: true,
    maxlength: 80
  },
  occupants: [
    {
      type: Schema.Types.ObjectId,
      ref: 'User'
    }
  ],
  gender: {
    type: [
      {
        type: String,
        enum: GENDERS
      }
    ],
    required: true,
    validate: {
      validator(values) {
        if (!Array.isArray(values) || values.length === 0) return false;
        const codes = new Set(values.map((value) => canonicalGender(value)));
        return codes.size === 1 && !codes.has(null);
      },
      message: 'a house holds one gender'
    }
  },
  max_capacity: {
    type: Number,
    required: true,
    min: 1,
    max: 500
  },
  sample: {
    type: Boolean,
    default: false
  }
});

module.exports = mongoose.model('House', House);
