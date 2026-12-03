/**
 * The Vue house form stores both spellings: ['f', 'female'] or ['m', 'male'].
 * Attendees are submitted as 'm' or 'f'. Compare on one canonical code.
 */

function canonicalGender(value) {
  const token = String(value || '').trim().toLowerCase();
  if (token === 'm' || token === 'male') return 'm';
  if (token === 'f' || token === 'female') return 'f';
  return null;
}

function gendersMatch(left, right) {
  const a = canonicalGender(left);
  const b = canonicalGender(right);
  return Boolean(a) && a === b;
}

/**
 * A house is eligible when every listed gender collapses to the attendee's
 * canonical gender. Mixed-gender houses are rejected at create time; this
 * still refuses them if one is already in the database.
 */
function houseAcceptsGender(house, attendeeGender) {
  const wanted = canonicalGender(attendeeGender);
  const listed = Array.isArray(house.gender) ? house.gender : [house.gender];
  if (!wanted || listed.length === 0) return false;
  return listed.every((value) => canonicalGender(value) === wanted);
}

module.exports = {
  canonicalGender,
  gendersMatch,
  houseAcceptsGender
};
