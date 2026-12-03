/**
 * Inserts fictional camp roster rows labeled as sample data.
 *
 * Nothing in this file is a real camper, house, or credential.
 * Every inserted house and attendee has sample: true and a name starting
 * with "[SAMPLE]". Re-running deletes previous sample rows first.
 *
 * Refuses to run unless SEED_SAMPLE_DATA=true so a production boot cannot
 * load this by accident. This script does not create an admin password.
 * Set ADMIN_USERNAME and ADMIN_PASSWORD on the API process instead.
 */

require('dotenv').config();

const mongoose = require('mongoose');
const { connect, disconnect } = require('../db');
const House = require('../models/house');
const User = require('../models/user');
const { assignNewAttendee } = require('../lib/assign');

const SAMPLE_HOUSES = [
  { name: '[SAMPLE] Miriam Hall', gender: ['f', 'female'], max_capacity: 4 },
  { name: '[SAMPLE] Deborah Hall', gender: ['f', 'female'], max_capacity: 4 },
  { name: '[SAMPLE] David Hall', gender: ['m', 'male'], max_capacity: 4 },
  { name: '[SAMPLE] Jonathan Hall', gender: ['m', 'male'], max_capacity: 4 }
];

const SAMPLE_ATTENDEES = [
  { name: '[SAMPLE] Ama Boateng', age: 15, gender: 'f', education: 'shs', hobbies: ['choir', 'reading'] },
  { name: '[SAMPLE] Efua Owusu', age: 16, gender: 'f', education: 'shs', hobbies: ['choir'] },
  { name: '[SAMPLE] Abena Darko', age: 14, gender: 'f', education: 'jhs', hobbies: ['football'] },
  { name: '[SAMPLE] Akosua Mensah', age: 21, gender: 'f', education: 'coll', hobbies: ['reading', 'debate'] },
  { name: '[SAMPLE] Kwame Asante', age: 15, gender: 'm', education: 'shs', hobbies: ['football'] },
  { name: '[SAMPLE] Kofi Mensah', age: 16, gender: 'm', education: 'shs', hobbies: ['football', 'choir'] },
  { name: '[SAMPLE] Yaw Adjei', age: 22, gender: 'm', education: 'coll', hobbies: ['debate'] }
];

async function clearSampleData() {
  const sampleUsers = await User.find({ sample: true }).select('_id').exec();
  const ids = sampleUsers.map((user) => user._id);
  if (ids.length) {
    await House.updateMany({}, { $pull: { occupants: { $in: ids } } }).exec();
  }
  await User.deleteMany({ sample: true }).exec();
  await House.deleteMany({ sample: true }).exec();
}

async function loadSampleData() {
  await clearSampleData();
  await House.create(SAMPLE_HOUSES.map((house) => ({ ...house, occupants: [], sample: true })));

  const placed = [];
  for (const fields of SAMPLE_ATTENDEES) {
    const user = await User.create({ ...fields, sample: true });
    await assignNewAttendee(user);
    await user.populate('house', 'name');
    placed.push({
      name: user.name,
      house: user.house ? user.house.name : null,
      score: user.assignment ? user.assignment.score : null
    });
  }
  return placed;
}

async function main() {
  if (process.env.SEED_SAMPLE_DATA !== 'true') {
    console.error('Refusing to insert sample data. Set SEED_SAMPLE_DATA=true to continue.');
    console.error('These records are fictional and are stored with sample: true.');
    process.exit(1);
  }
  if (!process.env.MONGODB_URI) {
    console.error('MONGODB_URI is not set');
    process.exit(1);
  }

  await connect(process.env.MONGODB_URI);
  try {
    const placed = await loadSampleData();
    console.log('Inserted fictional sample houses and attendees (sample: true):');
    for (const row of placed) {
      console.log(`  ${row.name} -> ${row.house} (score ${row.score})`);
    }
    console.log('No admin password was seeded. Set ADMIN_USERNAME and ADMIN_PASSWORD on the API.');
  } finally {
    await disconnect();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err.message || err);
    mongoose.connection.close(false).finally(() => process.exit(1));
  });
}

module.exports = {
  loadSampleData,
  clearSampleData,
  SAMPLE_HOUSES,
  SAMPLE_ATTENDEES
};
