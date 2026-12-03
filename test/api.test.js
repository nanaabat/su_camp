const { before, after, beforeEach, describe, it } = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-not-for-production';
delete process.env.ADMIN_USERNAME;
delete process.env.ADMIN_PASSWORD;
delete process.env.CORS_ORIGIN;

const request = require('supertest');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { spawnSync } = require('child_process');
const app = require('../app');
const { connect, disconnect } = require('../db');
const User = require('../models/user');
const House = require('../models/house');
const Admin = require('../models/admin');
const { loadSampleData } = require('../seed/sample');

let mongo;

before(async () => {
  mongo = await MongoMemoryServer.create();
  await connect(mongo.getUri());
});

after(async () => {
  await disconnect();
  if (mongo) await mongo.stop();
});

beforeEach(async () => {
  const collections = await mongoose.connection.db.collections();
  for (const collection of collections) {
    await collection.deleteMany({});
  }
});

async function adminToken() {
  const passwordHash = await bcrypt.hash('test-password', 4);
  await Admin.create({ username: 'camp-admin', passwordHash });
  const res = await request(app)
    .post('/admin/login')
    .send({ username: 'Camp-Admin', password: 'test-password' });
  assert.equal(res.status, 200);
  assert.equal(res.body.token_type, 'Bearer');
  assert.equal(res.body.expires_in, 12 * 60 * 60);
  assert.equal(res.body.admin.username, 'camp-admin');
  return res.body.token;
}

function auth(token) {
  return { Authorization: `Bearer ${token}` };
}

async function createHouse(token, body) {
  const res = await request(app).post('/house').set(auth(token)).send(body);
  assert.equal(res.status, 201);
  return res.body;
}

describe('capacity predicate', () => {
  it('the old $lt check matches a full house and the corrected check does not', async () => {
    await House.create({
      name: 'Full',
      gender: ['f', 'female'],
      max_capacity: 1,
      occupants: [new mongoose.Types.ObjectId()]
    });

    const oldMatch = await House.findOne({
      $expr: { $lt: ['$max_capacity', '$occupants'] }
    }).exec();
    const fixedMatch = await House.findOne({
      $expr: { $lt: [{ $size: '$occupants' }, '$max_capacity'] }
    }).exec();

    assert.ok(oldMatch, 'inverted predicate should still match a full house');
    assert.equal(fixedMatch, null);
  });
});

describe('attendee signup', () => {
  it('POST /user returns 201 with the assigned house persisted', async () => {
    const token = await adminToken();
    await createHouse(token, {
      name: 'Miriam',
      gender: ['f', 'female'],
      max_capacity: 2
    });

    const res = await request(app).post('/user').send({
      name: 'Ama Boateng',
      age: 15,
      gender: 'f',
      education: 'shs',
      hobbies: ['choir']
    });

    assert.equal(res.status, 201);
    assert.equal(res.headers['x-api-version'], '1');
    assert.equal(res.body.name, 'Ama Boateng');
    assert.equal(res.body.gender, 'f');
    assert.equal(res.body.education, 'shs');
    assert.deepEqual(res.body.hobbies, ['choir']);
    assert.equal(res.body.sample, false);
    assert.equal(res.body.house.name, 'Miriam');
    assert.equal(res.body.house.occupants, undefined);
    assert.equal(typeof res.body.assignment.score, 'number');
    assert.equal(res.body.stack, undefined);

    const stored = await User.findById(res.body._id).exec();
    assert.equal(String(stored.house), String(res.body.house._id));

    const listed = await request(app).get('/houses');
    assert.equal(listed.status, 200);
    assert.equal(listed.body.length, 1);
    assert.equal(listed.body[0].gender[0], 'f');
    assert.equal(listed.body[0].occupants.length, 1);
    assert.equal(listed.body[0].max_capacity, 2);
    assert.equal(listed.body[0].occupants[0].name, 'Ama Boateng');
    assert.equal(listed.body[0].occupants[0].age, 15);
  });

  it('POST /attendees is the same signup as POST /user', async () => {
    const token = await adminToken();
    const house = await createHouse(token, {
      name: 'David',
      gender: ['m', 'male'],
      max_capacity: 3
    });
    const res = await request(app).post('/attendees').send({
      name: 'Kwame Asante',
      age: '16',
      gender: 'male',
      education: 'SHS',
      hobbies: ['Football', 'football']
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.house._id, house._id);
    assert.equal(res.body.gender, 'male');
    assert.equal(res.body.education, 'shs');
    assert.deepEqual(res.body.hobbies, ['Football']);

    const byQuery = await request(app).get('/user').query({ user_id: res.body._id });
    const byPath = await request(app).get(`/attendees/${res.body._id}`);
    assert.equal(byQuery.status, 200);
    assert.equal(byPath.status, 200);
    assert.equal(byQuery.body.house.name, 'David');
    assert.equal(byPath.body.name, 'Kwame Asante');
  });

  it('keeps genders apart and skips a full best-match house', async () => {
    const housed = await User.create({
      name: 'Existing',
      age: 15,
      gender: 'f',
      education: 'shs',
      hobbies: ['choir']
    });
    await House.create({
      name: 'Full match',
      gender: ['f', 'female'],
      max_capacity: 1,
      occupants: [housed._id]
    });
    await House.create({
      name: 'Open female',
      gender: ['f', 'female'],
      max_capacity: 2,
      occupants: []
    });
    await House.create({
      name: 'Open male',
      gender: ['m', 'male'],
      max_capacity: 2,
      occupants: []
    });

    const res = await request(app).post('/attendees').send({
      name: 'New',
      age: 15,
      gender: 'f',
      education: 'shs',
      hobbies: ['choir']
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.house.name, 'Open female');
  });

  it('assigns by age, then education, then hobbies', async () => {
    await House.create({
      name: 'Young SHS',
      gender: ['f', 'female'],
      max_capacity: 4,
      occupants: [(await User.create({
        name: 'Young occupant',
        age: 12,
        gender: 'f',
        education: 'shs',
        hobbies: []
      }))._id]
    });
    await House.create({
      name: 'Older SHS',
      gender: ['f', 'female'],
      max_capacity: 4,
      occupants: [(await User.create({
        name: 'Older occupant',
        age: 30,
        gender: 'f',
        education: 'shs',
        hobbies: []
      }))._id]
    });

    const byAge = await request(app).post('/attendees').send({
      name: 'Teen',
      age: 13,
      gender: 'f',
      education: 'shs',
      hobbies: []
    });
    assert.equal(byAge.status, 201);
    assert.equal(byAge.body.house.name, 'Young SHS');

    await House.deleteMany({});
    await User.deleteMany({});
    await House.create({
      name: 'SHS hall',
      gender: ['f', 'female'],
      max_capacity: 4,
      occupants: [(await User.create({
        name: 'SHS occupant', age: 16, gender: 'f', education: 'shs', hobbies: []
      }))._id]
    });
    await House.create({
      name: 'JHS hall',
      gender: ['f', 'female'],
      max_capacity: 4,
      occupants: [(await User.create({
        name: 'JHS occupant', age: 16, gender: 'f', education: 'jhs', hobbies: []
      }))._id]
    });
    const byEducation = await request(app).post('/attendees').send({
      name: 'SHS camper', age: 16, gender: 'f', education: 'shs', hobbies: []
    });
    assert.equal(byEducation.body.house.name, 'SHS hall');

    await House.deleteMany({});
    await User.deleteMany({});
    await House.create({
      name: 'Choir hall',
      gender: ['m', 'male'],
      max_capacity: 4,
      occupants: [(await User.create({
        name: 'Singer', age: 16, gender: 'm', education: 'shs', hobbies: ['Choir']
      }))._id]
    });
    await House.create({
      name: 'Football hall',
      gender: ['m', 'male'],
      max_capacity: 4,
      occupants: [(await User.create({
        name: 'Player', age: 16, gender: 'm', education: 'shs', hobbies: ['football']
      }))._id]
    });
    const byHobby = await request(app).post('/attendees').send({
      name: 'Chorister', age: 16, gender: 'm', education: 'shs', hobbies: ['choir']
    });
    assert.equal(byHobby.body.house.name, 'Choir hall');
  });

  it('returns 409 and does not keep the attendee when every matching house is full', async () => {
    await House.create({
      name: 'Only',
      gender: ['f', 'female'],
      max_capacity: 1,
      occupants: [new mongoose.Types.ObjectId()]
    });
    const res = await request(app).post('/user').send({
      name: 'Late Arrival',
      age: 15,
      gender: 'f',
      education: 'shs',
      hobbies: []
    });
    assert.equal(res.status, 409);
    assert.equal(res.body.error, 'No house has room for this attendee');
    assert.equal(await User.countDocuments({ name: 'Late Arrival' }), 0);
  });

  it('gives the last bed to only one of two concurrent signups', async () => {
    const token = await adminToken();
    await createHouse(token, {
      name: 'Last bed',
      gender: ['f', 'female'],
      max_capacity: 1
    });
    const payload = (name) => ({
      name, age: 15, gender: 'f', education: 'shs', hobbies: []
    });
    const results = await Promise.all([
      request(app).post('/attendees').send(payload('One')),
      request(app).post('/attendees').send(payload('Two'))
    ]);
    const statuses = results.map((res) => res.status).sort();
    assert.deepEqual(statuses, [201, 409]);
    const house = await House.findOne({ name: 'Last bed' }).exec();
    assert.equal(house.occupants.length, 1);
    assert.equal(await User.countDocuments({ name: { $in: ['One', 'Two'] } }), 1);
  });

  it('rejects an invalid signup with field details', async () => {
    const res = await request(app).post('/attendees').send({
      name: '',
      age: 0,
      gender: 'x',
      education: 'phd',
      hobbies: 'choir'
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.error, 'Invalid attendee');
    assert.ok(res.body.details.length >= 4);
  });
});

describe('house reads for the Vue dashboard', () => {
  it('GET /house?house_id= returns occupants the house page renders', async () => {
    const token = await adminToken();
    const created = await createHouse(token, {
      name: 'Deborah',
      gender: ['f', 'female'],
      max_capacity: 4
    });
    await request(app).post('/user').send({
      name: 'Efua', age: 16, gender: 'f', education: 'shs', hobbies: []
    });
    const res = await request(app).get('/house').query({ house_id: created._id });
    assert.equal(res.status, 200);
    assert.equal(res.body.name, 'Deborah');
    assert.equal(res.body.occupants[0].name, 'Efua');
    assert.equal(res.body.occupants[0].gender[0], 'f');
    assert.equal(res.body.occupants[0].age, 16);
  });

  it('returns 400 for a bad id and 404 for an unknown house', async () => {
    const bad = await request(app).get('/house').query({ house_id: 'nope' });
    assert.equal(bad.status, 400);
    const missing = await request(app).get('/house').query({ house_id: new mongoose.Types.ObjectId().toString() });
    assert.equal(missing.status, 404);
  });
});

describe('admin auth', () => {
  it('requires an admin token to create or change a house', async () => {
    const open = await request(app).post('/house').send({
      name: 'Miriam',
      gender: ['f', 'female'],
      max_capacity: 4
    });
    assert.equal(open.status, 401);

    const bad = await request(app).post('/house').set(auth('not-a-token')).send({
      name: 'Miriam',
      gender: ['f', 'female'],
      max_capacity: 4
    });
    assert.equal(bad.status, 401);

    const denied = await request(app).post('/admin/login').send({
      username: 'camp-admin',
      password: 'wrong-password'
    });
    assert.equal(denied.status, 401);
    assert.equal(denied.body.error, 'Invalid username or password');

    const token = await adminToken();
    const me = await request(app).get('/admin/me').set(auth(token));
    assert.equal(me.status, 200);
    assert.equal(me.body.username, 'camp-admin');

    const created = await createHouse(token, {
      name: 'Miriam',
      gender: ['f', 'female'],
      max_capacity: 2
    });
    const mixed = await request(app).post('/house').set(auth(token)).send({
      name: 'Mixed',
      gender: ['f', 'm'],
      max_capacity: 2
    });
    assert.equal(mixed.status, 400);

    const shrunk = await request(app).patch(`/house/${created._id}`).set(auth(token)).send({
      max_capacity: 2
    });
    assert.equal(shrunk.status, 200);

    const removed = await request(app).delete(`/house/${created._id}`).set(auth(token));
    assert.equal(removed.status, 204);
  });

  it('allowlists legacy PATCH /users and moves an attendee when gender changes', async () => {
    const token = await adminToken();
    const female = await createHouse(token, {
      name: 'Miriam', gender: ['f', 'female'], max_capacity: 2
    });
    const male = await createHouse(token, {
      name: 'David', gender: ['m', 'male'], max_capacity: 2
    });
    const created = await request(app).post('/attendees').send({
      name: 'Ama', age: 15, gender: 'f', education: 'shs', hobbies: ['choir']
    });
    assert.equal(created.body.house._id, female._id);

    const unauthenticated = await request(app).patch('/users').send({
      _id: created.body._id, target: 'name', content: 'Hacker'
    });
    assert.equal(unauthenticated.status, 401);

    const forbiddenField = await request(app).patch('/users').set(auth(token)).send({
      _id: created.body._id, target: 'sample', content: true
    });
    assert.equal(forbiddenField.status, 400);

    const renamed = await request(app).patch('/users').set(auth(token)).send({
      _id: created.body._id, target: 'name', content: 'Ama B.'
    });
    assert.equal(renamed.status, 204);
    const afterRename = await User.findById(created.body._id).exec();
    assert.equal(afterRename.name, 'Ama B.');
    assert.equal(String(afterRename.house), female._id);

    const moved = await request(app).patch(`/attendees/${created.body._id}`).set(auth(token)).send({
      gender: 'm'
    });
    assert.equal(moved.status, 200);
    assert.equal(moved.body.gender, 'm');
    assert.equal(moved.body.house._id, male._id);

    const femaleHouse = await House.findById(female._id).exec();
    const maleHouse = await House.findById(male._id).exec();
    assert.equal(femaleHouse.occupants.length, 0);
    assert.equal(maleHouse.occupants.length, 1);

    const again = await request(app)
      .post(`/attendees/${created.body._id}/reassign`)
      .set(auth(token));
    assert.equal(again.status, 200);
    assert.equal(again.body.gender, 'm');
    assert.equal(again.body.house._id, male._id);
  });

  it('rolls a gender change back when the new gender has no bed', async () => {
    const token = await adminToken();
    const female = await createHouse(token, {
      name: 'Miriam', gender: ['f', 'female'], max_capacity: 1
    });
    const created = await request(app).post('/user').send({
      name: 'Ama', age: 15, gender: 'f', education: 'jhs', hobbies: []
    });
    const res = await request(app).patch(`/attendees/${created.body._id}`).set(auth(token)).send({
      gender: 'm',
      name: 'Should Not Stick'
    });
    assert.equal(res.status, 409);
    const stored = await User.findById(created.body._id).exec();
    assert.equal(stored.name, 'Ama');
    assert.equal(stored.gender, 'f');
    assert.equal(String(stored.house), female._id);
  });

  it('deletes an attendee and frees the bed', async () => {
    const token = await adminToken();
    const house = await createHouse(token, {
      name: 'Miriam', gender: ['f', 'female'], max_capacity: 1
    });
    const created = await request(app).post('/attendees').send({
      name: 'Ama', age: 15, gender: 'f', education: 'shs', hobbies: []
    });
    const removed = await request(app).delete(`/attendees/${created.body._id}`).set(auth(token));
    assert.equal(removed.status, 204);
    assert.equal(await User.countDocuments({ _id: created.body._id }), 0);
    const storedHouse = await House.findById(house._id).exec();
    assert.equal(storedHouse.occupants.length, 0);

    const next = await request(app).post('/attendees').send({
      name: 'Efua', age: 16, gender: 'f', education: 'shs', hobbies: []
    });
    assert.equal(next.status, 201);
    assert.equal(next.body.house._id, house._id);
  });

  it('lists attendees only for an admin', async () => {
    const token = await adminToken();
    await createHouse(token, { name: 'Miriam', gender: ['f', 'female'], max_capacity: 2 });
    await request(app).post('/attendees').send({
      name: 'Ama', age: 15, gender: 'f', education: 'lp', hobbies: []
    });
    const hidden = await request(app).get('/attendees');
    assert.equal(hidden.status, 401);
    const listed = await request(app).get('/attendees').set(auth(token));
    assert.equal(listed.status, 200);
    assert.equal(listed.body.length, 1);
    assert.equal(listed.body[0].education, 'lp');
  });
});

describe('sample seed', () => {
  it('refuses to run without SEED_SAMPLE_DATA=true', () => {
    const result = spawnSync(process.execPath, ['seed/sample.js'], {
      env: { ...process.env, SEED_SAMPLE_DATA: 'false', MONGODB_URI: 'mongodb://127.0.0.1:9/unused' },
      encoding: 'utf8'
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /SEED_SAMPLE_DATA/);
  });

  it('inserts fictional rows marked sample and prefixed [SAMPLE]', async () => {
    const placed = await loadSampleData();
    assert.ok(placed.length >= 7);
    assert.ok(placed.every((row) => row.name.startsWith('[SAMPLE]') && row.house.startsWith('[SAMPLE]')));

    const houses = await House.find({ sample: true }).exec();
    const attendees = await User.find({ sample: true }).exec();
    assert.equal(houses.length, 4);
    assert.equal(attendees.length, 7);
    assert.ok(attendees.every((person) => person.sample === true && person.house));
    assert.equal(attendees.some((person) => person.passwordHash), false);

    const listed = await request(app).get('/houses');
    assert.ok(listed.body.every((house) => house.sample === true));
    assert.ok(listed.body.every((house) => house.name.startsWith('[SAMPLE]')));
  });
});

describe('service info', () => {
  it('reports health and the API name', async () => {
    const health = await request(app).get('/health');
    assert.equal(health.status, 200);
    assert.equal(health.body.ok, true);
    assert.equal(health.body.db, 'connected');
    assert.equal(health.headers['access-control-allow-origin'], '*');
    const root = await request(app).get('/');
    assert.equal(root.status, 200);
    assert.equal(root.body.name, 'su-camp');
  });
});
