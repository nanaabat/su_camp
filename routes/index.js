const express = require('express');
const mongoose = require('mongoose');
const User = require('../models/user');
const House = require('../models/house');
const { requireAdmin } = require('../middleware/requireAdmin');
const { validateAttendee, validateHouse } = require('../lib/validate');
const { assignNewAttendee, reassignAttendee, releaseHouse, updateAttendee } = require('../lib/assign');
const { presentAttendee, presentHouse } = require('../lib/present');
const { loginAdmin } = require('../lib/admin');
const { HttpError } = require('../lib/httpError');
const { UPDATABLE_ATTENDEE_FIELDS } = require('../lib/constants');

const router = express.Router();

const HOUSE_SUMMARY = 'name gender max_capacity sample';
const OCCUPANT_FIELDS = '-house -__v -assignment';

function asyncRoute(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

function assertId(id) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(400, 'Invalid id');
  return id;
}

async function loadAttendee(id) {
  const user = await User.findById(assertId(id)).populate('house', HOUSE_SUMMARY).exec();
  if (!user) throw new HttpError(404, 'Attendee not found');
  return user;
}

async function signup(req, res) {
  // The old handler ended its async.waterfall with cb(user). async reads the
  // first callback argument as the error, so the success res.json(user) never
  // ran and the attendee document was sent down the error branch.
  const value = validateAttendee(req.body);
  const user = await User.create({ ...value, sample: false });
  await assignNewAttendee(user);
  await user.populate({ path: 'house', select: HOUSE_SUMMARY });
  res.status(201).json(presentAttendee(user));
}

async function createHouse(req, res) {
  const value = validateHouse(req.body);
  const house = await House.create({ ...value, occupants: [], sample: false });
  res.status(201).json(presentHouse(house));
}

router.get('/', (req, res) => {
  res.json({
    name: 'su-camp',
    health: '/health',
    docs: 'See the README for the API contract shared with su-camp-front-end.'
  });
});

router.get('/health', (req, res) => {
  const connected = mongoose.connection.readyState === 1;
  res.status(connected ? 200 : 503).json({
    ok: connected,
    db: connected ? 'connected' : 'disconnected'
  });
});

router.post('/admin/login', asyncRoute(async (req, res) => {
  const body = req.body || {};
  const session = await loginAdmin(body.username, body.password);
  res.json(session);
}));

router.get('/admin/me', requireAdmin, (req, res) => {
  res.json({ username: req.admin.username });
});

router.post('/user', asyncRoute(signup));
router.post('/attendees', asyncRoute(signup));

router.get('/user', asyncRoute(async (req, res) => {
  const user = await loadAttendee(req.query.user_id);
  res.json(presentAttendee(user));
}));

router.get('/attendees/:id', asyncRoute(async (req, res) => {
  const user = await loadAttendee(req.params.id);
  res.json(presentAttendee(user));
}));

router.get('/attendees', requireAdmin, asyncRoute(async (req, res) => {
  const users = await User.find().sort({ name: 1, _id: 1 }).populate('house', HOUSE_SUMMARY).exec();
  res.json(users.map(presentAttendee));
}));

router.patch('/attendees/:id', requireAdmin, asyncRoute(async (req, res) => {
  const user = await User.findById(assertId(req.params.id)).exec();
  if (!user) throw new HttpError(404, 'Attendee not found');
  const changes = validateAttendee(req.body, { partial: true });
  await updateAttendee(user, changes);
  await user.populate({ path: 'house', select: HOUSE_SUMMARY });
  res.json(presentAttendee(user));
}));

router.post('/attendees/:id/reassign', requireAdmin, asyncRoute(async (req, res) => {
  const user = await User.findById(assertId(req.params.id)).exec();
  if (!user) throw new HttpError(404, 'Attendee not found');
  await reassignAttendee(user);
  await user.populate({ path: 'house', select: HOUSE_SUMMARY });
  res.json(presentAttendee(user));
}));

router.delete('/attendees/:id', requireAdmin, asyncRoute(async (req, res) => {
  const user = await User.findById(assertId(req.params.id)).exec();
  if (!user) throw new HttpError(404, 'Attendee not found');
  await releaseHouse(user);
  await user.deleteOne();
  res.status(204).end();
}));

/**
 * Legacy editor used by early clients:
 *   { "_id", "target", "content" }
 * `target` is an allowlist. The previous handler wrote req.body.target
 * straight into $set, so a caller could set any path.
 */
router.patch('/users', requireAdmin, asyncRoute(async (req, res) => {
  const body = req.body || {};
  if (!UPDATABLE_ATTENDEE_FIELDS.includes(body.target)) {
    throw new HttpError(400, 'target must be one of name, age, gender, education, hobbies');
  }
  const user = await User.findById(assertId(body._id)).exec();
  if (!user) throw new HttpError(404, 'Attendee not found');
  const changes = validateAttendee({ [body.target]: body.content }, { partial: true });
  await updateAttendee(user, changes);
  res.status(204).end();
}));

router.get('/houses', asyncRoute(async (req, res) => {
  const houses = await House.find()
    .sort({ name: 1, _id: 1 })
    .populate({ path: 'occupants', select: OCCUPANT_FIELDS })
    .exec();
  res.json(houses.map((house) => presentHouse(house)));
}));

router.get('/house', asyncRoute(async (req, res) => {
  const house = await House.findById(assertId(req.query.house_id))
    .populate({ path: 'occupants', select: OCCUPANT_FIELDS })
    .exec();
  if (!house) throw new HttpError(404, 'House not found');
  res.json(presentHouse(house));
}));

router.post('/house', requireAdmin, asyncRoute(createHouse));

router.patch('/house/:id', requireAdmin, asyncRoute(async (req, res) => {
  const house = await House.findById(assertId(req.params.id)).exec();
  if (!house) throw new HttpError(404, 'House not found');
  const changes = validateHouse(req.body, { partial: true });
  if (changes.max_capacity != null && changes.max_capacity < house.occupants.length) {
    throw new HttpError(409, 'max_capacity cannot be lower than the current number of occupants');
  }
  if (changes.gender && house.occupants.length > 0) {
    throw new HttpError(409, 'gender cannot change while the house has occupants');
  }
  Object.assign(house, changes);
  await house.save();
  await house.populate({ path: 'occupants', select: OCCUPANT_FIELDS });
  res.json(presentHouse(house));
}));

router.delete('/house/:id', requireAdmin, asyncRoute(async (req, res) => {
  const house = await House.findById(assertId(req.params.id)).exec();
  if (!house) throw new HttpError(404, 'House not found');
  if (house.occupants.length > 0) throw new HttpError(409, 'house still has occupants');
  await house.deleteOne();
  res.status(204).end();
}));

module.exports = router;
