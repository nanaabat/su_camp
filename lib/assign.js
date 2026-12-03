const House = require('../models/house');
const { AGE_SPAN, SCORE_WEIGHTS, NEUTRAL_SCORE } = require('./constants');
const { houseAcceptsGender } = require('./gender');
const { HttpError } = require('./httpError');

function hobbyKey(value) {
  return String(value || '').trim().toLowerCase();
}

function uniqueHobbyKeys(list) {
  const keys = [];
  const seen = new Set();
  for (const entry of list || []) {
    const key = hobbyKey(entry);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    keys.push(key);
  }
  return keys;
}

/**
 * Score one house for one attendee. Higher is a better fit.
 * Empty houses score NEUTRAL_SCORE on every axis so a same-age, same-education
 * house beats an empty one, and an empty house beats a house whose occupants
 * are a poor match.
 */
function scoreHouse(attendee, house) {
  const occupants = house.occupants || [];
  const count = occupants.length;
  let age = NEUTRAL_SCORE;
  let education = NEUTRAL_SCORE;
  let hobbies = NEUTRAL_SCORE;

  if (count > 0) {
    const meanAge = occupants.reduce((sum, person) => sum + Number(person.age), 0) / count;
    age = 1 - Math.min(1, Math.abs(Number(attendee.age) - meanAge) / AGE_SPAN);

    const attendeeEducation = attendee.education || 'none';
    const sameEducation = occupants.filter((person) => (person.education || 'none') === attendeeEducation).length;
    education = sameEducation / count;

    const mine = uniqueHobbyKeys(attendee.hobbies);
    if (mine.length === 0) {
      hobbies = NEUTRAL_SCORE;
    } else {
      const theirs = new Set(occupants.flatMap((person) => uniqueHobbyKeys(person.hobbies)));
      const overlap = mine.filter((hobby) => theirs.has(hobby)).length;
      hobbies = overlap / mine.length;
    }
  }

  const score = (SCORE_WEIGHTS.age * age)
    + (SCORE_WEIGHTS.education * education)
    + (SCORE_WEIGHTS.hobbies * hobbies);

  return { score, age, education, hobbies };
}

function hasRoom(house) {
  const capacity = Number(house.max_capacity);
  if (!Number.isFinite(capacity) || capacity < 1) return false;
  return (house.occupants || []).length < capacity;
}

/**
 * Eligible houses, best first.
 * Tie-break: fewer occupants, then house _id, so equal matches spread out
 * and the choice does not depend on query order.
 */
function rankHouses(attendee, houses) {
  return houses
    .filter((house) => houseAcceptsGender(house, attendee.gender) && hasRoom(house))
    .map((house) => ({ house, ...scoreHouse(attendee, house) }))
    .sort((left, right) => {
      if (right.score !== left.score) return right.score - left.score;
      const byOccupancy = (left.house.occupants || []).length - (right.house.occupants || []).length;
      if (byOccupancy !== 0) return byOccupancy;
      return String(left.house._id).localeCompare(String(right.house._id));
    });
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

function breakdownFrom(ranked) {
  return {
    score: round2(ranked.score),
    age: round2(ranked.age),
    education: round2(ranked.education),
    hobbies: round2(ranked.hobbies)
  };
}

/**
 * Place `user` in the best open house.
 *
 * Capacity is enforced in the update itself:
 *   occupant count is less than max_capacity
 *   { $expr: { $lt: [{ $size: '$occupants' }, '$max_capacity'] } }
 *
 * The previous query was `{ $lt: ['$max_capacity', '$occupants'] }`.
 * That compares the capacity number to the occupants array (wrong operand
 * order, and no $size). In MongoDB a number is less than an array, so a
 * full house still matched.
 */
async function claimHouse(user) {
  const houses = await House.find().populate('occupants', 'age education hobbies gender name').exec();
  const ranked = rankHouses(user, houses);

  for (const candidate of ranked) {
    const updated = await House.findOneAndUpdate(
      {
        _id: candidate.house._id,
        $expr: { $lt: [{ $size: '$occupants' }, '$max_capacity'] }
      },
      { $addToSet: { occupants: user._id } },
      { new: true }
    ).exec();

    if (!updated) continue;

    user.house = updated._id;
    user.assignment = breakdownFrom(candidate);
    await user.save();
    return { house: updated, assignment: user.assignment };
  }

  throw new HttpError(409, 'No house has room for this attendee');
}

async function releaseHouse(user) {
  if (!user.house) return;
  const houseId = user.house._id || user.house;
  await House.updateOne({ _id: houseId }, { $pull: { occupants: user._id } }).exec();
  user.house = null;
  user.assignment = undefined;
  await user.save();
}

function storedFit(attendee, occupants) {
  const scored = scoreHouse(attendee, { occupants });
  return {
    score: round2(scored.score),
    age: round2(scored.age),
    education: round2(scored.education),
    hobbies: round2(scored.hobbies)
  };
}

/** Recompute the stored breakdown against current housemates, excluding the attendee. */
async function refreshAssignment(user) {
  const houseId = user.house && (user.house._id || user.house);
  if (!houseId) {
    user.assignment = undefined;
    return;
  }
  const house = await House.findById(houseId).populate('occupants', 'age education hobbies').exec();
  if (!house) {
    user.house = null;
    user.assignment = undefined;
    return;
  }
  const others = (house.occupants || []).filter((person) => String(person._id) !== String(user._id));
  user.assignment = storedFit(user, others);
}

/**
 * Run assignment for a saved attendee. On failure the attendee is removed
 * so a rejected signup does not leave an unhoused roster row.
 */
async function assignNewAttendee(user) {
  try {
    return await claimHouse(user);
  } catch (err) {
    await user.deleteOne();
    throw err;
  }
}

async function restoreHouse(user, houseId, assignment) {
  if (!houseId) {
    user.house = null;
    user.assignment = undefined;
    await user.save();
    return false;
  }
  const restored = await House.findOneAndUpdate(
    {
      _id: houseId,
      $expr: { $lt: [{ $size: '$occupants' }, '$max_capacity'] }
    },
    { $addToSet: { occupants: user._id } },
    { new: true }
  ).exec();
  if (!restored) {
    user.house = null;
    user.assignment = undefined;
    await user.save();
    return false;
  }
  user.house = restored._id;
  user.assignment = assignment;
  await user.save();
  return true;
}

/**
 * Leave the current house and claim the best open one. If nothing is open,
 * put the attendee back when the previous house still has a bed.
 */
async function reassignAttendee(user) {
  const previousHouseId = user.house ? (user.house._id || user.house) : null;
  const previousAssignment = user.assignment
    ? {
      score: user.assignment.score,
      age: user.assignment.age,
      education: user.assignment.education,
      hobbies: user.assignment.hobbies
    }
    : undefined;

  if (previousHouseId) await releaseHouse(user);

  try {
    return await claimHouse(user);
  } catch (err) {
    await restoreHouse(user, previousHouseId, previousAssignment);
    throw err;
  }
}

/**
 * Apply an already-validated patch.
 * A gender change must move the attendee. If no house of the new gender
 * has room, the previous profile and house are put back.
 */
async function updateAttendee(user, changes) {
  const previous = {
    name: user.name,
    age: user.age,
    gender: user.gender,
    education: user.education,
    hobbies: [...(user.hobbies || [])],
    house: user.house ? (user.house._id || user.house) : null,
    assignment: user.assignment
      ? {
        score: user.assignment.score,
        age: user.assignment.age,
        education: user.assignment.education,
        hobbies: user.assignment.hobbies
      }
      : undefined
  };
  const genderChanged = Object.prototype.hasOwnProperty.call(changes, 'gender')
    && changes.gender !== user.gender;

  Object.assign(user, changes);

  if (!genderChanged) {
    await user.save();
    if (user.house) {
      await refreshAssignment(user);
      await user.save();
    }
    return user;
  }

  if (previous.house) {
    await House.updateOne({ _id: previous.house }, { $pull: { occupants: user._id } }).exec();
  }
  user.house = null;
  user.assignment = undefined;
  await user.save();

  try {
    await claimHouse(user);
    return user;
  } catch (err) {
    user.name = previous.name;
    user.age = previous.age;
    user.gender = previous.gender;
    user.education = previous.education;
    user.hobbies = previous.hobbies;
    await restoreHouse(user, previous.house, previous.assignment);
    throw err;
  }
}

module.exports = {
  scoreHouse,
  rankHouses,
  hasRoom,
  assignNewAttendee,
  reassignAttendee,
  releaseHouse,
  updateAttendee
};
